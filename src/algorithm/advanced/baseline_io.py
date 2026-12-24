"""Đọc một kịch bản của baseline: data/advanced/<tên kịch bản>/.

Tách rõ hai loại thông tin:
  - sensor: thuật toán được dùng (imu.csv, gps.csv, thông số cảm biến trong config.json)
  - truth : chỉ để chấm điểm (ground_truth.csv, gps_truth.csv, khoảng mất sóng)
"""
import json
import os
from types import SimpleNamespace

import numpy as np

G = 9.81
UG, MG, DPS = 1e-6 * G, 1e-3 * G, np.pi / 180

# config.json chỉ ghi tên cấp IMU ("consumer", ...). Số cụ thể chép từ src/data_generator/advanced/imu_params.m.
IMU_GRADES = {
    "ideal": dict(acc_nd=0.0, gyro_nd=0.0, acc_rw=0.0, gyro_rw=0.0, acc_bi=0.0, gyro_bi=0.0, tau=1.0),
    "consumer": dict(acc_nd=400 * UG, gyro_nd=0.005 * DPS, acc_rw=20 * UG, gyro_rw=0.0005 * DPS,
                     acc_bi=0.1 * MG, gyro_bi=0.003 * DPS, tau=100.0),
    "tactical": dict(acc_nd=30 * UG, gyro_nd=0.0015 * DPS, acc_rw=1 * UG, gyro_rw=1e-5 * DPS,
                     acc_bi=0.01 * MG, gyro_bi=0.5 * DPS / 3600, tau=300.0),
}

A_WGS, F_WGS = 6378137.0, 1 / 298.257223563
E2 = (2 - F_WGS) * F_WGS


def _csv(path):
    return np.loadtxt(path, delimiter=",", skiprows=1, ndmin=2)


def lla2enu(lla, lla0):
    """Giống Frames.lla2enu của baseline (WGS-84)."""
    def ecef(x):
        lat, lon, h = np.deg2rad(x[:, 0]), np.deg2rad(x[:, 1]), x[:, 2]
        n = A_WGS / np.sqrt(1 - E2 * np.sin(lat) ** 2)
        return np.column_stack([(n + h) * np.cos(lat) * np.cos(lon), (n + h) * np.cos(lat) * np.sin(lon),
                                (n * (1 - E2) + h) * np.sin(lat)])
    lat0, lon0 = np.deg2rad(lla0[0]), np.deg2rad(lla0[1])
    re = np.array([[-np.sin(lon0), np.cos(lon0), 0],
                   [-np.sin(lat0) * np.cos(lon0), -np.sin(lat0) * np.sin(lon0), np.cos(lat0)],
                   [np.cos(lat0) * np.cos(lon0), np.cos(lat0) * np.sin(lon0), np.sin(lat0)]])
    d = ecef(np.atleast_2d(lla)) - ecef(np.atleast_2d(np.asarray(lla0, float)))
    return (re @ d.T).T


def associate_gps(t_imu, t_gps, offset, fs):
    """Gán mỗi lần đo GPS cho mẫu IMU gần nhất (dùng chung cho bộ giải và bộ kiểm tra).

    Giờ GPS đã sửa = t_gps - offset (offset là độ trễ mà dữ liệu tự khai báo; 0 nếu không khai báo).
    Bỏ lần đo nếu nằm ngoài khoảng thời gian của IMU hoặc cách mẫu gần nhất hơn nửa chu kỳ 0.5/fs.
    Hai lần đo rơi vào cùng một mẫu: giữ lần đo đầu, bỏ lần sau. Cách đúng nửa chu kỳ: lấy mẫu trước.
    Trả về (sample, snap): sample[j] = chỉ số mẫu IMU của lần đo j, hoặc -1 nếu bị bỏ; snap[j] = |giờ mẫu - giờ GPS đã sửa|.
    """
    t_imu, t_gps = np.asarray(t_imu, float), np.asarray(t_gps, float)
    half = 0.5 / fs
    tol = 1e-9 / fs                                  # sai số làm tròn của số thực
    tc = t_gps - offset
    right = np.clip(np.searchsorted(t_imu, tc), 1, len(t_imu) - 1) if len(t_imu) > 1 else np.zeros(len(tc), int)
    left = np.maximum(right - 1, 0)
    use_right = np.abs(t_imu[right] - tc) < np.abs(t_imu[left] - tc)   # hòa: lấy mẫu trước
    near = np.where(use_right, right, left)
    snap = np.abs(t_imu[near] - tc)
    ok = (snap <= half + tol) & (tc >= t_imu[0] - tol) & (tc <= t_imu[-1] + tol)
    sample = np.full(len(tc), -1, int)
    taken = set()
    for j in range(len(tc)):
        if ok[j] and int(near[j]) not in taken:
            sample[j] = near[j]
            taken.add(int(near[j]))
    return sample, snap


def load(folder):
    cfg = json.load(open(os.path.join(folder, "config.json"), encoding="utf-8"))
    imu = _csv(os.path.join(folder, "imu.csv"))
    gps = _csv(os.path.join(folder, "gps.csv"))
    g = cfg["gps"]
    noise = IMU_GRADES[cfg["imuGrade"]]

    sensor = SimpleNamespace(
        t_imu=imu[:, 0], acc=imu[:, 1:4], gyro=imu[:, 4:7],
        t_gps=gps[:, 0], gps_lla=gps[:, 1:4], gps_enu=gps[:, 4:7], gps_vel=gps[:, 7:10],
        lla0=np.array(cfg["lla0"], float),
        # độ lệch chuẩn mỗi trục = nhiễu trắng và nhiễu tương quan cộng theo bình phương (giống fg_simple)
        gps_sigma=np.array([np.hypot(g["sigmaH"], g["corrSigmaH"])] * 2 + [np.hypot(g["sigmaV"], g["corrSigmaV"])]),
        lever=np.array(g["leverArm"], float),
        imu_grade=cfg["imuGrade"], imu_noise=noise,
        gps_time_offset=float(g.get("timeOffset", 0.0)),   # độ trễ giờ GPS mà dữ liệu khai báo (không khai báo = 0)
    )
    # Phần chấm điểm là tùy chọn: thiếu ground_truth.csv thì truth = None (bộ giải vẫn chạy được).
    # Thiếu riêng gps_truth.csv thì chỉ không biết số đo GPS nào sai: gps_is_outlier = None.
    truth = None
    gt_path = os.path.join(folder, "ground_truth.csv")
    if os.path.exists(gt_path):
        gt = _csv(gt_path)
        gt_gps = os.path.join(folder, "gps_truth.csv")
        truth = SimpleNamespace(
            t=gt[:, 0], p=gt[:, 1:4], v=gt[:, 4:7], eul=np.deg2rad(gt[:, 7:10]), q=gt[:, 10:14],
            bias_acc=gt[:, 14:17], bias_gyro=gt[:, 17:20],
            outages=np.array(g["outages"], float).reshape(-1, 2),   # chỉ để chấm "lúc mất GPS"
            gps_is_outlier=_csv(gt_gps)[:, 4].astype(bool) if os.path.exists(gt_gps) else None,
        )
    fs = int(round(1 / np.median(np.diff(sensor.t_imu))))
    return SimpleNamespace(name=os.path.basename(os.path.normpath(folder)), folder=folder, fs=fs,
                           sensor=sensor, truth=truth, cfg=cfg)
