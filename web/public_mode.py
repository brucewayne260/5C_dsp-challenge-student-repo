"""Chế độ công khai (giai đoạn 4): cài đặt, phiên đăng nhập, khoá tạm thời, giới hạn, kiểm Host/Origin.

Chỉ dùng thư viện chuẩn. Không có gì ở đây in, ghi hay trả về mật khẩu. Đồng hồ là hàm có thể thay
(`clock`), để kiểm thử không phải chờ. Quy tắc: xem docs/public-mode-guide.md và web/public_routes.md.
"""
import collections
import hashlib
import hmac
import os
import re
import secrets
import threading
import time

COOKIE = "__Host-insgps_session"
SESSION_MAX = 30
IDLE_S = 2 * 3600
ABSOLUTE_S = 12 * 3600
BODY_MAX = 5 * 1024 * 1024
LOGIN_BODY_MAX = 1024
PASSWORD_MIN, PASSWORD_MAX = 12, 256
CONNECTIONS_MAX = 64
HEADER_DEADLINE_S = 10
BODY_DEADLINE_S = 30
UPLOAD_ROWS_IMU, UPLOAD_ROWS_GPS, UPLOAD_SECONDS = 60000, 600, 600
WAITING_SESSIONS_MAX = 6
LIMITS = {"body_bytes": BODY_MAX, "login_body_bytes": LOGIN_BODY_MAX, "password_max_chars": PASSWORD_MAX,
          "upload_rows_imu": UPLOAD_ROWS_IMU, "upload_rows_gps": UPLOAD_ROWS_GPS, "upload_seconds": UPLOAD_SECONDS}

BUSY_SENTENCE = "Máy chủ đang bận vì nhiều người dùng cùng lúc. Hãy thử lại sau vài giây."
GENERAL_ERROR = "Máy chủ không làm được yêu cầu này. Hãy thử lại sau."


class SettingsError(Exception):
    """Một câu cho người dùng; máy chủ công khai không khởi động."""


# ---------------------------------------------------------------------------- cài đặt (10.10)
def _inside(path, folder):
    path = os.path.normcase(os.path.abspath(path))
    folder = os.path.normcase(os.path.abspath(folder))
    return path == folder or path.startswith(folder.rstrip("\\/") + os.sep)


def _first_line(raw, what):
    if len(raw) > 4096:
        raise SettingsError("File %s dài quá 4 KB." % what)
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise SettingsError("File %s phải ở dạng UTF-8." % what)
    line = text.split("\n", 1)[0]
    if line.endswith("\r"):
        line = line[:-1]
    return line


def check_password_text(text):
    if not (PASSWORD_MIN <= len(text) <= PASSWORD_MAX):
        raise SettingsError("Mật khẩu phải dài từ %d đến %d ký tự." % (PASSWORD_MIN, PASSWORD_MAX))
    if any(ord(c) < 32 or ord(c) == 127 for c in text):
        raise SettingsError("Mật khẩu có ký tự điều khiển.")
    return text


def read_password(env, home, project):
    """Mật khẩu từ INSGPS_PASSWORD_FILE (hoặc file mặc định) hoặc INSGPS_PASSWORD. Không bao giờ in nó."""
    file_var, direct = env.get("INSGPS_PASSWORD_FILE"), env.get("INSGPS_PASSWORD")
    if file_var and direct:
        raise SettingsError("Có cả INSGPS_PASSWORD_FILE và INSGPS_PASSWORD: không rõ dùng cái nào. Chỉ đặt một.")
    if direct is not None and not file_var:
        return check_password_text(direct)
    path = file_var or os.path.join(home or "", ".insgps", "mat_khau.txt")
    if not home and not file_var:
        raise SettingsError("Không tìm thấy thư mục người dùng để đọc file mật khẩu.")
    named = os.path.abspath(path)
    if _inside(named, project) or _inside(os.path.realpath(path), os.path.realpath(project)):
        raise SettingsError("File mật khẩu nằm trong thư mục dự án (%s): hãy để nó ngoài dự án." % os.path.basename(named))
    try:
        with open(path, "rb") as fh:
            raw = fh.read(4097)
    except OSError:
        raise SettingsError("Không đọc được file mật khẩu (%s)." % os.path.basename(named))
    return check_password_text(_first_line(raw, "mật khẩu"))


LABEL = re.compile(r"[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?")


def check_host_name(text):
    name = text.strip().lower()
    if name.endswith("."):
        name = name[:-1]
    labels = name.split(".")
    if len(name) > 253 or len(labels) < 2 or not all(LABEL.fullmatch(x) for x in labels) or labels[-1].isdigit():
        raise SettingsError("Tên công khai không phải tên miền hợp lệ (ví dụ máy.mạng.ts.net).")
    return name


def read_public_name(env, home):
    value = env.get("INSGPS_PUBLIC_HOST")
    if value is None:
        path = os.path.join(home or "", ".insgps", "ten_cong_khai.txt")
        try:
            with open(path, "rb") as fh:
                value = _first_line(fh.read(4097), "tên công khai")
        except OSError:
            raise SettingsError("Thiếu tên công khai: đặt INSGPS_PUBLIC_HOST hoặc file ten_cong_khai.txt.")
    return check_host_name(value)


def load_settings(env, home, project, normal_port):
    """Kiểm mọi cài đặt trước khi mở cổng và trước khi MATLAB khởi động. Lỗi nào cũng ném SettingsError."""
    text = env.get("INSGPS_PUBLIC_PORT", "8767")
    if not text.isdigit() or not 1024 <= int(text) <= 65535:
        raise SettingsError("INSGPS_PUBLIC_PORT phải là số từ 1024 đến 65535.")
    port = int(text)
    if port == normal_port:
        raise SettingsError("Cổng công khai trùng cổng của trang web thường.")
    return {"port": port, "password": read_password(env, home, project), "name": read_public_name(env, home)}


def refuse_public_port(env, normal_port):
    """Máy chủ thường không được chạy trên cổng công khai (cùng cài đặt)."""
    text = env.get("INSGPS_PUBLIC_PORT", "8767")
    return text.isdigit() and int(text) == normal_port


# ---------------------------------------------------------------------------- Host, Origin, next
def host_names(name, port):
    return {name, name + ":443", "127.0.0.1:%d" % port, "localhost:%d" % port}


def check_host(values, allowed):
    """(trạng thái, ) 200 nếu được; 400 thiếu/trùng/sai dạng; 403 tên khác. `values` là mọi dòng Host."""
    if len(values) != 1:
        return 400
    host = values[0].strip().lower()
    if not host or "@" in host or any(ord(c) < 33 or ord(c) == 127 for c in host) or "/" in host or "\\" in host:
        return 400
    if host.count(":") == 0 and host.endswith("."):
        host = host[:-1]
    elif host.count(":") == 1 and host.split(":")[0].endswith("."):
        head, tail = host.split(":")
        host = head[:-1] + ":" + tail
    return 200 if host in allowed else 403


def check_origin(values, name, port):
    allowed = {"https://" + name, "http://127.0.0.1:%d" % port, "http://localhost:%d" % port}
    return len(values) == 1 and values[0] in allowed


NEXT_CHARS = re.compile(r"[A-Za-z0-9/\-._~?=&%]{1,512}")
PERCENT = re.compile(r"%(?![0-9A-Fa-f]{2})")


def safe_next(raw):
    """Địa chỉ quay lại sau đăng nhập (mục 10.13); điều gì sai thì về "/"."""
    from urllib.parse import unquote
    if not isinstance(raw, str) or not NEXT_CHARS.fullmatch(raw) or PERCENT.search(raw):
        return "/"
    once = unquote(raw)
    if not once.startswith("/") or once.startswith("//") or once.startswith("/\\") or "\\" in once:
        return "/"
    if any(ord(c) < 32 or ord(c) == 127 for c in once) or re.search(r"%(2f|5c)", once, re.I):
        return "/"
    return raw


# ---------------------------------------------------------------------------- khoá tạm thời (10.3)
class Lockout:
    """Năm lần sai trong 10 phút (cửa sổ trượt) đóng đăng nhập 15 x 2^bậc phút (tối đa 120) cho mọi người."""

    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.lock = threading.Lock()
        self.fails = collections.deque()
        self.level = 0
        self.until = 0.0
        self.last = None            # lúc bắt đầu lần khoá gần nhất
        self.events = []            # (lúc, số lần khoá) để máy chủ in; không có chữ nào của lần thử

    def decide(self, correct):
        """Trả ("locked", giây còn lại) | ("ok", 0) | ("wrong", 0). Quyết định dưới một khoá."""
        with self.lock:
            now = self.clock()
            if now < self.until:
                return "locked", self.until - now
            if self.last is not None and now - self.last >= 86400 and self.level:
                self.level = 0
            if correct:
                return "ok", 0
            self.fails.append(now)
            while self.fails and now - self.fails[0] > 600:
                self.fails.popleft()
            if len(self.fails) >= 5:
                minutes = min(15 * 2 ** self.level, 120)
                self.until = now + minutes * 60
                self.last = now
                self.level += 1
                self.fails.clear()
                self.events.append((now, self.level, minutes))
            return "wrong", 0


def password_matches(given, expected):
    return hmac.compare_digest(hashlib.sha256(given.encode("utf-8")).digest(),
                               hashlib.sha256(expected.encode("utf-8")).digest())


# ---------------------------------------------------------------------------- phiên (10.4)
class Session:
    def __init__(self, token, sid, now):
        self.token, self.sid, self.created, self.last = token, sid, now, now
        self.client3d = None


class TooManySessions(Exception):
    pass


class Sessions:
    def __init__(self, clock=time.monotonic, on_end=None):
        self.clock = clock
        self.lock = threading.Lock()
        self.by_token = {}
        self.on_end = on_end or (lambda session: None)

    def _alive(self, session, now):
        return now - session.last < IDLE_S and now - session.created < ABSOLUTE_S

    def sweep(self):
        """Bỏ các phiên hết hạn; trả về chúng (để dọn file)."""
        now = self.clock()
        with self.lock:
            dead = [s for s in self.by_token.values() if not self._alive(s, now)]
            for s in dead:
                del self.by_token[s.token]
        for s in dead:
            self.on_end(s)
        return dead

    def login(self, old_token=None):
        self.sweep()
        if old_token:
            self.end(old_token)
        with self.lock:
            if len(self.by_token) >= SESSION_MAX:
                raise TooManySessions()
            token = secrets.token_urlsafe(32)
            session = Session(token, secrets.token_hex(8), self.clock())
            self.by_token[token] = session
            return session

    def lookup(self, token):
        now = self.clock()
        with self.lock:
            session = self.by_token.get(token) if token else None
            if session is None:
                return None
            if self._alive(session, now):
                return session
            del self.by_token[token]
        self.on_end(session)
        return None

    def touch(self, session):
        with self.lock:
            session.last = self.clock()

    def end(self, token):
        with self.lock:
            session = self.by_token.pop(token, None)
        if session is not None:
            self.on_end(session)
        return session

    def count(self):
        with self.lock:
            return len(self.by_token)


def session_token(cookie_headers):
    """Mã phiên trong các dòng Cookie; hai cookie phiên trở lên: coi như không có."""
    found = []
    for line in cookie_headers:
        for part in line.split(";"):
            name, _, value = part.strip().partition("=")
            if name == COOKIE:
                found.append(value)
    return found[0] if len(found) == 1 and found[0] else None


def cookie_header(token, clear=False):
    attrs = "Path=/; Secure; HttpOnly; SameSite=Strict"
    if clear:
        return "%s=; %s; Max-Age=0" % (COOKIE, attrs)
    return "%s=%s; %s" % (COOKIE, token, attrs)


# ---------------------------------------------------------------------------- giới hạn tốc độ
class Bucket:
    """Xô thẻ: `rate` thẻ mỗi giây, tối đa `burst`."""

    def __init__(self, rate, burst, clock=time.monotonic):
        self.rate, self.burst, self.clock = rate, burst, clock
        self.tokens, self.at = float(burst), None
        self.lock = threading.Lock()

    def take(self):
        with self.lock:
            now = self.clock()
            if self.at is not None:
                self.tokens = min(self.burst, self.tokens + (now - self.at) * self.rate)
            self.at = now
            if self.tokens >= 1:
                self.tokens -= 1
                return True
            return False


class SlidingCount:
    """Tối đa `count` lần trong `window` giây."""

    def __init__(self, count, window, clock=time.monotonic):
        self.count, self.window, self.clock = count, window, clock
        self.times = collections.deque()
        self.lock = threading.Lock()

    def take(self):
        with self.lock:
            now = self.clock()
            while self.times and now - self.times[0] >= self.window:
                self.times.popleft()
            if len(self.times) >= self.count:
                return False
            self.times.append(now)
            return True


# ---------------------------------------------------------------------------- chỗ MATLAB cho mỗi phiên (10.7)
class Replaced(Exception):
    pass


class Busy(Exception):
    pass


class Slots:
    """Mỗi phiên một việc MATLAB đang chạy và một việc chờ; việc mới hơn thay việc chờ (Replaced);
    tối đa 6 phiên đang chờ (Busy). Một phép so sánh (sweep) tính là việc đang chạy của phiên."""

    def __init__(self, waiting_max=WAITING_SESSIONS_MAX):
        self.cond = threading.Condition()
        self.waiting_max = waiting_max
        self.state = {}           # sid -> {"running": token|None, "waiting": token|None}
        self.cancelled = set()

    def _waiting_sessions(self):
        return sum(1 for s in self.state.values() if s["waiting"] is not None)

    def enter(self, sid):
        """Chặn đến khi việc này được chạy; trả về thẻ để gọi leave. Ném Replaced hoặc Busy."""
        token = object()
        with self.cond:
            slot = self.state.setdefault(sid, {"running": None, "waiting": None})
            if slot["running"] is None and slot["waiting"] is None:
                slot["running"] = token
                return token
            if slot["waiting"] is None and self._waiting_sessions() >= self.waiting_max:
                raise Busy()
            if slot["waiting"] is not None:
                self.cancelled.add(slot["waiting"])
            slot["waiting"] = token
            self.cond.notify_all()
            while True:
                if token in self.cancelled:
                    self.cancelled.discard(token)
                    raise Replaced()
                if slot["running"] is None and slot["waiting"] is token:
                    slot["running"], slot["waiting"] = token, None
                    return token
                self.cond.wait()

    def try_enter_exclusive(self, sid):
        """Cho sweep: chỉ vào được nếu phiên chưa có việc nào; không chờ."""
        token = object()
        with self.cond:
            slot = self.state.setdefault(sid, {"running": None, "waiting": None})
            if slot["running"] is not None or slot["waiting"] is not None:
                return None
            slot["running"] = token
            return token

    def leave(self, sid, token):
        with self.cond:
            slot = self.state.get(sid)
            if slot is not None and slot["running"] is token:
                slot["running"] = None
            if slot is not None and slot["running"] is None and slot["waiting"] is None:
                del self.state[sid]
            self.cond.notify_all()

    def drop(self, sid):
        """Phiên kết thúc: bỏ việc đang chờ của nó (việc đang chạy chạy nốt, kết quả bị bỏ)."""
        with self.cond:
            slot = self.state.get(sid)
            if slot is not None and slot["waiting"] is not None:
                self.cancelled.add(slot["waiting"])
                slot["waiting"] = None
            self.cond.notify_all()
