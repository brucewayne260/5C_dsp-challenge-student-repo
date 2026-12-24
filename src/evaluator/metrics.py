"""Chấm điểm đúng như fg_simple.m (mục 7 trong file đó).

Chấm tại các nút của bộ ước lượng: lưới 1 giây, cộng thêm một nút ở mẫu IMU của mỗi lần đo GPS không rơi vào
giây tròn (GPS 2 Hz hoặc có độ trễ). Truth được tra theo giờ gần nhất. Các kết quả 1 Hz đã lưu (kịch bản S1 đến S4)
có đúng lưới 1 giây; kết quả của bộ dữ liệu khác có thể có nhiều nút hơn và giờ nút không đều. Các chỉ số: RMSE ngang, RMSE 3D, max ngang, RMSE ngang lúc mất GPS,
RMSE vận tốc 3D, RMSE roll/pitch/yaw (độ, hiệu góc quy về [-180, 180)).
"""
import numpy as np

from baseline_io import lla2enu

G_N = np.array([0.0, 0.0, -9.81])


def rot_from_euler(roll, pitch, yaw):
    cr, sr, cp, sp, cy, sy = np.cos(roll), np.sin(roll), np.cos(pitch), np.sin(pitch), np.cos(yaw), np.sin(yaw)
    rz = np.array([[cy, -sy, 0], [sy, cy, 0], [0, 0, 1]])
    ry = np.array([[cp, 0, sp], [0, 1, 0], [-sp, 0, cp]])
    rx = np.array([[1, 0, 0], [0, cr, -sr], [0, sr, cr]])
    return rz @ ry @ rx


def euler_from_rot(r):
    return np.array([np.arctan2(r[2, 1], r[2, 2]), -np.arcsin(np.clip(r[2, 0], -1, 1)), np.arctan2(r[1, 0], r[0, 0])])


def _exp_so3(w):
    th = np.linalg.norm(w)
    k = np.array([[0, -w[2], w[1]], [w[2], 0, -w[0]], [-w[1], w[0], 0]])
    if th < 1e-12:
        return np.eye(3) + k
    k = k / th
    return np.eye(3) + np.sin(th) * k + (1 - np.cos(th)) * k @ k


def ins_integrate(t, acc, gyro, p0, v0, r0):
    """Tích phân chỉ dùng IMU, giống ins_integrate.m."""
    n = len(t)
    pos = np.zeros((n, 3)); vel = np.zeros((n, 3))
    pos[0], vel[0], r = p0, v0, r0
    for k in range(n - 1):
        dt = t[k + 1] - t[k]
        rn = r @ _exp_so3(0.5 * (gyro[k] + gyro[k + 1]) * dt)
        a0 = r @ acc[k] + G_N
        a1 = rn @ acc[k + 1] + G_N
        pos[k + 1] = pos[k] + vel[k] * dt + (2 * a0 + a1) / 6 * dt ** 2
        vel[k + 1] = vel[k] + 0.5 * (a0 + a1) * dt
        r = rn
    return pos


def _rms_h(e):
    return float(np.sqrt(np.mean(np.sum(e[:, :2] ** 2, axis=1))))


def _rms_3(e):
    return float(np.sqrt(np.mean(np.sum(e ** 2, axis=1))))


def _max_h(e):
    return float(np.max(np.sqrt(np.sum(e[:, :2] ** 2, axis=1))))


def nearest_index(t_ref, t):
    """Chỉ số phần tử của t_ref (tăng dần) gần t nhất; t ngoài khoảng thì lấy đầu hoặc cuối.
    Trên lưới đều bắt đầu từ 0 cho kết quả giống np.rint(t * fs)."""
    t_ref, t = np.asarray(t_ref, float), np.asarray(t, float)
    right = np.clip(np.searchsorted(t_ref, t), 1, len(t_ref) - 1)
    left = right - 1
    return np.where(np.abs(t_ref[right] - t) < np.abs(t - t_ref[left]), right, left)


def score(ds, t_est, p_est, v_est, eul_est):
    """eul_est: [roll, pitch, yaw] theo radian, mỗi nút một dòng. Truth được tra theo giờ gần nhất."""
    tr = ds.truth
    idx = nearest_index(tr.t, t_est)
    e = p_est - tr.p[idx]
    e_att = np.mod(eul_est - tr.eul[idx] + np.pi, 2 * np.pi) - np.pi
    in_out = np.zeros(len(t_est), bool)
    for a, b in tr.outages:
        in_out |= (t_est >= a) & (t_est <= b)
    return {
        "rmse_h": _rms_h(e), "rmse_3d": _rms_3(e), "max_h": _max_h(e),
        "rmse_h_outage": _rms_h(e[in_out]) if in_out.any() else float("nan"),
        "rmse_vel": _rms_3(v_est - tr.v[idx]),
        "rmse_roll_deg": float(np.rad2deg(np.sqrt(np.mean(e_att[:, 0] ** 2)))),
        "rmse_pitch_deg": float(np.rad2deg(np.sqrt(np.mean(e_att[:, 1] ** 2)))),
        "rmse_yaw_deg": float(np.rad2deg(np.sqrt(np.mean(e_att[:, 2] ** 2)))),
    }


def references(ds):
    """Hai dòng tham chiếu của bảng baseline: chỉ dùng GPS và chỉ dùng IMU (RMSE ngang).
    Dòng chỉ-IMU bắt đầu từ vị trí, vận tốc, tư thế ĐÚNG (truth) nên không phải kết quả của bộ ước lượng."""
    s, tr = ds.sensor, ds.truth
    z = s.gps_enu if s.gps_lla is None else lla2enu(s.gps_lla, s.lla0)
    # giờ GPS đã sửa độ trễ khai báo; chỉ số truth nằm trong khoảng hợp lệ
    t_corr = np.asarray(s.t_gps, float) - float(getattr(s, "gps_time_offset", 0.0))
    e_gps = z - tr.p[nearest_index(tr.t, t_corr)]
    r0 = rot_from_euler(*tr.eul[0])
    pos = ins_integrate(s.t_imu, s.acc, s.gyro, tr.p[0], tr.v[0], r0)
    nodes = np.arange(0, len(s.t_imu), ds.fs)
    return {"gps_only_h": _rms_h(e_gps), "imu_only_h": _rms_h(pos[nodes] - tr.p[nodes])}


def read_estimate_csv(path):
    """Đọc file kết quả theo mẫu fg_simple_estimate.csv."""
    m = np.loadtxt(path, delimiter=",", skiprows=1, ndmin=2)
    return m[:, 0], m[:, 1:4], m[:, 4:7], np.deg2rad(m[:, 7:10])


def write_estimate_csv(path, t, p, v, eul):
    m = np.column_stack([t, p, v, np.rad2deg(eul)])
    np.savetxt(path, m, delimiter=",", fmt="%.6f", header="t,pE,pN,pU,vE,vN,vU,roll_deg,pitch_deg,yaw_deg",
               comments="")
