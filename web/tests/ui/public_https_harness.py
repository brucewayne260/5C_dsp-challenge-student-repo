"""Test-only local HTTPS reverse-proxy harness for Stage 4 public mode (plan-public.md 10.12).

- Generates a temporary self-signed certificate for the invented public host
  (default: thu-nghiem.vi-du.ts.net) in the OS temp folder using OpenSSL from
  the ins_gps conda environment.
- Binds ONLY 127.0.0.1 (never any external interface).
- Forwards requests to the local HTTP test backend on 127.0.0.1:<backend_port>
  in two Host header modes:
    * keep    : sends Host: <public_host> (as Funnel on port 443)
    * rewrite : sends Host: 127.0.0.1:<backend_port>
- Normalizes ONLY the exact local ephemeral port suffix on Origin when Origin
  equals https://<public_host>:<https_port> -> https://<public_host> (modelling
  port-443 TLS termination without weakening server Origin checks for any other
  Origin, missing Origin, or null Origin).
- Prints one JSON line on stdout with https_port, spki_pin, public_host, host_mode.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import http.client
import http.server
import json
import os
import pathlib
import shutil
import signal
import ssl
import subprocess
import sys
import tempfile
import threading


def find_openssl() -> str:
    candidates = [
        pathlib.Path(sys.executable).resolve().parent / "Library" / "bin" / "openssl.exe",
        pathlib.Path.home() / "miniforge3" / "envs" / "ins_gps" / "Library" / "bin" / "openssl.exe",
        pathlib.Path.home() / "anaconda3" / "envs" / "ins_gps" / "Library" / "bin" / "openssl.exe",
        pathlib.Path.home() / "miniconda3" / "envs" / "ins_gps" / "Library" / "bin" / "openssl.exe",
    ]
    for c in candidates:
        if c.is_file():
            return str(c)
    found = shutil.which("openssl")
    if found:
        return found
    raise FileNotFoundError("Could not find openssl executable in ins_gps environment or PATH.")


def generate_temp_cert(public_host: str) -> tuple[pathlib.Path, pathlib.Path, pathlib.Path, str]:
    openssl = find_openssl()
    tmp_dir = pathlib.Path(tempfile.mkdtemp(prefix="insgps_https_harness_"))
    key_path = tmp_dir / "key.pem"
    cert_path = tmp_dir / "cert.pem"
    cfg_path = tmp_dir / "openssl.cnf"

    cfg_path.write_text(
        "[req]\n"
        "distinguished_name = dn\n"
        "x509_extensions = v3_req\n"
        "prompt = no\n"
        "[dn]\n"
        f"CN = {public_host}\n"
        "[v3_req]\n"
        "basicConstraints = CA:FALSE\n"
        "keyUsage = digitalSignature, keyEncipherment\n"
        "extendedKeyUsage = serverAuth\n"
        f"subjectAltName = DNS:{public_host}\n",
        encoding="utf-8",
    )

    subprocess.run(
        [
            openssl,
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-sha256",
            "-days",
            "1",
            "-nodes",
            "-keyout",
            str(key_path),
            "-out",
            str(cert_path),
            "-config",
            str(cfg_path),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )

    pub_pem = subprocess.check_output(
        [openssl, "x509", "-in", str(cert_path), "-pubkey", "-noout"],
        stderr=subprocess.PIPE,
    )
    pub_der = subprocess.check_output(
        [openssl, "pkey", "-pubin", "-outform", "der"],
        input=pub_pem,
        stderr=subprocess.PIPE,
    )
    spki_pin = base64.b64encode(hashlib.sha256(pub_der).digest()).decode("ascii")
    return tmp_dir, cert_path, key_path, spki_pin


class _ThreadingHTTPSServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def make_handler(backend_port: int, public_host: str, host_mode: str, https_port_box: list[int]):
    class ProxyHandler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args) -> None:
            # Keep stdout clean for the JSON ready line; never log secrets.
            pass

        def _forward(self) -> None:
            length_hdr = self.headers.get("Content-Length")
            body: bytes | None = None
            if length_hdr is not None:
                try:
                    n = int(length_hdr)
                except ValueError:
                    n = 0
                body = self.rfile.read(max(0, n))

            out_headers: list[tuple[str, str]] = []
            https_port = https_port_box[0]
            exact_ephemeral_origin = f"https://{public_host}:{https_port}"
            public_origin = f"https://{public_host}"

            for k, v in self.headers.items():
                kl = k.lower()
                if kl in ("host", "connection", "keep-alive", "proxy-connection", "transfer-encoding"):
                    continue
                if kl == "origin" and v == exact_ephemeral_origin:
                    out_headers.append((k, public_origin))
                else:
                    out_headers.append((k, v))

            if host_mode == "rewrite":
                fwd_host = f"127.0.0.1:{backend_port}"
            else:
                fwd_host = public_host

            conn = http.client.HTTPConnection("127.0.0.1", backend_port, timeout=30)
            try:
                conn.putrequest(self.command, self.path, skip_host=True, skip_accept_encoding=True)
                conn.putheader("Host", fwd_host)
                for k, v in out_headers:
                    conn.putheader(k, v)
                conn.putheader("Connection", "close")
                conn.endheaders(body)
                resp = conn.getresponse()
                resp_body = resp.read()
                resp_headers = resp.getheaders()
            except Exception:
                msg = b'{"error":"HTTPS harness could not reach backend"}'
                self.send_response(502)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(msg)))
                self.send_header("Connection", "close")
                self.end_headers()
                self.wfile.write(msg)
                return
            finally:
                conn.close()

            self.send_response(resp.status, resp.reason)
            has_cl = False
            for k, v in resp_headers:
                kl = k.lower()
                if kl in ("connection", "transfer-encoding", "keep-alive"):
                    continue
                if kl == "content-length":
                    has_cl = True
                self.send_header(k, v)
            if not has_cl:
                self.send_header("Content-Length", str(len(resp_body)))
            self.send_header("Connection", "close")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(resp_body)

        do_GET = _forward
        do_POST = _forward
        do_HEAD = _forward
        do_OPTIONS = _forward
        do_PUT = _forward
        do_DELETE = _forward

    return ProxyHandler


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Local HTTPS reverse-proxy test harness (127.0.0.1 only).")
    parser.add_argument("--backend-port", type=int, required=True, help="Local HTTP backend port on 127.0.0.1.")
    parser.add_argument("--public-host", default="thu-nghiem.vi-du.ts.net", help="Invented public host name.")
    parser.add_argument("--host-mode", choices=("keep", "rewrite"), default="keep", help="Forwarding Host mode.")
    parser.add_argument("--https-port", type=int, default=0, help="Local HTTPS port on 127.0.0.1 (0 = ephemeral).")
    args = parser.parse_args(argv)

    tmp_dir, cert_path, key_path, spki_pin = generate_temp_cert(args.public_host)
    https_port_box = [args.https_port]
    httpd = _ThreadingHTTPSServer(
        ("127.0.0.1", args.https_port),
        make_handler(args.backend_port, args.public_host, args.host_mode, https_port_box),
    )
    actual_port = httpd.server_address[1]
    https_port_box[0] = actual_port

    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(certfile=str(cert_path), keyfile=str(key_path))
    httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)

    stop_ev = threading.Event()

    def _handle_signal(_sig, _frame) -> None:
        stop_ev.set()
        threading.Thread(target=httpd.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, _handle_signal)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_signal)

    ready = {
        "https_port": actual_port,
        "backend_port": args.backend_port,
        "public_host": args.public_host,
        "host_mode": args.host_mode,
        "spki_pin": spki_pin,
    }
    print(json.dumps(ready), flush=True)

    try:
        httpd.serve_forever(poll_interval=0.2)
    finally:
        httpd.server_close()
        shutil.rmtree(tmp_dir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
