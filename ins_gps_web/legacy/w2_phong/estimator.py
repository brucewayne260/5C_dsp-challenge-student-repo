"""Factor graph INS/GPS bằng GTSAM 4.3, chạy trên dữ liệu baseline.

Mỗi nút (1 giây một nút, trùng mốc GPS): tư thế + vị trí (Pose3), vận tốc, bias IMU.
Factor: prior ở nút đầu, IMU preintegration giữa hai nút, GPS tại nút có GPS,
và (nếu ước lượng bias) ràng buộc bias thay đổi chậm giữa hai nút.

Các tùy chọn trong Options tương ứng với từng bước cải tiến so với fg_simple.m.
"""
import time
from dataclasses import dataclass

import gtsam
import numpy as np
from gtsam.symbol_shorthand import B, V, X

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
    static_s: float = 4.5         # tự khởi tạo: dùng 4.5 s đầu (xe đứng yên 5 s đầu)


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
        self.node_idx = np.arange(0, len(s.t_imu), ds.fs)          # mỗi giây một nút
        self.t = s.t_imu[self.node_idx]
        self.gps_at = {}
        for j, tg in enumerate(s.t_gps):
            k = int(np.argmin(np.abs(self.t - tg)))
            if abs(self.t[k] - tg) < 0.5 / ds.fs:
                self.gps_at[k] = j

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
        base = gtsam.noiseModel.Diagonal.Sigmas(ds.sensor.gps_sigma)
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
    def initial_state(self):
        s, tr, opt = self.ds.sensor, self.ds.truth, self.opt
        if opt.init == "truth":
            r0 = rot_from_euler(*tr.eul[0])
            p0, v0 = tr.p[0].copy(), tr.v[0].copy()
            bg0 = np.zeros(3)
            sig_rot = np.deg2rad([1, 1, 2])
            sig_pos = np.full(3, 0.1)
        else:
            # Căn chỉnh tĩnh: roll/pitch từ gia tốc kế, bias con quay = trung bình con quay lúc đứng yên
            still = s.t_imu < opt.static_s
            f, bg0 = s.acc[still].mean(0), s.gyro[still].mean(0)
            roll, pitch = np.arctan2(f[1], f[2]), np.arctan2(-f[0], np.hypot(f[1], f[2]))
            # Yaw: lúc đứng yên không đo được. Xe chạy theo hướng đầu xe, nên lấy hướng vận tốc GPS
            # ở 3 lần đo đầu tiên xe chạy nhanh hơn 3 m/s.
            spd = np.hypot(s.gps_vel[:, 0], s.gps_vel[:, 1])
            j = np.flatnonzero(spd > 3.0)[:3]
            if len(j):
                hd = np.arctan2(s.gps_vel[j, 1], s.gps_vel[j, 0])
                yaw = np.arctan2(np.sin(hd).mean(), np.cos(hd).mean())
            else:                      # xe không bao giờ chạy đủ nhanh: không biết hướng, đoán 0
                yaw = 0.0
            r0 = rot_from_euler(roll, pitch, yaw)
            # Vị trí: trung vị các lần đo GPS lúc đứng yên (trung vị để không bị outlier kéo)
            js = np.flatnonzero(s.t_gps < opt.static_s)
            if len(js) == 0:           # không có GPS lúc đứng yên: dùng lần đo đầu tiên
                js = np.array([0])
            p0 = np.median(s.gps_enu[js], axis=0) - (r0 @ s.lever if opt.lever else 0.0)
            v0 = np.zeros(3)
            sig_rot = np.deg2rad([2, 2, 5])
            sig_pos = s.gps_sigma.copy()
            self.init_info = {"roll_deg": float(np.rad2deg(roll)), "pitch_deg": float(np.rad2deg(pitch)),
                              "yaw_deg": float(np.rad2deg(yaw)), "yaw_from_gps_t": s.t_gps[j].tolist(),
                              "yaw_true_deg": float(np.rad2deg(tr.eul[0, 2])),
                              "p0_err_m": float(np.linalg.norm(p0 - tr.p[0]))}
        pose = gtsam.Pose3(gtsam.Rot3(r0), p0)
        if opt.bias == "none":
            bias0, sig_b = gtsam.imuBias.ConstantBias(), np.full(6, 1e-8)
        elif self.shared_bias:      # IMU lý tưởng: bias gần 0 theo thông số cảm biến
            bias0, sig_b = gtsam.imuBias.ConstantBias(), np.full(6, 1e-6)
        else:
            sbg = opt.prior_bg if opt.init == "truth" else 2e-4
            bias0 = gtsam.imuBias.ConstantBias(np.zeros(3), bg0)
            sig_b = np.r_[[opt.prior_ba] * 3, [sbg] * 3]
        priors = [
            gtsam.PriorFactorPose3(X(0), pose, gtsam.noiseModel.Diagonal.Sigmas(np.r_[sig_rot, sig_pos])),
            gtsam.PriorFactorVector(V(0), v0, gtsam.noiseModel.Isotropic.Sigma(3, 0.05)),
            gtsam.PriorFactorConstantBias(self.bkey(0), bias0, gtsam.noiseModel.Diagonal.Sigmas(sig_b)),
        ]
        return priors, pose, v0, bias0

    # ------------------------------------------------------------------ giải
    def run(self):
        tic = time.perf_counter()
        out = self._batch() if self.opt.solver == "batch" else self._fixed_lag()
        out["seconds"] = time.perf_counter() - tic
        out["init_info"] = self.init_info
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
