"""Kiểm tra một bộ dữ liệu 3D trước khi chạy bộ ước lượng.

validate(ds) -> {"checks": [{name, level, value, limit, note, scope}], "ok", "summary"}
  level: "pass" | "warn" | "fail"; ok = không có check nào "fail".
  scope: "input" (dữ liệu vào, bộ ước lượng không chạy được nếu hỏng) | "truth" (phần chấm điểm).

Nguyên tắc:
  - Kiểm tra theo đại lượng vật lý, không theo tên bộ dữ liệu.
  - File hỏng (thiếu cột, rỗng, NaN, sai độ dài, thời gian đi lùi) cho ra một check "fail" có tên, không để lọt ra
    lỗi chỉ số mảng. Truth: kiểm tra cột, số hữu hạn, độ dài, thứ tự thời gian trước, rồi mới tính đạo hàm.
  - Thời gian GPS dùng giờ đã sửa (t_gps - độ trễ khai báo).
"""
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [p for p in (HERE, os.path.join(os.path.dirname(HERE), "algorithm", "advanced")) if p not in sys.path]

import baseline_io                                    # noqa: E402
import formats                                        # noqa: E402

G = 9.81
G_W = np.array([0.0, 0.0, -G])

# ---- giới hạn có tên và lý do ----
PERIOD_TOL = 0.01          # chu kỳ IMU đều: lệch tối đa 1 % (bộ ước lượng dùng một tần số nguyên)
RATE_TOL = 0.01            # tần số IMU thực tế so với khai báo: 1 %
GPS_RATE_TOL = 0.05        # tần số GPS khai báo: lấy trung vị khoảng cách giữa hai lần đo, cho phép 5 %
ACC_MAX = 4 * G            # |lực riêng| lớn nhất [m/s^2]: cảm biến tầm 4 g, vượt là sai đơn vị hoặc hỏng
GYRO_MAX = 5.0             # |tốc độ góc| lớn nhất [rad/s]
GPS_STEP_MAX = 70.0        # [m/s] bước nhảy GPS liên tiếp: lớn hơn là cảnh báo (có thể là outlier, không phải lỗi)
GPS_DELAY_MAX = 1.0        # [s] độ trễ GPS khai báo: phải hữu hạn và không quá 1 giây (như bộ đọc 2D)
POS_VEL_REL = 0.02         # vị trí và vận tốc truth phải khớp nhau: RMS lệch <= max(0.05 m/s, 2 % RMS tốc độ)
POS_VEL_ABS = 0.05
IMU_PASS_SIGMAS = 3.0      # phần dư IMU so với truth <= 3 sigma mỗi mẫu: đạt
IMU_WARN_SIGMAS = 10.0     # <= 10 sigma: cảnh báo (hệ số tỉ lệ, lệch trục của 5A), lớn hơn là lỗi
NOISE_KEYS = ("acc_nd", "gyro_nd", "acc_rw", "gyro_rw", "acc_bi", "gyro_bi")   # đại lượng nhiễu: hữu hạn và >= 0 (0 được giữ: bộ ước lượng có sàn riêng)
ACC_FLOOR = 0.005          # [m/s^2] sàn cho sigma gia tốc (IMU lý tưởng sigma 0; truth làm tròn, đạo hàm số)
GYRO_FLOOR = 5e-5          # [rad/s] sàn cho sigma con quay
GPS_RATIO = (0.5, 2.0)     # sigma GPS đo được / sigma khai báo nằm ngoài khoảng này thì cảnh báo


# Kiểm tra về CẤU TRÚC của truth (cột, độ dài, số hữu hạn, thứ tự thời gian, cùng lưới với IMU). Một trong các kiểm tra này
# thất bại thì truth không thể dùng để chấm điểm hay vẽ; truth mâu thuẫn về vật lý nhưng đúng cấu trúc thì vẫn chấm được.
TRUTH_STRUCTURAL = ("truth_columns", "truth_lengths", "truth_finite", "truth_time_increasing", "truth_on_imu_grid",
                    "truth_unexpected_error")


def _check(name, level, value, limit, note, scope="input"):
    return {"name": name, "level": level, "value": value, "limit": limit, "note": note, "scope": scope}


def _has(ds, *path):
    obj = ds
    for p in path:
        obj = getattr(obj, p, None)
        if obj is None:
            return False
    return True


def _array(obj, name, cols=None):
    """Mảng float 1 chiều (cols=None) hoặc (n, cols); None nếu không đổi được."""
    x = getattr(obj, name, None)
    if x is None:
        return None
    try:
        a = np.asarray(x, float)
    except (TypeError, ValueError):
        return None
    if cols is None:
        return a if a.ndim == 1 else None
    return a if a.ndim == 2 and a.shape[1] == cols else None


def _rot_stack(eul):
    """Ma trận xoay thân -> thế giới (Rz Ry Rx) cho từng dòng [roll, pitch, yaw]; giống metrics.rot_from_euler."""
    cr, sr = np.cos(eul[:, 0]), np.sin(eul[:, 0])
    cp, sp = np.cos(eul[:, 1]), np.sin(eul[:, 1])
    cy, sy = np.cos(eul[:, 2]), np.sin(eul[:, 2])
    r = np.empty((len(eul), 3, 3))
    r[:, 0, 0], r[:, 0, 1], r[:, 0, 2] = cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr
    r[:, 1, 0], r[:, 1, 1], r[:, 1, 2] = sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr
    r[:, 2, 0], r[:, 2, 1], r[:, 2, 2] = -sp, cp * sr, cp * cr
    return r


def _log_so3(r):
    """Vector xoay của từng ma trận (n, 3, 3)."""
    c = np.clip((np.trace(r, axis1=1, axis2=2) - 1) / 2, -1, 1)
    th = np.arccos(c)
    v = 0.5 * np.column_stack([r[:, 2, 1] - r[:, 1, 2], r[:, 0, 2] - r[:, 2, 0], r[:, 1, 0] - r[:, 0, 1]])
    sin = np.sin(th)
    k = np.where(sin > 1e-8, th / np.where(sin > 1e-8, sin, 1.0), 1.0)
    return v * k[:, None]


def _rms(x):
    return float(np.sqrt(np.mean(np.asarray(x) ** 2)))


# ---------------------------------------------------------------- thông số cảm biến
def _sensor_params(s, out):
    """Hình dạng, kiểu số, hữu hạn và miền giá trị của thông số cảm biến, KHÔNG phụ thuộc có truth hay không.
    Nhiễu, hệ số tỉ lệ: hữu hạn và >= 0 (nhiễu 0 được giữ, bộ ước lượng có sàn). Cần ăng-ten, độ trễ: có thể âm, chỉ cần
    hữu hạn và đúng dạng. Trả về True nếu dùng được."""
    ok = True
    sig = _array(s, "gps_sigma")
    bad = sig is None or sig.shape != (3,) or not np.all(np.isfinite(sig)) or bool(np.any(sig < 0))
    out.append(_check("sensor_gps_sigma", "fail" if bad else "pass", None if sig is None else sig.tolist(), "3 số hữu hạn, >= 0",
                      "sigma GPS ba trục (m); 0 được giữ và bộ ước lượng dùng sàn 0.05 m"))
    ok &= not bad
    lev = _array(s, "lever") if getattr(s, "lever", None) is not None else None
    bad = lev is None or lev.shape != (3,) or not np.all(np.isfinite(lev))
    out.append(_check("sensor_lever", "fail" if bad else "pass", None if lev is None else lev.tolist(), "3 số hữu hạn",
                      "khoảng lệch ăng-ten GPS so với IMU trong hệ xe (m); có thể âm"))
    ok &= not bad
    nz = getattr(s, "imu_noise", None)
    probs = []
    if not isinstance(nz, dict):
        probs.append("thiếu từ điển nhiễu IMU")
    else:
        for k in NOISE_KEYS + ("tau",):
            try:
                v = float(nz[k])
            except (KeyError, TypeError, ValueError):
                probs.append("%s thiếu hoặc không phải số" % k)
                continue
            if not np.isfinite(v) or (v <= 0 if k == "tau" else v < 0):
                probs.append("%s = %r nằm ngoài miền (%s)" % (k, v, "hữu hạn, > 0" if k == "tau" else "hữu hạn, >= 0"))
    out.append(_check("sensor_imu_noise", "fail" if probs else "pass", probs, "nhiễu hữu hạn >= 0, tau hữu hạn > 0",
                      "mật độ nhiễu trắng, random walk, bias instability của IMU"))
    ok &= not probs
    try:
        offset = float(getattr(s, "gps_time_offset", 0.0))
    except (TypeError, ValueError):
        offset = float("nan")
    bad = (not np.isfinite(offset)) or abs(offset) > GPS_DELAY_MAX
    out.append(_check("gps_delay", "fail" if bad else "pass", offset if np.isfinite(offset) else None, GPS_DELAY_MAX,
                      "độ trễ giờ GPS khai báo [s]: hữu hạn và |độ trễ| <= 1 s"))
    ok &= not bad
    return bool(ok)


# ---------------------------------------------------------------- dữ liệu vào
def _inputs(ds, out):
    """Trả về (t, acc, gyro, tg, z, offset, fs) khi cấu trúc dùng được, ngược lại None."""
    s = getattr(ds, "sensor", None)
    if s is None:
        out.append(_check("sensor_present", "fail", None, None, "bộ dữ liệu không có phần cảm biến"))
        return None
    t, acc, gyro = _array(s, "t_imu"), _array(s, "acc", 3), _array(s, "gyro", 3)
    tgps, z = _array(s, "t_gps"), _array(s, "gps_enu", 3)
    missing = [n for n, a in (("t_imu", t), ("acc", acc), ("gyro", gyro), ("t_gps", tgps), ("gps_enu", z)) if a is None]
    if missing:
        out.append(_check("columns_present", "fail", missing, [], "thiếu hoặc sai dạng: " + ", ".join(missing)))
        return None
    out.append(_check("columns_present", "pass", [], [], "đủ cột IMU và GPS"))
    n, m = len(t), len(tgps)
    bad = []
    if len(acc) != n or len(gyro) != n:
        bad.append("IMU: t=%d acc=%d gyro=%d" % (n, len(acc), len(gyro)))
    if len(z) != m:
        bad.append("GPS: t=%d enu=%d" % (m, len(z)))
    out.append(_check("array_lengths", "fail" if bad else "pass", bad, [], "; ".join(bad) or "các mảng cùng độ dài"))
    out.append(_check("not_empty", "fail" if (n < 3 or m < 1) else "pass", [n, m], "IMU >= 3 mẫu, GPS >= 1 lần đo",
                      "số mẫu IMU và số lần đo GPS"))
    if bad or n < 3 or m < 1:
        return None
    nan = int((~np.isfinite(t)).sum() + (~np.isfinite(acc)).sum() + (~np.isfinite(gyro)).sum()
              + (~np.isfinite(tgps)).sum() + (~np.isfinite(z)).sum())
    out.append(_check("finite_values", "fail" if nan else "pass", nan, 0, "số giá trị NaN hoặc vô cực trong IMU và GPS"))
    inc_imu = bool(np.all(np.diff(t) > 0)) if nan == 0 else False
    inc_gps = bool(np.all(np.diff(tgps) > 0)) if nan == 0 else False
    out.append(_check("time_increasing_imu", "pass" if inc_imu else "fail", int((np.diff(t) <= 0).sum()) if nan == 0 else None,
                      0, "số khoảng thời gian IMU không dương"))
    out.append(_check("time_increasing_gps", "pass" if inc_gps else "fail", int((np.diff(tgps) <= 0).sum()) if nan == 0 else None,
                      0, "số khoảng thời gian GPS không dương"))
    if nan or not inc_imu or not inc_gps:
        return None
    if not _sensor_params(s, out):
        return None                    # không tính tần số, ghép GPS... bằng thông số hỏng
    dt = np.diff(t)
    med = float(np.median(dt))
    dev = float(np.max(np.abs(dt - med)) / med)
    out.append(_check("imu_period_regular", "pass" if dev <= PERIOD_TOL else "fail", dev, PERIOD_TOL,
                      "độ lệch lớn nhất của chu kỳ IMU so với chu kỳ trung vị (tỉ lệ)"))
    fs = 1 / med
    declared = _declared_rates(ds)
    for key, measured, tol, level, label in (("imu", fs, RATE_TOL, "fail", "IMU"),
                                              ("gps", 1 / float(np.median(np.diff(tgps))) if m > 1 else None,
                                               GPS_RATE_TOL, "warn", "GPS")):
        want = declared.get(key)
        if want is not None and (not np.isfinite(want) or want <= 0):
            out.append(_check("rate_" + key, "fail", want if np.isfinite(want) else None, "> 0 và hữu hạn",
                              "%s: tần số khai báo phải là số dương hữu hạn" % label))
        elif want is None or measured is None:
            out.append(_check("rate_" + key, "pass", measured, None, "%s: không khai báo tần số hoặc chỉ có một mẫu, bỏ qua" % label))
        else:
            err = abs(measured - want) / want
            out.append(_check("rate_" + key, "pass" if err <= tol else level, measured, want,
                              "%s: tần số đo được so với khai báo, sai lệch tương đối %.3g (giới hạn %g)" % (label, err, tol)))
    big = float(np.max(np.linalg.norm(acc, axis=1)))
    out.append(_check("acc_range", "pass" if big <= ACC_MAX else "fail", big, ACC_MAX, "|lực riêng| lớn nhất [m/s^2] (4 g)"))
    big = float(np.max(np.linalg.norm(gyro, axis=1)))
    out.append(_check("gyro_range", "pass" if big <= GYRO_MAX else "fail", big, GYRO_MAX, "|tốc độ góc| lớn nhất [rad/s]"))
    offset = float(getattr(s, "gps_time_offset", 0.0))
    tg = tgps - offset
    half = 0.5 / fs
    outside = int(((tg < t[0] - half) | (tg > t[-1] + half)).sum())
    level = "pass" if outside == 0 else ("fail" if outside == m else "warn")
    out.append(_check("gps_inside_imu_span", level, outside, 0, "số lần đo GPS nằm ngoài khoảng thời gian IMU (giờ đã sửa)"))
    sample, snap = baseline_io.associate_gps(t, tgps, offset, int(round(fs)))
    dropped = int((sample < 0).sum()) - outside
    out.append(_check("gps_matches_imu_sample", "pass" if dropped <= 0 else "warn", max(dropped, 0), 0,
                      "số lần đo GPS bị bỏ vì cách mẫu IMU gần nhất hơn nửa chu kỳ hoặc trùng mẫu với lần đo trước"))
    if m > 1:
        speed = np.linalg.norm(np.diff(z, axis=0), axis=1) / np.diff(tg)
        jumps = int((speed > GPS_STEP_MAX).sum())
        out.append(_check("gps_steps", "warn" if jumps else "pass", jumps, GPS_STEP_MAX,
                          "số bước GPS liên tiếp có tốc độ ngầm > 70 m/s (thường là outlier)"))
    return t, acc, gyro, tg, z, offset, fs


def _declared_rates(ds):
    cfg = getattr(ds, "cfg", None)
    if not isinstance(cfg, dict):
        return {}
    fmt = getattr(ds, "format", None)
    try:
        if fmt == "5b" or "imu_hz" in cfg:
            return {"imu": float(cfg["imu_hz"]) if "imu_hz" in cfg else None,
                    "gps": float(cfg["gps_hz"]) if "gps_hz" in cfg else None}
        return {"imu": float(cfg["fsIMU"]) if "fsIMU" in cfg else None,
                "gps": float(cfg["gps"]["fs"]) if "fs" in cfg.get("gps", {}) else None}
    except (TypeError, ValueError, KeyError):
        return {}


# ---------------------------------------------------------------- truth
def _truth(ds, parts, out):
    """Các kiểm tra với truth. Thứ tự: cột, hữu hạn, độ dài, thời gian; rồi mới đạo hàm."""
    t_imu, acc, gyro, tg, z, offset, fs = parts
    tr = getattr(ds, "truth", None)
    if tr is None:
        out.append(_check("truth_present", "pass", False, None, "không có truth: bỏ qua các kiểm tra chấm điểm", "truth"))
        return
    arrays = {"t": _array(tr, "t"), "p": _array(tr, "p", 3), "v": _array(tr, "v", 3), "eul": _array(tr, "eul", 3),
              "bias_acc": _array(tr, "bias_acc", 3), "bias_gyro": _array(tr, "bias_gyro", 3)}
    missing = [k for k, a in arrays.items() if a is None]
    out.append(_check("truth_columns", "fail" if missing else "pass", missing, [], "cột truth thiếu hoặc sai dạng", "truth"))
    if missing:
        return
    n = len(arrays["t"])
    lens = {k: len(a) for k, a in arrays.items()}
    same = len(set(lens.values())) == 1 and n >= 3
    out.append(_check("truth_lengths", "pass" if same else "fail", lens, "bằng nhau, >= 3", "độ dài các cột truth", "truth"))
    if not same:
        return
    nan = int(sum((~np.isfinite(a)).sum() for a in arrays.values()))
    out.append(_check("truth_finite", "fail" if nan else "pass", nan, 0, "số giá trị NaN hoặc vô cực trong truth", "truth"))
    if nan:
        return
    inc = bool(np.all(np.diff(arrays["t"]) > 0))
    out.append(_check("truth_time_increasing", "pass" if inc else "fail", int((np.diff(arrays["t"]) <= 0).sum()), 0,
                      "số khoảng thời gian truth không dương", "truth"))
    if not inc:
        return
    on_grid = n == len(t_imu) and bool(np.allclose(arrays["t"], t_imu, atol=1e-6))
    out.append(_check("truth_on_imu_grid", "pass" if on_grid else "fail", [n, len(t_imu)], "cùng lưới thời gian với IMU",
                      "truth và IMU phải cùng mốc thời gian để so từng mẫu", "truth"))
    if not on_grid:
        return
    t, p, v, eul = arrays["t"], arrays["p"], arrays["v"], arrays["eul"]
    dt = np.diff(t)
    # --- vị trí so với vận tốc
    dp = np.diff(p, axis=0) / dt[:, None]
    vm = 0.5 * (v[1:] + v[:-1])
    res = _rms(np.linalg.norm(dp - vm, axis=1))
    limit = max(POS_VEL_ABS, POS_VEL_REL * _rms(np.linalg.norm(vm, axis=1)))
    out.append(_check("truth_position_velocity", "pass" if res <= limit else "fail", res, limit,
                      "RMS của (đạo hàm vị trí - vận tốc) [m/s]; giới hạn max(0.05, 2 % RMS tốc độ)", "truth"))
    # --- IMU so với truth: lực riêng R^T (a - g) và tốc độ góc log(R_k^T R_k+1) / dt, đều bỏ bias truth
    r = _rot_stack(eul)
    a_w = (v[2:] - v[:-2]) / (t[2:] - t[:-2])[:, None]
    f_pred = np.einsum("nji,nj->ni", r[1:-1], a_w - G_W)
    f_res = acc[1:-1] - arrays["bias_acc"][1:-1] - f_pred
    rel = np.einsum("nji,njk->nik", r[:-2], r[2:])                     # R_{k-1}^T R_{k+1}
    w_pred = _log_so3(rel) / (t[2:] - t[:-2])[:, None]
    w_res = gyro[1:-1] - arrays["bias_gyro"][1:-1] - w_pred
    nz = getattr(getattr(ds, "sensor", None), "imu_noise", None) or {}
    for name, resid, nd, floor, unit in (("truth_imu_accel", f_res, nz.get("acc_nd", 0.0), ACC_FLOOR, "m/s^2"),
                                         ("truth_imu_gyro", w_res, nz.get("gyro_nd", 0.0), GYRO_FLOOR, "rad/s")):
        sigma = max(float(nd) * np.sqrt(fs), floor)
        e = _rms(resid)
        level = "pass" if e <= IMU_PASS_SIGMAS * sigma else ("warn" if e <= IMU_WARN_SIGMAS * sigma else "fail")
        out.append(_check(name, level, e, IMU_PASS_SIGMAS * sigma,
                          "RMS phần dư của số đo IMU so với giá trị suy từ truth [%s]; sigma mỗi mẫu %.3g; "
                          "đạt <= 3 sigma, cảnh báo <= 10 sigma" % (unit, sigma), "truth"))
    # --- GPS so với truth (vị trí ăng-ten = p + R * cần)
    s = ds.sensor
    lever = _array(s, "lever")
    sig = _array(s, "gps_sigma")
    tgc = np.clip(tg, t[0], t[-1])
    right = np.clip(np.searchsorted(t, tgc), 1, n - 1)
    idx = np.where(np.abs(t[right] - tgc) < np.abs(tgc - t[right - 1]), right, right - 1)
    ant = p[idx] + np.einsum("nij,j->ni", r[idx], lever)
    err = z - ant
    robust = 1.4826 * np.median(np.abs(err - np.median(err, axis=0)), axis=0)
    if np.any(sig <= 0):
        out.append(_check("truth_gps_spread", "pass", robust.tolist(), GPS_RATIO, "sigma khai báo bằng 0: không so tỉ số", "truth"))
        return
    ratio = robust / sig
    bad = bool(np.any(ratio < GPS_RATIO[0]) or np.any(ratio > GPS_RATIO[1]))
    out.append(_check("truth_gps_spread", "warn" if bad else "pass", ratio.tolist(), list(GPS_RATIO),
                      "độ lệch chuẩn bền vững (1.4826 MAD) của sai số GPS so với truth, chia cho sigma khai báo (E, N, U)", "truth"))


def validate(ds):
    checks = []
    try:
        parts = _inputs(ds, checks)
    except Exception as e:                     # lưới an toàn cuối cùng: vẫn là một check có tên
        checks.append(_check("inputs_unexpected_error", "fail", repr(e), None, "kiểm tra dữ liệu vào gặp lỗi không lường trước"))
        parts = None
    if parts is not None:
        try:
            _truth(ds, parts, checks)
        except Exception as e:
            checks.append(_check("truth_unexpected_error", "fail", repr(e), None,
                                 "kiểm tra truth gặp lỗi không lường trước", "truth"))
    counts = {k: sum(c["level"] == k for c in checks) for k in ("pass", "warn", "fail")}
    ok = counts["fail"] == 0
    summary = "%s: %d đạt, %d cảnh báo, %d lỗi" % ("hợp lệ" if ok else "KHÔNG hợp lệ", counts["pass"], counts["warn"], counts["fail"])
    return {"checks": checks, "ok": ok, "summary": summary}


def validate_folder(folder):
    """Đọc thư mục rồi kiểm tra. Trả về (ds hoặc None, kết quả). File hỏng thành một check fail có tên."""
    try:
        ds = formats.load_any(folder)
    except formats.DataFormatError as e:
        res = {"checks": [_check(e.name, "fail", None, None, str(e))], "ok": False, "summary": "KHÔNG đọc được: " + str(e)}
        return None, res
    return ds, validate(ds)


def main(argv=None):
    import argparse
    import json
    ap = argparse.ArgumentParser(description="Kiểm tra một thư mục dữ liệu 3D (5A, 5B hoặc 5C).")
    ap.add_argument("folder")
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")
    ds, res = validate_folder(args.folder)
    print(json.dumps(res, indent=1, ensure_ascii=False, default=str))
    return 0 if ds is not None else 2


if __name__ == "__main__":
    sys.exit(main())
