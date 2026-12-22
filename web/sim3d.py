"""Phần Python của tab 3D: kiểm tra tham số, đổi kết quả MATLAB, rút gọn, chấm điểm.

Chỉ đọc hai module của tuần 2 (metrics, và estimator ở tiến trình riêng); không nhập ui/server.py.
Dữ liệu sinh bằng ui_generate.m (đặt vào đường dẫn MATLAB, không chép).
"""
import json
import math
import os
import secrets
import sys
import threading
from types import SimpleNamespace



def add_conda_dlls():
    """Chạy python.exe mà không kích hoạt môi trường conda (run_web.bat làm vậy) thì numpy
    không tìm thấy thư viện BLAS và cả tiến trình bị sập khi nhân ma trận. Thêm thư mục vào PATH."""
    folder = os.path.join(sys.prefix, "Library", "bin")
    if os.name == "nt" and os.path.isdir(folder) and folder not in os.environ.get("PATH", ""):
        os.environ["PATH"] = folder + os.pathsep + os.environ.get("PATH", "")


add_conda_dlls()                                    # trước khi nhập numpy
sys.dont_write_bytecode = True      # không ghi __pycache__ vào src/, chỉ đọc
import numpy as np                                  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)                     # bản chính thức nằm ở web/
MAX_POINTS = 600
GPS_FLOOR = 0.05                                    # như fg_simple.m: GTSAM không nhận sigma 0
SAMPLES = {"S1": "S1_figure8_ideal", "S2": "S2_figure8_consumer",
           "S3": "S3_figure8_tunnel", "S4": "S4_figure8_outliers"}


class ParamError(Exception):
    """Máy chủ trả về status với {"error": câu, "key": tên tham số | null}."""
    status = 400

    def __init__(self, message, key=None):
        super().__init__(message)
        self.key = key


class Gone(ParamError):
    status = 410


class DataStore:
    """Giữ 6 bộ dữ liệu mới nhất cho bước kết hợp."""

    def __init__(self, keep=6):
        self.keep, self.items = keep, {}
        self.lock = threading.Lock()

    def add(self, value):
        data_id = secrets.token_hex(8)
        with self.lock:
            self.items[data_id] = value
            while len(self.items) > self.keep:
                del self.items[next(iter(self.items))]          # dict giữ thứ tự thêm vào
        return data_id

    def get(self, data_id):
        with self.lock:
            if not isinstance(data_id, str) or data_id not in self.items:
                raise Gone("Bộ dữ liệu này không còn nữa, hãy tạo lại dữ liệu.")
            return self.items[data_id]


def code_folders(project=PROJECT):
    """Hai thư mục mã Python của bản 3D: chấm điểm (metrics.py, nhập baseline_io) và bộ giải (estimator.py, baseline_io.py)."""
    return [os.path.join(project, "src", "evaluator"), os.path.join(project, "src", "algorithm", "advanced")]


def load_metrics(project=PROJECT):
    for folder in code_folders(project):
        if folder not in sys.path:
            sys.path.append(folder)
    import metrics
    return metrics


# ------------------------------------------------------------------ tham số
def check(values, rows):
    """values phải có đúng các khoá trong rows, đúng kiểu và trong khoảng."""
    if not isinstance(values, dict):
        raise ParamError("Thiếu phần tham số.")
    table = {row["key"]: row for row in rows}
    for key in values:
        if key not in table:
            raise ParamError("Không có tham số tên '%s'." % key, key)
    clean = {}
    for key, row in table.items():
        if key not in values:
            raise ParamError("Thiếu tham số '%s' (%s)." % (row["name"], key), key)
        value = values[key]
        if row["type"] == "choice":
            allowed = [c["value"] for c in row["choices"]]
            if not isinstance(value, str) or value not in allowed:
                raise ParamError("%s: chọn một trong %s." % (row["name"], ", ".join(allowed)), key)
        else:
            if (isinstance(value, bool) or not isinstance(value, (int, float))
                    or not row["min"] <= value <= row["max"]):
                raise ParamError("%s: phải là số từ %s đến %s." % (row["name"], row["min"], row["max"]), key)
            if row["type"] == "integer":
                if value != int(value):
                    raise ParamError(row["name"] + ": phải là số nguyên.", key)
                value = int(value)
        clean[key] = value
    return clean


def check_params(params, table):
    p = check(params, table["parameters"])
    if p["outlierMin"] > p["outlierMax"]:
        raise ParamError("Quãng lệch ít nhất không được lớn hơn quãng lệch nhiều nhất.", "outlierMin")
    # như traj_generate.m: phải đủ chỗ để đứng yên, cất và hạ cánh, tăng và giảm tốc
    takeoff = p["tTakeoff"] if p["scenario"] == "drone" else 0
    need = 2 * p["tStill"] + 2 * takeoff + 2 * p["rampTime"]
    if p["duration"] - 2 * p["tStill"] - 2 * takeoff < 2 * p["rampTime"]:
        raise ParamError("Tổng thời gian quá ngắn: cần ít nhất %g giây cho đứng yên%s, tăng và giảm tốc."
                         % (need, ", cất và hạ cánh" if takeoff else ""), "duration")
    start, end = p["outageStart"], p["outageEnd"]
    if end < start:
        raise ParamError("Đoạn mất GPS kết thúc trước khi bắt đầu.", "outageEnd")
    if end > start:
        if start >= p["duration"]:
            raise ParamError("Đoạn mất GPS bắt đầu sau khi xe đã chạy xong.", "outageStart")
        if end > p["duration"]:
            raise ParamError("Đoạn mất GPS kết thúc sau khi xe đã chạy xong (%g giây)." % p["duration"], "outageEnd")
        if start <= 0 and end >= p["duration"]:
            raise ParamError("Không thể mất GPS suốt cả quãng đường.", "outageEnd")
    return p


def check_options(options, table, params):
    """params: tham số của bộ dữ liệu sẽ được giải."""
    o = check(options, table["options"])
    if o["init"] == "self" and params["tStill"] < 1:
        raise ParamError("Tự khởi tạo cần xe đứng yên ít nhất 1 giây ở đầu.", "tStill")
    return o


def solver_arguments(options, params):
    """Đổi lựa chọn trên trang thành đối số của estimator.Options."""
    out = {"bias": "rw" if options["bias"] == "on" else "none", "lever": options["lever"] == "on",
           "robust": "" if options["robust"] == "none" else options["robust"],
           "robust_k": float(options["robust_k"]), "init": options["init"],
           "solver": options["solver"], "lag": float(options["lag"])}
    if options["init"] == "self":
        out["static_s"] = min(4.5, float(params["tStill"]) - 0.5)
    return out


def matlab_params(params):
    return {k: v if isinstance(v, str) else float(v) for k, v in params.items()}


# ------------------------------------------------------------------ dữ liệu
def from_matlab(out):
    """struct của ui_generate (qua MATLAB Engine) thành mảng numpy."""
    a = {}
    for key, value in out.items():
        a[key] = value if isinstance(value, str) else np.array(value, dtype=float)
    for key in ("t", "gps_t", "gps_out", "lever", "lla0", "gps_sigma"):
        a[key] = np.ravel(a[key])
    for key in ("gps_enu", "gps_vel", "gps_true"):
        a[key] = a[key].reshape(-1, 3)
    a["outages"] = a["outages"].reshape(-1, 2)
    for key in ("acc_nd", "gyro_nd", "acc_rw", "gyro_rw", "acc_bi", "gyro_bi", "tau"):
        a[key] = float(a[key])
    return a


def make_ds(a, grade):
    """Đối tượng mà FactorGraphINS và metrics.score cần."""
    fs = int(round(1 / np.median(np.diff(a["t"]))))
    noise = {k: a[k] for k in ("acc_nd", "gyro_nd", "acc_rw", "gyro_rw", "acc_bi", "gyro_bi", "tau")}
    sensor = SimpleNamespace(t_imu=a["t"], acc=a["acc"], gyro=a["gyro"], t_gps=a["gps_t"],
                             gps_enu=a["gps_enu"], gps_vel=a["gps_vel"], gps_lla=None, lla0=a["lla0"],
                             gps_sigma=np.maximum(a["gps_sigma"], GPS_FLOOR), lever=a["lever"],
                             imu_grade=grade, imu_noise=noise)
    truth = SimpleNamespace(t=a["t"], p=a["pos"], v=a["vel"], eul=a["eul"], bias_acc=a["bias_acc"],
                            bias_gyro=a["bias_gyro"], outages=a["outages"],
                            gps_is_outlier=a["gps_out"].astype(bool))
    warnings = []
    if np.any(a["gps_sigma"] < GPS_FLOOR):
        warnings.append("Nhiễu GPS bằng 0: bộ giải dùng mức tối thiểu 0.05 m.")
    return SimpleNamespace(name="sim3d", fs=fs, sensor=sensor, truth=truth, warnings=warnings)


def pick(n, limit=MAX_POINTS):
    """Chỉ số cách đều, nhiều nhất limit điểm, luôn có điểm đầu và điểm cuối."""
    return np.unique(np.round(np.linspace(0, n - 1, min(n, limit))).astype(int))


def every(n, limit=MAX_POINTS):
    """Cứ stride mẫu lấy một, luôn có mẫu đầu và mẫu cuối, nhiều nhất limit điểm."""
    stride = max(1, math.ceil((n - 1) / (limit - 1)))
    return stride, np.unique(np.r_[np.arange(0, n, stride), n - 1])


def rounded(x, digits=6):
    return np.round(np.asarray(x, float), digits).tolist()


def _xyz(t, p, names=("x", "y", "z")):
    out = {} if t is None else {"t": rounded(t)}
    out.update({name: rounded(p[:, i]) for i, name in enumerate(names)})
    return out


def _angles(eul):
    deg = np.rad2deg(np.asarray(eul))
    return {"roll_deg": rounded(deg[:, 0]), "pitch_deg": rounded(deg[:, 1]),
            "yaw_deg": rounded(np.rad2deg(np.unwrap(np.asarray(eul)[:, 2])))}      # yaw liên tục


def _rmse(e):
    return {"rmse_h": float(np.sqrt(np.mean(np.sum(e[:, :2] ** 2, axis=1)))),
            "rmse_3d": float(np.sqrt(np.mean(np.sum(e ** 2, axis=1))))}


def data_payload(a, ds):
    t, pos = a["t"], a["pos"]
    at = pick(len(t))
    nodes = np.arange(0, len(t), ds.fs)
    gps_at = np.clip(np.rint(a["gps_t"] * ds.fs).astype(int), 0, len(t) - 1)
    truth = _xyz(t[at], pos[at])
    truth["yaw_deg"] = rounded(np.rad2deg(np.unwrap(a["eul"][:, 2]))[at])        # liên tục
    gps = _xyz(a["gps_t"], a["gps_enu"])
    gps["wrong"] = [bool(v) for v in a["gps_out"]]
    stride, sat = every(len(t))
    signals = {"t": rounded(t[sat]), "stride": stride}
    for name, scale in (("acc", 1.0), ("acc_true", 1.0), ("gyro", 180 / math.pi), ("gyro_true", 180 / math.pi)):
        signals[name] = [rounded(a[name][sat, i] * scale) for i in range(3)]
    gap = None
    if len(a["outages"]):
        gap = {"start": float(a["outages"][0, 0]), "end": float(a["outages"][0, 1])}
    # nodes: một giá trị mỗi giây, không rút gọn, đủ để tính lại điểm số
    whole = _xyz(None, pos[nodes])
    whole.update(_xyz(None, a["vel"][nodes], ("vx", "vy", "vz")))
    whole.update(_angles(a["eul"][nodes]))
    block = {"t": rounded(t[nodes]), "truth": whole, "imu_only": _xyz(None, a["imu_only"][nodes])}
    return {"truth": truth, "gps": gps, "imu_only": _xyz(t[at], a["imu_only"][at]), "signals": signals,
            "nodes": block, "warnings": list(ds.warnings),
            "gap": gap, "height": {"min": float(pos[:, 2].min()), "max": float(pos[:, 2].max())},
            "refs": {"gps_only": _rmse(a["gps_enu"] - pos[gps_at]),
                     "imu_only": _rmse(a["imu_only"][nodes] - pos[nodes])}}


# ------------------------------------------------------------------ kết quả
def _finite(v):
    return float(v) if math.isfinite(v) else None


def solve_payload(ds, r, metrics, with_offset, why_no_offset="not_estimated", why_no_start="from_truth"):
    """r: kết quả của FactorGraphINS.run (t, p, v, eul, có thể ba, bg, init_info)."""
    t, p = np.asarray(r["t"]), np.asarray(r["p"])
    score = metrics.score(ds, t, p, np.asarray(r["v"]), np.asarray(r["eul"]))
    idx = np.rint(t * ds.fs).astype(int)
    error = p - ds.truth.p[idx]
    estimate = _xyz(t, p)
    estimate.update(_xyz(None, np.asarray(r["v"]), ("vx", "vy", "vz")))
    estimate.update(_angles(r["eul"]))
    names = {"rmse_h": "rmse_h", "rmse_3d": "rmse_3d", "max_h": "max_h", "rmse_gap": "rmse_h_outage",
             "vel": "rmse_vel", "roll_deg": "rmse_roll_deg", "pitch_deg": "rmse_pitch_deg",
             "yaw_deg": "rmse_yaw_deg"}
    offset = None
    if with_offset:
        offset = {"t": rounded(t)}
        for name, values, scale in (("acc", r["ba"], 1.0), ("gyro", r["bg"], 180 / math.pi),
                                    ("acc_true", ds.truth.bias_acc[idx], 1.0),
                                    ("gyro_true", ds.truth.bias_gyro[idx], 180 / math.pi)):
            offset[name] = [rounded(np.asarray(values)[:, i] * scale, 6) for i in range(3)]
    start, warnings = None, list(getattr(ds, "warnings", []))
    info = r.get("init_info")
    if info:
        start = {"yaw_deg": info["yaw_deg"], "yaw_true_deg": info["yaw_true_deg"],
                 "position_error_m": info["p0_err_m"], "heading_from_t": info["yaw_from_gps_t"]}
        if not info["yaw_from_gps_t"]:
            warnings.append("Không lần đo GPS nào nhanh hơn 3 m/s: hướng ban đầu 0 chỉ là đoán.")
    out = {"estimate": estimate, "warnings": warnings,
            "errors": {"t": rounded(t), "h": rounded(np.hypot(error[:, 0], error[:, 1])),
                       "v": rounded(np.abs(error[:, 2]))},
            "metrics": {new: _finite(score[old]) for new, old in names.items()},
            "offset": offset, "start": start}
    if offset is None:
        out["offset_reason"] = why_no_offset
    if start is None:
        out["start_reason"] = why_no_start
    return out


# ------------------------------------------------------------------ bốn kịch bản đã lưu
def load_sample(name, metrics, project=PROJECT):
    """Đọc dữ liệu và ước lượng tuần 2 ngay lúc chạy, không chép. Cần scipy, không cần MATLAB, GTSAM.
    Trả về (data, fusion, ds); ds dùng khi người dùng giải lại bộ này bằng lựa chọn khác."""
    from scipy.io import loadmat
    if name not in SAMPLES:
        raise ParamError("Không có kịch bản này.")       # máy chủ trả 404
    folder = os.path.join(project, "data", "advanced", SAMPLES[name])
    m = loadmat(os.path.join(folder, "dataset.mat"), squeeze_me=True, struct_as_record=False)
    traj, imu, gps, cfg = m["traj"], m["imu"], m["gps"], m["cfg"]
    g = cfg.gps
    one = lambda x: float(np.ravel(x)[0])
    a = {"t": traj.t, "pos": traj.pos, "vel": traj.vel, "eul": traj.eul, "acc": imu.acc, "gyro": imu.gyro,
         "acc_true": imu.acc_true, "gyro_true": imu.gyro_true, "bias_acc": imu.bias_acc,
         "bias_gyro": imu.bias_gyro, "gps_t": np.atleast_1d(gps.t), "gps_enu": np.reshape(gps.enu, (-1, 3)),
         "gps_vel": np.reshape(gps.vel, (-1, 3)), "gps_out": np.atleast_1d(gps.isOutlier),
         "outages": np.reshape(g.outages, (-1, 2)), "lever": np.ravel(g.leverArm), "lla0": np.ravel(cfg.lla0),
         "gps_sigma": np.array([np.hypot(g.sigmaH, g.corrSigmaH)] * 2 + [np.hypot(g.sigmaV, g.corrSigmaV)]),
         "acc_nd": one(imu.prm.acc.noiseDensity), "gyro_nd": one(imu.prm.gyro.noiseDensity),
         "acc_rw": one(imu.prm.acc.randomWalk), "gyro_rw": one(imu.prm.gyro.randomWalk),
         "acc_bi": one(imu.prm.acc.biasInstability), "gyro_bi": one(imu.prm.gyro.biasInstability),
         "tau": one(imu.prm.acc.biasTau)}
    a["imu_only"] = metrics.ins_integrate(a["t"], a["acc"], a["gyro"], a["pos"][0], a["vel"][0],
                                          metrics.rot_from_euler(*a["eul"][0]))
    # loadmat trả số nguyên 8 bit cho mảng toàn số nguyên (gps.t): đổi hết sang số thực
    a = {k: v if isinstance(v, float) else np.asarray(v, dtype=float) for k, v in a.items()}
    ds = make_ds(a, str(cfg.imuGrade))
    t, p, v, eul = metrics.read_estimate_csv(
        os.path.join(project, "artifacts", "3d-results", "estimates", SAMPLES[name] + "_self_init.csv"))
    # file ước lượng tuần 2 không lưu độ lệch: offset và start là null
    fusion = solve_payload(ds, {"t": t, "p": p, "v": v, "eul": eul}, metrics, with_offset=False,
                           why_no_offset="not_saved", why_no_start="not_saved")
    return data_payload(a, ds), fusion, ds


def sample_list(table):
    """[{name, title, params, options}]: kịch bản tuần 2 ở bước "tự khởi tạo"."""
    defaults = {r["key"]: r["default"] for r in table["parameters"]}
    options = {r["key"]: r["default"] for r in table["options"]}
    return [{"name": s["key"], "title": s["title"], "params": dict(defaults, **s["values"]),
             "options": dict(options)} for s in table["sets"]]


def read_table(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)
