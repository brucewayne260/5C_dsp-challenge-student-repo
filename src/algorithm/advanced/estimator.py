"""Factor graph INS/GPS bằng GTSAM 4.3, chạy trên dữ liệu baseline.

Mỗi nút: tư thế + vị trí (Pose3), vận tốc, bias IMU. Nút nằm trên lưới 1 giây, và thêm một nút tại mẫu IMU
gần nhất của mỗi lần đo GPS (sau khi trừ độ trễ giờ GPS mà dữ liệu khai báo). Với GPS 1 Hz đúng giây,
hai tập này trùng nhau nên kết quả như trước.
Factor: prior ở nút đầu, IMU preintegration giữa hai nút, GPS tại nút có GPS,
và (nếu ước lượng bias) ràng buộc bias thay đổi chậm giữa hai nút.

Các tùy chọn trong Options tương ứng với từng bước cải tiến so với fg_simple.m.
"""
import time
from dataclasses import dataclass

import gtsam
import numpy as np
from gtsam.symbol_shorthand import B, V, X

from baseline_io import associate_gps
from metrics import euler_from_rot, rot_from_euler

G = 9.81


@dataclass
class Options:
    bias: str = "none"            # "none": coi IMU không bias (như fg_simple) | "rw": bias thay đổi chậm
    lever: bool = False           # bù khoảng lệch giữa ăng-ten GPS và IMU
    robust: str = ""              # "" (bình phương thường) | "huber" | "cauchy"
    robust_k: float = 2.5         # ngưỡng trên residual GPS đã chuẩn hóa (đặc tả của Vũ)
    init: str = "truth"           # "truth": trạng thái đầu lấy từ ground truth (như fg_simple) | "self": tự khởi tạo
    integration: str = "trapezoid"  # cách đưa mẫu IMU vào GTSAM: "trapezoid" | "zoh" (xem hàm pim)
    solver: str = "batch"         # "batch": tối ưu cả quỹ đạo | "fixedlag": cửa sổ trượt, xuất kết quả tức thời
    lag: float = 5.0              # độ dài cửa sổ trượt [s]
    batch_nodes: int = 10         # khi dựng graph dần: thêm bao nhiêu nút thì giải một lần
    prior_ba: float = 0.3                 # prior bias gia tốc kế [m/s^2] (đặc tả của Vũ)
    prior_bg: float = np.deg2rad(1.0)     # prior bias con quay [rad/s] (đặc tả của Vũ)
    static_s: float = 4.5         # tự khởi tạo: dùng 4.5 s đầu (xe đứng yên 5 s đầu), tính từ mẫu IMU đầu tiên (gốc thời gian t0)


GPS_SIGMA_FLOOR = 0.05    # [m] sàn cho sigma GPS (GTSAM không nhận sigma 0; trang web cũng dùng mức này). Sigma >= 0.05 không đổi.

# Giới hạn để quyết định "xe đứng yên ở đầu" hay "xe đang chạy ngay từ đầu" (tự khởi tạo)
STILL_ACC_STD = 0.1       # [m/s^2] độ lệch chuẩn của |lực riêng| trong cửa sổ đầu. IMU consumer chỉ ~0.04, xe chạy thật lớn hơn nhiều
STILL_GYRO_DEV = 0.02     # [rad/s] trung bình |gyro - trung bình gyro|. Bias con quay là hằng số nên bị trừ đi; xe quay vượt xa mức này
STILL_GPS_SIGMAS = 3.0    # độ dàn trải vị trí GPS (độ lệch chuẩn bền vững) phải nhỏ hơn 3 lần sigma GPS. Xe đi vào vòng tròn đều
                          # vẫn giữ |lực riêng| gần hằng số nên chỉ IMU không đủ, phải xem thêm GPS
MOVE_LINE_S = 2.0         # [s] cửa sổ khớp đường thẳng để lấy vận tốc đầu (kéo dài nếu chưa đủ 3 lần đo)
MOVE_QUAD_S = 4.0         # [s] cửa sổ khớp parabol để lấy gia tốc (ít nhất 5 lần đo)
MOVE_FORCE_S = 0.5        # [s] lấy trung bình lực riêng trong 0.5 s đầu để tính roll, pitch
MOVE_REJECT_SIGMAS = 4.0  # loại lần đo GPS lệch quá 4 sigma khỏi đường khớp (outlier)


def _lm_params():
    p = gtsam.LevenbergMarquardtParams()
    p.setMaxIterations(100)
    p.setRelativeErrorTol(1e-9)
    p.setAbsoluteErrorTol(1e-9)
    p.setLinearSolverType("MULTIFRONTAL_QR")
    return p


class FactorGraphINS:
    def __init__(self, ds, opt: Options):
        self.ds, self.opt = ds, opt
        s = ds.sensor
        # Mỗi lần đo GPS gán cho mẫu IMU gần nhất sau khi trừ độ trễ giờ GPS đã khai báo (0 nếu không khai báo).
        offset = float(getattr(s, "gps_time_offset", 0.0))
        sample, snap = associate_gps(s.t_imu, s.t_gps, offset, ds.fs)
        used = sample >= 0
        grid = np.arange(0, len(s.t_imu), ds.fs)                    # lưới mỗi giây
        self.node_idx = np.union1d(grid, sample[used])              # thêm nút tại mẫu có GPS
        self.t = s.t_imu[self.node_idx]
        self.gps_at = {int(np.searchsorted(self.node_idx, i)): int(j) for j, i in enumerate(sample) if i >= 0}
        self.gps_info = {"total": int(len(sample)), "attached": int(used.sum()), "dropped": int((~used).sum()),
                         "offset_s": offset, "max_snap_s": float(snap[used].max()) if used.any() else 0.0}

        nz = s.imu_noise
        self.params = gtsam.PreintegrationParams(np.array([0.0, 0.0, -G]))
        # GTSAM nhận mật độ nhiễu (covariance liên tục). Ngưỡng sàn giống fg_simple cho IMU lý tưởng.
        self.params.setAccelerometerCovariance(np.eye(3) * max(nz["acc_nd"], 1e-4) ** 2)
        self.params.setGyroscopeCovariance(np.eye(3) * max(nz["gyro_nd"], 1e-6) ** 2)
        self.params.setIntegrationCovariance(np.eye(3) * 1e-10)

        # Bias thay đổi chậm: random walk + Gauss-Markov của generator gộp thành random walk tương đương
        qa = np.sqrt(nz["acc_rw"] ** 2 + 2 * nz["acc_bi"] ** 2 / nz["tau"])
        qg = np.sqrt(nz["gyro_rw"] ** 2 + 2 * nz["gyro_bi"] ** 2 / nz["tau"])
        self.q_bias = (qa, qg)
        # IMU lý tưởng (qa = 0) hoặc không ước lượng bias: một biến bias chung, giữ gần 0
        self.shared_bias = opt.bias == "none" or qa == 0
        base = gtsam.noiseModel.Diagonal.Sigmas(np.maximum(np.asarray(ds.sensor.gps_sigma, float), GPS_SIGMA_FLOOR))
        if opt.robust == "huber":
            base = gtsam.noiseModel.Robust.Create(gtsam.noiseModel.mEstimator.Huber.Create(opt.robust_k), base)
        elif opt.robust == "cauchy":
            base = gtsam.noiseModel.Robust.Create(gtsam.noiseModel.mEstimator.Cauchy.Create(opt.robust_k), base)
        self.gps_noise = base
        self.init_info = {}

    # ------------------------------------------------------------------ factor
    def bkey(self, k):
        return B(0) if self.shared_bias else B(k)

    def pim(self, k, bias):
        """Preintegration giữa nút k và k+1, tuyến tính hóa quanh bias cho trước.

        GTSAM coi số đo không đổi trong mỗi bước 10 ms ("zoh"). Khi xe đang quay, cách đó sai ~16 mm/s
        sau mỗi giây. "trapezoid": xoay mẫu kế tiếp về hệ thân của mẫu hiện tại rồi lấy trung bình,
        để GTSAM cho đúng phép tích phân hình thang của ins_integrate.m / fg_simple.m (sai ~0.09 mm/s).
        """
        s, i0, i1 = self.ds.sensor, self.node_idx[k], self.node_idx[k + 1]
        pim = gtsam.PreintegratedImuMeasurements(self.params, bias)
        for m in range(i0, i1):
            dt = s.t_imu[m + 1] - s.t_imu[m]
            if self.opt.integration == "zoh":
                pim.integrateMeasurement(s.acc[m], s.gyro[m], dt)
            else:
                w = 0.5 * (s.gyro[m] + s.gyro[m + 1])
                a = 0.5 * (s.acc[m] + gtsam.Rot3.Expmap(w * dt).matrix() @ s.acc[m + 1])
                pim.integrateMeasurement(a, w, dt)
        return pim

    def imu_factors(self, k, pim):
        """Các factor nối nút k-1 với nút k (pim là preintegration của khoảng đó)."""
        f = [gtsam.ImuFactor(X(k - 1), V(k - 1), X(k), V(k), self.bkey(k - 1), pim)]
        if not self.shared_bias:
            dt = self.t[k] - self.t[k - 1]
            sig = np.r_[[self.q_bias[0]] * 3, [self.q_bias[1]] * 3] * np.sqrt(dt)
            f.append(gtsam.BetweenFactorConstantBias(B(k - 1), B(k), gtsam.imuBias.ConstantBias(),
                                                     gtsam.noiseModel.Diagonal.Sigmas(sig)))
        return f

    def gps_factor(self, k):
        z = self.ds.sensor.gps_enu[self.gps_at[k]]
        if self.opt.lever:
            return gtsam.GPSFactorArm(X(k), z, self.ds.sensor.lever, self.gps_noise)
        return gtsam.GPSFactor(X(k), z, self.gps_noise)

    # ------------------------------------------------------------------ trạng thái đầu
    def starts_still(self):
        """Xe đứng yên trong static_s giây đầu? Cần cả IMU lẫn GPS đều "yên" (giới hạn ghi ở đầu file).
        Không có (hoặc chỉ có 1) lần đo GPS trong cửa sổ thì chỉ xét IMU, như cách làm cũ."""
        s, opt = self.ds.sensor, self.opt
        t0 = float(s.t_imu[0])                       # gốc thời gian: mẫu IMU đầu tiên (dữ liệu không nhất thiết bắt đầu từ 0)
        win = s.t_imu < t0 + opt.static_s
        if win.sum() < 2:
            return True, {}
        nz = s.imu_noise
        sa, sg = nz["acc_nd"] * np.sqrt(self.ds.fs), nz["gyro_nd"] * np.sqrt(self.ds.fs)
        acc_std = float(np.linalg.norm(s.acc[win], axis=1).std())
        gyro_dev = float(np.linalg.norm(s.gyro[win] - s.gyro[win].mean(0), axis=1).mean())
        info = {"acc_std": acc_std, "gyro_dev": gyro_dev}
        still = acc_std < max(STILL_ACC_STD, 4 * sa) and gyro_dev < max(STILL_GYRO_DEV, 4 * sg * np.sqrt(3))
        tg = s.t_gps - float(getattr(s, "gps_time_offset", 0.0))
        js = np.flatnonzero((tg >= t0) & (tg < t0 + opt.static_s))
        if len(js) >= 2:
            z = np.asarray(s.gps_enu, float)[js]
            spread = 1.4826 * np.median(np.abs(z - np.median(z, axis=0)), axis=0)   # độ lệch chuẩn bền vững mỗi trục
            info["gps_spread_m"] = spread.tolist()
            still = still and bool(np.all(spread < STILL_GPS_SIGMAS * np.asarray(s.gps_sigma)))
        return still, info

    def _fit(self, tt, zz, deg, nmin):
        """Khớp đa thức bậc deg theo từng trục, loại lần đo lệch quá MOVE_REJECT_SIGMAS sigma (tối đa 2 vòng)."""
        sig = np.asarray(self.ds.sensor.gps_sigma, float)
        keep = np.ones(len(tt), bool)
        for _ in range(3):
            c = np.array([np.polyfit(tt[keep], zz[keep, i], deg) for i in range(3)])
            res = np.abs(zz - np.array([np.polyval(c[i], tt) for i in range(3)]).T)
            bad = np.any(res > MOVE_REJECT_SIGMAS * sig, axis=1)
            if not bad.any() or (~bad).sum() < nmin or (~bad == keep).all():
                break
            keep = ~bad
        return c, keep

    def moving_start(self):
        """Xe đang chạy ngay từ đầu (không có đoạn đứng yên). Chỉ dùng số đo vị trí GPS và IMU, không dùng truth.
        Vận tốc: khớp đường thẳng qua GPS 2 s đầu; hướng: theo vận tốc; roll, pitch: lực riêng trung bình 0.5 s đầu
        sau khi trừ gia tốc của xe (từ khớp parabol qua GPS)."""
        s, opt = self.ds.sensor, self.opt
        t0 = float(s.t_imu[0])
        tg = s.t_gps - float(getattr(s, "gps_time_offset", 0.0))
        z = np.asarray(s.gps_enu, float)
        ok = np.flatnonzero(tg >= t0 - 1e-9)

        def window(length, nmin):
            sel = ok[tg[ok] <= t0 + length]
            return sel if len(sel) >= nmin else ok[:nmin]

        note = []
        sel = window(MOVE_LINE_S, 3)
        if len(sel) >= 2:
            tt = tg[sel]
            m = float(tt.mean())
            c1, keep = self._fit(tt - m, z[sel], 1, 3 if len(sel) >= 3 else 2)
            v_m, p_m = c1[:, 0], c1[:, 1]
            used = sel[keep]
            m = float(tg[used].mean())
            c1, _ = self._fit(tg[used] - m, z[used], 1, 2)     # khớp lại quanh giờ trung bình của các lần đo giữ lại
            v_m, p_m = c1[:, 0], c1[:, 1]
        else:
            v_m, p_m, used, m = np.zeros(3), z[ok[0]], ok[:1], t0
            note.append("không đủ lần đo GPS để khớp vận tốc: lấy vận tốc 0")
        sq = window(MOVE_QUAD_S, 5)
        acc_w = np.zeros(3)
        if len(sq) >= 5:
            cq, _ = self._fit(tg[sq] - t0, z[sq], 2, 5)
            acc_w = 2 * cq[:, 0]
        else:
            note.append("không đủ lần đo GPS để khớp gia tốc: lấy gia tốc 0")
        dm = m - t0                                            # đưa vận tốc, vị trí từ giờ trung bình về giờ đầu
        v0 = v_m - acc_w * dm
        p_ant = p_m - v_m * dm + 0.5 * acc_w * dm ** 2
        speed_h = float(np.hypot(v0[0], v0[1]))
        yaw = float(np.arctan2(v0[1], v0[0])) if speed_h > 0.5 else 0.0
        if speed_h <= 0.5:
            note.append("xe chạy chậm hơn 0.5 m/s: không biết hướng, đoán yaw 0")
        f = s.acc[s.t_imu < t0 + MOVE_FORCE_S].mean(0)
        roll, pitch = np.arctan2(f[1], f[2]), np.arctan2(-f[0], np.hypot(f[1], f[2]))
        for _ in range(3):                                     # lực riêng = R^T (a - g): bỏ phần gia tốc rồi tính lại
            fg = f - rot_from_euler(roll, pitch, yaw).T @ acc_w
            roll, pitch = np.arctan2(fg[1], fg[2]), np.arctan2(-fg[0], np.hypot(fg[1], fg[2]))
        r0 = rot_from_euler(roll, pitch, yaw)
        p0 = p_ant - (r0 @ s.lever if opt.lever else 0.0)
        info = {"start": "moving", "roll_deg": float(np.rad2deg(roll)), "pitch_deg": float(np.rad2deg(pitch)),
                "yaw_deg": float(np.rad2deg(yaw)), "yaw_from_gps_t": tg[used].tolist(), "v0": v0.tolist(),
                "speed_h": speed_h, "acc_w": acc_w.tolist()}
        if note:
            info["note"] = note
        return r0, p0, v0, info

    def initial_state(self):
        s, tr, opt = self.ds.sensor, self.ds.truth, self.opt
        sig_v, bg0, sbg = 0.05, np.zeros(3), 2e-4
        if opt.init == "truth":
            if tr is None:
                raise ValueError("init='truth' cần ground truth; dùng init='self' khi không có truth.")
            r0 = rot_from_euler(*tr.eul[0])
            p0, v0 = tr.p[0].copy(), tr.v[0].copy()
            sig_rot = np.deg2rad([1, 1, 2])
            sig_pos = np.full(3, 0.1)
            sbg = opt.prior_bg
        else:
            still_start, why = self.starts_still()
            if not still_start:
                r0, p0, v0, info = self.moving_start()
                sig_rot = np.deg2rad([5, 5, 10])
                sig_pos, sig_v, sbg = np.asarray(s.gps_sigma, float).copy(), 0.5, opt.prior_bg
                self.init_info = dict(info, still_test=why)
            else:
                # Căn chỉnh tĩnh: roll/pitch từ gia tốc kế, bias con quay = trung bình con quay lúc đứng yên
                t0 = float(s.t_imu[0])
                still = s.t_imu < t0 + opt.static_s
                f, bg0 = s.acc[still].mean(0), s.gyro[still].mean(0)
                roll, pitch = np.arctan2(f[1], f[2]), np.arctan2(-f[0], np.hypot(f[1], f[2]))
                # Yaw: lúc đứng yên không đo được. Xe chạy theo hướng đầu xe, nên lấy hướng vận tốc GPS
                # ở 3 lần đo đầu tiên xe chạy nhanh hơn 3 m/s. (5B không có vận tốc GPS: đoán 0.)
                yaw, j = 0.0, np.array([], int)
                if s.gps_vel is not None:
                    spd = np.hypot(s.gps_vel[:, 0], s.gps_vel[:, 1])
                    j = np.flatnonzero(spd > 3.0)[:3]
                    if len(j):
                        hd = np.arctan2(s.gps_vel[j, 1], s.gps_vel[j, 0])
                        yaw = np.arctan2(np.sin(hd).mean(), np.cos(hd).mean())
                r0 = rot_from_euler(roll, pitch, yaw)
                # Vị trí: trung vị các lần đo GPS lúc đứng yên (trung vị để không bị outlier kéo)
                js = np.flatnonzero(s.t_gps - float(getattr(s, "gps_time_offset", 0.0)) < t0 + opt.static_s)
                if len(js) == 0:           # không có GPS lúc đứng yên: dùng lần đo đầu tiên
                    js = np.array([0])
                p0 = np.median(s.gps_enu[js], axis=0) - (r0 @ s.lever if opt.lever else 0.0)
                v0 = np.zeros(3)
                sig_rot = np.deg2rad([2, 2, 5])
                sig_pos = s.gps_sigma.copy()
                self.init_info = {"start": "still", "roll_deg": float(np.rad2deg(roll)),
                                  "pitch_deg": float(np.rad2deg(pitch)), "yaw_deg": float(np.rad2deg(yaw)),
                                  "yaw_from_gps_t": s.t_gps[j].tolist(), "still_test": why}
            if tr is not None:         # chỉ để báo cáo, không bao giờ dùng cho ước lượng
                self.init_info["yaw_true_deg"] = float(np.rad2deg(tr.eul[0, 2]))
                self.init_info["p0_err_m"] = float(np.linalg.norm(p0 - tr.p[0]))
        pose = gtsam.Pose3(gtsam.Rot3(r0), p0)
        if opt.bias == "none":
            bias0, sig_b = gtsam.imuBias.ConstantBias(), np.full(6, 1e-8)
        elif self.shared_bias:      # IMU lý tưởng: bias gần 0 theo thông số cảm biến
            bias0, sig_b = gtsam.imuBias.ConstantBias(), np.full(6, 1e-6)
        else:
            bias0 = gtsam.imuBias.ConstantBias(np.zeros(3), bg0)
            sig_b = np.r_[[opt.prior_ba] * 3, [sbg] * 3]
        priors = [
            gtsam.PriorFactorPose3(X(0), pose, gtsam.noiseModel.Diagonal.Sigmas(np.r_[sig_rot, sig_pos])),
            gtsam.PriorFactorVector(V(0), v0, gtsam.noiseModel.Isotropic.Sigma(3, sig_v)),
            gtsam.PriorFactorConstantBias(self.bkey(0), bias0, gtsam.noiseModel.Diagonal.Sigmas(sig_b)),
        ]
        return priors, pose, v0, bias0

    # ------------------------------------------------------------------ giải
    def run(self):
        tic = time.perf_counter()
        out = self._batch() if self.opt.solver == "batch" else self._fixed_lag()
        out["seconds"] = time.perf_counter() - tic
        out["init_info"] = self.init_info
        out["gps_info"] = self.gps_info
        return out

    def _collect(self, get_pose, get_vel, get_bias):
        k_all = range(len(self.t))
        poses = [get_pose(k) for k in k_all]
        p = np.array([ps.translation() for ps in poses])
        eul = np.array([euler_from_rot(ps.rotation().matrix()) for ps in poses])
        v = np.array([get_vel(k) for k in k_all])
        bias = [get_bias(k) for k in k_all]
        return {"t": self.t, "p": p, "v": v, "eul": eul,
                "ba": np.array([b.accelerometer() for b in bias]), "bg": np.array([b.gyroscope() for b in bias])}

    def _batch(self):
        """Dựng graph dần (mỗi lần thêm batch_nodes nút rồi giải, giống cách fg_simple làm),
        sau đó tích phân IMU lại quanh bias đã ước lượng và giải toàn bộ lần cuối."""
        priors, pose, vel, bias = self.initial_state()
        graph, vals = gtsam.NonlinearFactorGraph(), gtsam.Values()
        for f in priors:
            graph.add(f)
        vals.insert(X(0), pose); vals.insert(V(0), vel); vals.insert(self.bkey(0), bias)
        others = []                                   # factor GPS và bias, dùng lại khi dựng lại graph
        n = len(self.t)
        for k in range(1, n):
            pim = self.pim(k - 1, bias)
            fs = self.imu_factors(k, pim)
            gf = [self.gps_factor(k)] if k in self.gps_at else []
            for f in fs + gf:
                graph.add(f)
            others += fs[1:] + gf
            nav = pim.predict(gtsam.NavState(pose, vel), bias)
            vals.insert(X(k), nav.pose()); vals.insert(V(k), nav.velocity())
            if not self.shared_bias:
                vals.insert(B(k), bias)
            pose, vel = nav.pose(), nav.velocity()
            if k % self.opt.batch_nodes == 0 or k == n - 1:
                vals = gtsam.LevenbergMarquardtOptimizer(graph, vals, _lm_params()).optimize()
                pose, vel, bias = vals.atPose3(X(k)), vals.atVector(V(k)), vals.atConstantBias(self.bkey(k))
        iters = 0
        if self.opt.bias != "none":
            for _ in range(2):        # tích phân lại quanh bias mới rồi giải lại
                graph = gtsam.NonlinearFactorGraph()
                for f in priors + others:
                    graph.add(f)
                for k in range(1, n):
                    graph.add(self.imu_factors(k, self.pim(k - 1, vals.atConstantBias(self.bkey(k - 1))))[0])
                opt = gtsam.LevenbergMarquardtOptimizer(graph, vals, _lm_params())
                vals = opt.optimize()
                iters += opt.iterations()
        out = self._collect(lambda k: vals.atPose3(X(k)), lambda k: vals.atVector(V(k)),
                            lambda k: vals.atConstantBias(self.bkey(k)))
        out["final_error"] = graph.error(vals)
        out["iterations_final"] = iters
        return out

    def _fixed_lag(self):
        """Cửa sổ trượt: mỗi giây thêm một nút, giải lại các nút trong cửa sổ, ghi lại ước lượng
        của nút mới nhất ngay lúc đó (kết quả tức thời, không dùng dữ liệu tương lai)."""
        priors, pose, vel, bias = self.initial_state()
        smoother = gtsam.BatchFixedLagSmoother(self.opt.lag, _lm_params())
        graph, vals, stamps = gtsam.NonlinearFactorGraph(), gtsam.Values(), gtsam.FixedLagSmootherKeyTimestampMap()
        for f in priors:
            graph.add(f)
        vals.insert(X(0), pose); vals.insert(V(0), vel); vals.insert(self.bkey(0), bias)
        for key in (X(0), V(0), self.bkey(0)):
            stamps[key] = float(self.t[0])
        smoother.update(graph, vals, stamps)
        n = len(self.t)
        online_pose, online_vel, online_bias = [pose] + [None] * (n - 1), [vel] + [None] * (n - 1), [bias] + [None] * (n - 1)
        for k in range(1, n):
            pim = self.pim(k - 1, bias)
            graph, vals, stamps = gtsam.NonlinearFactorGraph(), gtsam.Values(), gtsam.FixedLagSmootherKeyTimestampMap()
            for f in self.imu_factors(k, pim) + ([self.gps_factor(k)] if k in self.gps_at else []):
                graph.add(f)
            nav = pim.predict(gtsam.NavState(pose, vel), bias)
            vals.insert(X(k), nav.pose()); vals.insert(V(k), nav.velocity())
            if not self.shared_bias:
                vals.insert(B(k), bias)
            for key in (X(k), V(k), self.bkey(k)):   # bias chung: làm mới mốc thời gian để không bị loại khỏi cửa sổ
                stamps[key] = float(self.t[k])
            smoother.update(graph, vals, stamps)
            est = smoother.calculateEstimate()
            pose, vel, bias = est.atPose3(X(k)), est.atVector(V(k)), est.atConstantBias(self.bkey(k))
            online_pose[k], online_vel[k], online_bias[k] = pose, vel, bias
        return self._collect(lambda k: online_pose[k], lambda k: online_vel[k], lambda k: online_bias[k])
