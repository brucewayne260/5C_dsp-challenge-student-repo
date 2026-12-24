"""Máy chủ chạy ngay trên máy của bạn cho trang web INS/GPS bản 2D.

Chạy:  bấm đúp run_web.bat ở thư mục gốc của kho
  hoặc python web/server.py --open          (trong môi trường conda ins_gps)
       python web/server.py --no-matlab     (không khởi động MATLAB, chỉ xem kết quả đã lưu)
Mở:    http://127.0.0.1:8766               (đổi cổng bằng biến INSGPS_WEB_PORT)

Máy chủ chỉ dùng thư viện chuẩn của Python. Phần tính toán do MATLAB làm,
gọi qua MATLAB Engine (thư viện cho phép Python gọi hàm MATLAB).
"""
import atexit
import gzip
import hashlib
import io
import json
import math
import os
import re
import secrets
import shutil
import sys
import tempfile
import threading
import time
import traceback
import webbrowser
import socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, unquote, urlsplit

WEB = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(WEB)
STATIC = os.path.join(WEB, "static")
CONTENT = os.path.join(WEB, "content")
SAMPLE = os.path.join(WEB, "sample")
sys.path.insert(0, WEB) if WEB not in sys.path else None
import kitti  # noqa: E402
import process_guard  # noqa: E402
import public_mode  # noqa: E402

GLUE = os.path.join(WEB, "matlab")
SRC = os.path.join(PROJECT, "src")
# mã MATLAB 3D (bộ sinh dữ liệu 3D và cầu nối của trang), chỉ đọc
OLD = [os.path.join(SRC, "data_generator", "advanced"), os.path.join(SRC, "algorithm", "advanced", "ui", "matlab")]
# mã MATLAB 2D: bộ sinh dữ liệu, thuật toán, chấm điểm
CORE_DIRS = [os.path.join(SRC, "data_generator", "baseline"), os.path.join(SRC, "algorithm", "baseline"),
             os.path.join(SRC, "evaluator")]

PORT = int(os.environ.get("INSGPS_WEB_PORT", "8766"))
MAX_BODY = 20 * 1024 * 1024
KEEP_RUNS = 6
MATLAB_WAIT = 120

STEP_NAMES = ["doc-du-lieu", "loc-nhieu", "khoi-tao", "gop-imu", "dat-cham",
              "tinh-do-lech", "giai-he", "cap-nhat", "cham-diem"]
FILE_NAMES = ["imu.csv", "gps.csv", "ground_truth.csv", "metadata.json", "estimate.csv"]
FILTER_TYPES = ["none", "moving_average", "fir", "butterworth"]
TYPES = {".md": "text/markdown; charset=utf-8", ".svg": "image/svg+xml",
         ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp"}
PAGES = re.compile(r"/(gioi-thieu|quickstart|documentation|mo-phong|glossary)?")
DOC_PAGE = re.compile(r"/documentation/([a-z0-9-]+)")   # có khi trang này có file .md (tra qua nav.json)


def nav_files():
    """{đường dẫn trang: tên file} theo trường "file" trong content/nav.json (địa chỉ trang giữ nguyên tiếng Việt)."""
    try:
        with open(os.path.join(CONTENT, "nav.json"), encoding="utf-8") as fh:
            nav = json.load(fh)
    except (OSError, ValueError):
        return {}
    found = {}

    def walk(items):
        for item in items:
            if isinstance(item, dict):
                if isinstance(item.get("path"), str) and isinstance(item.get("file"), str):
                    found[item["path"]] = item["file"]
                walk(item.get("children", []))
    for group in nav.get("groups", []) if isinstance(nav, dict) else []:
        walk(group.get("items", []))
    return found


def doc_file(slug):
    """File .md của một trang tài liệu, hoặc None nếu trang không có (hay file không có thật)."""
    name = nav_files().get("/documentation/" + slug)
    if not name or "/" in name or "\\" in name or not name.endswith(".md"):
        return None
    full = os.path.join(CONTENT, "documentation", name)
    return full if os.path.isfile(full) else None



# ---------------------------------------------------------------------------- file tĩnh: nhớ tạm, ETag, gzip
GZIP_MIN = 1024
CACHE_VENDOR = "private, max-age=86400"
CACHE_STATIC = "private, max-age=600"
CACHE_IMG = "private, max-age=3600"


STATIC_KINDS = (".js", ".css")
VENDOR_KINDS = (".js", ".css", ".woff2", ".woff", ".ttf", ".png", ".svg", ".webp")
IMAGE_KINDS = (".webp", ".png", ".svg", ".jpg", ".jpeg", ".gif")


def static_policy(rel, area):
    """(Cache-Control, có gzip không) cho file tĩnh được phép nhớ tạm; None = giữ no-store như cũ.
    rel là đường dẫn THẬT của file so với thư mục gốc (đã chuẩn hoá, đã kiểm tra nằm trong thư mục)."""
    if rel.startswith("..") or "/../" in rel:
        return None
    ext = os.path.splitext(rel)[1].lower()
    if area == "static":
        if rel.startswith("vendor/") and ext in VENDOR_KINDS:
            return CACHE_VENDOR, ext in (".js", ".css")
        if (rel.startswith(("js/", "css/")) or rel in ("login.js", "login.css")) and ext in STATIC_KINDS:
            return CACHE_STATIC, True
    elif area == "content" and rel.startswith("img/") and ext in IMAGE_KINDS:
        return CACHE_IMG, ext == ".svg"
    return None


def accepts_gzip(header):
    """Accept-Encoding có gzip (q khác 0) hay không."""
    for part in (header or "").split(","):
        name, _, params = part.strip().partition(";")
        if name.strip().lower() in ("gzip", "x-gzip"):
            quality = 1.0
            params = params.replace(" ", "").lower()
            if params.startswith("q="):
                try:
                    quality = float(params[2:])
                except ValueError:
                    quality = 0.0
            return quality > 0
    return False


def etag_matches(header, etag):
    """If-None-Match: danh sách, W/ chấp nhận, * khớp mọi thứ."""
    if not header:
        return False
    header = header.strip()
    if header == "*":
        return True
    for part in header.split(","):
        part = part.strip()
        if part.startswith("W/"):
            part = part[2:]
        if part == etag:
            return True
    return False


class _StaticCache:
    """Bộ nhớ nhỏ (đường dẫn thật, mtime_ns, kích thước) -> (băm, bản gzip hoặc None); có giới hạn tổng dung lượng."""
    LIMIT = 64 * 1024 * 1024

    def __init__(self):
        self.lock = threading.Lock()
        self.items = {}
        self.size = 0

    def get(self, key):
        with self.lock:
            return self.items.get(key)

    def put(self, key, value):
        with self.lock:
            if key not in self.items:
                add = len(value[1] or b"")
                if self.size + add > self.LIMIT:
                    self.items.clear()
                    self.size = 0
                self.items[key] = value
                self.size += add
            return self.items[key]


STATIC_CACHE = _StaticCache()


PUBLIC = None                  # chế độ công khai: đối tượng Public (main() đặt khi có --public)
CTX = threading.local()        # CTX.sid = phiên đang được phục vụ (chỉ chế độ công khai)


def current_sid():
    return getattr(CTX, "sid", None)


class ApiError(Exception):
    def __init__(self, status, message, key=None, general=None):
        super().__init__(message)
        self.status = status
        self.key = key          # tên tham số bị từ chối (trang Mô phỏng)
        self.general = general  # câu chung thay cho message ở chế độ công khai (message có thể chứa chữ của lỗi)


class PriorityLock:
    """Khoá cho MATLAB, ba mức: 0 (mô phỏng 2D, Quickstart) đi trước 1 (tạo dữ liệu 3D),
    1 đi trước 2 (các phần tính chạy nền)."""

    def __init__(self):
        self.cond = threading.Condition()
        self.busy = False
        self.waiting = [0, 0, 0]

    def acquire(self, level=0, cancel=None):
        """False (không giữ khoá) nếu cancel được đặt trong lúc chờ; gọi wake() sau khi đặt."""
        def given_up():
            return cancel is not None and cancel.is_set()

        with self.cond:
            self.waiting[level] += 1
            try:
                self.cond.wait_for(lambda: given_up() or (not self.busy and not any(self.waiting[:level])))
            finally:
                self.waiting[level] -= 1
            if given_up():
                self.cond.notify_all()
                return False
            self.busy = True
            return True

    def wake(self):
        with self.cond:
            self.cond.notify_all()

    def release(self):
        with self.cond:
            self.busy = False
            self.cond.notify_all()


# ---------------------------------------------------------------------------- MATLAB
class Matlab:
    """Khởi động MATLAB một lần ở luồng nền, sau đó dùng lại cho mọi lần chạy."""

    def __init__(self, enabled):
        self.eng = None
        self.pid = self.job = None           # tiến trình MATLAB của riêng máy chủ này và job của nó
        self.status = "starting" if enabled else "off"
        self.error = ""
        self.lock = PriorityLock()
        self.ready = threading.Event()
        if enabled:
            threading.Thread(target=self._start, daemon=True).start()
        else:
            self.ready.set()

    def _start(self):
        try:
            import matlab.engine
            eng = matlab.engine.start_matlab("-nodesktop -nosplash")
            for folder in CORE_DIRS:
                eng.addpath(folder, nargout=0)
            eng.addpath(GLUE, nargout=0)
            for folder in OLD:                      # bản 3D dùng lại mã sinh dữ liệu của tuần 2
                if os.path.isdir(folder):
                    eng.addpath(folder, "-end", nargout=0)
            try:
                self.pid, self.job = process_guard.guard(eng)
            except Exception as exc:  # phần canh tiến trình hỏng không được làm mất MATLAB
                print("Canh bao: khong gom duoc tien trinh MATLAB (%s)." % exc)
            self.eng, self.status = eng, "ready"
        except Exception as exc:  # không có MATLAB hoặc chưa cài MATLAB Engine
            self.error = str(exc) or type(exc).__name__
            self.status = "unavailable"
            print("Khong khoi dong duoc MATLAB:", self.error)
        self.ready.set()

    def check(self):
        """Chờ MATLAB khởi động xong; báo lỗi 503 nếu không dùng được."""
        self.ready.wait(MATLAB_WAIT)
        if self.status == "ready":
            return
        reason = {"off": "Máy chủ đang chạy ở chế độ không dùng MATLAB.",
                  "starting": "MATLAB khởi động quá lâu, hãy thử lại sau ít phút."}.get(
                      self.status, "Không khởi động được MATLAB: " + self.error)
        raise ApiError(503, reason + " Bạn vẫn có thể dùng lần chạy đã lưu sẵn.",
                       general="MATLAB không dùng được lúc này. Bạn vẫn có thể dùng lần chạy đã lưu sẵn.")

    def call(self, name, *args, nargout=1, level=0, cancel=None):
        self.check()
        if not self.lock.acquire(level, cancel):
            raise replaced_error()
        try:
            return getattr(self.eng, name)(*args, nargout=nargout)
        except Exception as exc:
            traceback.print_exc()
            lines = [s.strip() for s in str(exc).splitlines() if s.strip()]
            raise ApiError(400, "MATLAB báo lỗi: " + (lines[-1] if lines else type(exc).__name__),
                           general="MATLAB không tính được với các giá trị này. Hãy đổi giá trị rồi thử lại.")
        finally:
            self.lock.release()

    def run_baseline(self, request):
        return self.call("web_run_baseline", json.dumps(request))


# ---------------------------------------------------------------------------- các lần chạy
KEEP_RUNS_PUBLIC = 3


class Runs:
    """Mỗi lần chạy ghi file vào một thư mục tạm; chỉ giữ vài lần mới nhất.
    Chế độ công khai: mỗi lần chạy thuộc một phiên (3 lần mỗi phiên); phiên khác nhận 404."""

    def __init__(self):
        self.root = None
        self.ids = []
        self.owner = {}                      # run_id -> sid (chế độ công khai)
        self.lock = threading.Lock()

    def create(self):
        with self.lock:
            if self.root is None:
                self.root = tempfile.mkdtemp(prefix="insgps_web_")
                atexit.register(shutil.rmtree, self.root, ignore_errors=True)
            run_id = secrets.token_hex(8)
            folder = os.path.join(self.root, run_id)
            os.mkdir(folder)
            if PUBLIC is not None:
                self.owner[run_id] = current_sid()
            return run_id, folder

    def keep(self, run_id):
        with self.lock:
            self.ids.append(run_id)
            if PUBLIC is not None:
                mine = [i for i in self.ids if self.owner.get(i) == self.owner.get(run_id)]
                while len(mine) > KEEP_RUNS_PUBLIC:
                    old = mine.pop(0)
                    self.ids.remove(old)
                    self.owner.pop(old, None)
                    shutil.rmtree(os.path.join(self.root, old), ignore_errors=True)
                return
            while len(self.ids) > KEEP_RUNS:
                shutil.rmtree(os.path.join(self.root, self.ids.pop(0)), ignore_errors=True)

    def discard(self, run_id):
        with self.lock:
            self.owner.pop(run_id, None)
        shutil.rmtree(os.path.join(self.root, run_id), ignore_errors=True)

    def folder(self, run_id):
        if run_id == "sample":
            return SAMPLE
        with self.lock:
            if PUBLIC is not None and self.owner.get(run_id) != current_sid():
                return None
            return os.path.join(self.root, run_id) if run_id in self.ids else None

    def drop_owner(self, sid):
        """Phiên kết thúc: xoá file của nó ngay."""
        with self.lock:
            mine = [i for i, o in self.owner.items() if o == sid]
            for i in mine:
                self.owner.pop(i, None)
                if i in self.ids:
                    self.ids.remove(i)
        for i in mine:
            if self.root:
                shutil.rmtree(os.path.join(self.root, i), ignore_errors=True)


RUNS = Runs()


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and abs(value) < 1e12


def check_filter(body):
    filt = body.get("filter", {"type": "butterworth", "cutoff_hz": 5, "window": 5})
    if not isinstance(filt, dict) or filt.get("type") not in FILTER_TYPES:
        raise ApiError(400, "Loại bộ lọc không hợp lệ. Chọn một trong: " + ", ".join(FILTER_TYPES) + ".")
    for key in ("cutoff_hz", "window"):
        if key in filt and not is_number(filt[key]):
            raise ApiError(400, "Tham số bộ lọc '" + key + "' phải là một số.")
    return {key: filt[key] for key in ("type", "cutoff_hz", "window") if key in filt}


def run_matlab(request, files):
    """Tạo thư mục cho lần chạy, ghi các file người dùng gửi (nếu có), rồi gọi MATLAB."""
    MATLAB.check()
    run_id, folder = RUNS.create()
    try:
        for name, text in files.items():
            with open(os.path.join(folder, name), "w", encoding="utf-8", newline="") as fh:
                fh.write(text)
        request.update(run_id=run_id, run_dir=folder, source="matlab")
        result = MATLAB.run_baseline(request)
    except BaseException:
        RUNS.discard(run_id)
        raise
    RUNS.keep(run_id)
    return result.encode("utf-8")


def api_run(body):
    seed = body.get("seed", 42)
    if not is_number(seed) or seed != int(seed) or not 0 <= seed <= 4294967294:
        raise ApiError(400, "Hạt giống (seed) phải là số nguyên từ 0 đến 4294967294.")
    return run_matlab({"mode": "baseline", "seed": int(seed), "filter": check_filter(body)}, {})


def check_upload(body):
    """Chế độ công khai: tối đa 10 lần gửi file trong 10 phút, 600 s, 60 000 dòng IMU, 600 dòng GPS."""
    if PUBLIC is None:
        return
    if not PUBLIC.upload_bucket(current_sid()).take():
        raise ApiError(429, "Bạn gửi file quá nhiều lần. Hãy đợi vài phút rồi thử lại.")
    too_big = ApiError(413, "File quá lớn: tối đa %d giây, %d dòng IMU, %d dòng GPS." % (
        public_mode.UPLOAD_SECONDS, public_mode.UPLOAD_ROWS_IMU, public_mode.UPLOAD_ROWS_GPS))
    for key, rows in (("imu", public_mode.UPLOAD_ROWS_IMU), ("ground_truth", public_mode.UPLOAD_ROWS_IMU),
                      ("gps", public_mode.UPLOAD_ROWS_GPS)):
        text = body.get(key)
        if isinstance(text, str):
            lines = [x for x in text.split("\n") if x.strip()]
            if len(lines) - 1 > rows:
                raise too_big
            if key == "imu" and len(lines) > 2:
                try:
                    first, last = float(lines[1].split(",")[0]), float(lines[-1].split(",")[0])
                except ValueError:
                    continue
                if last - first > public_mode.UPLOAD_SECONDS:
                    raise too_big


def api_run_files(body):
    check_upload(body)
    files = {}
    for key, name, required in (("imu", "imu.csv", True), ("gps", "gps.csv", True),
                                ("ground_truth", "ground_truth.csv", False),
                                ("metadata", "metadata.json", False)):
        text = body.get(key)
        if text is None and not required:
            continue
        if not isinstance(text, str) or not text.strip():
            raise ApiError(400, "Thiếu nội dung file " + name + ".")
        files[name] = text
    return run_matlab({"mode": "files", "filter": check_filter(body)}, files)


def api_status():
    out = {"matlab": MATLAB.status, "matlab_error": MATLAB.error, "matlab_pid": MATLAB.pid,
           "guard": "on" if MATLAB.job else "off",
           "real": REAL.status()["state"], "solver3d": SIM3D.status, "solver3d_error": SIM3D.error,
           "sample": os.path.isfile(os.path.join(SAMPLE, "run.json")),
           "katex": os.path.isfile(os.path.join(STATIC, "vendor", "katex", "katex.min.js")),
           "public": PUBLIC is not None}
    if PUBLIC is not None:                     # không đường dẫn, không số tiến trình, không chữ của lỗi
        out.update(matlab_error="", matlab_pid=None, solver3d_error="", limits=dict(public_mode.LIMITS))
    return out


def api_code():
    """Đọc mã MATLAB và tìm vị trí của từng bước theo hai dòng đánh dấu."""
    files, found = {}, {}
    marker = re.compile(r"^\s*%\s*(>>>|<<<)\s*([a-z-]+)\s*$")
    sources = {}
    for folder in CORE_DIRS:
        if os.path.isdir(folder):
            for name in os.listdir(folder):
                if name.endswith(".m"):
                    sources[name] = os.path.join(folder, name)
    for name in sorted(sources):
        with open(sources[name], encoding="utf-8-sig") as fh:
            files[name] = fh.read()
        for number, line in enumerate(files[name].split("\n"), 1):
            match = marker.match(line.rstrip("\r"))
            if match:
                found.setdefault(match.group(2), []).append((match.group(1), name, number))
    steps = {}
    for step in STEP_NAMES:
        marks = found.get(step, [])
        if (len(marks) != 2 or marks[0][0] != ">>>" or marks[1][0] != "<<<"
                or marks[0][1] != marks[1][1] or marks[1][2] - marks[0][2] < 2):
            raise ApiError(500, "Dòng đánh dấu của bước '" + step + "' bị thiếu hoặc bị lặp trong mã MATLAB.")
        steps[step] = {"file": marks[0][1], "start": marks[0][2] + 1, "end": marks[1][2] - 1}
    return {"files": files, "steps": steps}


# ---------------------------------------------------------------------------- trang Mô phỏng
def read_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def sim_table():
    return read_json(os.path.join(GLUE, "sim_parameters.json"))


def check_params(params):
    """Kiểm tra mọi tham số theo bảng sim_parameters.json; từ chối và nêu tên."""
    if not isinstance(params, dict):
        raise ApiError(400, "Thiếu phần tham số (params).")
    table = {row["key"]: row for row in sim_table()["parameters"]}
    if params.get("fill_gaps") == "on":          # trang gửi kèm cũng được: máy chủ vốn luôn bật
        params = {k: v for k, v in params.items() if k != "fill_gaps"}
    for key in params:
        if key not in table:
            raise ApiError(400, "Không có tham số tên '%s'." % key, key)
    clean = {}
    for key, row in table.items():
        if key not in params:
            raise ApiError(400, "Thiếu tham số '%s' (%s)." % (row["name"], key), key)
        value = params[key]
        if row["type"] == "choice":
            allowed = [c["value"] for c in row["choices"]]
            if isinstance(value, bool) or value not in allowed:
                raise ApiError(400, "%s: chọn một trong %s." % (
                    row["name"], ", ".join(str(v) for v in allowed)), key)
            value = allowed[allowed.index(value)]
        else:
            if (isinstance(value, bool) or not isinstance(value, (int, float))
                    or not row["min"] <= value <= row["max"]):
                unit = " " + row["unit"] if row["unit"] else ""
                raise ApiError(400, "%s: phải là số từ %s đến %s%s." % (
                    row["name"], row["min"], row["max"], unit), key)
            if row["type"] == "integer":
                if value != int(value):
                    raise ApiError(400, row["name"] + ": phải là số nguyên.", key)
                value = int(value)
        clean[key] = value
    if clean["wrong_min_m"] > clean["wrong_max_m"]:
        raise ApiError(400, "Quãng lệch ít nhất không được lớn hơn quãng lệch nhiều nhất.", "wrong_min_m")
    if clean["gap_length_s"] > 0:
        check_gap(clean)
    imu, gps = clean["imu_hz"], clean["gps_hz"]
    if imu % gps:
        rates = [c["value"] for c in table["gps_hz"]["choices"] if not imu % c["value"]]
        raise ApiError(400, "Tần số IMU %d Hz phải chia hết cho tần số GPS. Với IMU %d Hz, chọn GPS %s Hz."
                       % (imu, imu, ", ".join(str(r) for r in rates)), "gps_hz")
    if clean["filter_type"] in ("fir", "butterworth") and not clean["filter_cutoff_hz"] < imu / 2:
        raise ApiError(400, "Tần số cắt phải nhỏ hơn một nửa tần số IMU (%g Hz)." % (imu / 2),
                       "filter_cutoff_hz")
    if clean["filter_window"] % 2 != 1:
        raise ApiError(400, "Cửa sổ trung bình trượt phải là số lẻ.", "filter_window")
    return clean


def check_gap(p):
    """Trước đoạn mất GPS phải còn ít nhất 9 số đọc, sau nó phải còn ít nhất 1."""
    start, end = p["gap_start_s"], p["gap_start_s"] + p["gap_length_s"]
    times = [k / p["gps_hz"] for k in range(int(p["duration_s"] * p["gps_hz"] + 1e-9) + 1)]
    before = sum(1 for t in times if t < start - 1e-9)
    if before < 9:
        raise ApiError(400, "Trước khi mất GPS cần ít nhất 9 số đọc để khởi tạo (đang có %d). "
                       "Hãy cho GPS mất muộn hơn." % before, "gap_start_s")
    if not any(t > end + 1e-9 for t in times):
        raise ApiError(400, "Sau đoạn mất GPS phải còn ít nhất một số đọc. Hãy cho đoạn mất ngắn hơn "
                       "hoặc xe chạy lâu hơn.", "gap_length_s")


def api_sim_run(body):
    number = body.get("request", 0)
    if not is_number(number) or number != int(number):
        raise ApiError(400, "Số thứ tự yêu cầu (request) phải là số nguyên.", "request")
    params = check_params(body.get("params"))
    return MATLAB.call("web_run_sim", json.dumps({"request": int(number), "params": params})).encode("utf-8")


def api_sim_download(body):
    params = check_params(body.get("params"))
    MATLAB.check()
    run_id, folder = RUNS.create()
    try:
        MATLAB.call("web_run_sim", json.dumps({"request": 0, "params": params, "run_dir": folder}))
    except BaseException:
        RUNS.discard(run_id)
        raise
    RUNS.keep(run_id)
    return json.dumps({"run_id": run_id}).encode("utf-8")


def api_sim_figure(body):
    params = check_params(body.get("params"))
    MATLAB.check()
    with tempfile.TemporaryDirectory(prefix="insgps_fig_") as folder:
        path = os.path.join(folder, "figure.png")
        MATLAB.call("web_sim_figure", json.dumps({"params": params}), path, nargout=0)
        with open(path, "rb") as fh:
            return fh.read()


def percentile(values, q):
    """Xếp tăng dần, vị trí q*(n-1), nội suy thẳng (giống sweep_noise_2d.m)."""
    ordered = sorted(values)
    at = q * (len(ordered) - 1)
    low, high = math.floor(at), math.ceil(at)
    return ordered[low] + (at - low) * (ordered[high] - ordered[low])


def summary(values):
    return {"mean": sum(values) / len(values),
            "p10": percentile(values, 0.10), "p90": percentile(values, 0.90)}


class Sweep:
    """Đường sai số theo mức nhiễu, tính từng phần nhỏ ở luồng nền."""

    FACTORS = {"gps": [0.25, 0.5, 1, 2, 4, 8], "imu": [1, 3, 10, 30, 100]}

    def __init__(self, params, vary, seeds, owner=None, release=None):
        self.id = secrets.token_hex(8)
        self.owner, self.release = owner, release
        self.params, self.vary, self.seeds = params, vary, seeds
        self.done, self.levels = 0, []
        self.total = len(self.FACTORS[vary]) * seeds
        self.state, self.error = "running", ""
        self.stopped = threading.Event()
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def _run(self):
        try:
            for factor in self.FACTORS[self.vary]:
                fused, gps, failed, restarted, first = [], [], 0, 0, 1
                while first <= self.seeds:
                    if self.stopped.is_set():
                        self.state = "stopped"
                        return
                    part = json.loads(MATLAB.call("web_sim_sweep_part", json.dumps(
                        {"params": self.params, "vary": self.vary, "factor": factor,
                         "first": first, "last": self.seeds}), level=2))
                    fused += part["fused"]
                    gps += part["gps_only"]
                    failed += part["not_converged"]
                    restarted += part["restarted"]
                    first += len(part["fused"])
                    self.done += len(part["fused"])
                self.levels.append({
                    "factor": factor, "gps_sigma": part["gps_sigma"],
                    "accel_sigma": part["accel_sigma"], "gyro_sigma": part["gyro_sigma"],
                    "runs": len(fused), "not_converged": failed, "restarted": restarted,
                    "fused": summary(fused), "gps_only": summary(gps)})
            self.state = "done"
        except Exception as exc:
            traceback.print_exc()
            self.state, self.error = "failed", str(exc)
        finally:
            if self.release is not None:
                self.release()

    def report(self):
        error = self.error
        if error and PUBLIC is not None:
            error = public_mode.GENERAL_ERROR
        return {"done": self.done, "total": self.total, "levels": list(self.levels),
                "state": self.state, "error": error}


SWEEP = None                  # chỉ một phép so sánh tại một thời điểm
SWEEP_LOCK = threading.Lock()
SWEEPS = {}                   # chế độ công khai: sid -> Sweep (mỗi phiên một phép, cả máy chủ một phép đang chạy)


def api_sim_sweep(body):
    global SWEEP
    params = check_params(body.get("params"))
    vary, seeds = body.get("vary"), body.get("seeds")
    if vary not in ("gps", "imu"):
        raise ApiError(400, "Chọn so sánh theo nhiễu 'gps' hoặc 'imu'.", "vary")
    if isinstance(seeds, bool) or seeds not in (10, 20, 50):
        raise ApiError(400, "Số lần chạy mỗi mức phải là 10, 20 hoặc 50.", "seeds")
    MATLAB.check()
    if PUBLIC is not None:
        return sweep_public(params, vary, int(seeds))
    with SWEEP_LOCK:
        if SWEEP is not None:
            SWEEP.stopped.set()      # phép cũ dừng lại, phép mới thay thế
        SWEEP = Sweep(params, vary, int(seeds))
        return json.dumps({"id": SWEEP.id}).encode("utf-8")


def sweep_public(params, vary, seeds):
    """Mỗi phiên một phép; cả máy chủ một phép đang chạy; phép tính là việc MATLAB đang chạy của phiên."""
    sid = current_sid()
    with SWEEP_LOCK:
        if any(w.state == "running" and w.owner != sid for w in SWEEPS.values()):
            raise busy_error()
        old = SWEEPS.get(sid)
        if old is not None:
            old.stopped.set()
            old.thread.join(10)
        token = PUBLIC.slots.try_enter_exclusive(sid)
        if token is None:
            raise busy_error()
        SWEEPS[sid] = Sweep(params, vary, seeds, owner=sid, release=lambda: PUBLIC.slots.leave(sid, token))
        return json.dumps({"id": SWEEPS[sid].id}).encode("utf-8")


def busy_error():
    error = ApiError(503, public_mode.BUSY_SENTENCE)
    error.extra = {"retry_after_s": 5}
    return error


def find_sweep(sweep_id):
    if PUBLIC is not None:
        sweep = SWEEPS.get(current_sid())
        if sweep is None or sweep.id != sweep_id:
            raise ApiError(404, "Phép so sánh này không còn nữa, hãy chạy lại.")
        return sweep
    if SWEEP is None or SWEEP.id != sweep_id:
        raise ApiError(404, "Phép so sánh này không còn nữa, hãy chạy lại.")
    return SWEEP


# tên kết quả lưu sẵn (giữ trong API) -> file JSON (tên tiếng Anh)
SAMPLE_FILES = {"gps-nhieu-manh": "gps-strong-noise", "gps-sai-huber": "gps-wrong-huber",
                "gps-sai": "gps-wrong", "mat-gps": "gps-gap",
                "imu-lech-chua": "imu-offset-fixed", "imu-lech": "imu-offset", "imu-nhieu-manh": "imu-strong-noise",
                "khong-loc": "no-filter", "tat-ca": "all-faults", "tin-gps-qua": "overtrust-gps",
                "xe-chay-nhanh": "fast-car"}


def api_samples():
    return read_json(os.path.join(SAMPLE, "sim", "samples.json"))


# ---------------------------------------------------------------------------- mô phỏng 3D
def replaced_error():
    error = ApiError(409, "Đã có yêu cầu mới hơn thay thế yêu cầu này.")
    error.extra = {"replaced": True}
    return error


class Sim3d:
    """Phần 3D. sim3d (numpy) chỉ được nhập khi cần, để phần 2D chạy được cả khi thiếu nó."""

    def __init__(self):
        self.status, self.error = "off", ""     # off | starting | ready | unavailable
        self.lock = threading.Lock()
        self._module = self._solver = self._store = None
        self.samples = {}                       # tên -> (data, fusion, ds), đọc một lần
        self.data_waiting = {}                  # client -> Event của việc tạo dữ liệu đang chờ MATLAB
        self.left = None                        # client đã rời, cho việc tạo dữ liệu

    def module(self):
        with self.lock:
            if self._module is None:
                try:
                    import sim3d
                    sim3d.load_metrics(PROJECT)
                except Exception as exc:
                    raise ApiError(503, "Máy này không chạy được phần 3D: " + str(exc),
                                   general="Máy này không chạy được phần 3D.")
                self._store = sim3d.DataStore()
                self._module = sim3d
            return self._module

    def table(self):
        return read_json(os.path.join(GLUE, "sim3d_parameters.json"))

    def solver(self):
        self.module()
        with self.lock:
            if self._solver is None:
                import sim3d_worker
                self._solver = sim3d_worker.Solver()
            return self._solver

    def start(self):
        """Khởi động sẵn tiến trình giải ở luồng nền và ghi lại có GTSAM hay không."""
        self.status = "starting"
        threading.Thread(target=self._ping, daemon=True).start()

    def _ping(self):
        try:
            self.solve({"ping": True, "project": PROJECT})
        except ApiError as exc:
            if exc.status != 409 and self.status == "starting":
                self.status, self.error = "unavailable", str(exc)

    def queue_data(self, client):
        """Ghi một việc tạo dữ liệu đang chờ của client; trả về Event để bỏ nó."""
        import sim3d_worker
        with self.lock:
            if self.left is None:
                self.left = sim3d_worker.Left()
            if client is not None and client in self.left:
                raise replaced_error()
            old = self.data_waiting.get(client)
            if old is None and len(self.data_waiting) >= sim3d_worker.MAX_WAITING:
                raise ApiError(503, str(sim3d_worker.Busy()))
            event = self.data_waiting[client] = threading.Event()
        if old is not None:
            old.set()
            MATLAB.lock.wake()
        return event

    def data_done(self, client, event):
        with self.lock:
            if self.data_waiting.get(client) is event:
                del self.data_waiting[client]

    def leave(self, client):
        """Bỏ mọi việc đang chờ của client; việc đang chạy thì chạy xong."""
        solver = self.solver()
        import sim3d_worker
        with self.lock:
            if self.left is None:
                self.left = sim3d_worker.Left()
            self.left.add(client)
            event = self.data_waiting.pop(client, None)
        if event is not None:
            event.set()
            MATLAB.lock.wake()
        return solver.leave(client) or event is not None

    def solve(self, job, client=None):
        solver = self.solver()
        import sim3d_worker
        try:
            result = solver.solve(job, client=client)
        except sim3d_worker.Replaced:
            raise replaced_error()
        except sim3d_worker.Busy as exc:
            raise ApiError(503, str(exc))
        except sim3d_worker.SolverMissing as exc:
            self.status, self.error = "unavailable", str(exc)
            raise ApiError(503, str(exc), general="Phần giải 3D không dùng được lúc này.")
        except sim3d_worker.WorkerError as exc:
            raise ApiError(500, str(exc), general=public_mode.GENERAL_ERROR)
        self.status, self.error = "ready", ""
        return result

    def sample(self, name):
        module = self.module()
        if name not in module.SAMPLES:
            raise ApiError(404, "Không có kịch bản này.")
        if name not in self.samples:
            import sim3d_worker  # noqa: F401
            try:
                self.samples[name] = module.load_sample(name, module.load_metrics(PROJECT), PROJECT)
            except ImportError as exc:
                raise ApiError(503, "Không đọc được dữ liệu tuần 2 (thiếu scipy): " + str(exc),
                               general="Không đọc được dữ liệu của kịch bản này.")
            except OSError:
                raise ApiError(404, "Không tìm thấy dữ liệu tuần 2 của kịch bản này.")
        return self.samples[name]

    def dataset(self, data_id):
        """(ds, params) của một data_id; stored-<tên> luôn dùng được."""
        module = self.module()
        if isinstance(data_id, str) and data_id.startswith("stored-"):
            name = data_id[len("stored-"):]
            if name in module.SAMPLES:
                params = next(s["params"] for s in module.sample_list(self.table()) if s["name"] == name)
                return self.sample(name)[2], params
        try:
            return self._store.get(data_id)
        except module.Gone as exc:
            raise ApiError(410, str(exc), general="Dữ liệu này không còn nữa, hãy tạo lại.")


SIM3D = Sim3d()


def sim3d_checked(function, *args):
    """Gọi một hàm kiểm tra của sim3d, đổi lỗi của nó thành lỗi trả về trang."""
    module = SIM3D.module()
    try:
        return function(*args)
    except module.ParamError as exc:
        raise ApiError(exc.status, str(exc), exc.key)


def request_number(body):
    number = body.get("request", 0)
    if not is_number(number) or number != int(number):
        raise ApiError(400, "Số thứ tự yêu cầu (request) phải là số nguyên.", "request")
    return int(number)


def client_name(body, required=False):
    """Tên của một lượt mở tab 3D (trang tự đặt ngẫu nhiên)."""
    value = body.get("client")
    if value is None and not required:
        return None
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9-]{8,64}", value):
        raise ApiError(400, "Tên trang (client) không hợp lệ.", "client")
    if PUBLIC is not None:                   # tên thuộc về phiên: hai phiên cùng tên vẫn là hai client
        return current_sid() + ":" + value
    return value


DATA_OWNER = {}                   # chế độ công khai: data_id -> sid


def own_client(client):
    """Mỗi phiên một client 3D: tên mới thay tên cũ và bỏ việc đang chờ của tên cũ."""
    if PUBLIC is None or client is None:
        return client
    session = CTX.session
    old = session.client3d
    session.client3d = client
    if old is not None and old != client:
        try:
            SIM3D.leave(old)
        except ApiError:
            pass
    return client


def api_sim3d_samples():
    return {"samples": SIM3D.module().sample_list(SIM3D.table())}


def api_sim3d_sample(name):
    data, fusion, _ = SIM3D.sample(name)
    item = next(s for s in api_sim3d_samples()["samples"] if s["name"] == name)
    head = {"request": 0, "data_id": "stored-" + name, "seconds": 0}
    return dict(item, data_id="stored-" + name, data=dict(head, **data),
                fusion=dict(head, options=item["options"], **fusion))


def api_sim3d_data(body):
    start = time.perf_counter()
    number = request_number(body)
    client = own_client(client_name(body))
    module = SIM3D.module()
    params = sim3d_checked(module.check_params, body.get("params"), SIM3D.table())
    waiting = SIM3D.queue_data(client)
    try:
        out = MATLAB.call("ui_generate", module.matlab_params(params), level=1, cancel=waiting)
    finally:
        SIM3D.data_done(client, waiting)
    a = module.from_matlab(out)
    ds = module.make_ds(a, params["imuGrade"])
    result = module.data_payload(a, ds)
    data_id = SIM3D._store.add((ds, params))
    if PUBLIC is not None:
        DATA_OWNER[data_id] = current_sid()
    result.update(request=number, data_id=data_id, seconds=round(time.perf_counter() - start, 4))
    return to_json(result)


def api_sim3d_solve(body):
    start = time.perf_counter()
    number = request_number(body)
    client = own_client(client_name(body))
    module = SIM3D.module()
    data_id = body.get("data_id")
    if (PUBLIC is not None and isinstance(data_id, str) and not data_id.startswith("stored-")
            and DATA_OWNER.get(data_id) != current_sid()):
        raise ApiError(404, "Không có dữ liệu này.")
    ds, params = SIM3D.dataset(data_id)
    options = sim3d_checked(module.check_options, body.get("options"), SIM3D.table(), params)
    raw = SIM3D.solve({"ds": ds, "arguments": module.solver_arguments(options, params), "project": PROJECT},
                      client)
    result = module.solve_payload(ds, raw, module.load_metrics(PROJECT), options["bias"] == "on")
    result.update(request=number, data_id=data_id, options=options,
                  seconds=round(time.perf_counter() - start, 4))
    return to_json(result)


def api_sim3d_leave(body):
    """Trang rời tab 3D: bỏ việc đang chờ của nó."""
    return to_json({"left": SIM3D.leave(client_name(body, required=True))})


# ---------------------------------------------------------------------------- dữ liệu xe thật
class Real:
    """Tab "Dữ liệu thật": bản ghi KITTI trong gói gtsam. Trạng thái tính một lần cho mỗi tiến trình."""

    def __init__(self):
        self.cached = None
        self.lock = threading.Lock()

    def status(self):
        with self.lock:
            if self.cached is None:
                self.cached = kitti.status()
            return self.cached

    def table(self):
        return read_json(os.path.join(GLUE, "real_parameters.json"))


REAL = Real()


def check_real_params(params):
    """Như check_params của tab 2D, theo bảng real_parameters.json."""
    if not isinstance(params, dict):
        raise ApiError(400, "Thiếu phần tham số (params).")
    table = {row["key"]: row for row in REAL.table()["parameters"]}
    for key in params:
        if key not in table:
            raise ApiError(400, "Không có tham số tên '%s'." % key, key)
    clean = {}
    for key, row in table.items():
        if key not in params:
            raise ApiError(400, "Thiếu tham số '%s' (%s)." % (row["name"], key), key)
        value = params[key]
        if row["type"] == "choice":
            allowed = [c["value"] for c in row["choices"]]
            if isinstance(value, bool) or value not in allowed:
                raise ApiError(400, "%s: chọn một trong %s." % (row["name"], ", ".join(allowed)), key)
        else:
            if (isinstance(value, bool) or not isinstance(value, (int, float))
                    or not row["min"] <= value <= row["max"]):
                raise ApiError(400, "%s: phải là số từ %s đến %s." % (row["name"], row["min"], row["max"]), key)
            if row["type"] == "integer":
                if value != int(value):
                    raise ApiError(400, row["name"] + ": phải là số nguyên.", key)
                value = int(value)
        clean[key] = value
    if clean["start_s"] % 20:
        raise ApiError(400, "Đoạn bắt đầu ở bội số của 20 giây (0, 20, ..., 400).", "start_s")
    if clean["filter_type"] in ("fir", "butterworth") and not clean["filter_cutoff_hz"] < 50:
        raise ApiError(400, "Tần số cắt phải nhỏ hơn 50 Hz (một nửa tần số IMU).", "filter_cutoff_hz")
    if clean["filter_window"] % 2 != 1:
        raise ApiError(400, "Cửa sổ trung bình trượt phải là số lẻ.", "filter_window")
    return clean


def real_ready():
    state = REAL.status()
    if not kitti.usable(state):
        raise ApiError(503, state["reason"])


def api_real_info():
    state = REAL.status()
    changed = state["state"] == "changed_ok"
    return {"available": kitti.usable(state), "reason": state["reason"], "state": state["state"],
            "warning": state["reason"] if changed else "", "study_applies": state["state"] == "ready",
            "package_version": state["package_version"], "hashes_ok": state["hashes_ok"],
            "blocks": kitti.BLOCKS, "starts": kitti.STARTS, "parameters": REAL.table()["parameters"],
            "groups": REAL.table()["groups"]}


def real_arguments(body):
    """Số thứ tự yêu cầu, tham số đã kiểm, khối cắt từ bản ghi (trong bộ nhớ) và đối số cho MATLAB."""
    number = request_number(body)
    params = check_real_params(body.get("params"))
    real_ready()
    MATLAB.check()
    try:
        data = kitti.block(params["start_s"])
    except kitti.Unavailable as exc:
        raise ApiError(503, str(exc))
    import matlab
    densities = kitti.noise_densities()
    arguments = (matlab.double(data["imu"].tolist()), matlab.double(data["gps"].tolist()),
                 matlab.double([[densities["accel_density"], densities["gyro_density"]]]))
    block = {"start_s": data["start_s"], "end_s": data["end_s"], "step_median": data["step_median"],
             "step_deviation": data["step_deviation"], "gps_rows": len(data["gps"])}
    warnings = list(data["warnings"])
    state = REAL.status()
    if state["state"] == "changed_ok":
        warnings.append(state["reason"])
    return number, params, block, warnings, arguments


def api_real_run(body):
    number, params, block, warnings, arguments = real_arguments(body)
    request = {"request": number, "params": params, "block": block, "warnings": warnings}
    return MATLAB.call("web_run_real", json.dumps(request), *arguments).encode("utf-8")


def api_real_download(body):
    """Chỉ ước lượng của ta được lưu (t,x,y,vx,vy,theta); không có file nào của bản ghi."""
    number, params, block, warnings, arguments = real_arguments(body)
    run_id, folder = RUNS.create()
    try:
        MATLAB.call("web_run_real", json.dumps({"request": 0, "params": params, "block": block,
                                                 "warnings": warnings, "run_dir": folder}), *arguments)
    except BaseException:
        RUNS.discard(run_id)
        raise
    RUNS.keep(run_id)
    return json.dumps({"run_id": run_id}).encode("utf-8")


def to_json(obj):
    return json.dumps(obj, ensure_ascii=False, allow_nan=False).encode("utf-8")


GET_API = {"/api/status": api_status, "/api/code": api_code,
           "/api/sim3d/parameters": SIM3D.table, "/api/real/info": api_real_info, "/api/sim3d/samples": api_sim3d_samples,
           "/api/sim/parameters": sim_table, "/api/sim/samples": api_samples}
POST_API = {"/api/baseline/run": api_run, "/api/baseline/run-files": api_run_files,
            "/api/sim/run": api_sim_run, "/api/sim/download": api_sim_download,
            "/api/sim/figure": api_sim_figure, "/api/sim/sweep": api_sim_sweep,
            "/api/sim3d/data": api_sim3d_data, "/api/sim3d/solve": api_sim3d_solve,
            "/api/sim3d/leave": api_sim3d_leave,
            "/api/real/run": api_real_run, "/api/real/download": api_real_download}


# ---------------------------------------------------------------------------- chế độ công khai
class Public:
    """Mọi trạng thái của chế độ công khai; một đối tượng cho một máy chủ."""

    wrong_delay = 1.0

    def __init__(self, settings, clock=time.monotonic):
        self.password, self.name, self.port = settings["password"], settings["name"], settings["port"]
        self.hosts = public_mode.host_names(self.name, self.port)
        self.clock = clock
        self.lockout = public_mode.Lockout(clock)
        self.sessions = public_mode.Sessions(clock, on_end=self.session_ended)
        self.slots = public_mode.Slots()
        self.login_bucket = public_mode.Bucket(10, 10, clock)
        self.buckets, self.uploads = {}, {}
        self.lock = threading.Lock()

    def bucket(self, sid):
        with self.lock:
            return self.buckets.setdefault(sid, public_mode.Bucket(20, 40, self.clock))

    def upload_bucket(self, sid):
        with self.lock:
            return self.uploads.setdefault(sid, public_mode.SlidingCount(10, 600, self.clock))

    def session_ended(self, session):
        """Phiên hết hạn hoặc đăng xuất: bỏ việc chờ, dừng phép so sánh, xoá file."""
        sid = session.sid
        self.slots.drop(sid)
        with SWEEP_LOCK:
            sweep = SWEEPS.pop(sid, None)
        if sweep is not None:
            sweep.stopped.set()
        RUNS.drop_owner(sid)
        for data_id in [d for d, o in DATA_OWNER.items() if o == sid]:
            DATA_OWNER.pop(data_id, None)
        with self.lock:
            self.buckets.pop(sid, None)
            self.uploads.pop(sid, None)
        if session.client3d is not None and SIM3D._solver is not None:
            try:
                SIM3D.leave(session.client3d)
            except Exception:
                pass


# ---------------------------------------------------------------------------- HTTP
SECURITY_HEADERS = (("X-Frame-Options", "DENY"), ("Referrer-Policy", "no-referrer"),
                    ("Content-Security-Policy", "frame-ancestors 'none'"))
KEY_OK = re.compile(r"[A-Za-z0-9_]{1,40}")
LOGIN_PATHS = {"/dang-nhap": ("login.html", "text/html; charset=utf-8"),
               "/static/login.css": ("login.css", TYPES[".css"]), "/static/login.js": ("login.js", TYPES[".js"])}
NO_REFRESH = re.compile(r"/api/(status|session)|/api/sim/sweep/[a-z0-9]+")


class Handler(BaseHTTPRequestHandler):
    timeout = 60

    def log_message(self, *args):
        pass

    def version_string(self):
        return "insgps" if PUBLIC is not None else super().version_string()

    def setup(self):
        super().setup()
        if PUBLIC is not None:           # tiêu đề phải đủ trong 10 giây (hạn tổng, không phải mỗi lần đọc)
            self.rfile = io.BufferedReader(DeadlineReader(self.connection, public_mode.HEADER_DEADLINE_S))

    def finish(self):
        if PUBLIC is not None and getattr(self, "linger", False):
            self._linger()
        super().finish()

    def _linger(self):
        """Đóng "mềm": báo xong rồi đọc bỏ tối đa 64 KB trong 1 giây, để câu báo lỗi tới nơi (không xử lý gì)."""
        try:
            self.wfile.flush()
            self.connection.shutdown(socket.SHUT_WR)
            self.connection.settimeout(1.0)
            left = 65536
            while left > 0:
                chunk = self.connection.recv(min(left, 8192))
                if not chunk:
                    break
                left -= len(chunk)
        except OSError:
            pass

    def _send(self, status, data, ctype, extra=(), cache="no-store", entity=True):
        self.send_response(status)
        if entity:
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
        if cache:
            self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        if PUBLIC is not None:
            for key, value in SECURITY_HEADERS:
                self.send_header(key, value)
        for key, value in extra:
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD" and entity:
            self.wfile.write(data)

    def send_error(self, code, message=None, explain=None):
        if PUBLIC is None:
            return super().send_error(code, message, explain)
        self.close_connection = True
        self.linger = True
        self._json(code if code >= 400 else 400, {"error": "Yêu cầu không hợp lệ."})

    def _json(self, status, obj):
        self._send(status, json.dumps(obj, ensure_ascii=False, allow_nan=False).encode("utf-8"),
                   TYPES[".json"])

    def _file(self, root, rel, ctype=None, extra=(), status=200):
        """Gửi một file, chỉ khi đường dẫn thật của nó vẫn nằm trong thư mục cho phép."""
        try:
            base = os.path.realpath(root)
            path = os.path.realpath(os.path.join(base, rel))
            inside = os.path.commonpath([base, path]) == base
        except ValueError:
            inside = False
        if ctype is None and inside:
            ctype = TYPES.get(os.path.splitext(path)[1].lower())
        if not inside or ctype is None or not os.path.isfile(path):
            raise ApiError(404, "Không tìm thấy.")
        policy = None
        if status == 200 and not extra and inside and root in (STATIC, CONTENT):
            policy = static_policy(os.path.relpath(path, base).replace(os.sep, "/"), "content" if root == CONTENT else "static")
        with open(path, "rb") as fh:
            if policy is None:
                self._send(status, fh.read(), ctype, extra)
            else:
                st = os.fstat(fh.fileno())
                self._send_cached(path, st, fh, ctype, policy)

    def _send_cached(self, path, st, fh, ctype, policy):
        """File tĩnh cho phép nhớ tạm: ETag mạnh, 304 khi khớp, gzip (nhớ trong bộ nhớ) khi trình duyệt nhận."""
        cache_control, gzip_ok = policy
        key = (path, st.st_mtime_ns, st.st_size)
        entry = STATIC_CACHE.get(key)
        if entry is None:
            raw = fh.read()
            packed = None
            if gzip_ok and len(raw) > GZIP_MIN:
                packed = gzip.compress(raw, 6, mtime=0)
                if len(packed) >= len(raw):
                    packed = None
            tag = hashlib.sha256(raw).hexdigest()[:20]
            entry = STATIC_CACHE.put(key, (tag, packed))
            body_raw = raw
        else:
            body_raw = None
        tag, packed = entry
        use_gzip = packed is not None and accepts_gzip(self.headers.get("Accept-Encoding"))
        etag = '"%s%s"' % (tag, "-gz" if use_gzip else "")
        headers = [("ETag", etag), ("Cache-Control", cache_control)]
        if gzip_ok:
            headers.append(("Vary", "Accept-Encoding"))
        if etag_matches(self.headers.get("If-None-Match"), etag):
            return self._send(304, b"", ctype, headers, cache=None, entity=False)
        if use_gzip:
            data = packed
            headers.append(("Content-Encoding", "gzip"))
        else:
            if body_raw is None:
                body_raw = fh.read()
            data = body_raw
        self._send(200, data, ctype, headers, cache=None)

    def _local_names(self):
        port = self.server.server_address[1]
        return ["127.0.0.1:%d" % port, "localhost:%d" % port]

    def _handle(self, action):
        try:
            # Chỉ nhận yêu cầu gửi tới đúng địa chỉ máy này (chặn trang web lạ gọi nhờ)
            if self.headers.get("Host", "").lower() not in self._local_names():
                raise ApiError(403, "Địa chỉ máy chủ không hợp lệ.")
            action()
        except ApiError as exc:
            self._api_error(exc)
        except (BrokenPipeError, ConnectionError):
            pass
        except Exception as exc:
            traceback.print_exc()
            self._json(500, {"error": "Máy chủ gặp lỗi: " + type(exc).__name__ + "."})

    def do_GET(self):
        if PUBLIC is not None:
            return self._public("GET")
        self._handle(self._get)

    def do_POST(self):
        if PUBLIC is not None:
            return self._public("POST")
        self._handle(self._post)

    def _other(self):
        if PUBLIC is not None:
            return self._public(self.command)
        self.send_error(501, "Unsupported method (%r)" % self.command)

    do_HEAD = do_PUT = do_DELETE = do_PATCH = do_OPTIONS = _other

    def __getattr__(self, name):
        """Chế độ công khai: mọi động từ lạ cũng đi qua cổng (401/303 không phiên, 405 có phiên)."""
        if name.startswith("do_") and PUBLIC is not None:
            return self._other
        raise AttributeError(name)

    # ---- chế độ công khai
    def _fail(self, status, message, extra=(), body=None, close=False):
        """Câu trả lời lỗi của chế độ công khai: JSON, mọi tiêu đề an toàn; close = đóng sau khi trả lời."""
        if close:
            self.close_connection = True
            self.linger = self._has_body()
        data = {"error": message}
        data.update(body or {})
        self._send(status, json.dumps(data, ensure_ascii=False).encode("utf-8"), TYPES[".json"], extra)

    def _has_body(self):
        value = self.headers.get("Content-Length") if getattr(self, "headers", None) else None
        return value is None or value.strip() != "0"     # có thể còn dữ liệu chưa đọc

    def _redirect(self, location, extra=()):
        self.close_connection = True
        self.linger = self.command not in ("GET", "HEAD") and self._has_body()
        self.send_response(303)
        self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for key, value in SECURITY_HEADERS + tuple(extra):
            self.send_header(key, value)
        self.end_headers()

    def _api_error(self, exc):
        """ApiError -> trả lời; ở chế độ công khai câu chung thay chữ của lỗi, key chỉ là tên đơn giản."""
        message = str(exc)
        if exc.general and PUBLIC is not None:
            print("loi %d: %s" % (exc.status, message), file=sys.stderr, flush=True)
            message = exc.general
        if PUBLIC is not None and isinstance(exc.key, str) and not KEY_OK.fullmatch(exc.key):
            message = "Có tham số không hợp lệ."            # không nhắc lại chữ do người gửi đặt
        body = {"error": message}
        extra = ()
        if PUBLIC is not None or self.path.startswith(("/api/sim/", "/api/sim3d/", "/api/real/")):
            key = exc.key if isinstance(exc.key, str) and KEY_OK.fullmatch(exc.key) else None
            if PUBLIC is None:
                key = exc.key
            body["key"] = key
            body.update(getattr(exc, "extra", {}))
        if exc.status in (423, 429, 503) and PUBLIC is not None:
            wait = body.get("retry_after_s", 5 if exc.status == 503 else 1)
            body.setdefault("retry_after_s", wait)
            extra = (("Retry-After", str(int(wait))),)
        self._json_extra(exc.status, body, extra)

    def _json_extra(self, status, obj, extra=()):
        self._send(status, json.dumps(obj, ensure_ascii=False, allow_nan=False).encode("utf-8"), TYPES[".json"], extra)

    def _public(self, method):
        pub = PUBLIC
        self.close_connection = True
        self.linger = False
        self.rfile.raw.deadline = None
        try:
            if not self.path.startswith("/"):
                return self._fail(400, "Yêu cầu không hợp lệ.", close=True)
            status = public_mode.check_host(self.headers.get_all("Host") or [], pub.hosts)
            if status != 200:
                return self._fail(status, "Địa chỉ máy chủ không hợp lệ.", close=True)
            if any(name.lower() == "transfer-encoding" for name in self.headers.keys()):
                return self._fail(400, "Yêu cầu không hợp lệ.", close=True)
            path = urlsplit(self.path).path
            token = public_mode.session_token(self.headers.get_all("Cookie") or [])
            session = pub.sessions.lookup(token)
            if method == "POST" and path == "/api/login":
                return self._login(token)
            if session is None:
                return self._gate_closed(method, path, token)
            if method not in ("GET", "POST"):
                return self._fail(405, "Phương thức không được dùng.", extra=(("Allow", "GET, POST"),), close=True)
            if path == "/dang-nhap" and method == "GET":
                return self._redirect("/")
            CTX.sid, CTX.session = session.sid, session
            if not NO_REFRESH.fullmatch(path):
                pub.sessions.touch(session)
            if path.startswith("/api/") and not pub.bucket(session.sid).take():
                return self._fail(429, public_mode.BUSY_SENTENCE, extra=(("Retry-After", "1"),),
                                  body={"retry_after_s": 1, "key": None}, close=True)
            try:
                if path == "/api/session" and method == "GET":
                    return self._json(200, {"public": True, "logged_in": True})
                if path == "/api/logout" and method == "POST":
                    self._read_json(public_mode.LOGIN_BODY_MAX)
                    pub.sessions.end(token)
                    return self._send(200, b'{"ok":true}', TYPES[".json"],
                                      (("Set-Cookie", public_mode.cookie_header("", clear=True)),))
                (self._get if method == "GET" else self._post_public)()
                if pub.sessions.lookup(token) is None:      # phiên đã hết trong lúc tính: bỏ kết quả
                    RUNS.drop_owner(session.sid)
            except ApiError as exc:
                self._api_error(exc)
        except ApiError as exc:
            self._api_error(exc)
        except (BrokenPipeError, ConnectionError, TimeoutError):
            pass
        except Exception:
            traceback.print_exc()
            self._fail(500, public_mode.GENERAL_ERROR, close=True)
        finally:
            CTX.sid = CTX.session = None

    def _gate_closed(self, method, path, token):
        """Không có phiên: chỉ trang đăng nhập, hai file của nó và POST /api/login (mục 10.2)."""
        pub = PUBLIC
        if method == "GET" and path in LOGIN_PATHS:
            name, ctype = LOGIN_PATHS[path]
            self.close_connection = True
            return self._file(STATIC, name, ctype)
        if method == "POST" and path == "/api/login":
            return self._login(token)
        if "text/html" in (self.headers.get("Accept") or ""):
            target = "/dang-nhap"
            where = public_mode.safe_next(self.path)
            if method in ("GET", "HEAD") and where not in ("/", ""):
                target += "?next=" + quote(where, safe="/")      # ? & = % được mã hoá: một giá trị next nguyên vẹn
            return self._redirect(target)
        return self._fail(401, "Bạn cần đăng nhập.", body={"key": None}, close=True)

    def _login(self, old_token):
        pub = PUBLIC
        try:
            if not pub.login_bucket.take():
                return self._fail(429, "Có quá nhiều lần đăng nhập. Hãy thử lại sau vài giây.",
                                  extra=(("Retry-After", "1"),), body={"retry_after_s": 1}, close=True)
            body = self._read_json(public_mode.LOGIN_BODY_MAX)
            given = body.get("password")
            if not isinstance(given, str) or len(given) > public_mode.PASSWORD_MAX:
                return self._fail(400, "Mật khẩu không hợp lệ.", close=True)
            before = len(pub.lockout.events)
            correct = public_mode.password_matches(given, pub.password)
            state, remaining = pub.lockout.decide(correct)
            for when, count, minutes in pub.lockout.events[before:]:
                print("Khoa dang nhap lan %d: %d phut." % (count, minutes), flush=True)
            if state == "locked":
                wait = int(math.ceil(remaining))
                return self._fail(423, "Đăng nhập đang bị khoá, hãy thử lại sau %d phút." % max(1, math.ceil(wait / 60)),
                                  extra=(("Retry-After", str(wait)),), body={"retry_after_s": wait})
            if state == "wrong":
                time.sleep(pub.wrong_delay)           # chờ sau khi đã nhả khoá
                return self._fail(401, "Mật khẩu chưa đúng.")
            try:
                session = pub.sessions.login(old_token)
            except public_mode.TooManySessions:
                return self._fail(503, "Đang có quá nhiều người đăng nhập. Hãy thử lại sau.",
                                  extra=(("Retry-After", "30"),), body={"retry_after_s": 30})
            self._send(200, b'{"ok":true}', TYPES[".json"], (("Set-Cookie", public_mode.cookie_header(session.token)),))
        except ApiError as exc:
            self._api_error(exc)

    def _read_json(self, limit):
        """POST của chế độ công khai: Origin, kiểu nội dung, Content-Length, hạn 30 giây; trả về dict."""
        pub = PUBLIC
        if not public_mode.check_origin(self.headers.get_all("Origin") or [], pub.name, pub.port):
            self.linger = True
            raise ApiError(403, "Yêu cầu đến từ một trang web khác.")
        if (self.headers.get("Content-Type", "").split(";")[0].strip().lower() != "application/json"
                or len(self.headers.get_all("Content-Type") or []) != 1):
            self.linger = True
            raise ApiError(415, "Yêu cầu phải ở dạng JSON.")
        lengths = self.headers.get_all("Content-Length") or []
        if len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,10}", lengths[0].strip()):
            self.linger = True
            raise ApiError(400, "Yêu cầu không hợp lệ.")
        length = int(lengths[0])
        if length > limit:
            self.linger = True
            raise ApiError(413, "Dữ liệu gửi lên quá lớn (tối đa %d KB)." % (limit // 1024))
        self.rfile.raw.deadline = time.monotonic() + public_mode.BODY_DEADLINE_S      # thân trong 30 giây
        data = bytearray()
        try:
            while len(data) < length:
                chunk = self.rfile.read(min(65536, length - len(data)))
                if not chunk:
                    raise ApiError(400, "Yêu cầu không đủ dữ liệu.")
                data += chunk
        except OSError:
            raise ApiError(400, "Yêu cầu không đủ dữ liệu.")
        finally:
            self.rfile.raw.deadline = None
        try:
            body = json.loads(bytes(data).decode("utf-8"))
        except (UnicodeDecodeError, ValueError, RecursionError):
            body = None
        if not isinstance(body, dict):
            raise ApiError(400, "Nội dung JSON không đọc được.")
        return body

    def _post_public(self):
        path = urlsplit(self.path).path
        stop = re.fullmatch(r"/api/sim/sweep/([a-z0-9]+)/stop", path)
        if path not in POST_API and not stop:
            self.linger = True
            raise ApiError(404, "Không tìm thấy.")
        body = self._read_json(public_mode.BODY_MAX)
        if stop:
            sweep = find_sweep(stop.group(1))
            sweep.stopped.set()
            sweep.thread.join(5)
            return self._json(200, sweep.report())
        if path in MATLAB_ROUTES:
            data = self._with_slot(lambda: POST_API[path](body))
        else:
            data = POST_API[path](body)
        self._send(200, data, "image/png" if path == "/api/sim/figure" else TYPES[".json"])

    def _with_slot(self, job):
        """Một việc MATLAB mỗi phiên đang chạy và một đang chờ (mục 10.7)."""
        sid = current_sid()
        try:
            token = PUBLIC.slots.enter(sid)
        except public_mode.Replaced:
            raise replaced_error()
        except public_mode.Busy:
            raise busy_error()
        try:
            return job()
        finally:
            PUBLIC.slots.leave(sid, token)

    def _get(self):
        path = unquote(urlsplit(self.path).path)
        if path in GET_API:
            return self._json(200, GET_API[path]())
        if path == "/api/baseline/sample":
            return self._file(SAMPLE, "run.json", TYPES[".json"])
        if path == "/api/noise-sweep":
            return self._file(SAMPLE, "noise_sweep.json", TYPES[".json"])
        if path == "/api/fault-study":
            return self._file(SAMPLE, "fault_study.json", TYPES[".json"])
        if path in ("/api/real-study", "/api/real-study-v2"):
            state = REAL.status()
            if state["state"] in ("changed_ok", "malformed"):
                raise ApiError(503, "Bảng chấm điểm chỉ áp dụng cho đúng bản gói và file dữ liệu đã dùng để kiểm chứng; "
                               "file trên máy này khác nên không hiện bảng. " + state["reason"])
            return self._file(SAMPLE, "real_study.json" if path == "/api/real-study" else "real_study_v2.json",
                              TYPES[".json"])
        match = re.fullmatch(r"/api/baseline/files/([a-z0-9]+)/([a-z_]+\.(?:csv|json))", path)
        if match and match.group(2) in FILE_NAMES:
            folder = RUNS.folder(match.group(1))
            if folder is None:
                raise ApiError(404, "Lần chạy này không còn nữa, hãy chạy lại.")
            name = match.group(2)
            ctype = TYPES[".json"] if name.endswith(".json") else "text/csv; charset=utf-8"
            return self._file(folder, name, ctype,
                              [("Content-Disposition", 'attachment; filename="%s"' % name)])
        match = re.fullmatch(r"/api/sim/samples/([a-z0-9-]+)", path)
        if match:
            if match.group(1) not in [s["name"] for s in api_samples()["samples"]]:
                raise ApiError(404, "Không có kết quả lưu sẵn tên này.")
            return self._file(os.path.join(SAMPLE, "sim"), SAMPLE_FILES.get(match.group(1), match.group(1)) + ".json",
                              TYPES[".json"])
        match = re.fullmatch(r"/api/sim3d/samples/([A-Za-z0-9-]+)", path)
        if match:
            return self._json(200, api_sim3d_sample(match.group(1)))
        match = re.fullmatch(r"/api/sim/sweep/([a-z0-9]+)", path)
        if match:
            return self._json(200, find_sweep(match.group(1)).report())
        if path.startswith("/static/"):
            return self._file(STATIC, path[len("/static/"):])
        if path.startswith("/content/"):
            return self._file(CONTENT, path[len("/content/"):])
        doc = DOC_PAGE.fullmatch(path)
        if PAGES.fullmatch(path) or (doc and doc_file(doc.group(1))):
            return self._file(STATIC, "index.html", "text/html; charset=utf-8")
        # Trình duyệt mở một địa chỉ lạ: gửi trang web (kèm mã 404) để nó tự báo "không tìm thấy"
        if (not path.startswith(("/api/", "/static/", "/content/"))
                and "text/html" in self.headers.get("Accept", "")):
            return self._file(STATIC, "index.html", "text/html; charset=utf-8", status=404)
        raise ApiError(404, "Không tìm thấy.")

    def _post(self):
        path = urlsplit(self.path).path
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = -1
        if length < 0:
            raise ApiError(400, "Yêu cầu không hợp lệ.")
        if length > MAX_BODY:
            self._drain(length)
            raise ApiError(413, "Dữ liệu gửi lên quá lớn (tối đa 20 MB).")
        raw = self.rfile.read(length)
        stop = re.fullmatch(r"/api/sim/sweep/([a-z0-9]+)/stop", path)
        if path not in POST_API and not stop:
            raise ApiError(404, "Không tìm thấy.")
        if self.headers.get("Content-Type", "").split(";")[0].strip().lower() != "application/json":
            raise ApiError(415, "Yêu cầu phải ở dạng JSON.")
        origin = self.headers.get("Origin")
        if origin is not None and origin.lower() not in ["http://" + n for n in self._local_names()]:
            raise ApiError(403, "Yêu cầu đến từ một trang web khác.")
        try:
            body = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError, RecursionError):
            body = None
        if not isinstance(body, dict):
            raise ApiError(400, "Nội dung JSON không đọc được.")
        if stop:
            sweep = find_sweep(stop.group(1))
            sweep.stopped.set()
            sweep.thread.join(5)
            return self._json(200, sweep.report())
        data = POST_API[path](body)
        self._send(200, data, "image/png" if path == "/api/sim/figure" else TYPES[".json"])

    def _drain(self, length):
        """Đọc bỏ phần dữ liệu thừa để trình duyệt kịp nhận câu báo lỗi."""
        left = min(length, 3 * MAX_BODY)
        while left > 0:
            chunk = self.rfile.read(min(left, 65536))
            if not chunk:
                break
            left -= len(chunk)


class DeadlineReader(io.RawIOBase):
    """Đọc từ socket với hạn tổng: quá hạn thì ném TimeoutError (kẻ gửi từng byte một cũng bị cắt)."""

    def __init__(self, sock, seconds):
        self.sock = sock
        self.deadline = time.monotonic() + seconds

    def readable(self):
        return True

    def readinto(self, buffer):
        if self.deadline is None:
            self.sock.settimeout(Handler.timeout)
        else:
            left = self.deadline - time.monotonic()
            if left <= 0:
                raise TimeoutError("quá hạn")
            self.sock.settimeout(left)
        return self.sock.recv_into(buffer)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False   # trên Windows, nếu bật thì hai máy chủ có thể giành cùng một cổng

    def __init__(self, *args, **kwargs):
        self.conn_lock = threading.Lock()
        self.conns = 0
        self.reaper = None
        super().__init__(*args, **kwargs)

    def handle_error(self, request, client_address):
        if PUBLIC is not None and isinstance(sys.exc_info()[1], OSError):
            return                      # ngắt kết nối giữa chừng: không in gì
        super().handle_error(request, client_address)

    def process_request(self, request, client_address):
        if PUBLIC is not None:
            with self.conn_lock:
                if self.conns >= public_mode.CONNECTIONS_MAX:
                    full = True
                else:
                    full = False
                    self.conns += 1
            if full:                       # quá 64 kết nối: đóng ngay, chưa tạo luồng
                ThreadingHTTPServer.shutdown_request(self, request)
                return
        super().process_request(request, client_address)

    def shutdown_request(self, request):
        if PUBLIC is not None:
            with self.conn_lock:
                self.conns -= 1
        super().shutdown_request(request)

    def start_reaper(self, interval=1.0):
        def loop():
            ticks = 0
            while True:
                time.sleep(interval)
                ticks += 1
                if PUBLIC is not None and ticks % max(1, int(30 / interval)) == 0:
                    PUBLIC.sessions.sweep()            # file của phiên hết hạn bị xoá trong vòng một phút
        self.reaper = threading.Thread(target=loop, daemon=True)
        self.reaper.start()


MATLAB_ROUTES = {"/api/baseline/run", "/api/baseline/run-files", "/api/sim/run", "/api/sim/download",
                 "/api/sim/figure", "/api/sim3d/data", "/api/real/run", "/api/real/download"}
MATLAB = Matlab(enabled=False)   # main() thay bằng bản thật; kiểm thử dùng bản tắt này


def main():
    global MATLAB, PUBLIC
    for stream in (sys.stdout, sys.stderr):
        if stream is not None:
            stream.reconfigure(errors="replace")
    port = PORT
    if "--public" in sys.argv:
        try:
            settings = public_mode.load_settings(os.environ, os.environ.get("USERPROFILE"), PROJECT, PORT)
        except public_mode.SettingsError as exc:
            print("Che do cong khai khong khoi dong: " + str(exc))
            sys.exit(2)
        PUBLIC = Public(settings)
        port = settings["port"]
    elif public_mode.refuse_public_port(os.environ, PORT):
        print("Trang web thuong khong chay tren cong cong khai (%d)." % PORT)
        sys.exit(2)
    url = "http://127.0.0.1:%d" % port
    try:
        server = Server(("127.0.0.1", port), Handler)
    except OSError:
        print("Cong %d dang ban (trang web co the dang chay). Mo %s" % (port, url))
        if "--open" in sys.argv:
            webbrowser.open(url)
        return
    if PUBLIC is not None:
        server.start_reaper()
    MATLAB = Matlab(enabled="--no-matlab" not in sys.argv)
    SIM3D.start()
    if PUBLIC is not None:
        print("Che do cong khai tai " + url + " (ten: " + PUBLIC.name + "); da doc mat khau.", flush=True)
    else:
        print("Trang web INS/GPS dang chay tai " + url, flush=True)
    if MATLAB.status == "starting":
        print("Dang khoi dong MATLAB o che do nen (khoang 20 giay)...", flush=True)
    if "--open" in sys.argv:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
