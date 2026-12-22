"""Resolve the public DNS name for Stage 4 public mode (plan-public.md section 10.10).

Order:
1. INSGPS_PUBLIC_HOST environment variable
2. %USERPROFILE%\\.insgps\\ten_cong_khai.txt (first non-empty line, UTF-8)
3. `tailscale status --json` -> Self.DNSName (read-only; never runs funnel/serve/reset)

Prints only the normalized host name (trailing dot stripped) or nothing.
"""

from __future__ import annotations

import json
import os
import pathlib
import shutil
import subprocess


def find_public_host() -> str:
    env_host = os.environ.get("INSGPS_PUBLIC_HOST", "").strip().rstrip(".")
    if env_host:
        return env_host

    userprofile = os.environ.get("USERPROFILE", "").strip()
    home = pathlib.Path(userprofile) if userprofile else pathlib.Path.home()
    host_file = home / ".insgps" / "ten_cong_khai.txt"
    if host_file.is_file():
        try:
            for line in host_file.read_text(encoding="utf-8").splitlines():
                val = line.strip().rstrip(".")
                if val:
                    return val
        except OSError:
            pass

    ts = shutil.which("tailscale")
    if ts:
        try:
            out = subprocess.check_output(
                [ts, "status", "--json"],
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


def main() -> int:
    host = find_public_host()
    if host:
        print(host)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
