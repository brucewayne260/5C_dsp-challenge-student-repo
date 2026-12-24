"""Nhận dạng và đọc hai kiểu thư mục dữ liệu 3D cho cùng một bộ ước lượng.

  "5a5c": config.json + imu.csv + gps.csv (+ ground_truth.csv, gps_truth.csv)   (nhóm 5A, 5C; baseline_io.load)
  "5b"  : metadata.json + imu.csv (t,ax,ay,az,gx,gy,gz) + gps.csv (t,x,y,z) (+ ground_truth.csv)   (nhóm 5B)

Cả hai trả về cùng một đối tượng: name, folder, fs, sensor, truth, cfg, format.
File hỏng (thiếu cột, rỗng, không phải số) báo bằng DataFormatError có tên lỗi, không để lọt ra lỗi chỉ số mảng.
"""
import json
import os
import warnings
from types import SimpleNamespace

import numpy as np

import baseline_io
from metrics import euler_from_rot

IMU_5B_HEADER = ["t", "ax", "ay", "az", "gx", "gy", "gz"]
# Tên cột bắt buộc, đúng thứ tự, của từng file (đọc theo vị trí nên phải kiểm tên). File có thể có thêm cột ở cuối.
SCHEMA_5A5C = {
    "imu.csv": ["t", "acc_x", "acc_y", "acc_z", "gyro_x", "gyro_y", "gyro_z"],
    "gps.csv": ["t", "lat", "lon", "alt", "E", "N", "U", "vE", "vN", "vU"],
    "ground_truth.csv": ["t", "pE", "pN", "pU", "vE", "vN", "vU", "roll_deg", "pitch_deg", "yaw_deg", "qw", "qx", "qy", "qz",
                         "bias_acc_x", "bias_acc_y", "bias_acc_z", "bias_gyro_x", "bias_gyro_y", "bias_gyro_z"],
    "gps_truth.csv": ["t", "E_true", "N_true", "U_true", "is_outlier"],
}
SCHEMA_5B = {
    "imu.csv": IMU_5B_HEADER,
    "gps.csv": ["t", "x", "y", "z"],
    "ground_truth.csv": ["t", "x", "y", "z", "vx", "vy", "vz", "roll", "pitch", "yaw", "bax", "bay", "baz", "bgx", "bgy", "bgz"],
}
INPUT_FILES = ("config.json", "metadata.json", "imu.csv", "gps.csv", "ground_truth.csv", "gps_truth.csv")


class DataFormatError(Exception):
    """name: tên kiểm tra thất bại (dùng làm tên check trong bộ kiểm tra), args[0]: câu giải thích."""

    def __init__(self, name, message):
        super().__init__(message)
        self.name = name


def _header(path):
    with open(path, encoding="utf-8-sig") as fh:
        return [c.strip() for c in fh.readline().strip().split(",")]


def read_table(path, names):
    """Đọc CSV số có một dòng tiêu đề; kiểm tra file có, không rỗng, tên cột đúng thứ tự và không trùng, toàn số
    (NaN vẫn đọc được). names: danh sách tên cột bắt buộc; file được có thêm cột ở cuối."""
    min_columns = len(names)
    base = os.path.basename(path)
    if not os.path.isfile(path):
        raise DataFormatError("file_missing", "thiếu file %s" % base)
    if os.path.getsize(path) == 0:
        raise DataFormatError("file_empty", "file %s rỗng" % base)
    head = _header(path)
    if len(head) < min_columns:
        raise DataFormatError("columns_missing", "file %s có %d cột, cần ít nhất %d" % (base, len(head), min_columns))
    if len(set(head)) != len(head):
        raise DataFormatError("columns_duplicate", "file %s có tên cột trùng nhau: %s" % (base, ",".join(head)))
    if head[:min_columns] != list(names):
        raise DataFormatError("columns_names", "file %s: tên cột phải là %s (đúng thứ tự), đang là %s" % (
            base, ",".join(names), ",".join(head[:min_columns])))
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")                 # file chỉ có tiêu đề: loadtxt cảnh báo, ta tự báo lỗi bên dưới
            m = np.loadtxt(path, delimiter=",", skiprows=1, ndmin=2)
    except (ValueError, IndexError) as e:
        raise DataFormatError("csv_unreadable", "file %s không đọc được: %s" % (base, e))
    if m.size == 0:
        raise DataFormatError("file_empty", "file %s chỉ có dòng tiêu đề, không có số liệu" % base)
    if m.shape[1] < min_columns:
        raise DataFormatError("columns_missing", "file %s có %d cột, cần ít nhất %d" % (base, m.shape[1], min_columns))
    return m


def _read_json(path):
    if not os.path.isfile(path):
        raise DataFormatError("file_missing", "thiếu file %s" % os.path.basename(path))
    try:
        with open(path, encoding="utf-8") as fh:
            value = json.load(fh)
    except (ValueError, OSError) as e:
        raise DataFormatError("config_invalid", "file %s không đọc được: %s" % (os.path.basename(path), e))
    if not isinstance(value, dict):
        raise DataFormatError("config_invalid", "file %s phải là một đối tượng JSON" % os.path.basename(path))
    return value


def detect(folder):
    """"5a5c" nếu có config.json; "5b" nếu có metadata.json và imu.csv có tiêu đề t,ax,ay,az,gx,gy,gz."""
    if not os.path.isdir(folder):
        raise DataFormatError("file_missing", "không có thư mục %s" % folder)
    if os.path.isfile(os.path.join(folder, "config.json")):
        return "5a5c"
    if os.path.isfile(os.path.join(folder, "metadata.json")):
        imu = os.path.join(folder, "imu.csv")
        if not os.path.isfile(imu):
            raise DataFormatError("file_missing", "thiếu file imu.csv")
        if os.path.getsize(imu) == 0:
            raise DataFormatError("file_empty", "file imu.csv rỗng")
        head = _header(imu)
        if head == IMU_5B_HEADER:
            return "5b"
        if len(head) < len(IMU_5B_HEADER) and head == IMU_5B_HEADER[:len(head)]:
            raise DataFormatError("columns_missing", "imu.csv thiếu cột: có %s, cần %s" % (",".join(head), ",".join(IMU_5B_HEADER)))
        raise DataFormatError("format_unknown", "có metadata.json nhưng imu.csv không có tiêu đề %s" % ",".join(IMU_5B_HEADER))
    raise DataFormatError("format_unknown", "thư mục không có config.json (5A, 5C) cũng không có metadata.json (5B)")


def _fs(t):
    dt = np.diff(t)
    med = float(np.median(np.abs(dt))) if len(dt) else 0.0
    if not np.isfinite(med) or med <= 0:
        raise DataFormatError("time_unusable", "không suy ra được tần số IMU từ cột thời gian")
    return int(round(1 / med))


def load_5a5c(folder):
    for name, names in SCHEMA_5A5C.items():
        path = os.path.join(folder, name)
        if name in ("ground_truth.csv", "gps_truth.csv") and not os.path.exists(path):
            continue                                   # phần chấm điểm là tùy chọn
        read_table(path, names)
    _read_json(os.path.join(folder, "config.json"))
    try:
        ds = baseline_io.load(folder)
    except (KeyError, TypeError, ValueError, IndexError) as e:
        raise DataFormatError("config_invalid", "config.json thiếu hoặc sai mục: %r" % (e,))
    return ds


def euler_5b_to_ours(roll, pitch, yaw):
    """Góc của 5B (R_wb = Rotation.from_euler("ZYX", [yaw, pitch, roll]), thân sang thế giới) sang góc của ta
    (metrics.euler_from_rot trên cùng ma trận). Các mảng cùng độ dài."""
    from scipy.spatial.transform import Rotation
    r = Rotation.from_euler("ZYX", np.column_stack([yaw, pitch, roll])).as_matrix()
    return np.array([euler_from_rot(m) for m in r]).reshape(-1, 3)


def load_5b(folder):
    meta = _read_json(os.path.join(folder, "metadata.json"))
    imu = read_table(os.path.join(folder, "imu.csv"), SCHEMA_5B["imu.csv"])
    gps = read_table(os.path.join(folder, "gps.csv"), SCHEMA_5B["gps.csv"])
    try:
        fs = _fs(imu[:, 0])
        sx = np.asarray(meta["gps_noise_std"], float).ravel()
        if sx.size == 1:
            sx = np.repeat(sx, 3)
        a_sig, g_sig = float(meta["accel_noise_std"]), float(meta["gyro_noise_std"])
        noise = dict(acc_nd=a_sig / np.sqrt(fs), gyro_nd=g_sig / np.sqrt(fs),     # sigma mỗi mẫu -> mật độ nhiễu
                     acc_rw=float(meta["accel_bias_rw_std"]), gyro_rw=float(meta["gyro_bias_rw_std"]),
                     acc_bi=0.0, gyro_bi=0.0, tau=1.0)
        sensor = SimpleNamespace(
            t_imu=imu[:, 0], acc=imu[:, 1:4], gyro=imu[:, 4:7],
            t_gps=gps[:, 0], gps_enu=gps[:, 1:4], gps_lla=None, gps_vel=None, lla0=None,
            gps_sigma=sx, lever=np.asarray(meta["lever_arm_b"], float).ravel(),
            imu_grade="custom", imu_noise=noise, gps_time_offset=float(meta.get("gps_time_offset_s", 0.0)))
        if sx.shape != (3,) or sensor.lever.shape != (3,):
            raise ValueError("gps_noise_std hoặc lever_arm_b không đủ 3 số")
    except (KeyError, TypeError, ValueError) as e:
        raise DataFormatError("config_invalid", "metadata.json thiếu hoặc sai mục: %r" % (e,))
    truth = None
    gt_path = os.path.join(folder, "ground_truth.csv")
    if os.path.exists(gt_path):
        gt = read_table(gt_path, SCHEMA_5B["ground_truth.csv"])
        truth = SimpleNamespace(
            t=gt[:, 0], p=gt[:, 1:4], v=gt[:, 4:7], eul=euler_5b_to_ours(gt[:, 7], gt[:, 8], gt[:, 9]),
            bias_acc=gt[:, 10:13], bias_gyro=gt[:, 13:16],
            outages=np.array(meta.get("gps_outages", []), float).reshape(-1, 2), gps_is_outlier=None)
    return SimpleNamespace(name=os.path.basename(os.path.normpath(folder)), folder=folder, fs=fs,
                           sensor=sensor, truth=truth, cfg=meta)


def load_any(folder):
    """Đọc thư mục dữ liệu 3D thuộc một trong hai kiểu; kết quả có thêm trường format."""
    kind = detect(folder)
    ds = load_5a5c(folder) if kind == "5a5c" else load_5b(folder)
    ds.format = kind
    return ds


def input_files(folder):
    """Các file đầu vào có mặt trong thư mục (để ghi sha256)."""
    return [os.path.join(folder, n) for n in INPUT_FILES if os.path.isfile(os.path.join(folder, n))]
