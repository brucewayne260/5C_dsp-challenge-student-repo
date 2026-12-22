"""Nghiên cứu trên bản ghi xe thật (phần C): bốn cách, 20 hạt giống, các khối được chọn.

Chạy: python make_real_study.py looked [ra.json [k]]   (các khối B1, B3, B5, B7, để xem trước; k mặc định 1)
      python make_real_study.py grid ra.json           (chọn k)
Cài đặt đóng băng: hạt giống 1 đến 20, cùng GPS nhiễu cho cả bốn cách của một khối và
hạt giống, GPS sigma 2.12 m mỗi trục, lọc Butterworth 5 Hz, tối đa 30 vòng, tuyến tính hoá nhanh, Huber 2.5.
Chỉ ghi kết quả của ta (RMSE, đếm, trung bình), không có dòng nào của bản ghi.
Các khối B2, B4, B6 chỉ được tính bởi `final` (một lần, sau khi giới hạn được viết và kiểm thử đạt);
`final` (lần 2) từ chối nếu real_study_v2.json đã có.
      python make_real_study.py mock ra.json           (cùng cấu trúc, số bịa)
"""
import json
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
PROJECT = os.path.dirname(WEB)
SRC = os.path.join(PROJECT, "src")
CORE_DIRS = [os.path.join(SRC, "data_generator", "baseline"), os.path.join(SRC, "algorithm", "baseline"),
             os.path.join(SRC, "evaluator")]
sys.path.insert(0, WEB)
sys.dont_write_bytecode = True

import numpy as np  # noqa: E402

import kitti  # noqa: E402

SETTINGS = {"gps_sigma": 2.12, "filter_type": "butterworth", "filter_cutoff_hz": 5, "max_iterations": 30,
            "huber_limit": 2.5, "imu_noise_scale": 1}
GRID = [1, 1.5, 2, 3, 5, 10, 20, 50]
SEEDS = list(range(1, 21))
SETS = {"looked": ["B1", "B3", "B5", "B7"]}
METHODS = ["gps", "plain", "offset", "huber"]


def start_engine():
    import matlab.engine
    import process_guard
    eng = matlab.engine.start_matlab("-nodesktop -nosplash")
    process_guard.guard(eng)                 # MATLAB (and its windows) ends with this script
    for folder in CORE_DIRS:
        eng.addpath(folder, nargout=0)
    eng.addpath(HERE, nargout=0)
    return eng


def as_matlab(array):
    import matlab
    return matlab.double(np.asarray(array, dtype=float).tolist())


def study(eng, names, scale=1):
    densities = kitti.noise_densities()
    dens = as_matlab([[densities["accel_density"], densities["gyro_density"]]])
    settings = dict(SETTINGS, imu_noise_scale=scale)
    out = {"settings": dict(settings, seeds=SEEDS), "blocks": {}}
    for name in names:
        block = next(b for b in kitti.BLOCKS if b["name"] == name)
        data = kitti.block(block["start_s"])
        began = time.time()
        text = eng.web_real_study_block(as_matlab(data["imu"]), as_matlab(data["gps"]), dens,
                                        as_matlab([SEEDS]), json.dumps(dict(settings, start_s=block["start_s"])))
        rows = json.loads(text)["rows"]
        out["blocks"][name] = {"start_s": block["start_s"], "end_s": block["end_s"], "gps_rows": len(data["gps"]),
                               "step_median": data["step_median"], "step_deviation": data["step_deviation"],
                               "seconds": round(time.time() - began, 1), "rows": rows}
        print(name, "done", out["blocks"][name]["seconds"], "s", flush=True)
    return out


def provenance():
    """Nguồn gốc của kết quả: phiên bản gói, SHA-256 của ba file dữ liệu và của các file tính toán."""
    import hashlib
    state = kitti.status()
    folder = kitti.data_folder()
    sha = lambda path: hashlib.sha256(open(path, "rb").read()).hexdigest()
    computing = ["web/kitti.py", "web/matlab/web_real_data.m", "web/matlab/web_run_real.m",
                 "web/matlab/web_real_study_block.m", "web/matlab/make_real_study.py"]
    core = {}
    for code_dir in CORE_DIRS:
        for name in sorted(os.listdir(code_dir)):
            path = os.path.join(code_dir, name)
            if os.path.isfile(path) and name.endswith(".m"):
                core[name] = sha(path)
    return {"package": "gtsam", "package_version": state["package_version"],
            "data_state": state["state"],
            "data_files_sha256": kitti.parsed_hashes(),          # measured: the exact bytes that are parsed
            "data_files_disk_sha256": {n: sha(os.path.join(folder, n)) for n in kitti.HASHES},   # measured on disk now
            "data_files_expected_sha256": dict(kitti.HASHES),
            "computing_files_sha256": {f: sha(os.path.join(PROJECT, f)) for f in computing},
            "core_files_sha256": core, "settings": dict(SETTINGS), "seeds": SEEDS,
            "noise_stream": "RandStream twister, Seed = mod(seed + 2 + 1e6*start_s, 2^32), randn(M, 2) * gps_sigma",
            "k_rule": "median of final cost / (n/2) of the offset method without Huber on the looked-at blocks, "
                      "nearest to 1 on a log scale; the reference is not used",
            "time_origin": "t0 = first IMU row after the hole of 1.92 s"}


def group_of(result, names):
    """Một nhóm khối: các dòng (mỗi dòng một khối và một hạt giống) và phần tóm tắt."""
    rows = [dict(r, block=b) for b in names for r in result["blocks"][b]["rows"]]
    keep = ("block", "seed", "gps", "plain", "offset", "huber", "metrics", "converged", "restarted", "cost_ratio")
    keep = tuple(k for k in keep if k in rows[0])
    sub = {"blocks": {b: result["blocks"][b] for b in names}}
    return {"blocks": names, "runs": len(rows), "rows": [{k: r[k] for k in keep} for r in rows],
            "summary": summarise(sub)}


def summarise(result):
    """Trung bình theo tập khối và hạt giống; tỉ lệ = (có cách chữa) / (không có), cùng khối và hạt giống."""
    rows = [dict(r, block=b) for b, v in result["blocks"].items() for r in v["rows"]]
    mean = {m: float(np.mean([r[m] for r in rows])) for m in METHODS}
    per_block = {b: {m: float(np.mean([r[m] for r in v["rows"]])) for m in METHODS}
                 for b, v in result["blocks"].items()}
    bad = {m: sum(1 for r in rows if not r["converged"][m]) for m in METHODS[1:]}
    restarted = {m: sum(1 for r in rows if r["restarted"][m]) for m in METHODS[1:]}
    ratio = {"plain_over_gps": mean["plain"] / mean["gps"],
             "offset_over_plain": mean["offset"] / mean["plain"],
             "huber_over_plain": mean["huber"] / mean["plain"],
             "huber_over_offset": mean["huber"] / mean["offset"],
             "offset_over_gps": mean["offset"] / mean["gps"], "huber_over_gps": mean["huber"] / mean["gps"]}
    worst = {m: float(max(r[m] for r in rows)) for m in METHODS}
    extra = {}
    if all("metrics" in r for r in rows):
        extra = {"mean_mean": {m: float(np.mean([r["metrics"][m]["mean"] for r in rows])) for m in METHODS},
                 "mean_max": {m: float(np.mean([r["metrics"][m]["max"] for r in rows])) for m in METHODS},
                 "worst_max": {m: float(max(r["metrics"][m]["max"] for r in rows)) for m in METHODS}}
    wins = {m: sum(1 for r in rows if r[m] < r["gps"]) for m in METHODS[1:]}
    return {"runs": len(rows), "mean_rmse": mean, "per_block_mean_rmse": per_block, "ratios": ratio,
            "worst_rmse": worst, "better_than_gps_count": wins, "not_converged": bad, "restarted": restarted,
            **extra}


def grid(eng, names):
    """Cách chọn k: trung vị của tổng độ lệch cuối / (n/2) của cách có độ lệch,
    không Huber, trên các khối đã xem và hạt giống 1 đến 20; k chọn là k có trung vị gần 1 nhất (thang log).
    RMSE theo k chỉ để tham khảo, không dùng để chọn, đường tham chiếu không dùng."""
    out = {"grid": GRID, "per_k": {}}
    for k in GRID:
        result = study(eng, names, k)
        rows = [r for v in result["blocks"].values() for r in v["rows"]]
        ratios = [r["cost_ratio"]["offset"] for r in rows]
        out["per_k"][str(k)] = {"median_cost_ratio": float(np.median(ratios)),
                                "cost_ratio_p10_p90": [float(np.percentile(ratios, 10)), float(np.percentile(ratios, 90))],
                                "summary": summarise(result)}
        print("k", k, "median final cost / (n/2):", round(out["per_k"][str(k)]["median_cost_ratio"], 3), flush=True)
    out["chosen_k"] = min(GRID, key=lambda k: abs(np.log(out["per_k"][str(k)]["median_cost_ratio"])))
    return out


STUDY_FILE = os.path.join(WEB, "sample", "real_study.json")
GROUPS = {"looked": ["B1", "B3", "B5", "B7"], "clean": ["B4", "B6"], "partly_seen": ["B2"]}


def assemble(by_k, grid_result, synthetic=False):
    """Cấu trúc của web/sample/real_study.json (cùng cấu trúc với kết quả của lệnh `mock`)."""
    sets = {}
    for k, result in by_k.items():
        sets["k%g" % k] = {"imu_noise_scale": k, **{name: group_of(result, names) for name, names in GROUPS.items()}}
    out = {"synthetic": synthetic, "methods": METHODS, "seeds": SEEDS, "groups": GROUPS, "sets": sets,
           "grid": {"chosen_k": grid_result["chosen_k"], "rule": "looked-at blocks only",
                    "per_k": {k: {"median_cost_ratio": v["median_cost_ratio"], "mean_rmse": v["summary"]["mean_rmse"]}
                              for k, v in grid_result["per_k"].items()}}}
    return out


def mock():
    """Cùng cấu trúc với kết quả thật, các số do ta bịa (không có gì từ bản ghi)."""
    import random
    rnd = random.Random(7)
    by_k = {}
    for k in (1, 20):
        blocks = {}
        for block in kitti.BLOCKS:
            rows = []
            for s in SEEDS:
                row = {"seed": s, "gps": 3 + rnd.random() / 5, "plain": 5 + rnd.random(), "offset": 2 + rnd.random(),
                       "huber": 2 + rnd.random(), "converged": dict(plain=True, offset=True, huber=True),
                       "restarted": dict(plain=False, offset=False, huber=False),
                       "cost_ratio": dict(plain=2.0, offset=1.5, huber=1.5)}
                row["metrics"] = {m: {"rmse": row[m], "mean": 0.85 * row[m], "max": 2.4 * row[m]} for m in METHODS}
                rows.append(row)
            blocks[block["name"]] = {"start_s": block["start_s"], "end_s": block["end_s"], "rows": rows}
        by_k[k] = {"blocks": blocks}
    fake_grid = {"chosen_k": 20, "per_k": {str(k): {"median_cost_ratio": 3.0 / (1 + k / 5),
                                                    "summary": {"mean_rmse": {m: 2.0 for m in METHODS}}} for k in GRID}}
    out = assemble(by_k, fake_grid, synthetic=True)
    out["provenance"] = {"note": "giá trị bịa; bản thật có phiên bản gói, SHA-256, cài đặt, công thức nhiễu"}
    return out


STUDY_V2_FILE = os.path.join(WEB, "sample", "real_study_v2.json")
WORK = os.environ.get("INSGPS_STUDY_WORK") or tempfile.gettempdir()      # nơi giữ file làm việc, ngoài kho
MANIFEST_FILE = os.path.join(WORK, "manifest_run2.json")


def sha256_file(path):
    import hashlib
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def ensure_expected(manifest):
    """Refuse unless the state is ready and the measured hashes (parsed bytes and disk) equal the expected ones."""
    expected = manifest["data_files_expected_sha256"]
    if manifest["data_state"] != "ready" or manifest["data_files_sha256"] != expected \
            or manifest["data_files_disk_sha256"] != expected:
        sys.exit("Dữ liệu không đúng bản đã kiểm chứng (trạng thái %s): không tính, không ghi." % manifest["data_state"])


def compare_runs(first, second):
    """Run 2 against run 1: biggest absolute difference of RMSE and cost ratio, and counts of different flags."""
    worst_rmse = worst_cost = 0.0
    flags = 0
    rows = 0
    for name, setting in first["sets"].items():
        for group in GROUPS:
            for a, b in zip(setting[group]["rows"], second["sets"][name][group]["rows"]):
                rows += 1
                assert (a["block"], a["seed"]) == (b["block"], b["seed"])
                for m in METHODS:
                    worst_rmse = max(worst_rmse, abs(a[m] - b[m]))
                    if b["metrics"][m]["rmse"] != b[m]:
                        flags += 1
                for m in METHODS[1:]:
                    worst_cost = max(worst_cost, abs(a["cost_ratio"][m] - b["cost_ratio"][m]))
                    flags += (a["converged"][m] != b["converged"][m]) + (a["restarted"][m] != b["restarted"][m])
    return {"rows": rows, "max_abs_rmse_difference": worst_rmse, "max_abs_cost_ratio_difference": worst_cost,
            "different_flags": flags, "within_1e-9": worst_rmse <= 1e-9 and worst_cost <= 1e-9 and flags == 0}


def final():
    """Lần tính thứ hai: cả bảy khối, k = 1 và k = 20, ra real_study_v2.json (có mean và max).
    Bản kê (phiên bản, hash dữ liệu, file tính toán, lõi, cài đặt, hạt giống) được ghi TRƯỚC lần tính đầu,
    kiểm lại trước khi ghi; khác thì không ghi."""
    if not os.path.exists(STUDY_FILE):
        sys.exit("real_study.json (lần 1) phải còn nguyên.")
    if os.path.exists(STUDY_V2_FILE):
        sys.exit("real_study_v2.json đã có: lần tính thứ hai chỉ làm một lần.")
    if kitti.status()["state"] != "ready":
        sys.exit("Gói hoặc file dữ liệu không đúng bản đã kiểm chứng.")
    before = provenance()
    ensure_expected(before)
    with open(MANIFEST_FILE, "w", encoding="utf-8", newline="\n") as fh:      # ghi trước khi tính
        json.dump(before, fh, indent=1)
    first = json.load(open(STUDY_FILE, encoding="utf-8"))
    eng = start_engine()
    try:
        grid_result = json.load(open(os.path.join(WORK, "grid.json")))
        by_k = {}
        for k in (1, 20):
            by_k[k] = study(eng, [b["name"] for b in kitti.BLOCKS], k)
        out = assemble(by_k, grid_result)
        after = provenance()
        ensure_expected(after)
        if after != before or json.load(open(MANIFEST_FILE, encoding="utf-8")) != before:
            sys.exit("Bản kê đã đổi trong lúc tính: không ghi kết quả.")
        out["run"] = 2
        out["previous_run"] = {"file": "real_study.json", "sha256": sha256_file(STUDY_FILE),
                           "note": "Run 1 recorded its hashes after the computation; they were found unchanged when checked "
                                   "afterwards. Run 1 stays the deciding run and is not edited."}
        out["provenance"] = before
        out["provenance_note"] = "manifest written before the first evaluation and verified unchanged before writing"
        out["axis_checks"] = kitti.axis_checks()
        out["comparison_with_run_1"] = compare_runs(first, out)
        with open(STUDY_V2_FILE, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(out, fh, indent=1)
        return out
    finally:
        eng.quit()


if __name__ == "__main__":
    if sys.argv[1] == "mock":
        path = sys.argv[2]
        json.dump(mock(), open(path, "w", encoding="utf-8"), indent=1)
        sys.exit(0)
    if sys.argv[1] == "final":
        result = final()
        print("comparison with run 1:", json.dumps(result["comparison_with_run_1"]))
        sys.exit(0)
    which = sys.argv[1]
    eng = start_engine()
    try:
        if which == "grid":
            result = grid(eng, SETS["looked"])
            if len(sys.argv) > 2:
                with open(sys.argv[2], "w", encoding="utf-8") as fh:
                    json.dump(result, fh, indent=1)
            print("chosen k:", result["chosen_k"])
            sys.exit(0)
        scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1
        result = study(eng, SETS[which], scale)
        result["summary"] = summarise(result)
        if len(sys.argv) > 2:
            with open(sys.argv[2], "w", encoding="utf-8") as fh:
                json.dump(result, fh, indent=1)
        print(json.dumps(result["summary"], indent=1))
    finally:
        eng.quit()
