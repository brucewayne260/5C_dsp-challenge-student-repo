"""Đọc bản ghi xe KITTI đi kèm gói gtsam đã cài, chỉ trong bộ nhớ (phần C, dữ liệu thật).

Không chép gì vào dự án, không ghi file, không tải gì. Không nhập thư viện gtsam: chỉ đọc ba file dữ liệu
trong thư mục của gói. Nguồn: KITTI (Geiger, Lenz, Stiller, Urtasun, IJRR 2013, CC BY-NC-SA 3.0), qua GTSAM.

Mốc thời gian t0 là mẫu IMU đầu tiên sau quãng trống 1,92 giây ở đầu file. Bảy khối 60 giây không chung
mẫu nào: B1 = [0, 60), ..., B7 = [360, 420) tính từ t0. Mỗi khối được cắt ra TRƯỚC khi lọc.
"""
import hashlib
import io
import importlib.metadata
import importlib.util
import os

import numpy as np

VERSION = "4.3.0"
HASHES = {
    "KittiEquivBiasedImu.txt": "90264418a69979eccd6d84eb69560225dff544bf6affe353ea37bb70d4ecf38a",
    "KittiEquivBiasedImu_metadata.txt": "70f51ea40a05f1097484634d60064f16bc1622abcaa872458e555442afa44580",
    "KittiGps_converted.txt": "aa6f2a1332a40e8cbcd071de650f6b62fc58253e8bef83c8efeb51548dc9102c",
}
BLOCK_SECONDS = 60
BLOCKS = [{"name": "B%d" % k, "start_s": 60 * (k - 1), "end_s": 60 * k} for k in range(1, 8)]
STARTS = list(range(0, 401, 20))          # các điểm bắt đầu trang được chọn (khối có thể chồng nhau)
HOLE_SECONDS = 1.0                        # quãng trống nhỏ nhất coi là "lỗ" ở đầu file IMU


class Unavailable(Exception):
    """Không có dữ liệu dùng được; câu thông báo hiện cho người dùng."""


_cache = {}


def data_folder():
    """Thư mục Data của gói gtsam, tìm mà không nhập gói (nhập sẽ nạp cả thư viện gốc)."""
    spec = importlib.util.find_spec("gtsam")
    if spec is None or not spec.origin:
        return None
    folder = os.path.join(os.path.dirname(spec.origin), "Data")
    return folder if os.path.isdir(folder) else None


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def status():
    """{"state": "ready"|"missing"|"changed_ok"|"malformed", "reason", "package_version", "hashes_ok"}."""
    version, folder = None, data_folder()
    try:
        version = importlib.metadata.version("gtsam")
    except importlib.metadata.PackageNotFoundError:
        pass
    out = {"state": "ready", "reason": "", "package_version": version, "hashes_ok": False}
    if folder is None or version is None:
        out.update(state="missing", reason="Máy này chưa cài gói gtsam, nên không có dữ liệu xe thật để kiểm chứng.")
        return out
    missing = [n for n in HASHES if not os.path.isfile(os.path.join(folder, n))]
    if missing:
        out.update(state="missing", reason="Gói gtsam đã cài nhưng thiếu file dữ liệu: " + ", ".join(missing) + ".")
        return out
    out["hashes_ok"] = version == VERSION and all(sha256(os.path.join(folder, n)) == h for n, h in HASHES.items())
    if out["hashes_ok"]:
        return out
    # đọc được nhưng khác bản đã kiểm chứng: dùng được (có cảnh báo) nếu các file có dạng đã biết
    try:
        _read(folder)
    except Unavailable as exc:
        out.update(state="malformed", reason=str(exc))
        return out
    out.update(state="changed_ok", reason="Gói gtsam trên máy này (bản %s) không phải bản đã dùng để kiểm chứng "
               "(%s) hoặc file dữ liệu đã khác. Đoạn chạy vẫn dùng được, nhưng bảng chấm điểm đã tính không áp dụng "
               "cho các file này." % (version, VERSION))
    return out


def usable(state):
    """Dùng được cho đoạn chạy tương tác: ready, hoặc changed_ok (kèm cảnh báo)."""
    return state["state"] in ("ready", "changed_ok")


def _read(folder):
    """Đọc ba file vào bộ nhớ và kiểm dạng; ném Unavailable nếu không đọc được hoặc sai dạng."""
    if "read" in _cache and _cache["read"][0] == folder:
        return _cache["read"][1]
    try:
        raw = {}
        for name in HASHES:                            # the bytes that are parsed are the bytes that are hashed
            with open(os.path.join(folder, name), "rb") as fh:
                raw[name] = fh.read()
        measured = {name: hashlib.sha256(data).hexdigest() for name, data in raw.items()}
        imu = np.loadtxt(io.BytesIO(raw["KittiEquivBiasedImu.txt"]), skiprows=1)
        gps = np.loadtxt(io.BytesIO(raw["KittiGps_converted.txt"]), delimiter=",", skiprows=1)
        meta = np.loadtxt(io.BytesIO(raw["KittiEquivBiasedImu_metadata.txt"]), skiprows=1)
    except (OSError, ValueError) as exc:
        raise Unavailable("Không đọc được file dữ liệu xe thật (%s)." % exc.__class__.__name__)
    if imu.ndim != 2 or imu.shape[1] < 8 or gps.ndim != 2 or gps.shape[1] < 3 or meta.ndim != 1 or len(meta) < 8 \
            or len(imu) < 1000 or len(gps) < 10:
        raise Unavailable("File dữ liệu xe thật không có dạng đã biết (số cột hoặc số dòng).")
    jump = np.diff(imu[:, 0])
    hole = int(np.argmax(jump))
    if jump[hole] < HOLE_SECONDS or hole > 10:
        raise Unavailable("Dữ liệu xe thật không có dạng đã biết (không thấy quãng trống ở đầu).")
    _cache["read"] = (folder, (imu, gps, meta, hole), measured)
    return _cache["read"][1]


def parsed_hashes():
    """SHA-256 of the exact bytes that were parsed into memory (after load or a successful read)."""
    load()
    return dict(_cache["read"][2])


def load():
    """Đọc cả bản ghi vào bộ nhớ (một lần). Trả về dict mảng numpy; ném Unavailable nếu không dùng được."""
    if "all" in _cache:
        return _cache["all"]
    state = status()
    if not usable(state):
        raise Unavailable(state["reason"])
    imu, gps, meta, hole = _read(data_folder())
    first = hole + 1                                   # mẫu IMU đầu sau lỗ
    t0 = float(imu[first, 0])
    everything = {
        "t0": t0,
        "imu": np.column_stack([imu[first:, 0] - t0, imu[first:, 2], imu[first:, 3], imu[first:, 7]]),   # t, ax, ay, gyro
        "dt_column": imu[first:, 1],
        "gps": np.column_stack([gps[:, 0] - t0, gps[:, 1], gps[:, 2]]),                                  # t, x, y
        "noise": {"accel_density": float(meta[6]), "gyro_density": float(meta[7])},
    }
    _cache["all"] = everything
    return everything


def block(start_s, length_s=BLOCK_SECONDS):
    """Cắt một khối: các dòng IMU có start <= t < end và các dòng GPS trong đó. Thời gian tính từ đầu khối.

    Trả về {"imu": N x 4 [t ax ay gyro], "gps": M x 3 [t x y], "start_s", "end_s", "step_median",
    "step_deviation" (độ lệch lớn nhất của bước IMU so với trung vị), "warnings"}.
    Một dòng GPS cách mẫu IMU gần nhất quá nửa bước trung vị thì bỏ ra và đếm vào cảnh báo."""
    everything = load()
    end_s = start_s + length_s
    if not (isinstance(start_s, (int, float)) and 0 <= start_s <= 400 and length_s > 0):
        raise ValueError("start_s phải nằm trong khoảng 0 đến 400 giây.")
    imu, gps = everything["imu"], everything["gps"]
    rows = (imu[:, 0] >= start_s) & (imu[:, 0] < end_s)
    mine = imu[rows].copy()
    if len(mine) < 100:
        raise Unavailable("Khối thời gian này không có đủ mẫu IMU.")
    mine[:, 0] -= start_s
    inside = gps[(gps[:, 0] >= start_s) & (gps[:, 0] < end_s)].copy()
    inside[:, 0] -= start_s
    step = np.diff(mine[:, 0])
    median = float(np.median(step))
    warnings = []
    near = np.abs(mine[np.clip(np.searchsorted(mine[:, 0], inside[:, 0]), 1, len(mine) - 1), 0] - inside[:, 0])
    near = np.minimum(near, np.abs(mine[np.clip(np.searchsorted(mine[:, 0], inside[:, 0]) - 1, 0, None), 0] - inside[:, 0]))
    far = near > median / 2
    if far.any():
        inside = inside[~far]
        warnings.append("%d lần đo GPS cách mẫu IMU quá nửa chu kỳ nên bị bỏ." % int(far.sum()))
    return {"imu": mine, "gps": inside, "start_s": float(start_s), "end_s": float(end_s),
            "step_median": median, "step_deviation": float(np.max(np.abs(step - median))),
            "warnings": warnings}


def noise_densities():
    """Hai số mật độ nhiễu của file metadata (gia tốc, tốc độ quay), dùng như mật độ nhiễu."""
    return dict(load()["noise"])


def axis_checks():
    """Các kiểm tra hướng trục và đơn vị của mục 1: so IMU với chuyển động tính từ chính GPS.

    Mỗi khoảng giữa hai lần đo GPS liên tiếp cho một tốc độ và một hướng đi. Chỉ giữ khoảng có tốc độ
    trên 3 m/s; hướng đi được gỡ nhảy 2*pi. Giữa tâm hai khoảng liền nhau: gia tốc GPS = đổi tốc độ / thời
    gian, tốc độ quay = đổi hướng / thời gian; IMU lấy trung bình trên đúng đoạn đó.
    Trả về cho ba cặp: hệ số tương quan và độ dốc (IMU = độ dốc * giá trị từ GPS)."""
    everything = load()
    imu, gps = everything["imu"], everything["gps"]
    t, x, y = gps[:, 0], gps[:, 1], gps[:, 2]
    dt = np.diff(t)
    vx, vy = np.diff(x) / dt, np.diff(y) / dt
    speed = np.hypot(vx, vy)
    course = np.unwrap(np.arctan2(vy, vx))
    mid = (t[:-1] + t[1:]) / 2
    span = np.diff(mid)
    accel = np.diff(speed) / span
    rate = np.diff(course) / span
    v = (speed[:-1] + speed[1:]) / 2
    keep = (speed[:-1] > 3) & (speed[1:] > 3)
    lo, hi = np.searchsorted(imu[:, 0], mid[:-1]), np.searchsorted(imu[:, 0], mid[1:])
    mean = lambda column: np.array([imu[a:b, column].mean() if b > a else np.nan for a, b in zip(lo, hi)])
    ok = keep & np.isfinite(mean(1))
    pairs = {"ax_against_speed_change": (mean(1), accel),
             "ay_against_speed_times_turn_rate": (mean(2), v * rate),
             "turn_rate_against_course_change": (mean(3), rate)}
    out = {"seconds_used": int(ok.sum())}
    for name, (measured, expected) in pairs.items():
        a, b = measured[ok], expected[ok]
        out[name] = {"correlation": float(np.corrcoef(a, b)[0, 1]),
                     "slope": float(np.dot(a, b) / np.dot(b, b))}
    # sai số còn lại sau khi bỏ chuyển động, trung bình theo từng phút (chỉ để thấy phần không đổi và phần đổi)
    return out
