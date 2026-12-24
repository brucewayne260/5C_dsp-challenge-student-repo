"""Chạy bộ ước lượng 3D trên một thư mục dữ liệu lạ (kiểu 5A, 5B hoặc 5C) và chấm điểm nếu có truth.

    python src/evaluator/run_challenge_3d.py <thư mục dữ liệu> --out <thư mục kết quả>

Các bước: đọc (formats.load_any) -> kiểm tra (validate_dataset_3d) -> ước lượng (truth được giấu: bộ ước lượng
chỉ nhận một bản sao của dữ liệu với truth = None) -> chấm điểm và tham chiếu (nếu có truth) -> ghi
result.json, estimate.csv, map.png.

Tùy chọn của bộ ước lượng khai báo cố định một lần ở OPTIONS, không đổi sau khi xem điểm.
Mã thoát: 0 khi đọc được dữ liệu (kể cả khi bộ kiểm tra báo không hợp lệ: result.json ghi "valid": false);
2 khi không đọc được dữ liệu; 3 khi bộ ước lượng gặp lỗi.
"""
import argparse
import hashlib
import json
import math
import os
import platform
import sys
import time
from types import SimpleNamespace

HERE = os.path.dirname(os.path.abspath(__file__))


def add_conda_dlls():
    """Chạy python.exe không kích hoạt conda: thêm Library\\bin vào PATH để numpy tìm thấy BLAS (như web/sim3d.py)."""
    folder = os.path.join(sys.prefix, "Library", "bin")
    if os.name == "nt" and os.path.isdir(folder) and folder not in os.environ.get("PATH", ""):
        os.environ["PATH"] = folder + os.pathsep + os.environ.get("PATH", "")


add_conda_dlls()                                    # trước khi nhập numpy
sys.dont_write_bytecode = True
for _p in (HERE, os.path.join(os.path.dirname(HERE), "algorithm", "advanced")):
    if _p not in sys.path:
        sys.path.append(_p)

import numpy as np                                  # noqa: E402

import formats                                      # noqa: E402
import metrics                                      # noqa: E402
import validate_dataset_3d                          # noqa: E402

# Tùy chọn cố định, khai báo trước khi chạy (không chỉnh theo điểm số).
OPTIONS = dict(bias="rw", lever=True, robust="huber", init="self", solver="batch")


def clean(x):
    """Đổi sang kiểu JSON, giữ nguyên độ chính xác số thực; NaN, vô cực thành null."""
    if isinstance(x, dict):
        return {str(k): clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [clean(v) for v in x]
    if isinstance(x, np.ndarray):
        return clean(x.tolist())
    if isinstance(x, (np.floating, float)):
        return float(x) if math.isfinite(x) else None
    if isinstance(x, (np.integer,)):
        return int(x)
    if isinstance(x, np.bool_):
        return bool(x)
    return x


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def versions():
    out = {"python": platform.python_version(), "numpy": np.__version__}
    for name in ("gtsam", "scipy", "matplotlib"):
        try:
            module = __import__(name)
            out[name] = getattr(module, "__version__", "?")
        except ImportError:
            out[name] = None
    return out


def draw_map(path, ds, est, with_truth=True):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(7, 7))
    if with_truth and ds.truth is not None:
        ax.plot(ds.truth.p[:, 0], ds.truth.p[:, 1], "-", color="0.6", lw=1.5, label="truth")
    z = np.asarray(ds.sensor.gps_enu)
    ax.plot(z[:, 0], z[:, 1], ".", color="tab:orange", ms=3, label="GPS")
    ax.plot(est["p"][:, 0], est["p"][:, 1], "-", color="tab:blue", lw=1.2, label="estimate")
    ax.plot(est["p"][0, 0], est["p"][0, 1], "o", color="tab:green", label="start")
    ax.set_xlabel("E [m]"); ax.set_ylabel("N [m]"); ax.set_aspect("equal"); ax.grid(alpha=0.3); ax.legend()
    ax.set_title("%s (%s)" % (ds.name, getattr(ds, "format", "?")))
    fig.savefig(path, dpi=120, bbox_inches="tight")
    plt.close(fig)


def write_result(out_dir, result):
    with open(os.path.join(out_dir, "result.json"), "w", encoding="utf-8") as fh:
        json.dump(clean(result), fh, indent=1, ensure_ascii=False)


def estimate(ds, options=None):
    """Chạy bộ ước lượng trên bản sao KHÔNG có truth. Trả về (kết quả của run(), Options đã dùng)."""
    import estimator
    opt = estimator.Options(**(OPTIONS if options is None else options))
    hidden = SimpleNamespace(**vars(ds))
    hidden.truth = None
    return estimator.FactorGraphINS(hidden, opt).run(), opt


def run(folder, out_dir):
    """Trả về (mã thoát, result)."""
    os.makedirs(out_dir, exist_ok=True)
    tic = time.perf_counter()
    ds, check = validate_dataset_3d.validate_folder(folder)
    result = {"folder": os.path.abspath(folder), "valid": bool(check["ok"]), "validator": check,
              "versions": versions(), "options": dict(OPTIONS)}
    if ds is None:
        result.update(read_error=check["summary"], estimated=False)
        write_result(out_dir, result)
        return 2, result
    result["format"] = ds.format
    result["inputs"] = {os.path.basename(p): sha256(p) for p in formats.input_files(folder)}
    input_fail = [c["name"] for c in check["checks"] if c["level"] == "fail" and c["scope"] == "input"]
    if input_fail:
        result.update(estimated=False, estimate_skipped="dữ liệu vào không hợp lệ: " + ", ".join(input_fail))
        write_result(out_dir, result)
        return 0, result
    try:
        est, opt = estimate(ds)
    except Exception as e:                           # lỗi của bộ ước lượng: ghi lại rồi thoát với mã 3
        result.update(estimated=False, estimate_error=repr(e))
        write_result(out_dir, result)
        return 3, result
    result["estimated"] = True
    result["gps_info"] = est["gps_info"]
    result["init_info"] = est["init_info"]
    result["solver"] = {"final_error": est["final_error"], "iterations_final": est["iterations_final"],
                        "nodes": int(len(est["t"])), "seconds": est["seconds"]}
    # Truth sai CẤU TRÚC (thiếu cột, sai độ dài, NaN, thời gian đi lùi, lệch lưới IMU) thì không chấm điểm và không vẽ;
    # truth đúng cấu trúc nhưng mâu thuẫn vật lý vẫn được chấm (kết quả ghi kèm valid=false).
    unusable = [c["name"] for c in check["checks"] if c["level"] == "fail" and c["name"] in validate_dataset_3d.TRUTH_STRUCTURAL]
    result["metrics"], result["references"] = {}, {}
    if ds.truth is None:
        pass
    elif unusable:
        result["scores_unavailable"] = "đường đi thật không dùng được (%s): không chấm điểm, ước lượng từ cảm biến vẫn được ghi" % ", ".join(unusable)
    else:
        try:
            result["metrics"] = metrics.score(ds, est["t"], est["p"], est["v"], est["eul"])
            refs = metrics.references(ds)
            result["references"] = {"gps_only_h": refs["gps_only_h"],
                                    "imu_only_from_true_start_h": refs["imu_only_h"],
                                    "note": "imu_only_from_true_start bắt đầu từ vị trí, vận tốc, tư thế ĐÚNG của truth: "
                                            "chỉ để so, không phải kết quả của bộ ước lượng"}
        except Exception as e:                       # lỗi chấm điểm không được làm mất kết quả đã tính
            result["metrics"], result["references"] = {}, {}
            result["scores_unavailable"] = "chấm điểm báo lỗi: %r" % (e,)
    try:
        metrics.write_estimate_csv(os.path.join(out_dir, "estimate.csv"), est["t"], est["p"], est["v"], est["eul"])
    except Exception as e:
        result["estimate_csv_error"] = repr(e)
    try:
        draw_map(os.path.join(out_dir, "map.png"), ds, est, with_truth=ds.truth is not None and not unusable)
    except Exception as e:
        result["map_error"] = repr(e)
    result["seconds"] = time.perf_counter() - tic
    write_result(out_dir, result)
    return 0, result


def main(argv=None):
    ap = argparse.ArgumentParser(description="Chạy bộ ước lượng 3D trên một thư mục dữ liệu và chấm điểm.")
    ap.add_argument("folder")
    ap.add_argument("--out", required=True, help="thư mục ghi result.json, estimate.csv, map.png")
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")      # tiếng Việt trên console cp1252
    code, result = run(args.folder, args.out)
    print("valid=%s estimated=%s %s" % (result["valid"], result.get("estimated"), result["validator"]["summary"]))
    for k, v in (result.get("metrics") or {}).items():
        print("  %s = %s" % (k, v))
    return code


if __name__ == "__main__":
    sys.exit(main())
