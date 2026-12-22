"""Passive local self-check for Stage 4 public mode (plan-public.md section 10.11).

Connects ONLY to 127.0.0.1 on the public port (default 8767).
Never reads or sends any password, never triggers wrong-login attempts or lockout,
and never runs tailscale funnel, serve, or reset.
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import pathlib
import subprocess
import sys


def _resolve_public_host(cli_host: str | None) -> str:
    if cli_host and cli_host.strip():
        return cli_host.strip().rstrip(".")
    env_host = os.environ.get("INSGPS_PUBLIC_HOST", "").strip()
    if env_host:
        return env_host.rstrip(".")
    host_file = pathlib.Path.home() / ".insgps" / "ten_cong_khai.txt"
    if host_file.is_file():
        try:
            lines = host_file.read_text(encoding="utf-8").splitlines()
            if lines and lines[0].strip():
                return lines[0].strip().rstrip(".")
        except OSError:
            pass
    try:
        out = subprocess.check_output(
            ["tailscale", "status", "--json"],
            text=True,
            timeout=5,
            stderr=subprocess.DEVNULL,
        )
        dns = json.loads(out).get("Self", {}).get("DNSName", "")
        if isinstance(dns, str) and dns.strip():
            return dns.strip().rstrip(".")
    except Exception:
        pass
    return ""


def _request(
    port: int,
    method: str,
    path: str,
    headers: dict[str, str] | None = None,
    body: bytes | None = None,
) -> tuple[int, dict[str, str], bytes]:
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request(method, path, body=body, headers=headers or {})
        resp = conn.getresponse()
        raw = resp.read()
        hdrs = {k.lower(): v for k, v in resp.getheaders()}
        return resp.status, hdrs, raw
    finally:
        conn.close()


def _check_security_headers(hdrs: dict[str, str], static: bool = False) -> list[str]:
    missing: list[str] = []
    if hdrs.get("x-frame-options", "").upper() != "DENY":
        missing.append("X-Frame-Options != DENY")
    if hdrs.get("referrer-policy", "").lower() != "no-referrer":
        missing.append("Referrer-Policy != no-referrer")
    csp = hdrs.get("content-security-policy", "")
    if "frame-ancestors 'none'" not in csp:
        missing.append("Content-Security-Policy thieu frame-ancestors 'none'")
    cc = hdrs.get("cache-control", "").lower()
    if static:      # file tinh (js, css): duoc nho rieng cua trinh duyet, khong bao gio public
        if "private" not in cc or "public" in cc or "no-store" in cc:
            missing.append("Cache-Control file tinh phai la private (khong public)")
    elif "no-store" not in cc:
        missing.append("Cache-Control thieu no-store")
    if "access-control-allow-origin" in hdrs:
        missing.append("Co header CORS Access-Control-Allow-Origin")
    return missing


def run_checks(port: int, public_host: str = "") -> list[tuple[bool, str, str]]:
    results: list[tuple[bool, str, str]] = []
    local_host = f"127.0.0.1:{port}"

    def record(ok: bool, name: str, detail: str) -> None:
        results.append((ok, name, detail))

    # 1. Reachability & server banner on GET /dang-nhap
    try:
        st, hdrs, body = _request(port, "GET", "/dang-nhap", {"Host": local_host, "Accept": "text/html"})
    except OSError as exc:
        record(False, "Ket noi 127.0.0.1", f"Khong ket noi duoc toi 127.0.0.1:{port} ({exc}). Hay chay CHAY_WEB_CONG_KHAI.bat truoc.")
        return results

    banner = hdrs.get("server", "")
    banner_ok = banner == "insgps" and "python" not in banner.lower()
    record(
        banner_ok,
        "Nhan dien may chu insgps",
        f"Server='{banner}'" if banner_ok else f"Header Server khong phai 'insgps' (nhan duoc '{banner}'). Co the cong {port} dang la chuong trinh khac.",
    )

    sec_errs = _check_security_headers(hdrs)
    login_ok = st == 200 and b"<form" in body.lower() and not sec_errs
    record(
        login_ok,
        "Trang dang nhap GET /dang-nhap",
        "200 HTML + du header bao mat" if login_ok else f"Ma={st}, thieu header: {sec_errs}",
    )

    # 2. Login static assets allowed
    for asset in ("/static/login.css", "/static/login.js"):
        st, hdrs, _ = _request(port, "GET", asset, {"Host": local_host})
        se = _check_security_headers(hdrs, static=True)
        ok = st == 200 and not se
        record(ok, f"Tai nguyen dang nhap {asset}", "200 + header bao mat" if ok else f"Ma={st}, loi header={se}")

    # 3. Protected HTML page redirects to /dang-nhap (303, relative)
    st, hdrs, _ = _request(port, "GET", "/", {"Host": local_host, "Accept": "text/html"})
    loc = hdrs.get("location", "")
    se = _check_security_headers(hdrs)
    ok = st == 303 and loc.startswith("/dang-nhap") and not loc.startswith("//") and not se
    record(
        ok,
        "Trang chinh GET / khi chua dang nhap",
        f"303 -> {loc}" if ok else f"Ky vong 303 toi /dang-nhap, nhan ma={st}, Location='{loc}', loi header={se}",
    )

    # 4. Protected static/content files blocked (401)
    for path in ("/static/js/app.js", "/content/gioi-thieu.md"):
        st, hdrs, _ = _request(port, "GET", path, {"Host": local_host})
        se = _check_security_headers(hdrs)
        ok = st == 401 and not se
        record(ok, f"Tep noi bo {path} bi chan", "401 + header bao mat" if ok else f"Ky vong 401, nhan ma={st}, loi header={se}")

    # 5. Protected GET APIs blocked (401, never leaks status/session/samples)
    for path in ("/api/status", "/api/session", "/api/sim/samples"):
        st, hdrs, _ = _request(port, "GET", path, {"Host": local_host, "Accept": "application/json"})
        se = _check_security_headers(hdrs)
        ok = st == 401 and not se
        record(ok, f"API {path} bi chan", "401 + header bao mat" if ok else f"Ky vong 401, nhan ma={st}, loi header={se}")

    # 6. Protected POST API (not /api/login) blocked with 401 without reading body or counting lockout
    st, hdrs, _ = _request(
        port,
        "POST",
        "/api/sim/run",
        {
            "Host": local_host,
            "Origin": f"http://{local_host}",
            "Content-Type": "application/json",
            "Content-Length": "2",
        },
        body=b"{}",
    )
    se = _check_security_headers(hdrs)
    ok = st == 401 and not se
    record(ok, "POST /api/sim/run khi chua dang nhap", "401 + header bao mat" if ok else f"Ky vong 401, nhan ma={st}, loi header={se}")

    # 7. Strange Host header rejected (400 or 403)
    st, hdrs, _ = _request(port, "GET", "/dang-nhap", {"Host": "khong-hop-le.example"})
    se = _check_security_headers(hdrs)
    ok = st in (400, 403) and not se
    record(ok, "Tu choi Host la", f"Ma {st} + header bao mat" if ok else f"Ky vong 400/403, nhan ma={st}, loi header={se}")

    # 8. If public host name is known, verify Host=<public_host> works for login and closes API
    if public_host:
        st1, h1, _ = _request(port, "GET", "/dang-nhap", {"Host": public_host, "Accept": "text/html"})
        st2, h2, _ = _request(port, "GET", "/api/status", {"Host": public_host, "Accept": "application/json"})
        ok = st1 == 200 and st2 == 401 and not _check_security_headers(h1) and not _check_security_headers(h2)
        record(
            ok,
            f"Ten mien cong khai Host={public_host}",
            "GET /dang-nhap -> 200, GET /api/status -> 401" if ok else f"Nhan /dang-nhap={st1}, /api/status={st2}",
        )

    return results


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Kiem tra thu dong che do cong khai tren 127.0.0.1 (khong dung mat khau, khong gay khoa dang nhap)."
    )
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("INSGPS_PUBLIC_PORT", "8767")),
        help="Cong cong khai noi bo tren 127.0.0.1 (mac dinh 8767).",
    )
    parser.add_argument(
        "--host",
        default="",
        help="Ten mien cong khai (tuy chon; mac dinh doc tu INSGPS_PUBLIC_HOST / ten_cong_khai.txt / tailscale status).",
    )
    args = parser.parse_args(argv)
    public_host = _resolve_public_host(args.host)

    print(f"Kiem tra thu dong tai 127.0.0.1:{args.port} (khong gui mat khau, khong mo mang ngoai)")
    results = run_checks(args.port, public_host)
    failed = 0
    for ok, name, detail in results:
        tag = "PASS" if ok else "FAIL"
        print(f"  [{tag}] {name}: {detail}")
        if not ok:
            failed += 1

    if failed:
        print(f"KET QUA: KHONG DAT ({failed}/{len(results)} muc loi). KHONG nen mo Tailscale Funnel luc nay.")
        return 1
    print(f"KET QUA: DAT ({len(results)}/{len(results)} muc). Co the chuyen sang buoc mo Tailscale Funnel.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
