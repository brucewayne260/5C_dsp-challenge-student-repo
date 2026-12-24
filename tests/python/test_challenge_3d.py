"""Bộ ước lượng 3D trên dữ liệu 5A, 5B, 5C: định dạng, giờ GPS, khởi tạo khi đang chạy, bộ kiểm tra, chạy thử.

Luôn chạy: dữ liệu tổng hợp ghi vào tmp_path. Dữ liệu của nhóm khác chỉ chạy khi có biến môi trường
FOREIGN_DATA_ROOT (thư mục chứa hai bản sao DSP_Team5A_FactorGraph và Group5B_FactorGraph), nếu không thì bỏ qua.
"""
import csv
import json
import os
import shutil
from types import SimpleNamespace

import numpy as np
import pytest

import baseline_io
import estimator
import formats
import metrics
import run_challenge_3d
import sim3d
import validate_dataset_3d as vd

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FOREIGN = os.environ.get("FOREIGN_DATA_ROOT")
OPTIONS = dict(bias="rw", lever=True, robust="huber", init="self")
G = 9.81


# ------------------------------------------------------------------ dữ liệu tổng hợp
def track(duration=20.0, fs=100, still_s=0.0, turn_at=8.0, turn_rate=0.3, speed=5.0):
    """Xe đi thẳng về phía đông, đến turn_at thì quay đều; still_s > 0: đứng yên still_s giây đầu rồi tăng tốc 2 s,
    still_s = 0: chạy đều ngay từ giây 0.
    Trả về dict các mảng cùng lưới IMU (vị trí, vận tốc, gia tốc thế giới, hướng, tốc độ góc)."""
    t = np.arange(0, int(duration * fs) + 1) / fs
    ramp = still_s > 0                                  # không đứng yên: chạy đều ngay từ giây 0
    sp = np.clip((t - still_s) / 2.0, 0, 1) * speed if ramp else np.full_like(t, speed)
    sp_dot = np.where((t >= still_s) & (t < still_s + 2.0), speed / 2.0, 0.0) if ramp else 0 * t
    h = np.where(t > turn_at, turn_rate * (t - turn_at), 0.0)
    h_dot = np.where(t > turn_at, turn_rate, 0.0)
    v = np.column_stack([sp * np.cos(h), sp * np.sin(h), 0 * t])
    a = np.column_stack([sp_dot * np.cos(h) - sp * h_dot * np.sin(h), sp_dot * np.sin(h) + sp * h_dot * np.cos(h), 0 * t])
    p = np.zeros_like(v)
    p[1:] = np.cumsum(0.5 * (v[1:] + v[:-1]) * np.diff(t)[:, None], axis=0)
    return {"t": t, "p": p, "v": v, "a": a, "yaw": h, "yaw_rate": h_dot}


def rot_z(h):
    c, s = np.cos(h), np.sin(h)
    r = np.zeros((len(h), 3, 3))
    r[:, 0, 0], r[:, 0, 1], r[:, 1, 0], r[:, 1, 1], r[:, 2, 2] = c, -s, s, c, 1
    return r


def sensors(tr, acc_sigma, gyro_sigma, seed=1):
    rng = np.random.default_rng(seed)
    r = rot_z(tr["yaw"])
    f = np.einsum("nji,nj->ni", r, tr["a"] + np.array([0, 0, G])) + rng.normal(0, acc_sigma, (len(r), 3))
    w = np.column_stack([0 * tr["t"], 0 * tr["t"], tr["yaw_rate"]]) + rng.normal(0, gyro_sigma, (len(r), 3))
    return r, f, w


def write_csv(path, header, rows):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        fh.write(header + "\n")
        np.savetxt(fh, rows, delimiter=",", fmt="%.10g")


def make_5b(folder, offset=0.03, gps_hz=2, truth=True, outage=None, **kw):
    """Thư mục kiểu 5B: IMU 100 Hz, GPS 2 Hz đóng dấu trễ offset giây."""
    tr = track(**kw)
    r, f, w = sensors(tr, 0.05, 0.005)
    lever = np.array([0.25, -0.1, 0.15])
    gt = tr["t"][:: 100 // gps_hz]
    idx = np.arange(0, len(tr["t"]), 100 // gps_hz)
    if outage:
        idx = idx[(gt < outage[0]) | (gt > outage[1])]
    rng = np.random.default_rng(2)
    z = tr["p"][idx] + np.einsum("nij,j->ni", r[idx], lever) + rng.normal(0, [1, 1, 1.5], (len(idx), 3))
    os.makedirs(folder, exist_ok=True)
    meta = {"imu_hz": 100.0, "gps_hz": float(gps_hz), "accel_noise_std": 0.05, "gyro_noise_std": 0.005,
            "accel_bias_init_std": 0.0, "gyro_bias_init_std": 0.0, "accel_bias_rw_std": 0.001,
            "gyro_bias_rw_std": 0.0001, "lever_arm_b": lever.tolist(), "gps_time_offset_s": offset,
            "gps_noise_std": [1.0, 1.0, 1.5], "gps_outages": [list(outage)] if outage else [],
            "gps_outlier_prob": 0.0, "gps_outlier_std": 0.0}
    json.dump(meta, open(os.path.join(folder, "metadata.json"), "w"))
    write_csv(os.path.join(folder, "imu.csv"), "t,ax,ay,az,gx,gy,gz", np.column_stack([tr["t"], f, w]))
    write_csv(os.path.join(folder, "gps.csv"), "t,x,y,z", np.column_stack([tr["t"][idx] + offset, z]))
    if truth:
        n = len(tr["t"])
        write_csv(os.path.join(folder, "ground_truth.csv"),
                  "t,x,y,z,vx,vy,vz,roll,pitch,yaw,bax,bay,baz,bgx,bgy,bgz",
                  np.column_stack([tr["t"], tr["p"], tr["v"], np.zeros(n), np.zeros(n), tr["yaw"], np.zeros((n, 6))]))
    return tr


def make_5a5c(folder, truth=True, **kw):
    """Thư mục kiểu 5A/5C: IMU consumer, GPS 2 Hz, trễ 0.03 s, đứng yên 5 s đầu."""
    kw.setdefault("still_s", 5.0)
    tr = track(**kw)
    nz = baseline_io.IMU_GRADES["consumer"]
    r, f, w = sensors(tr, nz["acc_nd"] * 10, nz["gyro_nd"] * 10)
    lever = np.array([0.35, -0.12, 0.5])
    idx = np.arange(0, len(tr["t"]), 50)
    rng = np.random.default_rng(3)
    z = tr["p"][idx] + np.einsum("nij,j->ni", r[idx], lever) + rng.normal(0, [1.8, 1.8, 3.0], (len(idx), 3))
    cfg = {"name": "synthetic", "imuGrade": "consumer", "lla0": [21.0, 105.8, 20.0],
           "gps": {"fs": 2, "sigmaH": 1.5, "sigmaV": 2.5, "corrSigmaH": 1.0, "corrSigmaV": 1.5, "leverArm": lever.tolist(),
                   "outages": [], "timeOffset": 0.03}}
    os.makedirs(folder, exist_ok=True)
    json.dump(cfg, open(os.path.join(folder, "config.json"), "w"))
    write_csv(os.path.join(folder, "imu.csv"), "t,acc_x,acc_y,acc_z,gyro_x,gyro_y,gyro_z", np.column_stack([tr["t"], f, w]))
    vel = tr["v"][idx] + rng.normal(0, 0.1, (len(idx), 3))
    write_csv(os.path.join(folder, "gps.csv"), "t,lat,lon,alt,E,N,U,vE,vN,vU",
              np.column_stack([tr["t"][idx] + 0.03, np.zeros((len(idx), 3)), z, vel]))
    if truth:
        n = len(tr["t"])
        write_csv(os.path.join(folder, "ground_truth.csv"),
                  "t,pE,pN,pU,vE,vN,vU,roll_deg,pitch_deg,yaw_deg,qw,qx,qy,qz,bias_acc_x,bias_acc_y,bias_acc_z,bias_gyro_x,bias_gyro_y,bias_gyro_z",
                  np.column_stack([tr["t"], tr["p"], tr["v"], np.zeros(n), np.zeros(n), np.rad2deg(tr["yaw"]),
                                   np.zeros((n, 10))]))
        write_csv(os.path.join(folder, "gps_truth.csv"), "t,E_true,N_true,U_true,is_outlier",
                  np.column_stack([tr["t"][idx] + 0.03, tr["p"][idx], np.zeros(len(idx))]))
    return tr


@pytest.fixture(scope="module")
def synth5b(tmp_path_factory):
    folder = str(tmp_path_factory.mktemp("synth") / "five_b")
    make_5b(folder)
    return folder


# ------------------------------------------------------------------ nhận dạng và đọc
def test_detect_and_errors(tmp_path, synth5b):
    assert formats.detect(synth5b) == "5b"
    other = str(tmp_path / "five_a")
    make_5a5c(other)
    assert formats.detect(other) == "5a5c"
    empty = tmp_path / "nothing"
    empty.mkdir()
    with pytest.raises(formats.DataFormatError) as e:
        formats.detect(str(empty))
    assert e.value.name == "format_unknown"
    wrong = tmp_path / "wrong"
    shutil.copytree(synth5b, wrong)
    (wrong / "imu.csv").write_text("t,acc_x,acc_y,acc_z,gyro_x,gyro_y,gyro_z\n0,0,0,9.8,0,0,0\n")
    with pytest.raises(formats.DataFormatError):
        formats.detect(str(wrong))


def test_load_5b_units(synth5b):
    ds = formats.load_any(synth5b)
    s = ds.sensor
    assert ds.format == "5b" and ds.fs == 100 and ds.cfg["imu_hz"] == 100.0
    assert s.gps_lla is None and s.gps_vel is None and s.lla0 is None and s.imu_grade == "custom"
    assert s.gps_time_offset == 0.03 and np.allclose(s.gps_sigma, [1, 1, 1.5]) and np.allclose(s.lever, [0.25, -0.1, 0.15])
    # sigma mỗi mẫu -> mật độ nhiễu: std / sqrt(fs); random walk liên tục giữ nguyên; không có bias instability
    assert s.imu_noise == pytest.approx(dict(acc_nd=0.005, gyro_nd=0.0005, acc_rw=0.001, gyro_rw=0.0001,
                                              acc_bi=0.0, gyro_bi=0.0, tau=1.0))
    assert s.acc.shape == (len(s.t_imu), 3) and s.gps_enu.shape[1] == 3
    assert ds.truth.gps_is_outlier is None and ds.truth.outages.shape == (0, 2)
    assert np.all(np.abs(ds.truth.eul[:, 2]) <= np.pi) and ds.truth.eul.shape == (len(s.t_imu), 3)


def test_euler_round_trip_against_our_convention():
    from scipy.spatial.transform import Rotation
    rng = np.random.default_rng(0)
    roll, pitch, yaw = rng.uniform(-3.0, 3.0, 200), rng.uniform(-1.4, 1.4, 200), rng.uniform(-3.1, 3.1, 200)
    ours = formats.euler_5b_to_ours(roll, pitch, yaw)
    want = Rotation.from_euler("ZYX", np.column_stack([yaw, pitch, roll])).as_matrix()   # định nghĩa của 5B
    for angles, r in zip(ours, want):
        assert np.allclose(metrics.rot_from_euler(*angles), r, atol=1e-12)
    # trong vùng pitch +-90 độ, roll +-180: góc của ta bằng góc của 5B
    inside = np.abs(roll) < np.pi
    assert np.allclose(ours[inside, 0], roll[inside], atol=1e-9) and np.allclose(ours[:, 2], yaw, atol=1e-9)


# ------------------------------------------------------------------ gán GPS vào mẫu IMU
T100 = np.arange(0, 1001) / 100


def test_association_boundary_half_period_and_span():
    # đúng nửa chu kỳ giữa hai mẫu: lấy mẫu trước; hai đầu khoảng IMU nhận, ngoài khoảng thì bỏ
    t_gps = np.array([0.0, 10.0, -0.001, 10.001, 5.005, 7.00501, 8.00499])
    sample, snap = baseline_io.associate_gps(T100, t_gps, 0.0, 100)
    assert sample.tolist() == [0, 1000, -1, -1, 500, 701, 800]
    assert snap[4] == pytest.approx(0.005) and snap[5] == pytest.approx(0.00499) and snap[6] == pytest.approx(0.00499)


def test_association_two_fixes_on_one_sample_keep_first():
    sample, _ = baseline_io.associate_gps(T100, np.array([1.001, 1.002, 1.01]), 0.0, 100)
    assert sample.tolist() == [100, -1, 101]


def test_association_declared_delay():
    t_gps = np.array([1.03, 2.03])
    assert baseline_io.associate_gps(T100, t_gps, 0.03, 100)[0].tolist() == [100, 200]
    assert baseline_io.associate_gps(T100, t_gps, 0.0, 100)[0].tolist() == [103, 203]   # không khai báo: lệch 3 mẫu
    # trễ làm giờ đã sửa ra ngoài khoảng IMU: bỏ
    assert baseline_io.associate_gps(T100, np.array([0.01]), 0.03, 100)[0].tolist() == [-1]


def ds_for(t_gps, offset, n_s=20, truth=None):
    t = np.arange(0, n_s * 100 + 1) / 100
    z = np.zeros((len(t), 3)); z[:, 2] = G
    sensor = SimpleNamespace(t_imu=t, acc=z, gyro=np.zeros((len(t), 3)), t_gps=np.asarray(t_gps, float),
                             gps_enu=np.zeros((len(t_gps), 3)), gps_lla=None, gps_vel=None, lla0=None,
                             gps_sigma=np.ones(3), lever=np.zeros(3), imu_grade="custom", gps_time_offset=offset,
                             imu_noise=dict(acc_nd=0.005, gyro_nd=0.0005, acc_rw=0.001, gyro_rw=0.0001,
                                            acc_bi=0.0, gyro_bi=0.0, tau=1.0))
    return SimpleNamespace(name="x", fs=100, sensor=sensor, truth=truth)


def test_nodes_aligned_one_hz_keeps_old_grid():
    fg = estimator.FactorGraphINS(ds_for(np.arange(0, 21.0), 0.0), estimator.Options(**OPTIONS))
    assert np.array_equal(fg.node_idx, np.arange(0, 2001, 100))
    assert fg.gps_info == dict(total=21, attached=21, dropped=0, offset_s=0.0, max_snap_s=0.0)
    assert fg.gps_at == {k: k for k in range(21)}


def test_nodes_for_two_hz_with_delay_and_outage_stretch():
    t_gps = np.concatenate([np.arange(0, 6, 0.5), np.arange(12, 20, 0.5)]) + 0.03     # không GPS từ 6 đến 12 s
    fg = estimator.FactorGraphINS(ds_for(t_gps, 0.03), estimator.Options(**OPTIONS))
    assert fg.gps_info["attached"] == len(t_gps) and fg.gps_info["dropped"] == 0
    assert fg.gps_info["offset_s"] == 0.03
    # lưới 1 giây vẫn đủ trong đoạn mất GPS, nút mới chỉ ở mẫu có GPS
    t = fg.t
    assert all(np.any(np.isclose(t, s)) for s in range(0, 21))
    assert np.all(np.diff(t) > 0) and len(t) == 21 + 14      # 21 nút giây + 14 nút ở các mẫu GPS không tròn giây
    assert all(fg.t[k] == pytest.approx(round(t_gps[j] - 0.03, 2)) for k, j in fg.gps_at.items())
    assert not any(6 < fg.t[k] < 12 for k in fg.gps_at)


# ------------------------------------------------------------------ khởi tạo và ước lượng
def test_moving_start_is_detected_and_close(synth5b):
    ds = formats.load_any(synth5b)
    fg = estimator.FactorGraphINS(ds, estimator.Options(**OPTIONS))
    r = fg.run()
    info = r["init_info"]
    assert info["start"] == "moving" and fg.gps_info["attached"] == fg.gps_info["total"] == 41
    # GPS nhiễu 1 m, cửa sổ 2 s: hướng đầu sai vài độ là bình thường (sai số chuẩn của vận tốc ngang ~0.6 m/s)
    assert abs(info["yaw_deg"]) < 25 and abs(info["yaw_true_deg"]) < 1e-9       # xe đi về phía đông
    assert np.allclose(info["v0"], [5, 0, 0], atol=2.0)
    assert metrics.score(ds, r["t"], r["p"], r["v"], r["eul"])["rmse_h"] < 3.0


def test_still_start_when_standing(tmp_path):
    folder = str(tmp_path / "five_a")
    make_5a5c(folder)
    ds = formats.load_any(folder)
    r = estimator.FactorGraphINS(ds, estimator.Options(**OPTIONS)).run()
    assert r["init_info"]["start"] == "still" and r["gps_info"]["attached"] == r["gps_info"]["total"] == 41
    assert abs(r["init_info"]["yaw_deg"]) < 10


def same(a, b):
    assert np.array_equal(a["t"], b["t"])
    for k in ("p", "v", "eul", "ba", "bg"):
        assert np.array_equal(a[k], b[k]), k
    assert a["final_error"] == b["final_error"] and a["iterations_final"] == b["iterations_final"]
    assert a["gps_info"] == b["gps_info"]


@pytest.mark.parametrize("kind", ["5b", "5a5c"])
def test_estimate_without_truth_is_identical(tmp_path, kind):
    """Bỏ ground_truth.csv (và gps_truth.csv với 5A/5C): ước lượng đầy đủ độ chính xác không đổi, điểm số rỗng."""
    folder = str(tmp_path / "set")
    (make_5b if kind == "5b" else make_5a5c)(folder)
    with_truth = formats.load_any(folder)
    assert with_truth.truth is not None
    a, _ = run_challenge_3d.estimate(with_truth)
    for name in ("ground_truth.csv", "gps_truth.csv"):
        if os.path.exists(os.path.join(folder, name)):
            os.remove(os.path.join(folder, name))
    without = formats.load_any(folder)
    assert without.truth is None
    b = estimator.FactorGraphINS(without, estimator.Options(**run_challenge_3d.OPTIONS)).run()
    same(a, b)
    code, result = run_challenge_3d.run(folder, str(tmp_path / "out"))
    assert code == 0 and result["estimated"] and result["metrics"] == {} and result["references"] == {}
    assert result["init_info"].get("yaw_true_deg") is None and "p0_err_m" not in result["init_info"]


def test_only_gps_truth_missing_leaves_outlier_flags_none(tmp_path):
    folder = str(tmp_path / "set")
    make_5a5c(folder)
    os.remove(os.path.join(folder, "gps_truth.csv"))
    ds = formats.load_any(folder)
    assert ds.truth is not None and ds.truth.gps_is_outlier is None


def test_runner_writes_three_files(synth5b, tmp_path):
    out = tmp_path / "out"
    assert run_challenge_3d.main([synth5b, "--out", str(out)]) == 0
    assert {p.name for p in out.iterdir()} == {"result.json", "estimate.csv", "map.png"}
    r = json.load(open(out / "result.json", encoding="utf-8"))
    assert r["valid"] is True and r["format"] == "5b" and r["options"]["init"] == "self"
    assert set(r["inputs"]) == {"metadata.json", "imu.csv", "gps.csv", "ground_truth.csv"}
    assert all(len(v) == 64 for v in r["inputs"].values())
    assert r["gps_info"]["attached"] == 41 and r["init_info"]["start"] == "moving"
    assert "imu_only_from_true_start_h" in r["references"] and "gps_only_h" in r["references"]
    assert r["metrics"]["rmse_h"] < 3.0 and {"python", "numpy", "gtsam"} <= set(r["versions"])
    with open(out / "estimate.csv") as fh:
        assert next(csv.reader(fh)) == "t,pE,pN,pU,vE,vN,vU,roll_deg,pitch_deg,yaw_deg".split(",")
    assert (out / "map.png").stat().st_size > 1000


def test_runner_exit_codes(synth5b, tmp_path):
    bad = tmp_path / "bad"
    shutil.copytree(synth5b, bad)
    (bad / "imu.csv").write_text("")
    out = tmp_path / "out"
    assert run_challenge_3d.main([str(bad), "--out", str(out)]) == 2          # không đọc được
    r = json.load(open(out / "result.json", encoding="utf-8"))
    assert r["valid"] is False and r["estimated"] is False
    assert [c["name"] for c in r["validator"]["checks"]] == ["file_empty"]
    nan = tmp_path / "nan"
    shutil.copytree(synth5b, nan)
    text = (nan / "imu.csv").read_text().splitlines()
    text[10] = "0.09,nan,0,9.8,0,0,0"
    (nan / "imu.csv").write_text("\n".join(text) + "\n")
    out2 = tmp_path / "out2"
    assert run_challenge_3d.main([str(nan), "--out", str(out2)]) == 0         # đọc được nhưng không hợp lệ
    r = json.load(open(out2 / "result.json", encoding="utf-8"))
    assert r["valid"] is False and r["estimated"] is False and "finite_values" in r["estimate_skipped"]


# ------------------------------------------------------------------ bộ kiểm tra: file hỏng
def names(res, level="fail"):
    return [c["name"] for c in res["checks"] if c["level"] == level]


def copy_set(src, dst):
    shutil.copytree(src, dst)
    return str(dst)


def test_validator_accepts_synthetic_sets(synth5b, tmp_path):
    res = vd.validate_folder(synth5b)[1]
    assert res["ok"] and names(res) == [], res["summary"]
    folder = str(tmp_path / "five_a")
    make_5a5c(folder)
    res = vd.validate_folder(folder)[1]
    assert res["ok"] and names(res) == [], [c for c in res["checks"] if c["level"] != "pass"]


def edit(folder, name, fn):
    path = os.path.join(folder, name)
    lines = open(path, encoding="utf-8").read().splitlines()
    open(path, "w", encoding="utf-8").write("\n".join(fn(lines)) + "\n")


@pytest.mark.parametrize("file, change, expected", [
    ("imu.csv", lambda L: [L[0].rsplit(",", 1)[0]] + [r.rsplit(",", 1)[0] for r in L[1:]], "columns_missing"),
    ("imu.csv", lambda L: [L[0]], "file_empty"),
    ("gps.csv", lambda L: [L[0], L[1], "1.0,2.0"], "csv_unreadable"),
    ("ground_truth.csv", lambda L: [L[0].split(",")[0]] + [r.split(",")[0] for r in L[1:]], "columns_missing"),
])
def test_malformed_files_give_named_fail(synth5b, tmp_path, file, change, expected):
    folder = copy_set(synth5b, tmp_path / "set")
    edit(folder, file, change)
    ds, res = vd.validate_folder(folder)
    assert ds is None and not res["ok"] and names(res) == [expected]


def test_empty_file_zero_bytes(synth5b, tmp_path):
    folder = copy_set(synth5b, tmp_path / "set")
    open(os.path.join(folder, "gps.csv"), "w").close()
    assert names(vd.validate_folder(folder)[1]) == ["file_empty"]
    os.remove(os.path.join(folder, "gps.csv"))
    assert names(vd.validate_folder(folder)[1]) == ["file_missing"]


def test_nan_and_time_backwards_in_files(synth5b, tmp_path):
    folder = copy_set(synth5b, tmp_path / "nan")
    edit(folder, "imu.csv", lambda L: L[:5] + ["0.04,nan,0,9.8,0,0,0"] + L[6:])
    res = vd.validate_folder(folder)[1]
    assert not res["ok"] and "finite_values" in names(res)
    assert not any(c["name"].startswith("truth_") for c in res["checks"])      # dừng trước khi tính đạo hàm
    folder = copy_set(synth5b, tmp_path / "back")
    edit(folder, "imu.csv", lambda L: L[:5] + [L[6], L[5]] + L[7:])
    res = vd.validate_folder(folder)[1]
    assert "time_increasing_imu" in names(res) and not any(c["name"] == "imu_period_regular" for c in res["checks"])
    folder = copy_set(synth5b, tmp_path / "gpsback")
    edit(folder, "gps.csv", lambda L: L[:3] + [L[4], L[3]] + L[5:])
    assert "time_increasing_gps" in names(vd.validate_folder(folder)[1])


def test_truth_malformed_in_files(synth5b, tmp_path):
    folder = copy_set(synth5b, tmp_path / "t_nan")
    edit(folder, "ground_truth.csv", lambda L: L[:10] + [",".join(L[10].split(",")[:4] + ["nan"] + L[10].split(",")[5:])] + L[11:])
    res = vd.validate_folder(folder)[1]
    assert "truth_finite" in names(res) and not any(c["name"] == "truth_position_velocity" for c in res["checks"])
    folder = copy_set(synth5b, tmp_path / "t_back")
    edit(folder, "ground_truth.csv", lambda L: L[:5] + [L[6], L[5]] + L[7:])
    res = vd.validate_folder(folder)[1]
    assert "truth_time_increasing" in names(res) and not any(c["name"] == "truth_position_velocity" for c in res["checks"])
    folder = copy_set(synth5b, tmp_path / "t_short")
    edit(folder, "ground_truth.csv", lambda L: L[:-50])
    res = vd.validate_folder(folder)[1]
    assert "truth_on_imu_grid" in names(res) and res["ok"] is False


def test_wrong_length_in_memory():
    ds = ds_for(np.arange(0, 21.0), 0.0)
    ds.sensor.acc = ds.sensor.acc[:-5]
    res = vd.validate(ds)
    assert "array_lengths" in names(res) and not res["ok"]
    assert not any(c["name"] == "imu_period_regular" for c in res["checks"])
    ds = ds_for(np.arange(0, 21.0), 0.0)
    ds.sensor.gps_enu = ds.sensor.gps_enu[:3]
    assert "array_lengths" in names(vd.validate(ds))
    ds = ds_for(np.arange(0, 21.0), 0.0)
    ds.sensor.gyro = ds.sensor.gyro[:, :2]
    assert "columns_present" in names(vd.validate(ds))
    ds = ds_for(np.arange(0, 21.0), 0.0)
    ds.sensor.t_imu = ds.sensor.t_imu[:0]; ds.sensor.acc = ds.sensor.acc[:0]; ds.sensor.gyro = ds.sensor.gyro[:0]
    assert "not_empty" in names(vd.validate(ds))
    ds = ds_for([], 0.0)
    assert "not_empty" in names(vd.validate(ds))


def test_truth_wrong_length_in_memory(synth5b):
    ds = formats.load_any(synth5b)
    ds.truth.v = ds.truth.v[:-3]
    res = vd.validate(ds)
    assert "truth_lengths" in names(res) and not any(c["name"] == "truth_position_velocity" for c in res["checks"])
    ds = formats.load_any(synth5b)
    ds.truth.eul = ds.truth.eul[:, :2]
    assert "truth_columns" in names(vd.validate(ds))


def test_gps_span_uses_corrected_time(synth5b):
    ds = formats.load_any(synth5b)
    assert vd.validate(ds)["ok"]
    ds.sensor.t_gps = ds.sensor.t_gps + 100.0            # dấu thời gian ngoài khoảng IMU, không có trễ khai báo bù lại
    ds.sensor.gps_time_offset = 0.0
    assert "gps_inside_imu_span" in names(vd.validate(ds))
    ds = formats.load_any(synth5b)
    ds.sensor.t_gps = ds.sensor.t_gps + 100.0
    ds.sensor.gps_time_offset = 100.03                   # trễ lớn hơn 1 s: không được chấp nhận
    res = vd.validate(ds)
    assert "gps_delay" in names(res) and not any(c["name"] == "gps_inside_imu_span" for c in res["checks"])


def test_physical_inconsistency_fails_regardless_of_name(synth5b, tmp_path):
    """Truth có vị trí đi mà vận tốc bằng 0: lỗi vì không nhất quán, tên bộ dữ liệu không liên quan."""
    for name in ("full_challenge", "innocent_name"):
        folder = copy_set(synth5b, tmp_path / name)
        edit(folder, "ground_truth.csv", lambda L: [L[0]] + [",".join(r.split(",")[:4] + ["0"] * 3 + r.split(",")[7:]) for r in L[1:]])
        res = vd.validate_folder(folder)[1]
        assert names(res) == ["truth_position_velocity", "truth_imu_accel"] or "truth_position_velocity" in names(res)
    ds = formats.load_any(synth5b)
    ds.name = "full_challenge"
    assert vd.validate(ds)["ok"]                          # tên không làm gì cả


def test_imu_vs_truth_catches_wrong_acceleration(synth5b):
    ds = formats.load_any(synth5b)
    ds.sensor.acc = ds.sensor.acc + np.array([0, 0, 2.0])      # sai cả m/s^2: không phải nhiễu
    assert "truth_imu_accel" in names(vd.validate(ds))
    ds = formats.load_any(synth5b)
    ds.sensor.gyro = ds.sensor.gyro + np.array([0.5, 0, 0])
    assert "truth_imu_gyro" in names(vd.validate(ds))


# ------------------------------------------------------------------ chấm điểm
def test_score_uses_nearest_truth_time():
    t = 5 + np.arange(0, 11) / 10                       # lưới không bắt đầu từ 0
    truth = SimpleNamespace(t=t, p=np.column_stack([t, 0 * t, 0 * t]), v=np.zeros((11, 3)), eul=np.zeros((11, 3)),
                            outages=np.zeros((0, 2)))
    ds = SimpleNamespace(fs=10, truth=truth)
    te = np.array([5.0, 5.52, 6.0])
    sc = metrics.score(ds, te, np.column_stack([te, 0 * te, 0 * te]), np.zeros((3, 3)), np.zeros((3, 3)))
    assert sc["rmse_h"] == pytest.approx(np.sqrt(np.mean([0, 0.02 ** 2, 0])), abs=1e-12)     # 5.52 so với 5.5 gần nhất
    assert metrics.nearest_index(t, [4.0, 5.04, 5.06, 7.0]).tolist() == [0, 0, 1, 10]
    grid = np.arange(0, 1201) / 100
    assert np.array_equal(metrics.nearest_index(grid, np.arange(0, 13.0)[:12]), np.rint(np.arange(0, 12.0) * 100).astype(int))


def test_references_gps_only_uses_enu_and_corrected_time(synth5b):
    ds = formats.load_any(synth5b)
    refs = metrics.references(ds)
    assert refs["gps_only_h"] < 3.0 and refs["imu_only_h"] > 0
    ds.sensor.gps_time_offset = 0.0
    assert metrics.references(ds)["gps_only_h"] < 3.0       # chỉ số truth nằm trong khoảng, không lỗi
    ds.sensor.t_gps = ds.sensor.t_gps + 1000.0               # ngoài khoảng: bị kẹp, không lỗi chỉ số
    metrics.references(ds)


# ------------------------------------------------------------------ hồi quy S1-S4 (dataset.mat, không cần dữ liệu ngoài)
def week2_rows():
    path = os.path.join(ROOT, "artifacts", "3d-results", "results.csv")
    with open(path, encoding="utf-8-sig") as fh:
        return {r["scenario"]: r for r in csv.DictReader(fh) if r["slug"] == "tu_khoi_tao"}


@pytest.mark.parametrize("name", list(sim3d.SAMPLES))
def test_s1_s4_regression_matches_week2(name):
    rows = week2_rows()
    _, _, ds = sim3d.load_sample(name, metrics, ROOT)
    fg = estimator.FactorGraphINS(ds, estimator.Options(**OPTIONS))
    r = fg.run()
    assert np.array_equal(fg.node_idx, np.arange(0, len(ds.sensor.t_imu), ds.fs))    # lưới 1 giây như cũ
    assert r["init_info"]["start"] == "still" and r["gps_info"]["dropped"] == 0
    sc = metrics.score(ds, r["t"], r["p"], r["v"], r["eul"])
    row = rows[sim3d.SAMPLES[name]]
    assert sc["rmse_h"] == pytest.approx(float(row["rmse_h"]), abs=1e-3)
    assert sc["rmse_3d"] == pytest.approx(float(row["rmse_3d"]), abs=1e-3)
    assert vd.validate(ds)["ok"]                          # kịch bản của nhóm mình không bị báo lỗi


# ------------------------------------------------------------------ dữ liệu của nhóm khác (chỉ khi có FOREIGN_DATA_ROOT)
needs_foreign = pytest.mark.skipif(not FOREIGN or not os.path.isdir(FOREIGN or ""),
                                   reason="chưa đặt FOREIGN_DATA_ROOT (thư mục chứa DSP_Team5A_FactorGraph và Group5B_FactorGraph)")


def foreign(*parts):
    path = os.path.join(FOREIGN, *parts)
    if not os.path.isdir(path):
        pytest.skip("không có thư mục " + path)
    return path


def c1():
    return foreign("DSP_Team5A_FactorGraph", "data", "challenge", "C1_hill_tunnel_sync")


def b5(name):
    return foreign("Group5B_FactorGraph", "data", "advanced", name)


@needs_foreign
@pytest.mark.parametrize("path, ok, failing", [
    (lambda: c1(), True, []),
    (lambda: b5("nominal_3d"), True, []),
    (lambda: b5("gps_outage"), True, []),
    (lambda: b5("gps_outliers"), True, []),
    (lambda: b5("full_challenge"), False, ["truth_position_velocity"]),
])
def test_foreign_validator_verdicts(path, ok, failing):
    ds, res = vd.validate_folder(path())
    assert ds is not None and res["ok"] is ok and names(res) == failing, res["summary"]


@needs_foreign
def test_foreign_c1_attaches_every_fix_outside_outages():
    ds = formats.load_any(c1())
    fg = estimator.FactorGraphINS(ds, estimator.Options(**OPTIONS))
    info = fg.gps_info
    assert info["total"] == 159 and info["attached"] == 159 and info["dropped"] == 0 and info["offset_s"] == 0.03
    tg = ds.sensor.t_gps - 0.03
    for a, b in ds.truth.outages:
        assert not np.any((tg > a) & (tg < b))            # file chỉ chứa lần đo ngoài đoạn mất sóng
    assert fg.run()["init_info"]["start"] == "still"


@needs_foreign
@pytest.mark.parametrize("path, start", [(lambda: c1(), "still"), (lambda: b5("nominal_3d"), "moving")])
def test_foreign_runner(path, start, tmp_path):
    out = tmp_path / "out"
    assert run_challenge_3d.main([path(), "--out", str(out)]) == 0
    r = json.load(open(out / "result.json", encoding="utf-8"))
    assert r["valid"] and r["estimated"] and r["init_info"]["start"] == start
    assert r["gps_info"]["attached"] == r["gps_info"]["total"]
    assert r["metrics"]["rmse_h"] < 10                      # trước đây 533 m trên C1
    assert {p.name for p in out.iterdir()} == {"result.json", "estimate.csv", "map.png"}


# ------------------------------------------------------------------ vòng sửa: truth hỏng cấu trúc, tên cột, thông số cảm biến, gốc thời gian
def run_dir(folder, tmp_path, tag="out"):
    out = tmp_path / tag
    code = run_challenge_3d.main([str(folder), "--out", str(out)])
    result = json.load(open(out / "result.json", encoding="utf-8"))
    return code, out, result


def truth_edit(synth, tmp_path, name, fn):
    folder = copy_set(synth, tmp_path / name)
    edit(folder, "ground_truth.csv", fn)
    return folder


@pytest.mark.parametrize("case, fn, check", [
    ("short", lambda L: L[:-1], "truth_on_imu_grid"),
    ("nonfinite", lambda L: L[:30] + [",".join(L[30].split(",")[:3] + ["inf"] + L[30].split(",")[4:])] + L[31:], "truth_finite"),
    ("backwards", lambda L: L[:30] + [L[31], L[30]] + L[32:], "truth_time_increasing"),
])
def test_runner_keeps_outputs_when_truth_is_structurally_unusable(synth5b, tmp_path, case, fn, check):
    folder = truth_edit(synth5b, tmp_path, "in_" + case, fn)
    code, out, r = run_dir(folder, tmp_path)
    assert code == 0
    assert {p.name for p in out.iterdir()} == {"result.json", "estimate.csv", "map.png"}
    assert r["valid"] is False and r["estimated"] is True
    assert check in [c["name"] for c in r["validator"]["checks"] if c["level"] == "fail"]
    assert r["metrics"] == {} and r["references"] == {} and check in r["scores_unavailable"]
    assert r["init_info"]["start"] == "moving" and r["gps_info"]["attached"] == 41
    # ước lượng chỉ từ cảm biến: giống hệt bộ không có truth
    clean = copy_set(synth5b, tmp_path / ("no_truth_" + case))
    os.remove(os.path.join(clean, "ground_truth.csv"))
    _, out2, r2 = run_dir(clean, tmp_path, "out_nt_" + case)
    assert open(out / "estimate.csv").read() == open(out2 / "estimate.csv").read()
    assert r["solver"]["final_error"] == r2["solver"]["final_error"]


def test_runner_records_scoring_and_plot_failures(synth5b, tmp_path, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("hỏng")
    monkeypatch.setattr(metrics, "references", boom)
    monkeypatch.setattr(run_challenge_3d, "draw_map", boom)
    code, out, r = run_dir(synth5b, tmp_path)
    assert code == 0 and r["estimated"] is True and (out / "estimate.csv").exists() and (out / "result.json").exists()
    assert r["metrics"] == {} and "chấm điểm báo lỗi" in r["scores_unavailable"] and "map_error" in r


def test_physically_inconsistent_truth_is_still_scored(synth5b, tmp_path):
    folder = truth_edit(synth5b, tmp_path, "zero_v", lambda L: [L[0]] + [",".join(r.split(",")[:4] + ["0"] * 3 + r.split(",")[7:]) for r in L[1:]])
    code, out, r = run_dir(folder, tmp_path)
    assert code == 0 and r["valid"] is False and "truth_position_velocity" in names(r["validator"])
    assert r["metrics"] and "scores_unavailable" not in r and (out / "map.png").exists()


# --- tên cột: cùng số cột nhưng tên sai, trùng hoặc đảo thứ tự
def header(folder, name, fn):
    edit(folder, name, lambda L: [fn(L[0].split(","))] + L[1:] if False else [",".join(fn(L[0].split(",")))] + L[1:])


@pytest.mark.parametrize("file, fn, expected", [
    ("gps.csv", lambda h: h[:3] + ["not_z"], "columns_names"),
    ("gps.csv", lambda h: [h[0], h[2], h[1], h[3]], "columns_names"),
    ("gps.csv", lambda h: [h[0], h[1], h[1], h[3]], "columns_duplicate"),
    ("imu.csv", lambda h: h[:6] + ["gyro_z"], "format_unknown"),
    ("ground_truth.csv", lambda h: h[:9] + ["heading"] + h[10:], "columns_names"),
    ("ground_truth.csv", lambda h: h[:9] + ["roll"] + h[10:], "columns_duplicate"),
    ("ground_truth.csv", lambda h: [h[0], h[2], h[1]] + h[3:], "columns_names"),
])
def test_same_width_header_corruption_5b(synth5b, tmp_path, file, fn, expected):
    folder = copy_set(synth5b, tmp_path / "hdr")
    header(folder, file, fn)
    ds, res = vd.validate_folder(folder)
    assert ds is None and not res["ok"] and names(res) == [expected]


@pytest.mark.parametrize("file, fn, expected", [
    ("imu.csv", lambda h: h[:3] + ["acc_q"] + h[4:], "columns_names"),
    ("gps.csv", lambda h: h[:6] + ["Up"] + h[7:], "columns_names"),
    ("gps.csv", lambda h: h[:8] + ["vE"] + h[9:], "columns_duplicate"),
    ("ground_truth.csv", lambda h: h[:10] + ["qq"] + h[11:], "columns_names"),
    ("gps_truth.csv", lambda h: h[:4] + ["flag"], "columns_names"),
])
def test_same_width_header_corruption_5a5c(tmp_path, file, fn, expected):
    folder = str(tmp_path / "five_a")
    make_5a5c(folder)
    header(folder, file, fn)
    ds, res = vd.validate_folder(folder)
    assert ds is None and names(res) == [expected]


def test_valid_headers_with_extra_trailing_column_are_accepted(synth5b, tmp_path):
    folder = copy_set(synth5b, tmp_path / "extra")
    edit(folder, "gps.csv", lambda L: [L[0] + ",note"] + [r + ",0" for r in L[1:]])
    assert vd.validate_folder(folder)[1]["ok"]


# --- thông số cảm biến (không cần truth)
def meta_edit(folder, **kw):
    path = os.path.join(folder, "metadata.json")
    m = json.load(open(path))
    m.update(kw)
    json.dump(m, open(path, "w"))


@pytest.mark.parametrize("with_truth", [True, False])
@pytest.mark.parametrize("change, check", [
    ({"gps_noise_std": [-0.8, 0.8, 1.8]}, "sensor_gps_sigma"),
    ({"gps_noise_std": [1.0, float("nan"), 1.8]}, "sensor_gps_sigma"),
    ({"gps_time_offset_s": "NaN"}, "gps_delay"),
    ({"gps_time_offset_s": 3.0}, "gps_delay"),
    ({"accel_noise_std": -0.05}, "sensor_imu_noise"),
    ({"gyro_bias_rw_std": float("inf")}, "sensor_imu_noise"),
    ({"accel_bias_rw_std": -1e-3}, "sensor_imu_noise"),
    ({"imu_hz": -100.0}, "rate_imu"),
])
def test_sensor_parameter_domains(synth5b, tmp_path, change, check, with_truth):
    folder = copy_set(synth5b, tmp_path / "par")
    if not with_truth:
        os.remove(os.path.join(folder, "ground_truth.csv"))
    meta_edit(folder, **change)
    ds, res = vd.validate_folder(folder)
    assert not res["ok"] and check in names(res), res["summary"]
    code, out, r = run_dir(folder, tmp_path)
    assert code == 0 and r["valid"] is False and r["estimated"] is False and "estimate_skipped" in r


def test_sensor_parameter_shapes_and_signed_values(synth5b, tmp_path):
    folder = copy_set(synth5b, tmp_path / "shape")
    meta_edit(folder, gps_noise_std=[1.0, 1.0])
    assert names(vd.validate_folder(folder)[1]) == ["config_invalid"]
    folder = copy_set(synth5b, tmp_path / "lever")
    meta_edit(folder, lever_arm_b=[0.25, -0.1])
    assert names(vd.validate_folder(folder)[1]) == ["config_invalid"]
    folder = copy_set(synth5b, tmp_path / "signed")
    meta_edit(folder, lever_arm_b=[-0.25, -0.1, -0.15], gps_time_offset_s=-0.02)    # âm được phép: chỉ cần hữu hạn
    res = vd.validate_folder(folder)[1]
    assert "sensor_lever" not in names(res) and "gps_delay" not in names(res)
    ds = formats.load_any(synth5b)
    ds.sensor.lever = np.array([0.0, np.inf, 0.0])
    assert "sensor_lever" in names(vd.validate(ds))
    ds = formats.load_any(synth5b)
    ds.sensor.imu_noise = dict(ds.sensor.imu_noise, tau=0.0)
    assert "sensor_imu_noise" in names(vd.validate(ds))


def test_zero_noise_is_kept_and_estimator_floors_gps_sigma(synth5b, tmp_path):
    folder = copy_set(synth5b, tmp_path / "zero")
    meta_edit(folder, gps_noise_std=[0.0, 0.0, 0.0])
    res = vd.validate_folder(folder)[1]
    assert res["ok"], res["summary"]
    ds = formats.load_any(folder)
    fg = estimator.FactorGraphINS(ds, estimator.Options(**OPTIONS))      # sigma 0 không làm GTSAM báo lỗi
    assert fg.gps_info["attached"] == 41


# --- gốc thời gian: dữ liệu bắt đầu ở t0 khác 0
def shift_times(folder, dt, files):
    for name in files:
        path = os.path.join(folder, name)
        lines = open(path, encoding="utf-8").read().splitlines()
        out = [lines[0]]
        for row in lines[1:]:
            c = row.split(",")
            c[0] = repr(float(c[0]) + dt)
            out.append(",".join(c))
        open(path, "w", encoding="utf-8").write("\n".join(out) + "\n")


@pytest.mark.parametrize("kind, start", [("5b", "moving"), ("5a5c", "still")])
def test_time_origin_is_the_first_imu_sample(tmp_path, kind, start):
    base = str(tmp_path / "base")
    (make_5b if kind == "5b" else make_5a5c)(base)
    moved = copy_set(base, tmp_path / "moved")
    shift_times(moved, 100.0, [n for n in ("imu.csv", "gps.csv", "ground_truth.csv", "gps_truth.csv") if os.path.exists(os.path.join(moved, n))])
    a, b = formats.load_any(base), formats.load_any(moved)
    assert vd.validate(b)["ok"]
    ra = estimator.FactorGraphINS(a, estimator.Options(**OPTIONS)).run()
    rb = estimator.FactorGraphINS(b, estimator.Options(**OPTIONS)).run()
    assert ra["init_info"]["start"] == rb["init_info"]["start"] == start
    assert ra["gps_info"]["attached"] == rb["gps_info"]["attached"] == ra["gps_info"]["total"]
    assert np.allclose(ra["t"] + 100.0, rb["t"], atol=1e-9)
    assert np.allclose(ra["p"], rb["p"], atol=1e-6) and np.allclose(ra["eul"], rb["eul"], atol=1e-6)
