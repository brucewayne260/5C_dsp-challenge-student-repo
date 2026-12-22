"""Build Markdown documents in tai_lieu/ to LaTeX and PDF offline.

Pipeline:
  Markdown -> pandoc (-f markdown -t latex --shift-heading-level-by=-1 --syntax-highlighting=none)
           -> wrapped with tai_lieu/latex/mau.tex -> tai_lieu/latex/<stem>.tex
           -> tectonic -X compile --only-cached (in a temp folder)
           -> tai_lieu/<stem>.pdf

Usage:
  python tai_lieu/latex/build.py                         # build both default docs
  python tai_lieu/latex/build.py tai_lieu/bo-sinh-du-lieu.md
  python tai_lieu/latex/build.py path/to/sample.md --out-dir path/to/out --no-keep-tex
"""

from __future__ import annotations

import argparse
import getpass
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

LATEX_DIR = Path(__file__).resolve().parent
TAI_LIEU_DIR = LATEX_DIR.parent
REPO_ROOT = TAI_LIEU_DIR.parent
TEMPLATE_PATH = LATEX_DIR / "mau.tex"
DEFAULT_DOCS = [
    TAI_LIEU_DIR / "bo-sinh-du-lieu.md",
    TAI_LIEU_DIR / "thuat-toan.md",
]

OVERFULL_LIMIT_PT = 10.0


def find_tool(name: str, env_var: str) -> str:
    env_val = os.environ.get(env_var, "").strip()
    if env_val:
        p = Path(env_val)
        if p.is_file():
            return str(p)
        raise FileNotFoundError(
            f"Bien moi truong {env_var} tro toi file khong ton tai. Hay cai dat {name} vao PATH hoac sua {env_var}."
        )
    found = shutil.which(name)
    if found:
        return found
    raise FileNotFoundError(
        f"Khong tim thay {name} trong PATH. Hay them thu muc chua {name} vao PATH hoac dat bien moi truong {env_var}."
    )


def display_path(path: Path) -> str:
    try:
        return path.resolve().relative_to(REPO_ROOT).as_posix()
    except ValueError:
        return path.name


def split_title_and_body(md_text: str, fallback_title: str) -> tuple[str, str]:
    lines = md_text.splitlines()
    title = fallback_title
    body_lines: list[str] = []
    found_title = False
    for line in lines:
        if not found_title and re.match(r"^#\s+\S", line):
            title = re.sub(r"^#\s+", "", line).strip()
            found_title = True
            continue
        body_lines.append(line)
    body = "\n".join(body_lines).lstrip("\r\n")
    return title, body


def escape_latex_title(text: str) -> str:
    # Escape characters special in plain LaTeX text (not math)
    replacements = [
        ("\\", r"\textbackslash{}"),
        ("&", r"\&"),
        ("%", r"\%"),
        ("$", r"\$"),
        ("#", r"\#"),
        ("_", r"\_"),
        ("{", r"\{"),
        ("}", r"\}"),
        ("~", r"\textasciitilde{}"),
        ("^", r"\textasciicircum{}"),
    ]
    out = text
    for old, new in replacements:
        out = out.replace(old, new)
    return out


def run_pandoc(pandoc_exe: str, body_md: str) -> str:
    cmd = [
        pandoc_exe,
        "-f", "markdown",
        "-t", "latex",
        "--shift-heading-level-by=-1",
        "--syntax-highlighting=none",
    ]
    res = subprocess.run(
        cmd,
        input=body_md.encode("utf-8"),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if res.returncode != 0:
        err = res.stderr.decode("utf-8", errors="replace")
        raise RuntimeError(f"pandoc that bai (ma {res.returncode}):\n{err}")
    return res.stdout.decode("utf-8").replace("\r\n", "\n").replace("\r", "\n")


def check_broken_math(tex_body: str, src_name: str) -> list[str]:
    problems: list[str] = []
    in_verbatim = False
    for lineno, line in enumerate(tex_body.splitlines(), start=1):
        if r"\begin{verbatim}" in line:
            in_verbatim = True
            continue
        if r"\end{verbatim}" in line:
            in_verbatim = False
            continue
        if in_verbatim:
            continue
        if r"\$" in line:
            problems.append(f"{src_name} (body line {lineno}): chua \\$ (dau hieu cong thuc bi vo): {line.strip()[:100]}")
        if r"\textbackslash" in line:
            problems.append(f"{src_name} (body line {lineno}): chua \\textbackslash (dau hieu cong thuc bi vo): {line.strip()[:100]}")
    return problems


def parse_tectonic_log(log_text: str, stderr_text: str) -> tuple[list[str], int | None]:
    errors: list[str] = []
    combined = log_text + "\n" + stderr_text

    for line in log_text.splitlines():
        if line.startswith("! "):
            errors.append(f"Loi LaTeX: {line}")
        elif "Missing character" in line:
            errors.append(f"Thieu ky tu: {line.strip()}")
        elif "Undefined control sequence" in line:
            errors.append(f"Lenh chua dinh nghia: {line.strip()}")
        else:
            m = re.search(r"Overfull \\hbox \(([0-9.]+)pt too wide\)", line)
            if m:
                pt = float(m.group(1))
                if pt > OVERFULL_LIMIT_PT:
                    errors.append(f"Tran dong > {OVERFULL_LIMIT_PT:g} pt ({pt:.2f} pt): {line.strip()}")

    for line in stderr_text.splitlines():
        if "Missing character" in line and not any(line.strip() in e for e in errors):
            errors.append(f"Thieu ky tu: {line.strip()}")
        if "Undefined control sequence" in line and not any(line.strip() in e for e in errors):
            errors.append(f"Lenh chua dinh nghia: {line.strip()}")

    pages: int | None = None
    m_pages = re.search(r"Output written on .*?\((\d+)\s+pages?", combined)
    if m_pages:
        pages = int(m_pages.group(1))
    return errors, pages


def _extract_pdf_text_surfaces(data: bytes) -> str:
    parts = [data.decode("latin-1", errors="ignore")]
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", data, re.DOTALL):
        chunk = m.group(1)
        try:
            dec = zlib.decompress(chunk)
            parts.append(dec.decode("latin-1", errors="ignore"))
        except zlib.error:
            pass
    return "\n".join(parts)


def check_privacy_bytes(data: bytes, label: str, tmp_dir: Path) -> list[str]:
    problems: list[str] = []
    text_latin = _extract_pdf_text_surfaces(data) if label.endswith(".pdf") else data.decode("latin-1", errors="ignore")
    lower = text_latin.lower()

    for pat_name, needle in [
        ("duong dan Users (Windows)", "c:\\users"),
        ("duong dan Users (slash)", "c:/users"),
        ("thu muc tam AppData", "appdata\\local\\temp"),
        ("thu muc tam AppData (slash)", "appdata/local/temp"),
        ("ten thu muc tam", tmp_dir.name.lower()),
    ]:
        if needle and needle in lower:
            problems.append(f"{label}: chua {pat_name}")

    # Check current OS username in Info/XMP metadata or system user home paths
    # (do not reject repo code folder paths such as W2/Phong/)
    user = (os.environ.get("USERNAME") or os.environ.get("USER") or getpass.getuser() or "").strip()
    if user:
        u_esc = re.escape(user)
        if re.search(rf"/(?:Author|Creator|Producer)\s*\([^)]*{u_esc}[^)]*\)", text_latin, re.IGNORECASE):
            problems.append(f"{label}: metadata chua ten nguoi dung")
        if re.search(rf"(?:users|home)[/\\]{u_esc}(?:[/\\]|$)", text_latin, re.IGNORECASE):
            problems.append(f"{label}: duong dan he thong chua ten nguoi dung")
    return problems


def count_pdf_pages_fallback(pdf_path: Path) -> int | None:
    data = pdf_path.read_bytes()
    # Count /Type /Page objects (excluding /Type /Pages)
    matches = re.findall(rb"/Type\s*/Page(?![a-zA-Z])", data)
    return len(matches) if matches else None


def build_one(
    md_path: Path,
    pandoc_exe: str,
    tectonic_exe: str,
    out_dir: Path | None = None,
    keep_tex: bool = True,
) -> tuple[Path, int]:
    md_path = md_path.resolve()
    if not md_path.is_file():
        raise FileNotFoundError(f"Khong thay file Markdown: {md_path}")

    stem = md_path.stem
    md_text = md_path.read_text(encoding="utf-8")
    title, body_md = split_title_and_body(md_text, fallback_title=stem)

    tex_body = run_pandoc(pandoc_exe, body_md)
    math_errors = check_broken_math(tex_body, md_path.name)
    if math_errors:
        raise RuntimeError("Kiem tra cong thuc trong .tex that bai:\n  " + "\n  ".join(math_errors))

    template = TEMPLATE_PATH.read_text(encoding="utf-8")
    safe_title = escape_latex_title(title)
    full_tex = (
        template
        .replace("%%TITLE%%", safe_title)
        .replace("%%SHORTTITLE%%", safe_title)
        .replace("%%BODY%%", tex_body)
    )

    pdf_dest_dir = out_dir.resolve() if out_dir else TAI_LIEU_DIR
    pdf_dest_dir.mkdir(parents=True, exist_ok=True)
    pdf_dest = pdf_dest_dir / f"{stem}.pdf"

    if keep_tex:
        tex_path = LATEX_DIR / f"{stem}.tex"
        tex_path.write_text(full_tex, encoding="utf-8", newline="\n")
    else:
        tex_path = None

    with tempfile.TemporaryDirectory(prefix=f"insgps_tex_{stem}_") as tmp:
        tmp_dir = Path(tmp)
        work_tex = tmp_dir / f"{stem}.tex"
        work_tex.write_text(full_tex, encoding="utf-8", newline="\n")

        cmd = [
            tectonic_exe,
            "-X", "compile",
            "--only-cached",
            "--keep-logs",
            "--outdir", ".",
            f"{stem}.tex",
        ]
        res = subprocess.run(
            cmd,
            cwd=str(tmp_dir),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )
        stdout_txt = res.stdout.decode("utf-8", errors="replace")
        stderr_txt = res.stderr.decode("utf-8", errors="replace")
        log_file = tmp_dir / f"{stem}.log"
        log_txt = log_file.read_text(encoding="utf-8", errors="replace") if log_file.is_file() else ""

        if res.returncode != 0:
            snippet = (stderr_txt + "\n" + stdout_txt).strip()[-1500:]
            raise RuntimeError(f"tectonic that bai (ma {res.returncode}) cho {md_path.name}:\n{snippet}")

        log_errors, pages = parse_tectonic_log(log_txt, stderr_txt)
        if log_errors:
            raise RuntimeError(f"Kiem tra log LaTeX that bai cho {md_path.name}:\n  " + "\n  ".join(log_errors))

        built_pdf = tmp_dir / f"{stem}.pdf"
        if not built_pdf.is_file():
            raise RuntimeError(f"Khong thay PDF dau ra sau khi bien dich: {built_pdf.name}")

        privacy_errors = check_privacy_bytes(full_tex.encode("utf-8"), f"{stem}.tex", tmp_dir)
        privacy_errors += check_privacy_bytes(built_pdf.read_bytes(), f"{stem}.pdf", tmp_dir)
        if privacy_errors:
            raise RuntimeError("Kiem tra thong tin rieng tu that bai:\n  " + "\n  ".join(privacy_errors))

        if pages is None:
            pages = count_pdf_pages_fallback(built_pdf) or 0

        shutil.copy2(built_pdf, pdf_dest)

    print(f"[OK] {md_path.name} -> {display_path(pdf_dest)} ({pages} trang)")
    return pdf_dest, pages


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bien dich tai lieu Markdown -> LaTeX -> PDF (offline).")
    parser.add_argument("files", nargs="*", help="Cac file .md can bien dich (mac dinh: ca 2 tai lieu).")
    parser.add_argument("--out-dir", type=Path, default=None, help="Thu muc luu PDF (mac dinh: tai_lieu/).")
    parser.add_argument("--no-keep-tex", action="store_true", help="Khong ghi file .tex vao tai_lieu/latex/ (dung cho mau thu).")
    args = parser.parse_args(argv)

    pandoc_exe = find_tool("pandoc", "PANDOC")
    tectonic_exe = find_tool("tectonic", "TECTONIC")

    targets = [Path(f) for f in args.files] if args.files else DEFAULT_DOCS
    for md in targets:
        build_one(md, pandoc_exe, tectonic_exe, out_dir=args.out_dir, keep_tex=not args.no_keep_tex)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"[LOI] {exc}", file=sys.stderr)
        raise SystemExit(1)
