"""Kiểm thử các địa chỉ của trang Mô phỏng."""
import json
import os
import statistics
import time

import pytest

import server
from test_server import ask, matlab_server, port, post  # noqa: F401  (fixture dùng chung)

TABLE = server.sim_table()
ROWS = {row["key"]: row for row in TABLE["parameters"]}
DEFAULTS = {key: row["default"] for key, row in ROWS.items()}
STORED = os.path.join(server.SAMPLE, "run.json")


def load(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def test_parameter_table(port):
    status, data, _ = ask(port, "GET", "/api/sim/parameters")
    body = json.loads(data)
    assert status == 200 and set(body) == {"parameters", "groups", "sets"}
    groups = {g["key"] for g in body["groups"]}
    for row in body["parameters"]:
        assert row["group"] in groups and row["help"] and row["doc"].startswith("/documentation/")
        assert server.doc_file(row["doc"].rsplit("/", 1)[1]), row["key"]
        if row["type"] == "choice":
            assert row["default"] in [c["value"] for c in row["choices"]]
        else:
            assert row["min"] <= row["default"] <= row["max"]
    assert server.check_params(dict(DEFAULTS)) == DEFAULTS
    for item in body["sets"]:
        server.check_params(dict(DEFAULTS, **item["values"]))


def refused(port, params, key):
    status, body = post(port, "/api/sim/run", {"request": 1, "params": params})
    assert status == 400 and body["key"] == key and body["error"], (params, body)
    return body["error"]


@pytest.mark.parametrize("key", list(ROWS))
def test_every_range_check(port, key):
    row = ROWS[key]
    if row["type"] == "choice":
        bad = ["khong-co", None, True]
    else:
        bad = [row["min"] - 1, row["max"] + 1, "5", None, True]
        if row["type"] == "integer":
            bad.append(row["min"] + 0.5)
    for value in bad:
        refused(port, dict(DEFAULTS, **{key: value}), key)
    missing = dict(DEFAULTS)
    del missing[key]
    refused(port, missing, key)


def test_dependent_values_and_unknown_keys(port):
    assert "1, 5" in refused(port, dict(DEFAULTS, imu_hz=25), "gps_hz")
    refused(port, dict(DEFAULTS, imu_hz=25, gps_hz=1, filter_cutoff_hz=15), "filter_cutoff_hz")
    refused(port, dict(DEFAULTS, filter_window=4), "filter_window")
    refused(port, dict(DEFAULTS, la=1), "la")
    status, body = post(port, "/api/sim/sweep", {"params": DEFAULTS, "vary": "x", "seeds": 10})
    assert (status, body["key"]) == (400, "vary")
    status, body = post(port, "/api/sim/sweep", {"params": DEFAULTS, "vary": "gps", "seeds": 11})
    assert (status, body["key"]) == (400, "seeds")


def test_run_without_matlab_is_503(port):
    status, body = post(port, "/api/sim/run", {"request": 1, "params": DEFAULTS})
    assert status == 503 and body["key"] is None


def test_stored_samples(port):
    status, data, _ = ask(port, "GET", "/api/sim/samples")
    samples = json.loads(data)["samples"]
    assert status == 200 and len(samples) == 12
    for item in samples:
        # sáu kết quả cũ không có khoá mới: thiếu nghĩa là mặc định (tắt)
        assert item["title"] and server.check_params(dict(DEFAULTS, **item["params"]))
        status, data, _ = ask(port, "GET", "/api/sim/samples/" + item["name"])
        run = json.loads(data)
        assert status == 200 and run["params"] == item["params"]
        assert len(run["estimate"]["theta"]) >= len(run["gps"]["t"])
        if item["name"] == "baseline":
            stored = load(STORED)["metrics"]
            for method, values in stored.items():
                assert run["metrics"][method] == pytest.approx(values, rel=1e-9)
    for name in ("khong-co", "samples", "..%2Frun"):
        assert ask(port, "GET", "/api/sim/samples/" + name)[0] == 404


def test_fault_study_address(port):
    status, data, _ = ask(port, "GET", "/api/fault-study")
    body = json.loads(data)
    assert status == 200 and body["version"] == 1
    assert body["sets"]["first"]["seeds"] == list(range(1, 21))
    assert body["sets"]["held_out"]["seeds"] == list(range(101, 121))
    assert list(body["cases"]) == ["offset", "offset_gap", "wrong", "all", "none"]
    for case in body["cases"].values():
        for part in ("first", "held_out"):
            row = case[part]
            assert 0 < row["plain"] and 0 < row["remedy"] <= row["worst"]
            assert row["ratio"] == pytest.approx(row["remedy"] / row["plain"])
    for part in ("first", "held_out"):
        paired = body["wrong_paired"][part]
        assert paired["wrong_huber"] == body["cases"]["wrong"][part]["remedy"]
        assert paired["clean"] == body["cases"]["none"][part]["plain"]
    assert body["sigma_check"]["seeds"] == 40
    assert body["sigma_check"]["seed_list"] == list(range(1, 21)) + list(range(101, 121))


def test_percentile_matches_the_rule():
    assert server.percentile([4, 1, 3, 2], 0.10) == pytest.approx(1.3)
    assert server.percentile([4, 1, 3, 2], 0.90) == pytest.approx(3.7)


def run(port, **change):
    status, body = post(port, "/api/sim/run", {"request": 7, "params": dict(DEFAULTS, **change)})
    assert status == 200, body
    return body


def download(port, **change):
    status, body = post(port, "/api/sim/download", {"params": dict(DEFAULTS, **change)})
    assert status == 200, body
    files = {}
    for name in server.FILE_NAMES:
        status, data, _ = ask(port, "GET", "/api/baseline/files/%s/%s" % (body["run_id"], name))
        assert status == 200, name
        files[name] = data.decode("utf-8")
    return files


@pytest.mark.matlab
def test_default_run_equals_quickstart(matlab_server):
    answer = run(matlab_server)
    assert answer["request"] == 7 and answer["restart"] is None and answer["converged"]
    for method, values in load(STORED)["metrics"].items():
        assert answer["metrics"][method] == pytest.approx(values, rel=1e-9)   # một bên đọc từ CSV 12 chữ số
    noise = load(STORED)["meta"]["noise"]
    assert answer["believed"] == pytest.approx({k: noise[k] for k in answer["believed"]})
    assert len(answer["signals"]["t"]) <= 600 and len(answer["truth"]["t"]) <= 600
    assert len(answer["spectrum"]["f"]) <= 256
    assert len(answer["estimate"]["x"]) == len(answer["gps"]["x"]) == 121


@pytest.mark.matlab
def test_raw_spectrum_level_and_peaks(matlab_server):
    answer = run(matlab_server)
    spectrum = answer["spectrum"]
    level = statistics.mean(v for f, v in zip(spectrum["f"], spectrum["ax_raw"]) if f > 8)
    density = DEFAULTS["accel_density"] * 1e-6 * 9.81
    assert level == pytest.approx(2 * density ** 2, rel=0.15)     # phổ một phía
    rows = download(matlab_server)["imu.csv"].split()[1:]
    ax = [float(line.split(",")[1]) for line in rows]
    assert max(answer["signals"]["ax"]["high"]) == pytest.approx(max(ax), abs=1e-5)
    assert min(answer["signals"]["ax"]["low"]) == pytest.approx(min(ax), abs=1e-5)


@pytest.mark.matlab
def test_noise_zero_and_believed_noise(matlab_server):
    answer = run(matlab_server, accel_density=0, gyro_density=0)
    assert answer["believed"]["accel_sigma"] == 0.001 and answer["believed"]["gyro_sigma"] == 0.00002
    assert any("tối thiểu" in line for line in answer["warnings"]) and answer["converged"]
    trusting = run(matlab_server, believed_gps_noise=0.3)
    assert trusting["believed"]["gps_sigma"] == pytest.approx(0.3 * DEFAULTS["gps_sigma"])
    assert trusting["restart"]["tried"] == 4
    files = download(matlab_server, accel_density=0, gyro_density=0)
    assert json.loads(files["metadata.json"])["noise"]["accel_sigma"] == 0
    status, again = post(matlab_server, "/api/baseline/run-files",
                         {"imu": files["imu.csv"], "gps": files["gps.csv"], "metadata": files["metadata.json"]})
    assert status == 200 and again["warnings"], again


@pytest.mark.matlab
def test_longest_run(matlab_server):
    start = time.perf_counter()
    answer = run(matlab_server, duration_s=180, imu_hz=200, gps_hz=10)
    print("longest run: %.2f s" % (time.perf_counter() - start))
    assert len(answer["gps"]["t"]) == 1801 and len(answer["signals"]["t"]) <= 600
    assert time.perf_counter() - start < 10


def test_hard_condition_checks(port):
    refused(port, dict(DEFAULTS, wrong_min_m=50, wrong_max_m=20), "wrong_min_m")
    refused(port, dict(DEFAULTS, gap_length_s=15, gap_start_s=4), "gap_start_s")      # 8 số đọc trước đó
    refused(port, dict(DEFAULTS, gap_length_s=40, gap_start_s=20), "gap_length_s")    # không còn gì sau đó
    for change in ({"gap_length_s": 15, "gap_start_s": 4.5}, {"gap_length_s": 39.5, "gap_start_s": 20},
                   {"gap_length_s": 0, "gap_start_s": 0}, {"fill_gaps": "on"}):
        assert "fill_gaps" not in server.check_params(dict(DEFAULTS, **change))


@pytest.mark.matlab
def test_all_hard_conditions_with_both_remedies(matlab_server):
    answer = run(matlab_server, offset_ax=15, offset_ay=-10, offset_gyro=0.25, gap_length_s=15,
                 wrong_share=10, estimate_offset="on", huber="on")
    readings, dots = len(answer["gps"]["t"]), len(answer["estimate"]["t"])
    assert readings == 121 - 31 and dots == 121 and len(answer["errors"]["fused"]) == dots
    assert [answer["estimate"]["t"][n] for n in answer["gps"]["node"]] == answer["gps"]["t"]
    assert sum(e is None for e in answer["errors"]["gps_only"]) == 31
    assert any(answer["gps"]["wrong"]) and min(answer["gps"]["weight"]) < 1
    assert answer["offset"]["true"]["ax"] == pytest.approx(0.015 * 9.81)
    assert answer["offset"]["est"]["ax"] == pytest.approx(0.015 * 9.81, abs=0.05)
    assert answer["gap"] == {"start": 20, "end": 35} and answer["metrics"]["gap"]["fused"]["rmse"] > 0
    assert answer["metrics"]["fused"]["rmse"] < 1.6


@pytest.mark.matlab
def test_faults_off_fields(matlab_server):
    answer = run(matlab_server)
    assert answer["gap"] is None and answer["metrics"]["gap"] is None
    assert answer["offset"] == {"true": {"ax": 0, "ay": 0, "gyro": 0}, "est": None, "sigma": None}
    assert set(answer["gps"]["weight"]) == {1} and not any(answer["gps"]["wrong"])
    assert answer["gps"]["node"] == list(range(121))


@pytest.mark.matlab
def test_figure_is_a_png(matlab_server):
    status, data, headers = ask(matlab_server, "POST", "/api/sim/figure",
                                json.dumps({"params": DEFAULTS}), {"Content-Type": "application/json"})
    assert status == 200 and data[:4] == b"\x89PNG" and headers["Content-Type"] == "image/png"


def wait_sweep(port, sweep_id, during=None):
    while True:
        report = json.loads(ask(port, "GET", "/api/sim/sweep/" + sweep_id)[1])
        if report["state"] != "running":
            return report
        if during is not None:
            start = time.perf_counter()
            run(port)
            during.append(time.perf_counter() - start)
        time.sleep(0.2)


@pytest.mark.matlab
def test_sweep_agrees_with_the_stored_one_and_lets_sliders_through(matlab_server):
    status, body = post(matlab_server, "/api/sim/sweep", {"params": DEFAULTS, "vary": "gps", "seeds": 50})
    assert status == 200
    during = []
    report = wait_sweep(matlab_server, body["id"], during)
    assert report["state"] == "done" and report["done"] == report["total"] == 300
    stored = load(os.path.join(server.SAMPLE, "noise_sweep.json"))["sweeps"][0]["levels"]
    for level, expected in zip(report["levels"], stored):
        assert set(level) == set(expected)
        for name in ("fused", "gps_only"):
            assert level[name] == pytest.approx(expected[name], abs=1e-9)
        assert (level["restarted"], level["not_converged"]) == (expected["restarted"], expected["not_converged"])
    during.sort()
    print("run during sweep: median %.2f s, p95 %.2f s" % (statistics.median(during), during[int(0.95 * (len(during) - 1))]))
    assert statistics.median(during) < 0.8 and during[-1] < 3


@pytest.mark.matlab
def test_stop_really_stops(matlab_server):
    body = post(matlab_server, "/api/sim/sweep", {"params": DEFAULTS, "vary": "imu", "seeds": 50})[1]
    time.sleep(1)
    status, report = post(matlab_server, "/api/sim/sweep/%s/stop" % body["id"], {})
    assert status == 200 and report["state"] == "stopped" and report["done"] < report["total"]
    time.sleep(1)
    later = json.loads(ask(matlab_server, "GET", "/api/sim/sweep/" + body["id"])[1])
    assert later["done"] == report["done"]
    assert ask(matlab_server, "GET", "/api/sim/sweep/0123")[0] == 404


def test_make_sim_samples_matches_server_sample_files():
    import re
    script = os.path.join(server.GLUE, "make_sim_samples.m")
    with open(script, encoding="utf-8") as fh:
        text = fh.read()
    pairs = re.findall(r"^\s*'([a-z0-9-]+)',\s*'([a-z0-9-]+)',\s*'", text, re.MULTILINE)
    assert len(pairs) == 12
    mapping = {k: v for k, v in pairs if k != v}
    assert mapping == server.SAMPLE_FILES
    for _key, fname in pairs:
        assert os.path.isfile(os.path.join(server.SAMPLE, "sim", fname + ".json")), fname
