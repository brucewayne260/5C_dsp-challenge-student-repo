"""Generic security & hygiene scanner for ins_gps_web.zip or a folder (plan-stage5.md point 6).

Checks ONLY generic patterns (never embeds private user names or e-mails in code):
- Forbidden paths/folders: .git, .team, ins_gps_baseline, drafts, snapshots, __pycache__, *.log, *.pyc
- Home-folder paths (Windows C:\\Users\\<name> and Unix /home/<name>, /Users/<name>)
- E-mail addresses (excluding standard RFC example domains / third-party licence headers if allowed)
- Key / token shapes (PEM private keys, GitHub/AWS/generic secret token prefixes, tskey-*)
- KITTI recording file names (KittiEquivBiases_imu.txt, KittiEquivBiases_gps.txt, KittiEquivBiases_imu_metadata.txt)
- Long rows of floating-point numbers (>= 8 consecutive scientific/decimal numbers on one line)
- Optional runtime private words via --extra-word / --extra-words-file (kept outside the project).

Exit code 0 = clean, 1 = findings detected.
"""

from __future__ import annotations

import argparse
import pathlib
import re
import sys
import zipfile

FORBIDDEN_PATH_PARTS = (
    ".git",
    ".team",
    "ins_gps_baseline",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
)

FORBIDDEN_PATH_SUBSTRINGS = (
    "/drafts/",
    "/snapshots/",
    "/.insgps/",
    "mat_khau",
)

FORBIDDEN_EXTENSIONS = (".pyc", ".pyo", ".log")

TEXT_EXTENSIONS = {
    ".py", ".js", ".mjs", ".cjs", ".ts", ".html", ".css", ".json", ".md", ".txt",
    ".yml", ".yaml", ".bat", ".ps1", ".sh", ".m", ".csv", ".svg", ".gitignore", "",
}

# Generic patterns — no private words embedded here
PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("windows_home_path", re.compile(r"[A-Za-z]:\\Users\\[^\\\s\"'`]+", re.IGNORECASE)),
    ("windows_home_path_fwd", re.compile(r"[A-Za-z]:/Users/[^/\s\"'`]+", re.IGNORECASE)),
    ("unix_home_path", re.compile(r"(?<![A-Za-z0-9_])/(?:home|Users)/[A-Za-z0-9._-]+/")),
    ("email_address", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    ("private_key_pem", re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")),
    ("token_shape", re.compile(r"\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|tskey-[A-Za-z0-9_-]{12,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,})\b")),
    ("internal_folder_ref", re.compile(r"(?<![A-Za-z0-9_])(?:\.team/|ins_gps_baseline/|\.team\\|ins_gps_baseline\\)")),
    ("kitti_file_name", re.compile(r"\bKittiEquivBiases_(?:imu|gps|imu_metadata)\.txt\b", re.IGNORECASE)),
    ("long_number_row", re.compile(r"(?:^|[\s,;])(?:-?\d+\.\d+(?:[eE][+-]?\d+)?[\s,;]+){7,}-?\d+\.\d+(?:[eE][+-]?\d+)?")),
]

# Paths where long numeric arrays or third-party licence emails are expected & permitted
SKIP_NUMBER_ROW_PREFIXES = (
    "web/sample/",
    "web/tests/fixtures/",
    "web/static/vendor/",
    "legacy/",
)
SKIP_EMAIL_PREFIXES = (
    "web/static/vendor/",
    "THIRD_PARTY_LICENSES",
)
SKIP_SELF_PATHS = (
    "tools/quet_zip.py",
)


def _norm_rel(raw_name: str) -> str:
    s = raw_name.replace("\\", "/").lstrip("/")
    # Strip top-level archive prefix ins_gps_web/ if present
    if s.startswith("ins_gps_web/"):
        s = s[len("ins_gps_web/"):]
    return s


def _check_path(rel: str) -> list[str]:
    issues: list[str] = []
    parts = [p for p in rel.split("/") if p]
    for bad in FORBIDDEN_PATH_PARTS:
        if bad in parts:
            issues.append(f"forbidden_dir:{bad}")
    low = "/" + rel.lower()
    for sub in FORBIDDEN_PATH_SUBSTRINGS:
        if sub in low:
            issues.append(f"forbidden_path:{sub}")
    for ext in FORBIDDEN_EXTENSIONS:
        if rel.lower().endswith(ext):
            issues.append(f"forbidden_ext:{ext}")
    return issues


def _is_probably_text(rel: str, data: bytes) -> bool:
    ext = pathlib.Path(rel).suffix.lower()
    if ext in (".png", ".jpg", ".jpeg", ".gif", ".ico", ".woff", ".woff2", ".ttf", ".mat", ".zip", ".pdf"):
        return False
    if b"\x00" in data[:4096]:
        return False
    return ext in TEXT_EXTENSIONS or len(data) < 2_000_000


def _scan_text(rel: str, text: str, extra_words: list[str]) -> list[tuple[int, str]]:
    hits: list[tuple[int, str]] = []
    is_self = rel in SKIP_SELF_PATHS
    skip_num = any(rel.startswith(p) for p in SKIP_NUMBER_ROW_PREFIXES)
    skip_email = any(rel.startswith(p) for p in SKIP_EMAIL_PREFIXES)
    low_extra = [w.lower() for w in extra_words if w.strip()]

    for lineno, line in enumerate(text.splitlines(), 1):
        if not is_self:
            for name, rx in PATTERNS:
                if name == "long_number_row" and skip_num:
                    continue
                if name == "email_address" and skip_email:
                    continue
                if name == "kitti_file_name" and rel == "web/kitti.py":
                    # web/kitti.py only names the three installed package files (plan 6.5 allows file names)
                    continue
                if rx.search(line):
                    hits.append((lineno, name))
        low_line = line.lower()
        for idx, w in enumerate(low_extra):
            if w in low_line:
                hits.append((lineno, f"extra_word[{idx}]"))
    return hits


def scan_target(target: pathlib.Path, extra_words: list[str]) -> list[str]:
    findings: list[str] = []
    if target.is_file() and target.suffix.lower() == ".zip":
        with zipfile.ZipFile(target, "r") as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                rel = _norm_rel(info.filename)
                for p_issue in _check_path(rel):
                    findings.append(f"{rel}: {p_issue}")
                data = zf.read(info.filename)
                if _is_probably_text(rel, data):
                    text = data.decode("utf-8", errors="ignore")
                    for lineno, kind in _scan_text(rel, text, extra_words):
                        findings.append(f"{rel}:{lineno}: {kind}")
    elif target.is_dir():
        for fp in sorted(target.rglob("*")):
            if fp.is_dir():
                continue
            rel = _norm_rel(str(fp.relative_to(target)))
            if rel.startswith(".git/"):
                continue
            for p_issue in _check_path(rel):
                findings.append(f"{rel}: {p_issue}")
            data = fp.read_bytes()
            if _is_probably_text(rel, data):
                text = data.decode("utf-8", errors="ignore")
                for lineno, kind in _scan_text(rel, text, extra_words):
                    findings.append(f"{rel}:{lineno}: {kind}")
    else:
        findings.append(f"Target not found: {target}")
    return findings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generic scanner for ins_gps_web zip or directory.")
    parser.add_argument("target", help="Path to ins_gps_web.zip or ins_gps_web/ directory.")
    parser.add_argument("--extra-word", action="append", default=[], help="Extra sensitive word supplied at runtime (never stored in project).")
    parser.add_argument("--extra-words-file", default="", help="Optional external text file with one sensitive word per line.")
    args = parser.parse_args(argv)

    extra = list(args.extra_word or [])
    if args.extra_words_file:
        p = pathlib.Path(args.extra_words_file)
        if p.is_file():
            extra.extend(ln.strip() for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip())

    findings = scan_target(pathlib.Path(args.target), extra)
    if findings:
        print(f"FAIL: {len(findings)} finding(s) in {args.target}")
        for f in findings[:100]:
            print("  -", f)
        if len(findings) > 100:
            print(f"  ... and {len(findings) - 100} more")
        return 1
    print(f"PASS: 0 findings in {args.target}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
