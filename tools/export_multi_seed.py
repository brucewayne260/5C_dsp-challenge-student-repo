"""Xuất hai nghiên cứu nhiều hạt giống của bản 2D ra bảng CSV.

Đọc web/sample/fault_study.json và web/sample/noise_sweep.json (kết quả đã lưu, không chạy lại
MATLAB) và ghi artifacts/2d-multi-seed/fault_study.csv, noise_sweep.csv.
Chỉ dùng thư viện chuẩn của Python. Thiếu hoặc sai một trường thì dừng với thông báo rõ.

Chạy ở thư mục gốc của kho:  python tools/export_multi_seed.py
"""

import csv
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAMPLE = ROOT / "web" / "sample"
OUT = ROOT / "artifacts" / "2d-multi-seed"

CASES = ["offset", "offset_gap", "wrong", "all", "none"]       # thứ tự cố định của các dòng
PARTITIONS = ["first", "held_out"]
FAULT_COLUMNS = [
    "case", "partition", "remedy_kind", "measure", "seed_count",
    "plain_mean_rmse_m", "remedy_mean_rmse_m", "ratio_remedy_over_plain", "remedy_worst_m",
    "not_converged_runs_plain_and_remedy", "restarted_runs_plain_and_remedy",
]
SWEEP_COLUMNS = [
    "vary", "factor", "gps_sigma_m", "accel_sigma", "gyro_sigma", "runs", "not_converged", "restarted",
    "fused_mean_rmse_m", "fused_p10_rmse_m", "fused_p90_rmse_m",
    "gps_only_mean_rmse_m", "gps_only_p10_rmse_m", "gps_only_p90_rmse_m",
]


class BadInput(Exception):
    pass


def need(obj, key, where, kind):
    """Lấy obj[key] và kiểm kiểu: 'num' (số hữu hạn), 'int' (số nguyên không âm), 'str', 'dict', 'list'."""
    if not isinstance(obj, dict) or key not in obj:
        raise BadInput(f"thiếu trường {where}.{key}")
    v = obj[key]
    if kind == "num":
        ok = isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
    elif kind == "int":
        ok = isinstance(v, int) and not isinstance(v, bool) and v >= 0
    elif kind == "str":
        ok = isinstance(v, str) and v != ""
    elif kind == "dict":
        ok = isinstance(v, dict)
    else:
        ok = isinstance(v, list)
    if not ok:
        raise BadInput(f"trường {where}.{key} sai kiểu (cần {kind}): {v!r}")
    return v


def load(name):
    path = SAMPLE / name
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        raise BadInput(f"không đọc được {path}: {err}")


def fault_rows(study):
    cases = need(study, "cases", "fault_study", "dict")
    sets = need(study, "sets", "fault_study", "dict")
    counts = {}
    for p in PARTITIONS:
        seeds = need(need(sets, p, "sets", "dict"), "seeds", f"sets.{p}", "list")
        if not seeds or len(set(seeds)) != len(seeds):
            raise BadInput(f"sets.{p}.seeds rỗng hoặc có hạt giống lặp")
        counts[p] = len(seeds)
    rows = []
    for c in CASES:
        info = need(cases, c, "cases", "dict")
        where = f"cases.{c}"
        kind = need(info, "remedy", where, "str")
        measure = need(info, "measure", where, "str")
        for p in PARTITIONS:
            d = need(info, p, where, "dict")
            w = f"{where}.{p}"
            rows.append([
                c, p, kind, measure, counts[p],
                need(d, "plain", w, "num"), need(d, "remedy", w, "num"), need(d, "ratio", w, "num"),
                need(d, "worst", w, "num"),
                need(d, "not_converged", w, "int"), need(d, "restarted", w, "int"),
            ])
    return rows


def sweep_rows(sweep):
    rows = []
    sweeps = need(sweep, "sweeps", "noise_sweep", "list")
    if [s.get("vary") if isinstance(s, dict) else None for s in sweeps] != ["gps", "imu"]:
        raise BadInput("noise_sweep.sweeps phải gồm đúng hai mục: gps rồi imu")
    for s in sweeps:
        vary = s["vary"]
        for i, lv in enumerate(need(s, "levels", f"sweeps[{vary}]", "list")):
            w = f"sweeps[{vary}].levels[{i}]"
            fused = need(lv, "fused", w, "dict")
            gps = need(lv, "gps_only", w, "dict")
            rows.append([
                vary, need(lv, "factor", w, "num"), need(lv, "gps_sigma", w, "num"),
                need(lv, "accel_sigma", w, "num"), need(lv, "gyro_sigma", w, "num"),
                need(lv, "runs", w, "int"), need(lv, "not_converged", w, "int"), need(lv, "restarted", w, "int"),
                need(fused, "mean", w + ".fused", "num"), need(fused, "p10", w + ".fused", "num"),
                need(fused, "p90", w + ".fused", "num"),
                need(gps, "mean", w + ".gps_only", "num"), need(gps, "p10", w + ".gps_only", "num"),
                need(gps, "p90", w + ".gps_only", "num"),
            ])
    return rows


def write(path, columns, rows):
    with open(path, "w", newline="", encoding="utf-8") as handle:
        out = csv.writer(handle, lineterminator="\n")
        out.writerow(columns)
        for row in rows:
            out.writerow([repr(v) if isinstance(v, float) else v for v in row])


def main():
    try:
        faults = fault_rows(load("fault_study.json"))
        sweep = sweep_rows(load("noise_sweep.json"))
    except BadInput as err:
        print(f"Lỗi: {err}", file=sys.stderr)
        return 1
    OUT.mkdir(parents=True, exist_ok=True)
    write(OUT / "fault_study.csv", FAULT_COLUMNS, faults)
    write(OUT / "noise_sweep.csv", SWEEP_COLUMNS, sweep)
    print(f"Đã ghi {len(faults)} dòng fault_study.csv và {len(sweep)} dòng noise_sweep.csv vào {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
