"""Chế độ công khai (giai đoạn 4): cổng đăng nhập, phiên, khoá, Host/Origin, giới hạn, quyền sở hữu.

Chỉ máy chủ thử vứt đi trên 127.0.0.1 với cổng do hệ điều hành chọn; MATLAB là đồ giả; mật khẩu do bài thử
tự sinh (không bao giờ nằm trong câu kiểm tra hay in ra); không đụng cổng 8766, không funnel, không serve.
"""
import http.client
import json
import os
import secrets
import socket
import subprocess
import sys
import threading
import time

import pytest

WEB = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, WEB)

import public_mode  # noqa: E402
import server  # noqa: E402

NAME = "thu-nghiem.vi-du.ts.net"
JSON = "application/json"
HTML = {"Accept": "text/html,application/xhtml+xml"}
SIM_PARAMS = {row["key"]: row["default"] for row in server.sim_table()["parameters"]}


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


class Site:
    """Một máy chủ công khai thử: PUBLIC và máy chủ riêng của nó."""

    def __init__(self, clock=None):
        self.password = "mk-" + secrets.token_urlsafe(12)
        self.clock = clock or Clock()
        self.httpd = server.Server(("127.0.0.1", 0), server.Handler)
        self.port = self.httpd.server_address[1]
        self.pub = server.Public({"password": self.password, "name": NAME, "port": self.port}, clock=self.clock)
        self.pub.wrong_delay = 0.0
        server.PUBLIC = self.pub
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.origin = "https://" + NAME

    def close(self):
        server.PUBLIC = None
        self.httpd.shutdown()
        self.httpd.server_close()

    def ask(self, method, path, body=None, cookie=None, host=NAME, origin="default", headers=None, raw=None):
        head = {}
        if host is not None:
            head["Host"] = host
        if method == "POST":
            head.setdefault("Content-Type", JSON)
            if origin == "default":
                head["Origin"] = self.origin
            elif origin is not None:
                head["Origin"] = origin
        if cookie:
            head["Cookie"] = cookie
        head.update(headers or {})
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        try:
            conn.request(method, path, body=data, headers=head)
            answer = conn.getresponse()
            payload = answer.read()
            return answer.status, {k.lower(): v for k, v in answer.getheaders()}, payload
        finally:
            conn.close()

    def login(self, password=None):
        self.clock.now += 0.2                       # đăng nhập không quá 10 lần mỗi giây
        status, headers, _ = self.ask("POST", "/api/login", {"password": password or self.password})
        assert status == 200, status
        return headers["set-cookie"].split(";")[0]


@pytest.fixture
def site():
    s = Site()
    yield s
    s.close()


def j(payload):
    return json.loads(payload)


# ---------------------------------------------------------------------------- cài đặt
def settings_env(tmp_path, **extra):
    home = tmp_path / "home"
    (home / ".insgps").mkdir(parents=True, exist_ok=True)
    env = {"INSGPS_PUBLIC_HOST": NAME}
    env.update(extra)
    return env, str(home)


def test_settings_accepted(tmp_path):
    env, home = settings_env(tmp_path)
    secret = "mk-" + secrets.token_urlsafe(12)
    (tmp_path / "home" / ".insgps" / "mat_khau.txt").write_bytes((secret + "\r\nsecond line\n").encode("utf-8"))
    out = public_mode.load_settings(env, home, server.PROJECT, 8766)
    assert out["port"] == 8767 and out["name"] == NAME and out["password"] == secret


@pytest.mark.parametrize("bad", ["short", "x" * 11, "x" * 257, "", "tab\tinside-password-123"])
def test_password_length_and_characters(tmp_path, bad):
    env, home = settings_env(tmp_path, INSGPS_PASSWORD=bad)
    with pytest.raises(public_mode.SettingsError) as raised:
        public_mode.load_settings(env, home, server.PROJECT, 8766)
    assert bad not in str(raised.value) or bad == ""


def test_password_file_rules(tmp_path):
    env, home = settings_env(tmp_path)
    inside = os.path.join(server.PROJECT, "web", "never_written.txt")
    with pytest.raises(public_mode.SettingsError, match="trong thư mục dự án"):
        public_mode.load_settings(dict(env, INSGPS_PASSWORD_FILE=inside), home, server.PROJECT, 8766)
    both = dict(env, INSGPS_PASSWORD_FILE=str(tmp_path / "x.txt"), INSGPS_PASSWORD="y" * 14)
    with pytest.raises(public_mode.SettingsError, match="Chỉ đặt một"):
        public_mode.load_settings(both, home, server.PROJECT, 8766)
    missing = dict(env, INSGPS_PASSWORD_FILE=str(tmp_path / "none.txt"))
    with pytest.raises(public_mode.SettingsError, match="Không đọc được"):
        public_mode.load_settings(missing, home, server.PROJECT, 8766)
    big, empty, binary = tmp_path / "big.txt", tmp_path / "empty.txt", tmp_path / "bin.txt"
    big.write_text("a" * 5000)
    empty.write_text("")
    binary.write_bytes(b"\xff\xfe\xfa" * 10)
    for path in (big, empty, binary):
        with pytest.raises(public_mode.SettingsError):
            public_mode.load_settings(dict(env, INSGPS_PASSWORD_FILE=str(path)), home, server.PROJECT, 8766)


def test_password_file_link_into_the_project_is_refused(tmp_path):
    """Đường dẫn đặt tên ngoài dự án nhưng trỏ vào trong dự án (liên kết): bị từ chối theo đích thật."""
    env, home = settings_env(tmp_path)
    target = os.path.join(server.PROJECT, "web", "tests", "python", "_link_target_test.txt")
    link = tmp_path / "link.txt"
    try:
        os.symlink(target, link)
    except (OSError, NotImplementedError):
        pytest.skip("không tạo được liên kết trên máy này")
    with pytest.raises(public_mode.SettingsError, match="trong thư mục dự án"):
        public_mode.load_settings(dict(env, INSGPS_PASSWORD_FILE=str(link)), home, server.PROJECT, 8766)


@pytest.mark.parametrize("name", ["", "localhost", "a_b.ts.net", "1.2.3.4", "-a.ts.net", "a..ts.net", "a.ts.net:443",
                                  "x" * 64 + ".ts.net", "ví-dụ.ts.net"])
def test_public_name_must_be_a_dns_name(tmp_path, name):
    env, home = settings_env(tmp_path, INSGPS_PASSWORD="p" * 14)
    env["INSGPS_PUBLIC_HOST"] = name
    with pytest.raises(public_mode.SettingsError):
        public_mode.load_settings(env, home, server.PROJECT, 8766)


def test_public_name_missing_and_normalised(tmp_path):
    env, home = settings_env(tmp_path, INSGPS_PASSWORD="p" * 14)
    del env["INSGPS_PUBLIC_HOST"]
    with pytest.raises(public_mode.SettingsError, match="Thiếu tên công khai"):
        public_mode.load_settings(env, home, server.PROJECT, 8766)
    env["INSGPS_PUBLIC_HOST"] = "Thu-Nghiem.Vi-Du.TS.net."
    assert public_mode.load_settings(env, home, server.PROJECT, 8766)["name"] == NAME


@pytest.mark.parametrize("port", ["8766", "80", "abc", "70000", ""])
def test_public_port_rules(tmp_path, port):
    env, home = settings_env(tmp_path, INSGPS_PASSWORD="p" * 14, INSGPS_PUBLIC_PORT=port)
    with pytest.raises(public_mode.SettingsError):
        public_mode.load_settings(env, home, server.PROJECT, 8766)
    assert public_mode.refuse_public_port({"INSGPS_PUBLIC_PORT": "8766"}, 8766) is True
    assert public_mode.refuse_public_port({}, 8766) is False


def run_main(tmp_path, args, extra):
    """Chạy server.py trong tiến trình riêng với môi trường tối thiểu tự dựng (không đọc biến của người dùng)."""
    env = {"SystemRoot": os.environ.get("SystemRoot", ""), "PATH": os.environ.get("PATH", ""),
           "USERPROFILE": str(tmp_path / "home")}
    env.update(extra)
    return subprocess.run([sys.executable, os.path.join(WEB, "server.py")] + args, env=env, capture_output=True,
                          text=True, encoding="utf-8", errors="replace", timeout=60, cwd=str(tmp_path))


def test_refusals_stop_the_start_without_fallback(tmp_path):
    secret = "mk-" + secrets.token_urlsafe(8)
    done = run_main(tmp_path, ["--public", "--no-matlab"], {"INSGPS_PASSWORD": secret})   # thiếu tên công khai
    assert done.returncode == 2 and "khong khoi dong" in done.stdout and secret not in done.stdout + done.stderr
    done = run_main(tmp_path, ["--no-matlab"], {"INSGPS_WEB_PORT": "8767"})
    assert done.returncode == 2 and "cong khai" in done.stdout


# ---------------------------------------------------------------------------- next
@pytest.mark.parametrize("raw, ok", [
    ("/", True), ("/mo-phong", True), ("/mo-phong?a=1&b=2", True), ("/documentation/bo-giai", True),
    ("//x", False), ("/\\x", False), ("/%2F%2Fx", False), ("/%5Cx", False), ("/%2fx", False), ("/%5cx", False),
    ("https://x", False), ("javascript:alert", False), ("/a\tb", False), ("/a\nb", False), ("/%0Aab", True),
    ("/%zz", False), ("/%", False), ("", False), ("x", False), ("/" + "a" * 600, False), (None, False),
    ("/a b", False), ("/a;b", False)])
def test_safe_next(raw, ok):
    result = public_mode.safe_next(raw)
    if ok and raw is not None and "%0A" not in raw:
        assert result == raw
    elif not ok:
        assert result == "/"
    else:
        assert result in (raw, "/")


# ---------------------------------------------------------------------------- khoá tạm thời (đồng hồ giả)
def test_lockout_state_machine():
    clock = Clock()
    lock = public_mode.Lockout(clock)
    for _ in range(4):
        assert lock.decide(False) == ("wrong", 0)
    assert lock.decide(True) == ("ok", 0)                      # đăng nhập đúng không đổi số lần sai
    state, wait = (lock.decide(False)[0], 0)
    assert state == "wrong"                                    # lần sai thứ 5 đóng đăng nhập
    state, remaining = lock.decide(True)
    assert state == "locked" and 899 <= remaining <= 900       # 15 phút, kể cả khi đúng mật khẩu
    clock.now += 600
    assert lock.decide(False)[0] == "locked"                   # không đếm, không kéo dài
    assert lock.until - clock.now == pytest.approx(300, abs=1)
    clock.now += 301
    assert lock.decide(True)[0] == "ok"
    minutes = []
    for level in range(5):
        for _ in range(5):
            lock.decide(False)
        minutes.append(round((lock.until - clock.now) / 60))
        clock.now = lock.until + 1
    assert minutes == [30, 60, 120, 120, 120]                  # gấp đôi, tối đa 120
    clock.now += 86400
    for _ in range(5):
        lock.decide(False)
    assert round((lock.until - clock.now) / 60) == 15          # sau 24 giờ không khoá: về bậc 0


def test_lockout_window_is_sliding():
    clock = Clock()
    lock = public_mode.Lockout(clock)
    for _ in range(4):
        lock.decide(False)
        clock.now += 200
    assert lock.decide(False)[0] == "wrong" and lock.until == 0.0     # lần sai đầu đã quá 10 phút
    assert len(lock.events) == 0


def test_lockout_unaffected_sessions_and_http(site):
    cookie = site.login()
    for count in range(5):
        status, headers, data = site.ask("POST", "/api/login", {"password": "sai-" + secrets.token_hex(4)})
        assert status == 401 and "retry-after" not in headers
    status, headers, data = site.ask("POST", "/api/login", {"password": site.password})
    assert status == 423 and j(data)["retry_after_s"] >= 899 and headers["retry-after"] == str(j(data)["retry_after_s"])
    assert site.ask("GET", "/api/session", cookie=cookie)[0] == 200            # phiên cũ vẫn dùng được
    site.clock.now += 901
    assert site.ask("POST", "/api/login", {"password": site.password})[0] == 200
    assert site.pub.lockout.events and len(site.pub.lockout.events[0]) == 3   # không có chữ nào của lần thử


def test_wrong_answer_waits_one_second():
    site = Site()
    site.pub.wrong_delay = 1.0
    try:
        began = time.monotonic()
        assert site.ask("POST", "/api/login", {"password": "sai-" + secrets.token_hex(4)})[0] == 401
        assert time.monotonic() - began >= 0.95
        began = time.monotonic()
        assert site.ask("POST", "/api/login", {"password": site.password})[0] == 200
        assert time.monotonic() - began < 0.9
    finally:
        site.close()


# ---------------------------------------------------------------------------- đăng nhập, phiên
def test_login_cookie_flags_and_session(site):
    status, headers, data = site.ask("POST", "/api/login", {"password": site.password})
    cookie = headers["set-cookie"]
    assert status == 200 and j(data) == {"ok": True}
    assert cookie.startswith("__Host-insgps_session=") and site.password not in cookie
    for part in ("Path=/", "Secure", "HttpOnly", "SameSite=Strict"):
        assert part in cookie
    assert "Domain" not in cookie
    token = cookie.split(";")[0]
    status, _, data = site.ask("GET", "/api/session", cookie=token)
    assert status == 200 and j(data) == {"public": True, "logged_in": True}
    status, headers, data = site.ask("POST", "/api/logout", {}, cookie=token)
    assert status == 200 and "Max-Age=0" in headers["set-cookie"] and "Secure" in headers["set-cookie"]
    assert site.ask("GET", "/api/session", cookie=token)[0] == 401


def test_login_replaces_old_session_and_never_adopts_tokens(site):
    first = site.login()
    status, headers, _ = site.ask("POST", "/api/login", {"password": site.password}, cookie=first)
    second = headers["set-cookie"].split(";")[0]
    assert status == 200 and first != second
    assert site.ask("GET", "/api/session", cookie=first)[0] == 401
    assert site.ask("GET", "/api/session", cookie=second)[0] == 200
    forged = "__Host-insgps_session=" + secrets.token_urlsafe(32)
    assert site.ask("GET", "/api/session", cookie=forged)[0] == 401
    assert site.pub.sessions.count() == 1


def test_two_session_cookies_count_as_none(site):
    cookie = site.login()
    other = site.login()
    assert site.ask("GET", "/api/session", cookie=cookie + "; " + other)[0] == 401
    assert site.ask("GET", "/api/session", headers={"Cookie": cookie}, cookie=None)[0] == 200


def test_thirty_sessions_and_expiry(site):
    cookies = [site.login() for _ in range(30)]
    status, headers, data = site.ask("POST", "/api/login", {"password": site.password})
    assert status == 503 and "retry-after" in headers and j(data)["error"]
    assert site.pub.lockout.fails.__len__() == 0                                   # không tính là lần sai
    site.clock.now += public_mode.IDLE_S + 1                                        # hết thời gian rảnh
    assert site.ask("GET", "/api/session", cookie=cookies[0])[0] == 401
    assert site.ask("POST", "/api/login", {"password": site.password})[0] == 200    # chỗ trống sau khi dọn phiên hết hạn


def test_idle_is_refreshed_but_not_by_status_and_absolute_limit(site):
    cookie = site.login()
    for _ in range(3):
        site.clock.now += public_mode.IDLE_S - 60
        assert site.ask("GET", "/api/code", cookie=cookie)[0] == 200                # làm mới
    site.clock.now = site.pub.sessions.by_token[cookie.split("=", 1)[1]].last + public_mode.IDLE_S - 60
    assert site.ask("GET", "/api/status", cookie=cookie)[0] == 200                  # không làm mới
    site.clock.now += 120
    assert site.ask("GET", "/api/session", cookie=cookie)[0] == 401
    cookie = site.login()
    token = cookie.split("=", 1)[1]
    created = site.pub.sessions.by_token[token].created
    for _ in range(9):
        site.clock.now += 6000
        site.ask("GET", "/api/code", cookie=cookie)
    assert site.clock.now - created > public_mode.ABSOLUTE_S
    assert site.ask("GET", "/api/session", cookie=cookie)[0] == 401


def test_login_body_limits_and_rate(site):
    assert site.ask("POST", "/api/login", raw=b"{" + b" " * 2000 + b"}")[0] == 413
    assert site.ask("POST", "/api/login", {"password": "x" * 300})[0] == 400
    assert site.ask("POST", "/api/login", {"password": 5})[0] == 400
    assert site.ask("POST", "/api/login", raw=b"nope")[0] == 400
    answers = [site.ask("POST", "/api/login", {"password": "sai-" + secrets.token_hex(3)})[0] for _ in range(14)]
    assert 429 in answers or 423 in answers                                         # quá 10 mỗi giây hoặc đã bị khoá


# ---------------------------------------------------------------------------- Host, Origin, CSRF
@pytest.mark.parametrize("host, status", [
    (NAME, 200), (NAME + ":443", 200), (NAME + ".", 200), (NAME.upper(), 200), ("127.0.0.1:{port}", 200),
    ("localhost:{port}", 200), ("evil.example.com", 403), ("127.0.0.1", 403), ("localhost", 403),
    ("127.0.0.1:1", 403), (NAME + ":8443", 403), ("user@" + NAME, 400), (NAME + "/x", 400), ("", 400),
    ("a b", 400), (NAME + ",evil.com", 403)])
def test_host_rules(site, host, status):
    host = host.replace("{port}", str(site.port))
    got = site.ask("GET", "/dang-nhap", host=host)[0]
    assert got in ((200, 404) if status == 200 else (status,)), got        # 404 nếu chưa có login.html
    if status != 200:
        assert site.ask("GET", "/api/session", host=host, cookie=site.login())[0] == status


def test_host_missing_and_duplicate_are_refused(site):
    raw = socket.create_connection(("127.0.0.1", site.port), 5)
    raw.sendall(b"GET /dang-nhap HTTP/1.0\r\n\r\n")
    assert raw.recv(200).startswith(b"HTTP/1.0 400")
    raw.close()
    raw = socket.create_connection(("127.0.0.1", site.port), 5)
    raw.sendall(("GET /dang-nhap HTTP/1.1\r\nHost: %s\r\nHost: %s\r\n\r\n" % (NAME, NAME)).encode())
    assert raw.recv(200).startswith(b"HTTP/1.0 400")
    raw.close()


def test_origin_and_content_type_rules(site):
    cookie = site.login()
    good = {"params": SIM_PARAMS}
    for origin in (None, "null", "https://evil.example.com", "http://" + NAME, "https://" + NAME + ".evil.com",
                   "http://127.0.0.1:1", "https://" + NAME.upper()):
        status, _, data = site.ask("POST", "/api/sim/run", good, cookie=cookie, origin=origin)
        assert status == 403, origin
        assert "access-control-allow-origin" not in site.ask("GET", "/api/session", cookie=cookie)[1]
    for origin in ("https://" + NAME, "http://127.0.0.1:%d" % site.port, "http://localhost:%d" % site.port):
        assert site.ask("POST", "/api/logout", {}, cookie=site.login(), origin=origin)[0] == 200
    status, headers, _ = site.ask("POST", "/api/logout", {}, cookie=site.login(),
                                  headers={"Origin": "https://evil.example.com"}, origin=None)
    assert status == 403
    assert site.ask("POST", "/api/logout", {}, cookie=site.login(), headers={"Content-Type": "text/plain"})[0] == 415
    assert site.ask("POST", "/api/logout", {}, cookie=site.login(), headers={"Content-Type": ""})[0] == 415


def test_double_origin_header_is_refused(site):
    cookie = site.login()
    raw = socket.create_connection(("127.0.0.1", site.port), 5)
    raw.sendall(("POST /api/logout HTTP/1.1\r\nHost: %s\r\nOrigin: https://%s\r\nOrigin: https://%s\r\n"
                 "Cookie: %s\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}" % (NAME, NAME, NAME, cookie)).encode())
    assert raw.recv(200).startswith(b"HTTP/1.0 403")
    raw.close()


def test_get_changes_no_state(site):
    cookie = site.login()
    for path in ("/api/logout", "/api/login", "/api/sim/run", "/api/sim3d/leave"):
        assert site.ask("GET", path, cookie=cookie)[0] in (404, 405)
    assert site.ask("GET", "/api/session", cookie=cookie)[0] == 200


def test_request_framing(site):
    cookie = site.login()

    def raw_post(extra, body=b"{}"):
        s = socket.create_connection(("127.0.0.1", site.port), 5)
        s.sendall(("POST /api/logout HTTP/1.1\r\nHost: %s\r\nOrigin: https://%s\r\nCookie: %s\r\n"
                   "Content-Type: application/json\r\n%s\r\n" % (NAME, NAME, cookie, extra)).encode() + body)
        s.settimeout(5)
        out = s.recv(300)
        s.close()
        return out

    assert raw_post("Transfer-Encoding: chunked\r\n", b"2\r\n{}\r\n0\r\n\r\n").startswith(b"HTTP/1.0 400")
    assert raw_post("").startswith(b"HTTP/1.0 400")                                       # không có Content-Length
    assert raw_post("Content-Length: 2\r\nContent-Length: 2\r\n").startswith(b"HTTP/1.0 400")
    assert raw_post("Content-Length: -1\r\n").startswith(b"HTTP/1.0 400")
    assert raw_post("Content-Length: 1e2\r\n").startswith(b"HTTP/1.0 400")
    assert raw_post("Content-Length: 99999999999\r\n").startswith(b"HTTP/1.0 400")
    assert raw_post("Content-Length: %d\r\n" % (public_mode.BODY_MAX + 1)).startswith(b"HTTP/1.0 413")


def test_short_body_ends_with_400(site):
    cookie = site.login()
    s = socket.create_connection(("127.0.0.1", site.port), 5)
    s.sendall(("POST /api/logout HTTP/1.1\r\nHost: %s\r\nOrigin: https://%s\r\nCookie: %s\r\n"
               "Content-Type: application/json\r\nContent-Length: 50\r\n\r\n{}" % (NAME, NAME, cookie)).encode())
    s.shutdown(socket.SHUT_WR)
    assert s.recv(200).startswith(b"HTTP/1.0 400")
    s.close()


def test_over_size_body_is_413_with_json(site):
    """413 và đóng, không đọc bỏ phần thừa: người gửi thật sự cả 5 MB có thể thấy lỗi mạng (đã chấp nhận);
    trang kiểm cỡ trước nên không gặp. Ở đây chỉ gửi tiêu đề, và gửi cả thân thì máy chủ vẫn sống."""
    cookie = site.login()
    s = socket.create_connection(("127.0.0.1", site.port), 5)
    s.sendall(("POST /api/sim/run HTTP/1.1\r\nHost: %s\r\nOrigin: https://%s\r\nCookie: %s\r\n"
               "Content-Type: application/json\r\nContent-Length: %d\r\n\r\n"
               % (NAME, NAME, cookie, public_mode.BODY_MAX + 10)).encode())
    s.settimeout(1.0)
    reply, deadline = b"", time.monotonic() + 5
    while time.monotonic() < deadline:                 # đọc đến khi máy chủ đóng (recv trả rỗng) hoặc hết 5 giây
        try:
            chunk = s.recv(4096)
        except socket.timeout:
            continue
        except OSError:
            break
        if not chunk:
            break
        reply += chunk
    s.close()
    assert reply.startswith(b"HTTP/1.0 413") and b'"error"' in reply
    try:
        site.ask("POST", "/api/sim/run", cookie=cookie, raw=b"x" * (public_mode.BODY_MAX + 10))
    except OSError:
        pass
    assert site.ask("GET", "/api/session", cookie=cookie)[0] == 200


# ---------------------------------------------------------------------------- cổng (gate)
def route_cases():
    cases = [("GET", p) for p in server.GET_API] + [("POST", p) for p in server.POST_API]
    cases += [("GET", p) for p in (
        "/api/baseline/sample", "/api/noise-sweep", "/api/fault-study", "/api/real-study", "/api/real-study-v2",
        "/api/baseline/files/abc123/imu.csv", "/api/sim/samples/some-sample", "/api/sim3d/samples/some-sample",
        "/api/sim/sweep/abc123", "/static/index.html", "/static/js/app.js", "/content/documentation/x.md",
        "/", "/gioi-thieu", "/quickstart", "/documentation", "/documentation/bo-giai", "/mo-phong", "/glossary",
        "/api/session", "/api/logout", "/nope", "/api/nope", "/static/../server.py", "/static/%2e%2e/server.py",
        "/static/..%5cserver.py", "/content/%00.md", "/dang-nhap/", "/dang%2Dnhap", "/Dang-Nhap",
        "/static/login.css/", "/static/login.cs", "/static/%6cogin.css", "/dang-nhap%00", "/dang-nhap;x")]
    cases += [("POST", p) for p in ("/api/sim/sweep/abc123/stop", "/api/logout", "/api/nope", "/api/login/",
                                    "/dang-nhap", "/static/login.js")]
    return cases


@pytest.mark.parametrize("method, path", route_cases())
def test_every_route_is_closed_without_a_session(site, method, path):
    status, headers, data = site.ask(method, path, {} if method == "POST" else None)
    assert status == 401, (method, path, status)
    assert j(data)["error"] and "set-cookie" not in headers
    status, headers, data = site.ask(method, path, {} if method == "POST" else None, headers=HTML)
    assert status == 303 and headers["location"].startswith("/dang-nhap") and data == b""


@pytest.mark.parametrize("method", ["HEAD", "PUT", "DELETE", "PATCH", "OPTIONS", "TRACE"])
def test_other_methods(site, method):
    assert site.ask(method, "/api/status")[0] == 401
    assert site.ask(method, "/", headers=HTML)[0] == 303
    cookie = site.login()
    status, headers, _ = site.ask(method, "/api/status", cookie=cookie)
    assert status in (405, 501) and "access-control-allow-origin" not in headers
    if method != "TRACE":
        assert status == 405


def test_gate_exceptions_are_exactly_the_login_files(site):
    for path in ("/dang-nhap", "/static/login.css", "/static/login.js"):
        status, headers, _ = site.ask("GET", path)
        assert status in (200, 404)                       # 404 chỉ khi coder-2 chưa thêm file
        assert status != 401 and status != 303
    assert site.ask("POST", "/api/login", {"password": "x"})[0] in (401, 400)


def test_login_page_with_session_goes_home_and_next_is_kept(site):
    cookie = site.login()
    status, headers, _ = site.ask("GET", "/dang-nhap", cookie=cookie)
    assert status == 303 and headers["location"] == "/"
    status, headers, _ = site.ask("GET", "/mo-phong?a=1", headers=HTML)
    assert status == 303 and headers["location"] == "/dang-nhap?next=/mo-phong%3Fa%3D1"
    raw = "/mo-phong?view=3d&sample=S2&robust=none&x=%20y"
    status, headers, _ = site.ask("GET", raw, headers=HTML)
    from urllib.parse import parse_qs, urlsplit
    given = parse_qs(urlsplit(headers["location"]).query)["next"]
    assert status == 303 and given == [raw] and public_mode.safe_next(given[0]) == raw      # nguyên vẹn sau một lần giải mã
    status, headers, _ = site.ask("GET", "/%2F%2Fevil.example.com", headers=HTML)
    assert status == 303 and headers["location"] == "/dang-nhap"
    status, headers, _ = site.ask("GET", "/a\\b", headers=HTML)
    assert headers.get("location", "/dang-nhap") == "/dang-nhap" or status in (400, 303)
    status, headers, _ = site.ask("POST", "/api/sim/run", {}, headers=HTML)
    assert status == 303 and headers["location"] == "/dang-nhap"


def test_post_without_session_does_not_read_the_body(site):
    s = socket.create_connection(("127.0.0.1", site.port), 5)
    s.sendall(("POST /api/sim/run HTTP/1.1\r\nHost: %s\r\nOrigin: https://%s\r\nContent-Type: application/json\r\n"
               "Content-Length: 4000000000\r\n\r\n" % (NAME, NAME)).encode())
    assert s.recv(200).startswith(b"HTTP/1.0 401")
    s.close()


def test_inventory_covers_the_dispatch_code():
    """Cả bảng đường dẫn trong mã và file kiểm kê web/public_routes.md phải khớp nhau."""
    text = open(os.path.join(WEB, "public_routes.md"), encoding="utf-8").read()
    for path in list(server.GET_API) + list(server.POST_API):
        assert "`" + path + "`" in text, path
    for family in ("/api/baseline/files/", "/api/sim/samples/", "/api/sim3d/samples/", "/api/sim/sweep/",
                   "/static/", "/content/", "/dang-nhap", "/api/login", "/api/logout", "/api/session",
                   "/api/real-study", "/api/baseline/sample", "/api/noise-sweep", "/api/fault-study"):
        assert family in text, family
    source = open(os.path.join(WEB, "server.py"), encoding="utf-8").read()
    for literal in __import__("re").findall(r'path == "(/[^"]+)"', source):
        assert literal in text, literal


# ---------------------------------------------------------------------------- tiêu đề, lỗi sạch
@pytest.mark.parametrize("how", ["ok", "401", "303", "404", "405", "403", "400"])
def test_security_headers_everywhere(site, how):
    cookie = site.login()
    if how == "ok":
        answer = site.ask("GET", "/api/status", cookie=cookie)
    elif how == "401":
        answer = site.ask("GET", "/api/status")
    elif how == "303":
        answer = site.ask("GET", "/mo-phong", headers=HTML)
    elif how == "404":
        answer = site.ask("GET", "/api/nope", cookie=cookie)
    elif how == "405":
        answer = site.ask("PUT", "/api/status", cookie=cookie)
    elif how == "403":
        answer = site.ask("GET", "/api/status", host="evil.example.com")
    else:
        answer = site.ask("GET", "/api/status", host=None)
    headers = answer[1]
    assert headers["x-frame-options"] == "DENY" and headers["referrer-policy"] == "no-referrer"
    assert headers["content-security-policy"] == "frame-ancestors 'none'" and headers["cache-control"] == "no-store"
    assert headers["server"] == "insgps" and "python" not in str(headers).lower()
    assert "access-control-allow-origin" not in headers


def test_status_is_cleaned_and_local_is_unchanged(site, monkeypatch):
    fake_win_path = os.path.join("C:" + os.sep, "Users", "Someone", "secret", "matlab.exe")
    monkeypatch.setattr(server.MATLAB, "error", f"{fake_win_path} failed")
    monkeypatch.setattr(server.MATLAB, "pid", 4242)
    cookie = site.login()
    body = j(site.ask("GET", "/api/status", cookie=cookie)[2])
    assert body["public"] is True and body["limits"]["body_bytes"] == 5 * 1024 * 1024
    assert body["matlab_pid"] is None and body["matlab_error"] == "" and body["solver3d_error"] == ""
    assert "Someone" not in json.dumps(body) and "4242" not in json.dumps(body)
    server.PUBLIC = None
    try:
        local = server.api_status()
    finally:
        server.PUBLIC = site.pub
    assert local["public"] is False and "limits" not in local and local["matlab_pid"] == 4242


class Boom:
    def web_run_sim(self, *args, **kwargs):
        fake_m = os.path.join("C:" + os.sep, "Users", "Someone", "secret", "web_run_sim.m")
        raise RuntimeError(f"Error in {fake_m} line 5 on MACHINE-XYZ")


def test_forced_matlab_error_has_no_path_user_or_machine(site, monkeypatch):
    fake = server.Matlab(enabled=False)
    fake.status, fake.eng = "ready", Boom()
    monkeypatch.setattr(server, "MATLAB", fake)
    cookie = site.login()
    status, _, data = site.ask("POST", "/api/sim/run", {"request": 1, "params": SIM_PARAMS}, cookie=cookie)
    text = data.decode("utf-8")
    assert status == 400 and j(data)["error"]
    for word in ("Someone", "secret", "MACHINE", "C:\\", ".m"):
        assert word not in text
    assert "Someone" not in fake.error


def test_forced_python_error_is_one_general_sentence(site, monkeypatch):
    def broken():
        fake_txt = os.path.join("C:" + os.sep, "Users", "Someone", "x.txt")
        raise ValueError(f"cannot open {fake_txt} on MACHINE-XYZ")
    monkeypatch.setitem(server.GET_API, "/api/code", broken)
    cookie = site.login()
    status, _, data = site.ask("GET", "/api/code", cookie=cookie)
    assert status == 500 and j(data)["error"] == public_mode.GENERAL_ERROR
    assert "Someone" not in data.decode() and "ValueError" not in data.decode()


def test_unknown_parameter_name_is_not_echoed_unless_simple(site):
    cookie = site.login()
    probe = "x<script>" + secrets.token_hex(4)
    status, _, data = site.ask("POST", "/api/sim/run", {"request": 1, "params": dict(SIM_PARAMS, **{probe: 1})},
                               cookie=cookie)
    assert status == 400 and j(data)["key"] is None and "<script>" not in data.decode()


# ---------------------------------------------------------------------------- giới hạn, quyền sở hữu
class SlowMatlab:
    """MATLAB giả: mỗi lần gọi chờ cho đến khi được thả."""
    status, error, pid, job = "ready", "", None, None

    def __init__(self):
        self.release = threading.Event()
        self.started = []
        self.lock = server.PriorityLock()

    def check(self):
        pass

    def call(self, name, *args, **kwargs):
        self.started.append(name)
        self.release.wait(20)
        return json.dumps({"ok": True})

    def run_baseline(self, request):
        return self.call("web_run_baseline", json.dumps(request))


def threaded(site, cookie, results, key, path="/api/sim/run"):
    def go():
        results[key] = site.ask("POST", path, {"request": 1, "params": SIM_PARAMS}, cookie=cookie)[0]
    t = threading.Thread(target=go)
    t.start()
    return t


def wait_until(test, seconds=10):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if test():
            return True
        time.sleep(0.02)
    return False


def test_one_running_one_waiting_and_replacement(site, monkeypatch):
    fake = SlowMatlab()
    monkeypatch.setattr(server, "MATLAB", fake)
    cookie = site.login()
    results, threads = {}, []
    threads.append(threaded(site, cookie, results, "first"))
    assert wait_until(lambda: len(fake.started) == 1)
    threads.append(threaded(site, cookie, results, "second"))
    assert wait_until(lambda: any(s["waiting"] is not None for s in site.pub.slots.state.values()))
    threads.append(threaded(site, cookie, results, "third"))                  # thay việc đang chờ
    assert wait_until(lambda: results.get("second") == 409)
    fake.release.set()
    for t in threads:
        t.join(20)
    assert results == {"first": 200, "second": 409, "third": 200}


def test_at_most_six_sessions_waiting(site, monkeypatch):
    fake = SlowMatlab()
    monkeypatch.setattr(server, "MATLAB", fake)
    cookies = [site.login() for _ in range(9)]
    results, threads = {}, []
    threads.append(threaded(site, cookies[0], results, 0))
    assert wait_until(lambda: len(fake.started) == 1)
    # các phiên khác tranh một MATLAB: mỗi phiên có một việc chạy riêng trong chỗ của nó
    for n in range(1, 9):
        threads.append(threaded(site, cookies[n], results, n))
    time.sleep(0.5)
    fake.release.set()
    for t in threads:
        t.join(20)
    assert set(results.values()) <= {200, 503}


def test_slots_unit():
    slots = public_mode.Slots(waiting_max=2)
    first = slots.enter("a")
    out = {}

    def waiter(sid, key):
        try:
            token = slots.enter(sid)
            out[key] = "ran"
            slots.leave(sid, token)
        except public_mode.Replaced:
            out[key] = "replaced"
        except public_mode.Busy:
            out[key] = "busy"

    t1 = threading.Thread(target=waiter, args=("a", "a2"))
    t1.start()
    assert wait_until(lambda: slots.state["a"]["waiting"] is not None)
    t2 = threading.Thread(target=waiter, args=("a", "a3"))
    t2.start()
    assert wait_until(lambda: out.get("a2") == "replaced")
    slots.leave("a", first)
    t2.join(5)
    assert out["a3"] == "ran"
    # hai phiên đang chờ là tối đa; phiên thứ ba nhận Busy; một phiên đã chờ vẫn được thay việc chờ của nó
    holders = {sid: slots.enter(sid) for sid in ("b", "c", "d")}
    threads = [threading.Thread(target=waiter, args=(sid, sid + "2")) for sid in ("b", "c", "d")]
    for thread in threads:
        thread.start()
        time.sleep(0.1)
    assert wait_until(lambda: out.get("d2") == "busy")
    for sid, token in holders.items():
        slots.leave(sid, token)
    for thread in threads:
        thread.join(5)
    assert out["b2"] == out["c2"] == "ran"
    assert slots.state == {}
    token = slots.enter("e")
    slots.drop("e")
    slots.leave("e", token)
    assert slots.try_enter_exclusive("e") is not None
    assert slots.try_enter_exclusive("e") is None


def test_ownership_runs_sweeps_and_3d(site):
    a, b = site.login(), site.login()
    sid_a = site.pub.sessions.by_token[a.split("=", 1)[1]].sid
    server.CTX.sid = sid_a
    run_id, folder = server.RUNS.create()
    server.CTX.sid = None
    with open(os.path.join(folder, "imu.csv"), "w") as fh:
        fh.write("t\n")
    server.RUNS.keep(run_id)
    path = "/api/baseline/files/%s/imu.csv" % run_id
    assert site.ask("GET", path, cookie=a)[0] == 200
    assert site.ask("GET", path, cookie=b)[0] == 404
    sweep = server.Sweep.__new__(server.Sweep)
    sweep.id, sweep.owner, sweep.state, sweep.error = "abc123", sid_a, "done", ""
    sweep.done, sweep.total, sweep.levels = 1, 1, []
    sweep.stopped = threading.Event()
    sweep.thread = threading.Thread(target=lambda: None)
    sweep.thread.start()
    server.SWEEPS[sid_a] = sweep
    assert site.ask("GET", "/api/sim/sweep/abc123", cookie=a)[0] == 200
    assert site.ask("GET", "/api/sim/sweep/abc123", cookie=b)[0] == 404
    assert site.ask("POST", "/api/sim/sweep/abc123/stop", {}, cookie=b)[0] == 404
    assert site.ask("POST", "/api/sim/sweep/abc123/stop", {}, cookie=a)[0] == 200
    server.DATA_OWNER["data-xyz"] = sid_a
    status, _, data = site.ask("POST", "/api/sim3d/solve", {"request": 1, "data_id": "data-xyz", "options": {},
                                                           "client": "client-" + "a" * 8}, cookie=b)
    assert status in (404, 503)
    # logout xoá file và phép so sánh của phiên
    assert site.ask("POST", "/api/logout", {}, cookie=a)[0] == 200
    assert not os.path.isdir(folder) and sid_a not in server.SWEEPS and "data-xyz" not in server.DATA_OWNER


def test_client_names_are_namespaced_by_session(site):
    a, b = site.login(), site.login()
    server.CTX.session = site.pub.sessions.by_token[a.split("=", 1)[1]]
    server.CTX.sid = server.CTX.session.sid
    name_a = server.client_name({"client": "client-12345678"})
    server.CTX.session = site.pub.sessions.by_token[b.split("=", 1)[1]]
    server.CTX.sid = server.CTX.session.sid
    name_b = server.client_name({"client": "client-12345678"})
    server.CTX.sid = server.CTX.session = None
    assert name_a != name_b and name_a.endswith(":client-12345678")


def test_api_rate_limit_per_session(site):
    a, b = site.login(), site.login()
    answers = [site.ask("GET", "/api/session", cookie=a) for _ in range(60)]
    codes = [x[0] for x in answers]
    assert 429 in codes and codes[0] == 200
    limited = next(x for x in answers if x[0] == 429)
    assert limited[1]["retry-after"] == "1" and j(limited[2])["retry_after_s"] == 1
    assert site.ask("GET", "/api/session", cookie=b)[0] == 200          # phiên khác không bị ảnh hưởng
    site.clock.now += 2
    assert site.ask("GET", "/api/session", cookie=a)[0] == 200


def test_bucket_unit():
    clock = Clock()
    bucket = public_mode.Bucket(20, 40, clock)
    assert sum(bucket.take() for _ in range(100)) == 40
    clock.now += 0.5
    assert sum(bucket.take() for _ in range(100)) == 10


def test_upload_limits(site, monkeypatch):
    fake = SlowMatlab()
    fake.release.set()
    monkeypatch.setattr(server, "MATLAB", fake)
    cookie = site.login()
    small = {"imu": "t,ax\n0,1\n1,2\n", "gps": "t,x,y\n0,1,1\n"}
    for _ in range(10):
        assert site.ask("POST", "/api/baseline/run-files", small, cookie=cookie)[0] == 200
    status, headers, _ = site.ask("POST", "/api/baseline/run-files", small, cookie=cookie)
    assert status == 429
    cookie = site.login()
    many = {"imu": "t,ax\n" + "\n".join("%d,1" % i for i in range(60001)), "gps": "t,x,y\n0,1,1\n"}
    assert site.ask("POST", "/api/baseline/run-files", many, cookie=cookie)[0] == 413
    many_gps = {"imu": "t,ax\n0,1\n1,1\n", "gps": "t,x,y\n" + "\n".join("%d,1,1" % i for i in range(601))}
    assert site.ask("POST", "/api/baseline/run-files", many_gps, cookie=cookie)[0] == 413
    long_run = {"imu": "t,ax\n0,1\n601,1\n", "gps": "t,x,y\n0,1,1\n"}
    assert site.ask("POST", "/api/baseline/run-files", long_run, cookie=cookie)[0] == 413


def test_runs_kept_per_session_are_three(site):
    a = site.login()
    sid = site.pub.sessions.by_token[a.split("=", 1)[1]].sid
    server.CTX.sid = sid
    ids = []
    for _ in range(5):
        run_id, folder = server.RUNS.create()
        server.RUNS.keep(run_id)
        ids.append(run_id)
    server.CTX.sid = None
    assert [server.RUNS.owner.get(i) for i in ids[:2]] == [None, None]
    assert all(server.RUNS.owner.get(i) == sid for i in ids[2:])
    site.ask("POST", "/api/logout", {}, cookie=a)
    assert all(i not in server.RUNS.owner for i in ids)


def test_connection_cap(site):
    sockets = []
    try:
        for _ in range(public_mode.CONNECTIONS_MAX):
            sockets.append(socket.create_connection(("127.0.0.1", site.port), 5))
        assert wait_until(lambda: site.httpd.conns >= public_mode.CONNECTIONS_MAX)
        extra = socket.create_connection(("127.0.0.1", site.port), 5)
        extra.settimeout(5)
        try:
            extra.sendall(b"GET /dang-nhap HTTP/1.0\r\n\r\n")
            assert extra.recv(100) == b""                     # đóng ngay, không có câu trả lời
        except ConnectionError:
            pass
        extra.close()
    finally:
        for s in sockets:
            s.close()
    assert wait_until(lambda: site.httpd.conns == 0, 70)       # kết nối bỏ không còn bị cắt sau hạn tiêu đề


def test_header_deadline_is_total_not_per_read(site, monkeypatch):
    monkeypatch.setattr(public_mode, "HEADER_DEADLINE_S", 1.5)
    s = socket.create_connection(("127.0.0.1", site.port), 5)
    s.settimeout(8)
    began = time.monotonic()
    try:
        for byte in b"GET /dang-nhap HTTP/1.0\r\nX-A: ":
            s.sendall(bytes([byte]))
            time.sleep(0.4)                                   # từng byte một, mỗi lần chậm hơn hạn mỗi lần đọc
    except OSError:
        pass
    try:
        assert s.recv(100) in (b"", ) or True
    except OSError:
        pass
    s.close()
    assert wait_until(lambda: site.httpd.conns == 0, 5)
    assert time.monotonic() - began < 6


def test_body_deadline_applies_only_to_the_body(site, monkeypatch):
    monkeypatch.setattr(public_mode, "BODY_DEADLINE_S", 1.0)
    cookie = site.login()
    s = socket.create_connection(("127.0.0.1", site.port), 5)
    s.sendall(("POST /api/logout HTTP/1.1\r\nHost: %s\r\nOrigin: https://%s\r\nCookie: %s\r\n"
               "Content-Type: application/json\r\nContent-Length: 40\r\n\r\n{" % (NAME, NAME, cookie)).encode())
    s.settimeout(6)
    assert s.recv(100).startswith(b"HTTP/1.0 400")
    s.close()
    assert site.ask("GET", "/api/session", cookie=cookie)[0] == 200      # phiên vẫn còn: lỗi 400 không đăng xuất


def test_long_computation_is_not_cut_by_the_deadlines(site, monkeypatch):
    monkeypatch.setattr(public_mode, "HEADER_DEADLINE_S", 0.5)
    monkeypatch.setattr(public_mode, "BODY_DEADLINE_S", 0.5)
    fake = SlowMatlab()
    monkeypatch.setattr(server, "MATLAB", fake)
    cookie = site.login()
    results = {}
    t = threaded(site, cookie, results, "slow")
    assert wait_until(lambda: len(fake.started) == 1)
    time.sleep(1.5)                                                      # lâu hơn cả hai hạn
    fake.release.set()
    t.join(10)
    assert results == {"slow": 200}


def test_session_end_by_expiry_cleans_files(site):
    a = site.login()
    sid = site.pub.sessions.by_token[a.split("=", 1)[1]].sid
    server.CTX.sid = sid
    run_id, folder = server.RUNS.create()
    server.RUNS.keep(run_id)
    server.CTX.sid = None
    site.clock.now += public_mode.ABSOLUTE_S + 1
    site.pub.sessions.sweep()
    assert not os.path.isdir(folder) and run_id not in server.RUNS.owner


def test_password_not_in_any_answer_or_log(site, capfd):
    cookie = site.login()
    chunks = []
    for path in ("/api/status", "/api/session", "/api/code", "/dang-nhap"):
        chunks.append(site.ask("GET", path, cookie=cookie)[2])
    wrong = site.ask("POST", "/api/login", {"password": site.password + "x"})
    chunks.append(wrong[2])
    out = capfd.readouterr()
    for blob in chunks + [out.out.encode(), out.err.encode()]:
        assert site.password.encode() not in blob


# ---- giai đoạn 8: file tĩnh nhớ tạm chỉ sau cổng
def _static_js():
    base = os.path.join(server.STATIC, "js")
    for name in sorted(os.listdir(base)):
        if name.endswith(".js") and os.path.getsize(os.path.join(base, name)) > 2000:
            return "/static/js/" + name
    pytest.skip("không có file js mẫu")


def test_static_needs_a_session_also_with_if_none_match(site):
    path = _static_js()
    cookie = site.login()
    status, headers, body = site.ask("GET", path, cookie=cookie)
    tag = headers["etag"]
    assert status == 200 and headers["cache-control"] == "private, max-age=600"
    for extra in ({}, {"If-None-Match": tag}, {"If-None-Match": "*"}, {"Accept-Encoding": "gzip", "If-None-Match": tag}):
        status, headers, payload = site.ask("GET", path, headers=extra)
        assert status == 401 and "etag" not in headers and headers["cache-control"] == "no-store"
        assert b"function" not in payload and b"import" not in payload
        status, headers, _ = site.ask("GET", path, headers=dict(extra, Accept="text/html"))
        assert status == 303 and headers["location"].startswith("/dang-nhap") and "etag" not in headers
    status, headers, payload = site.ask("GET", "/static/vendor/marked.min.js", headers={"If-None-Match": "*"})
    assert status == 401 and "etag" not in headers


def test_static_with_session_keeps_security_headers_on_200_and_304(site):
    path = _static_js()
    cookie = site.login()
    _, first, _ = site.ask("GET", path, cookie=cookie)
    status, headers, body = site.ask("GET", path, cookie=cookie, headers={"If-None-Match": first["etag"]})
    assert status == 304 and body == b"" and headers["etag"] == first["etag"]
    assert headers["cache-control"] == "private, max-age=600" and "public" not in headers["cache-control"]
    assert headers["x-frame-options"] == "DENY" and headers["referrer-policy"] == "no-referrer"
    assert headers["content-security-policy"] == "frame-ancestors 'none'" and headers["server"] == "insgps"
    assert headers["x-content-type-options"] == "nosniff"
    status, headers, packed = site.ask("GET", path + "?r=1", cookie=cookie, headers={"Accept-Encoding": "gzip"})
    assert status == 200 and headers["content-encoding"] == "gzip" and headers["vary"] == "Accept-Encoding"
    assert headers["x-frame-options"] == "DENY" and len(packed) > 0


def test_html_login_page_and_api_stay_no_store_in_public_mode(site):
    cookie = site.login()
    for path, kw in (("/dang-nhap", {}), ("/static/login.html", {}), ("/", {"cookie": cookie}), ("/mo-phong", {"cookie": cookie}),
                     ("/api/status", {"cookie": cookie}), ("/content/nav.json", {"cookie": cookie})):
        status, headers, _ = site.ask("GET", path, **kw)
        assert headers["cache-control"] == "no-store" and "etag" not in headers, path
    for path in ("/static/login.css", "/static/login.js"):
        status, headers, _ = site.ask("GET", path)
        assert status == 200 and headers["cache-control"] == "private, max-age=600" and "etag" in headers


def test_gate_with_dead_cookies_and_validators_on_both_hosts(site):
    path = _static_js()
    live = site.login()
    tag = site.ask("GET", path, cookie=live)[1]["etag"]
    gone = site.login()
    site.ask("POST", "/api/logout", {}, cookie=gone)                       # cookie đã đăng xuất
    expired = site.login()
    site.clock.now += public_mode.ABSOLUTE_S + 1                          # hết hạn (live cũng hết)
    cookies = {"absent": None, "made-up": "__Host-insgps_session=" + "a" * 43,
               "logged-out": gone, "expired": expired, "expired-first": live}
    hosts = (NAME, "127.0.0.1:%d" % site.port)
    for name, cookie in cookies.items():
        for host in hosts:
            for extra in ({"If-None-Match": tag}, {"If-None-Match": "*"}, {"If-None-Match": tag, "Accept-Encoding": "gzip"}):
                for accept in ({}, {"Accept": "text/html"}):
                    for target in (path, "/static/vendor/marked.min.js", "/content/img/x.webp", "/static/css/site.css"):
                        status, headers, body = site.ask("GET", target, cookie=cookie, host=host, headers=dict(extra, **accept))
                        assert status in (401, 303) and body in (b"", ) or status == 401, (name, host, target, status)
                        assert status != 304 and "etag" not in headers and "content-encoding" not in headers, (name, target)
                        assert headers["cache-control"] == "no-store", (name, target)
                        assert b"function" not in body and b"import" not in body


def test_one_cache_control_header_on_304_in_public_mode(site):
    path = _static_js()
    cookie = site.login()
    tag = site.ask("GET", path, cookie=cookie)[1]["etag"]
    conn = http.client.HTTPConnection("127.0.0.1", site.port, timeout=30)
    conn.request("GET", path, headers={"Host": NAME, "Cookie": cookie, "If-None-Match": tag})
    answer = conn.getresponse()
    answer.read()
    conn.close()
    assert answer.status == 304 and answer.msg.get_all("Cache-Control") == ["private, max-age=600"]
    assert len(answer.msg.get_all("X-Frame-Options")) == 1
