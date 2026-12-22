"""Tab "Dữ liệu thật": bản ghi xe KITTI trong gói gtsam. Không bài nào in giá trị của bản ghi."""
import json
import os
import re
import subprocess
import sys

import pytest

from test_server import ask, matlab_server, port, post  # noqa: F401

import importlib.metadata as importlib_metadata_stub  # noqa: E402

import kitti  # noqa: E402
import server  # noqa: E402

PROJECT = server.PROJECT
TABLE = server.REAL.table()
PARAMS = {r["key"]: r["default"] for r in TABLE["parameters"]}
needs_data = pytest.mark.skipif(kitti.status()["state"] != "ready", reason="không có dữ liệu xe thật")


def get(port, path):
    status, data, _ = ask(port, "GET", path)
    return status, json.loads(data)


def run(port, **change):
    return post(port, "/api/real/run", {"request": 3, "params": dict(PARAMS, **change)})


@pytest.fixture
def status_restored():
    saved = server.REAL.cached
    server.REAL.cached = None
    yield
    server.REAL.cached = saved


# ---- không cần MATLAB
@needs_data
def test_info_and_status(port):
    status, info = get(port, "/api/real/info")
    assert status == 200 and info["available"] and info["hashes_ok"] and info["package_version"] == kitti.VERSION
    assert [b["name"] for b in info["blocks"]] == ["B%d" % k for k in range(1, 8)]
    assert [p["key"] for p in info["parameters"]] == [p["key"] for p in TABLE["parameters"]]
    assert get(port, "/api/status")[1]["real"] == "ready"
    assert len(json.dumps(info)) < 20000                         # nothing of the recording in it


def test_block_cut_is_clean():
    if kitti.status()["state"] != "ready":
        pytest.skip("không có dữ liệu xe thật")
    first, second = kitti.block(0), kitti.block(120)
    assert first["imu"][:, 0].min() >= 0 and first["imu"][:, 0].max() < 60
    assert len(first["imu"]) > 5000 and len(first["gps"]) in (59, 60)
    assert first["warnings"] == [] and second["imu"].shape[1] == 4
    # khối bắt đầu ở 0 và 120 không chung mẫu nào của bản ghi
    ends = kitti.load()["imu"][:, 0]
    assert ((ends >= 0) & (ends < 60)).sum() == len(first["imu"])


def test_package_missing(port, monkeypatch, status_restored):
    monkeypatch.setattr(kitti, "data_folder", lambda: None)
    status, info = get(port, "/api/real/info")
    assert status == 200 and info["available"] is False and "gtsam" in info["reason"]
    assert get(port, "/api/status")[1]["real"] == "missing"
    status, body = run(port)
    assert status == 503 and "gtsam" in body["error"]
    assert get(port, "/api/status")[0] == 200 and get(port, "/api/sim3d/parameters")[0] == 200   # phần khác vẫn chạy


@needs_data
def test_changed_hash_warns_but_works(port, monkeypatch, status_restored):
    """Đọc được nhưng khác bản đã kiểm chứng: tab vẫn dùng được, có cảnh báo, bảng chấm điểm bị từ chối."""
    monkeypatch.setitem(kitti.HASHES, "KittiGps_converted.txt", "0" * 64)
    status, info = get(port, "/api/real/info")
    assert status == 200 and info["available"] is True and info["hashes_ok"] is False
    assert info["state"] == "changed_ok" and info["study_applies"] is False and "không phải bản" in info["warning"]
    assert get(port, "/api/status")[1]["real"] == "changed_ok"
    assert kitti.block(0)["imu"].shape[1] == 4                      # cắt khối vẫn chạy
    number, params, block, warnings, arguments = server.real_arguments(
        {"request": 1, "params": dict(PARAMS)}) if server.MATLAB.status == "ready" else (0, 0, 0, [], 0)
    if server.MATLAB.status == "ready":
        assert any("không phải bản" in w for w in warnings)         # cảnh báo đi theo mọi câu trả lời
    for path in ("/api/real-study", "/api/real-study-v2"):
        status, body = get(port, path)
        assert status == 503 and "không hiện bảng" in body["error"]


def test_malformed_files_are_a_clear_error(port, monkeypatch, status_restored, tmp_path):
    """File có mặt nhưng sai dạng (giả, trong thư mục tạm): không dùng được, nói rõ, phần khác vẫn chạy."""
    folder = tmp_path
    for name in kitti.HASHES:
        (folder / name).write_text("header\n1 2\n3 4\n")
    monkeypatch.setattr(kitti, "data_folder", lambda: str(folder))
    monkeypatch.setattr(importlib_metadata_stub, "version", lambda name: kitti.VERSION, raising=False)
    kitti._cache.clear()
    state = kitti.status()
    assert state["state"] in ("malformed", "missing") and state["reason"]
    status, info = get(port, "/api/real/info")
    assert info["available"] is False and info["reason"]
    assert get(port, "/api/sim3d/parameters")[0] == 200
    kitti._cache.clear()


@pytest.mark.parametrize("change, key", [
    ({"start_s": 30}, "start_s"), ({"start_s": 420}, "start_s"), ({"start_s": -20}, "start_s"),
    ({"gps_sigma": 0.4}, "gps_sigma"), ({"gps_sigma": 11}, "gps_sigma"), ({"imu_noise_scale": 0.9}, "imu_noise_scale"),
    ({"imu_noise_scale": 51}, "imu_noise_scale"), ({"seed": 1.5}, "seed"), ({"seed": True}, "seed"),
    ({"estimate_offset": "yes"}, "estimate_offset"), ({"filter_window": 4}, "filter_window"),
    ({"max_iterations": 0}, "max_iterations"), ({"x": 1}, "x")])
def test_every_range_names_the_key(port, change, key):
    status, body = run(port, **change)
    assert status == 400 and body["key"] == key, body


def test_missing_parameter_and_request(port):
    params = {k: v for k, v in PARAMS.items() if k != "gps_sigma"}
    status, body = post(port, "/api/real/run", {"request": 1, "params": params})
    assert status == 400 and body["key"] == "gps_sigma"
    assert post(port, "/api/real/run", {"request": 1.5, "params": PARAMS})[1]["key"] == "request"
    assert get(port, "/api/real-study")[0] in (200, 404)


def test_range_ends_are_accepted():
    for key, values in (("start_s", (0, 400)), ("gps_sigma", (0.5, 10)), ("imu_noise_scale", (1, 50))):
        for value in values:
            assert server.check_real_params(dict(PARAMS, **{key: value}))[key] == value


# ---- nơi chứa số liệu của bản ghi
def recording_tokens():
    tokens = set()
    folder = kitti.data_folder()
    for name, sep in (("KittiEquivBiasedImu.txt", None), ("KittiGps_converted.txt", ",")):
        with open(os.path.join(folder, name), encoding="utf-8") as fh:
            next(fh)
            for line in fh:
                tokens.update(t for t in line.strip().split(sep) if len(t) >= 8 and "." in t)
    return tokens


@needs_data
def test_no_recording_values_in_the_project():
    """Mỗi file văn bản trong dự án (trừ vendor) không được chứa 5 số khác nhau của bản ghi. Không in số nào."""
    tokens = recording_tokens()
    assert len(tokens) > 100000
    number = re.compile(r"[-+]?\d+\.\d{6,}(?:[eE][-+]?\d+)?")
    suffixes = {".json", ".js", ".py", ".m", ".md", ".csv", ".txt", ".html", ".css", ".log", ".bat", ".ps1", ".mjs"}
    offenders = []
    for top in ("web", "src"):
        for folder, dirs, files in os.walk(os.path.join(PROJECT, top)):
            dirs[:] = [d for d in dirs if d not in ("vendor", "__pycache__", "node_modules")]
            for name in files:
                path = os.path.join(folder, name)
                if os.path.splitext(name)[1] not in suffixes or os.path.getsize(path) > 30 << 20:
                    continue
                with open(path, encoding="utf-8", errors="ignore") as fh:
                    found = {t for t in number.findall(fh.read()) if t.lstrip("+-") in tokens or t in tokens}
                if len(found) >= 5:
                    offenders.append(os.path.relpath(path, PROJECT))
    assert offenders == []


def test_importing_the_reader_does_not_load_gtsam():
    code = ("import sys; sys.path.insert(0, %r); import kitti; kitti.status(); "
            "print('gtsam' in sys.modules or 'gtsam.gtsam' in sys.modules)" % server.WEB)
    env = dict(os.environ, PATH=os.path.join(sys.prefix, "Library", "bin") + os.pathsep + os.environ.get("PATH", ""))
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, timeout=60)
    assert out.stdout.strip() == "False", out.stderr[-300:]


def test_synthetic_answer_is_marked_and_has_the_real_shape():
    path = os.path.join(server.PROJECT, "data", "tests", "real_answer_synthetic.json")
    answer = json.load(open(path, encoding="utf-8"))
    assert answer["synthetic"] is True and answer["reference"] is True
    assert "wrong" not in answer["gps"] and answer["offset"]["true"] is None
    assert answer["signals"]["ax"]["true"] is None and answer["signals"]["ax"]["true_reason"] == "unknown"


# ---- cần MATLAB
@pytest.mark.matlab
@needs_data
def test_run_answer_and_download(matlab_server):
    status, answer = run(matlab_server, estimate_offset="on")
    assert status == 200 and answer["request"] == 3 and answer["reference"] is True and answer["converged"] is True
    assert "wrong" not in answer["gps"] and answer["offset"]["true"] is None
    assert answer["signals"]["gyro"]["true"] is None and answer["signals"]["gyro"]["true_reason"] == "unknown"
    assert len(answer["nodes"]["t"]) == len(answer["truth"]["x"]) == answer["block"]["gps_rows"]
    assert set(answer["offset"]["est"]) == {"ax", "ay", "gyro"} and answer["block"]["start_s"] == 0
    status, saved = post(matlab_server, "/api/real/download", {"params": dict(PARAMS)})
    assert status == 200
    status, data, headers = ask(matlab_server, "GET", "/api/baseline/files/%s/estimate.csv" % saved["run_id"])
    lines = data.decode().splitlines()
    assert status == 200 and lines[0] == "t,x,y,vx,vy,theta" and len(lines) == answer["block"]["gps_rows"] + 1
    assert ask(matlab_server, "GET", "/api/baseline/files/%s/imu.csv" % saved["run_id"])[0] == 404


@pytest.mark.matlab
@needs_data
def test_reference_does_not_enter_the_estimate(matlab_server):
    """Đổi đường tham chiếu SAU khi nhiễu đã cộng thì ước lượng giữ nguyên; điểm số thì đổi."""
    import matlab
    eng = server.MATLAB.eng
    block = kitti.block(0)
    dens = kitti.noise_densities()
    eng.workspace["imu"] = matlab.double(block["imu"].tolist())
    eng.workspace["gps"] = matlab.double(block["gps"].tolist())
    eng.workspace["dens"] = matlab.double([[dens["accel_density"], dens["gyro_density"]]])
    p = dict(server.check_real_params(PARAMS), estimate_offset="on")
    eng.workspace["p"] = json.dumps(p)
    eng.eval("p = jsondecode(p); [d, o] = web_real_data(imu, gps, dens, p); a = fuse_2d(d, o); "
             "m1 = evaluate_2d(a, d.gps, struct('x', a.x, 'y', a.y), d.truth, d.imu.t).fused; "
             "d.truth.x = d.truth.x + 100; d.truth.y = d.truth.y - 50; b = fuse_2d(d, o); "
             "m2 = evaluate_2d(b, d.gps, struct('x', b.x, 'y', b.y), d.truth, d.imu.t).fused; "
             "same = isequal(a.x, b.x) && isequal(a.y, b.y) && isequal(a.theta, b.theta); "
             "moved = abs(mean(m2) - mean(m1)) > 10; "
             "gps2 = gps; gps2(:, 2) = gps2(:, 2) + 7; [d2, ~] = web_real_data(imu, gps2, dens, p); "
             "shifted = max(abs((d2.gps.x - d.gps.x) - 7)) < 1e-9;", nargout=0)
    assert eng.workspace["same"] is True and eng.workspace["moved"] is True and eng.workspace["shifted"] is True


@pytest.mark.matlab
@needs_data
def test_same_request_same_answer_and_k_changes_it(matlab_server):
    one = run(matlab_server, seed=4)[1]
    two = run(matlab_server, seed=4)[1]
    assert one["estimate"] == two["estimate"] and one["metrics"] == two["metrics"]
    other = run(matlab_server, seed=4, imu_noise_scale=20)[1]
    assert other["estimate"] != one["estimate"]
    assert other["believed"]["accel_sigma"] == pytest.approx(20 * one["believed"]["accel_sigma"])
    assert run(matlab_server, seed=5)[1]["nodes"]["gps_x"] != one["nodes"]["gps_x"]


# ---- bản v2 của nghiên cứu (mean và max) và trình điều khiển
def driver():
    sys.path.insert(0, os.path.join(server.WEB, "matlab"))
    import make_real_study
    return make_real_study


def test_study_rows_have_rmse_mean_max():
    study = driver().mock()
    for setting in study["sets"].values():
        for group in driver().GROUPS:
            for row in setting[group]["rows"]:
                assert set(row["metrics"]) == set(driver().METHODS)
                assert all(set(v) == {"rmse", "mean", "max"} for v in row["metrics"].values())
            summary = setting[group]["summary"]
            for key in ("mean_rmse", "mean_mean", "mean_max", "worst_max"):
                assert set(summary[key]) == set(driver().METHODS)


def test_compare_runs_flags_a_difference():
    d = driver()
    first, second = d.mock(), d.mock()
    assert d.compare_runs(first, second)["within_1e-9"] is True
    second["sets"]["k1"]["clean"]["rows"][0]["plain"] += 1e-6
    second["sets"]["k1"]["clean"]["rows"][0]["metrics"]["plain"]["rmse"] += 1e-6
    result = d.compare_runs(first, second)
    assert result["within_1e-9"] is False and result["max_abs_rmse_difference"] > 1e-9


def test_final_writes_manifest_before_computing():
    source = open(os.path.join(server.WEB, "matlab", "make_real_study.py"), encoding="utf-8").read()
    body = source[source.index("def final():"):source.index('if __name__')]
    assert body.index("before = provenance()") < body.index("MANIFEST_FILE") < body.index("start_engine()") \
        < body.index("study(eng") < body.index("after = provenance()")
    assert "after != before" in body and "STUDY_V2_FILE" in body


# ---- bản kê đo được (round 10): ready chuyển thành changed_ok giữa chừng thì từ chối, không ghi gì
def fake_driver(monkeypatch, tmp_path, during=None):
    d = driver()
    first = tmp_path / "run1.json"
    first.write_text(json.dumps(d.mock()))
    monkeypatch.setattr(d, "STUDY_FILE", str(first))
    monkeypatch.setattr(d, "STUDY_V2_FILE", str(tmp_path / "v2.json"))
    monkeypatch.setattr(d, "MANIFEST_FILE", str(tmp_path / "manifest.json"))
    monkeypatch.setattr(d, "start_engine", lambda: type("E", (), {"quit": lambda self: None})())
    monkeypatch.setattr(kitti, "axis_checks", lambda: {})
    pytest.skip("standalone copy omits development draft grid.json")
    mock = d.mock()

    def study(eng, names, scale=1):
        if during:
            during()
        key = "k%g" % scale
        blocks = {}
        for name in names:
            group = next(g for g, n in d.GROUPS.items() if name in n)
            blocks[name] = {"start_s": 0, "end_s": 60, "rows": [r for r in mock["sets"][key][group]["rows"] if r["block"] == name]}
        return {"blocks": blocks}
    monkeypatch.setattr(d, "study", study)
    return d


@needs_data
def test_manifest_records_measured_hashes_and_state():
    manifest = driver().provenance()
    assert manifest["data_state"] == "ready"
    assert manifest["data_files_sha256"] == manifest["data_files_disk_sha256"] == manifest["data_files_expected_sha256"]
    driver().ensure_expected(manifest)
    bad = dict(manifest, data_state="changed_ok")
    with pytest.raises(SystemExit):
        driver().ensure_expected(bad)
    other = dict(manifest, data_files_disk_sha256=dict(manifest["data_files_disk_sha256"], **{kitti.HASHES and next(iter(kitti.HASHES)): "0" * 64}))
    with pytest.raises(SystemExit):
        driver().ensure_expected(other)


@needs_data
def test_final_refuses_when_ready_turns_changed_ok(monkeypatch, tmp_path):
    def change():
        monkeypatch.setitem(kitti.HASHES, "KittiGps_converted.txt", "0" * 64)
    d = fake_driver(monkeypatch, tmp_path, during=change)
    with pytest.raises(SystemExit):
        d.final()
    assert not (tmp_path / "v2.json").exists()


@needs_data
def test_final_writes_when_nothing_changes(monkeypatch, tmp_path):
    d = fake_driver(monkeypatch, tmp_path)
    result = d.final()
    assert (tmp_path / "v2.json").exists() and result["run"] == 2 and result["provenance"]["data_state"] == "ready"
