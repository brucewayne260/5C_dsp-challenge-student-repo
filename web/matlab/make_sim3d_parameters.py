"""Tạo sim3d_parameters.json (bên cạnh file này). Khoảng giá trị lấy từ giao diện 3D cũ (src/algorithm/advanced/ui);
riêng tTakeoff và gpsSigmaVel trang cũ không có, nhóm tự chọn."""
import json
import os

DOC = "/documentation/mo-rong-3d"


def number(key, group, name, unit, lo, hi, step, default, help, only=None, kind="number"):
    return {"key": key, "group": group, "name": name, "unit": unit, "type": kind, "min": lo, "max": hi,
            "step": step, "scale": "linear", "log_min": None, "choices": None, "default": default,
            "only_when": only, "help": help, "doc": DOC, "source": None}


def choice(key, group, name, choices, default, help, only=None):
    row = number(key, group, name, "", None, None, None, default, help, only, "choice")
    row["choices"] = [{"value": v, "label": t} for v, t in choices]
    return row


CAR = {"key": "scenario", "values": ["figure8", "circle"]}
DRONE = {"key": "scenario", "values": ["drone"]}
SWITCH = [("off", "Tắt"), ("on", "Bật")]

parameters = [
    choice("scenario", "path", "Dạng đường đi", [("figure8", "Hình số 8 (xe)"), ("circle", "Vòng tròn (xe)"),
           ("drone", "Số 8 trên không (drone)")], "drone", "Hình dạng đường đi."),
    number("size", "path", "Kích thước", "m", 20, 300, 10, 100, "Biên độ A: đường số 8 rộng 2A."),
    number("lapTime", "path", "Thời gian một vòng", "s", 20, 180, 5, 60, "Số nhỏ thì chạy nhanh, cua gắt."),
    number("duration", "path", "Tổng thời gian", "s", 30, 300, 10, 120, "Chạy trong bao lâu."),
    number("tStill", "path", "Đứng yên đầu và cuối", "s", 0, 20, 1, 5, "Cần ít nhất 1 s để tự khởi tạo."),
    number("rampTime", "path", "Thời gian tăng và giảm tốc", "s", 1, 20, 1, 5, "Đổi tốc độ nhanh hay chậm."),
    number("hillHeight", "path", "Độ cao dốc", "m", 0, 30, 1, 0, "0 là đường phẳng.", CAR),
    number("carLean", "path", "Độ nghiêng thân xe", "°/(m/s²)", 0, 3, 0.1, 1, "Xe nghiêng bao nhiêu khi vào cua.", CAR),
    number("altitude", "path", "Độ cao bay", "m", 5, 100, 5, 30, "Độ cao của drone.", DRONE),
    number("tTakeoff", "path", "Thời gian cất và hạ cánh", "s", 2, 30, 1, 8, "Drone lên và xuống trong bao lâu.", DRONE),
    number("seed", "path", "Hạt giống ngẫu nhiên (seed)", "", 1, 200, 1, 42, "Cùng seed thì cùng nhiễu.", kind="integer"),
    choice("imuGrade", "imu", "Cấp IMU", [("ideal", "Lý tưởng"), ("consumer", "Loại rẻ"), ("tactical", "Công nghiệp")],
           "consumer", "Bộ sai số của baseline; các thanh dưới nhân thêm vào."),
    number("biasScale", "imu", "Độ lệch cố định", "lần", 0, 3, 0.1, 1, "0 là không lệch."),
    number("noiseScale", "imu", "Nhiễu trắng", "lần", 0, 5, 0.1, 1, "Nhân mức nhiễu trắng."),
    number("driftScale", "imu", "Độ lệch trôi chậm", "lần", 0, 10, 0.5, 1, "Độ lệch đổi dần theo thời gian."),
    number("sfScale", "imu", "Sai tỉ lệ và lệch trục", "lần", 0, 3, 0.1, 1, "Sai hệ số và trục đặt lệch."),
    number("gpsSigmaH", "gps", "Nhiễu trắng theo phương ngang", "m", 0, 10, 0.1, 1.5, "Mỗi trục Đông, Bắc."),
    number("gpsSigmaV", "gps", "Nhiễu trắng theo chiều cao", "m", 0, 15, 0.1, 3, "Trục lên."),
    number("gpsCorrH", "gps", "Nhiễu trôi chậm theo phương ngang", "m", 0, 5, 0.1, 1, "Lấy trung bình không hết."),
    number("gpsCorrV", "gps", "Nhiễu trôi chậm theo chiều cao", "m", 0, 10, 0.1, 2, "Lấy trung bình không hết."),
    number("gpsTau", "gps", "Thời gian trôi chậm", "s", 1, 120, 1, 30, "Số lớn thì trôi càng chậm."),
    number("gpsSigmaVel", "gps", "Nhiễu vận tốc GPS", "m/s", 0, 2, 0.05, 0.1, "Chỉ dùng để đoán hướng lúc đầu."),
    number("outlierProb", "gps", "Tỉ lệ GPS báo sai (0.1 là 10 %)", "", 0, 0.3, 0.01, 0.03, "Xác suất mỗi lần đo bị lệch hẳn."),
    number("outlierMin", "gps", "Lệch ít nhất khi báo sai", "m", 5, 60, 1, 15, "Quãng lệch nhỏ nhất."),
    number("outlierMax", "gps", "Lệch nhiều nhất khi báo sai", "m", 5, 100, 1, 40, "Quãng lệch lớn nhất."),
    number("outageStart", "gps", "Mất GPS từ giây", "s", 0, 300, 1, 40, "Bắt đầu mất tín hiệu."),
    number("outageEnd", "gps", "Mất GPS đến giây", "s", 0, 300, 1, 55, "Bằng hoặc nhỏ hơn giây bắt đầu là không mất."),
    number("leverX", "gps", "Ăng-ten lệch về trước", "m", -1, 1, 0.05, 0.3, "So với IMU."),
    number("leverY", "gps", "Ăng-ten lệch sang trái", "m", -1, 1, 0.05, 0, "So với IMU."),
    number("leverZ", "gps", "Ăng-ten lệch lên trên", "m", -1, 1, 0.05, 0.5, "So với IMU."),
]
options = [
    choice("bias", "solver", "Ước lượng độ lệch IMU", SWITCH, "on", "Tìm độ lệch cùng với đường đi."),
    choice("lever", "solver", "Bù vị trí ăng-ten", SWITCH, "on", "Tính cả khoảng lệch ăng-ten."),
    choice("robust", "solver", "Chống GPS báo sai", [("none", "Không"), ("huber", "Huber"), ("cauchy", "Cauchy")],
           "huber", "Giảm sức kéo của số đọc ở quá xa."),
    number("robust_k", "solver", "Ngưỡng", "sigma", 0.5, 5, 0.1, 2.5, "Xa hơn mức này thì bị giảm.",
           {"key": "robust", "values": ["huber", "cauchy"]}),
    choice("init", "solver", "Trạng thái ban đầu", [("self", "Tự khởi tạo"), ("truth", "Lấy từ đáp án (chỉ để so)")],
           "self", "Tự khởi tạo không nhìn đáp án."),
    choice("solver", "solver", "Cách giải", [("batch", "Cả quãng đường"), ("fixedlag", "Cửa sổ trượt")],
           "batch", "Cửa sổ trượt chỉ dùng số đo đã tới."),
    number("lag", "solver", "Độ dài cửa sổ", "s", 2, 30, 1, 10, "Số giây được giải lại.",
           {"key": "solver", "values": ["fixedlag"]}),
]
groups = [{"key": "path", "title": "Đường đi"}, {"key": "imu", "title": "IMU"},
          {"key": "gps", "title": "GPS"}, {"key": "solver", "title": "Thuật toán"}]


def scenario(key, title, **values):
    """Bốn kịch bản tuần 2 (xe chạy hình số 8), như SCEN trong app.js."""
    base = {"scenario": "figure8", "imuGrade": "consumer", "outlierProb": 0.03, "outageStart": 40, "outageEnd": 55}
    base.update(values)
    return {"key": key, "title": title, "values": base, "source": None}


sets = [scenario("S1", "S1: IMU lý tưởng", imuGrade="ideal", outlierProb=0, outageStart=0, outageEnd=0),
        scenario("S2", "S2: IMU rẻ"),
        scenario("S3", "S3: đường hầm 30 giây", outageEnd=70),
        scenario("S4", "S4: GPS hay báo sai", outlierProb=0.1, outageStart=0, outageEnd=0)]

path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sim3d_parameters.json")
with open(path, "w", encoding="utf-8", newline="\n") as fh:
    json.dump({"parameters": parameters, "options": options, "groups": groups, "sets": sets},
              fh, ensure_ascii=False, indent=1)
    fh.write("\n")
