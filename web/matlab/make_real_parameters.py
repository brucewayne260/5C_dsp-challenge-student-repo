"""Tạo real_parameters.json: bảng tham số của tab "Dữ liệu thật" (cùng dạng sim_parameters.json).

Các dòng dùng chung (bộ lọc, bộ giải, chữa) chép từ sim_parameters.json; bốn dòng riêng được viết ở đây."""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
sim = json.load(open(os.path.join(HERE, "sim_parameters.json"), encoding="utf-8"))
rows = {r["key"]: r for r in sim["parameters"]}


def new(key, group, name, unit, kind, low, high, step, scale, default, help_text, only_when=None):
    return {"key": key, "group": group, "name": name, "unit": unit, "type": kind, "min": low, "max": high,
            "step": step, "scale": scale, "log_min": None, "choices": None, "default": default,
            "only_when": only_when, "help": help_text, "doc": None, "source": None}


own = {
    "start_s": new("start_s", "window", "Bắt đầu đoạn 60 giây", "giây", "integer", 0, 400, 20, "linear", 0,
                   "Đoạn 60 giây lấy từ bản ghi, tính từ giây đầu tiên có số đo IMU liên tục."),
    "seed": dict(rows["seed"], group="window", default=1,
                 help="Cùng seed thì nhiễu GPS giống hệt; đổi seed là một lần thử khác."),
    "gps_sigma": new("gps_sigma", "gps", "Nhiễu GPS do ta cộng thêm (sigma, mỗi trục)", "m", "number", 0.5, 10, 0.05,
                     "log", 2.12, "Số đọc GPS của thuật toán là đường tham chiếu cộng nhiễu Gauss do ta thêm vào; "
                     "thuật toán tin đúng mức nhiễu này."),
    "imu_noise_scale": new("imu_noise_scale", "solver", "Hệ số k cho nhiễu IMU mà thuật toán tin", "lần", "number",
                           1, 50, 0.5, "log", 1,
                           "1 là các giá trị nhiễu trong file metadata của GTSAM (giả định, chưa kiểm cho cảm biến "
                           "này); lớn hơn là thuật toán tin IMU ít đi."),
}
keys = ["start_s", "seed", "gps_sigma", "filter_type", "filter_cutoff_hz", "filter_window", "max_iterations",
        "imu_noise_scale", "estimate_offset", "huber", "huber_limit"]
groups = [{"key": "window", "title": "Đoạn dữ liệu"}, {"key": "gps", "title": "GPS"},
          {"key": "filter", "title": "Bộ lọc"}, {"key": "solver", "title": "Bộ giải"},
          {"key": "hard", "title": "Chữa"}]
table = {"parameters": [own.get(k) or rows[k] for k in keys], "groups": groups}
with open(os.path.join(HERE, "real_parameters.json"), "w", encoding="utf-8", newline="\n") as fh:
    json.dump(table, fh, ensure_ascii=False, indent=1)
    fh.write("\n")
print(len(table["parameters"]), "tham so")
