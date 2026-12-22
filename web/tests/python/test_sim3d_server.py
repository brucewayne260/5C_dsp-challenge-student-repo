"""Phần 3D qua máy chủ: địa chỉ, lỗi, tiến trình giải (GTSAM) và dữ liệu mới (MATLAB)."""
import copy
import csv
import json
import os
import sys
import threading
import time

import numpy as np
import pytest

from test_server import ask, matlab_server, port, post  # noqa: F401

import server  # noqa: E402

PROJECT = server.PROJECT
OLD = ("src/data_generator/advanced", "src/algorithm/advanced", "src/evaluator", "data/advanced", "artifacts/3d-results")
TABLE = server.SIM3D.table()
OPTIONS = {r["key"]: r["default"] for r in TABLE["options"]}
PARAMS = {r["key"]: r["default"] for r in TABLE["parameters"]}


def listing():
    out = {}
    for top in OLD:
        for folder, _, files in os.walk(os.path.join(PROJECT, top)):
            for name in files:
                stat = os.stat(os.path.join(folder, name))
                out[os.path.join(folder, name)] = (stat.st_size, stat.st_mtime_ns)
    return out


@pytest.fixture(scope="module", autouse=True)
def old_folders_unchanged():
    before = listing()
    yield
    assert listing() == before


@pytest.fixture(scope="module")
def gtsam(port):
    try:
        server.SIM3D.solve({"ping": True, "project": PROJECT})
    except server.ApiError as exc:
        pytest.skip(str(exc))
    return port


def get(port, path):
    status, data, _ = ask(port, "GET", path)
    return status, json.loads(data)


def week2():
    with open(os.path.join(PROJECT, "artifacts", "3d-results", "results.csv"), encoding="utf-8-sig") as fh:
        rows = {r["scenario"]: r for r in csv.DictReader(fh) if r["slug"] == "tu_khoi_tao"}
    from sim3d import SAMPLES
    return {name: rows[folder] for name, folder in SAMPLES.items()}


def solve(port, data_id, **change):
    return post(port, "/api/sim3d/solve", {"request": 7, "data_id": data_id, "options": dict(OPTIONS, **change)})


def test_addresses_without_matlab(port):
    status, table = get(port, "/api/sim3d/parameters")
    assert status == 200 and table == TABLE
    status, body = get(port, "/api/sim3d/samples")
    assert status == 200 and [s["name"] for s in body["samples"]] == ["S1", "S2", "S3", "S4"]
    status, body = get(port, "/api/sim3d/samples/S2")
    assert status == 200 and body["data_id"] == body["data"]["data_id"] == "stored-S2"
    assert body["fusion"]["metrics"]["rmse_h"] == pytest.approx(float(week2()["S2"]["rmse_h"]), abs=1e-3)
    assert get(port, "/api/sim3d/samples/S9")[0] == 404
    assert "solver3d" in get(port, "/api/status")[1]


def test_errors_name_the_key(port):
    status, body = post(port, "/api/sim3d/data", {"params": dict(PARAMS, duration=30)})
    assert status == 400 and body["key"] == "duration"
    status, body = post(port, "/api/sim3d/data", {"params": PARAMS})
    assert status == 503
    status, body = solve(port, "khong-co")
    assert status == 410 and body["key"] is None
    status, body = solve(port, "stored-S1", robust="x")
    assert status == 400 and body["key"] == "robust"


def test_stored_sets_solved_again(gtsam):
    for name, row in week2().items():
        status, body = solve(gtsam, "stored-" + name)
        assert status == 200 and body["request"] == 7 and body["options"] == OPTIONS, body
        for key, column in (("rmse_h", "rmse_h"), ("rmse_3d", "rmse_3d"), ("yaw_deg", "rmse_yaw_deg")):
            assert body["metrics"][key] == pytest.approx(float(row[column]), abs=1e-3), (name, key)


def test_own_start_does_not_read_the_truth(gtsam):
    ds, params = server.SIM3D.dataset("stored-S2")
    other = copy.deepcopy(ds)
    other.truth.p, other.truth.v, other.truth.eul = ds.truth.p + 50, ds.truth.v + 3, ds.truth.eul + 0.5
    other.truth.bias_acc, other.truth.bias_gyro = ds.truth.bias_acc + 1, ds.truth.bias_gyro + 0.1
    other.truth.gps_is_outlier = ~ds.truth.gps_is_outlier
    arguments = server.SIM3D.module().solver_arguments(OPTIONS, params)
    first, second = (server.SIM3D.solve({"ds": d, "arguments": arguments, "project": PROJECT}) for d in (ds, other))
    for key in ("p", "v", "eul"):
        np.testing.assert_array_equal(first[key], second[key])


def later(function):
    out = {}
    thread = threading.Thread(target=lambda: out.update(answer=function()))
    thread.start()
    return thread, out


def test_killed_worker_is_replaced(gtsam):
    thread, out = later(lambda: solve(gtsam, "stored-S3", solver="fixedlag", lag=30))
    time.sleep(1.0)
    server.SIM3D._solver.process.kill()                 # tiến trình do chính bộ kiểm thử này sinh ra
    thread.join(60)
    status, body = out["answer"]
    assert status == 500 and body["error"], body
    assert get(gtsam, "/api/status")[0] == 200
    assert solve(gtsam, "stored-S3")[0] == 200


def test_waiting_solution_is_replaced(gtsam):
    first, a = later(lambda: solve(gtsam, "stored-S2", solver="fixedlag", lag=30))
    time.sleep(0.5)
    second, b = later(lambda: solve(gtsam, "stored-S2", robust="none"))
    time.sleep(0.2)
    status, body = solve(gtsam, "stored-S2", robust="cauchy")
    first.join(60)
    second.join(60)
    assert a["answer"][0] == 200 and status == 200
    assert b["answer"][0] == 409 and b["answer"][1]["replaced"] is True and b["answer"][1]["key"] is None


def test_new_sets_reproduce_week2(matlab_server, gtsam):
    rows = week2()
    for item in get(matlab_server, "/api/sim3d/samples")[1]["samples"]:
        status, data = post(matlab_server, "/api/sim3d/data", {"request": 3, "params": item["params"]})
        assert status == 200 and data["request"] == 3, data
        row = rows[item["name"]]
        assert data["refs"]["gps_only"]["rmse_h"] == pytest.approx(float(row["gps_only_h"]), abs=1e-3)
        # S1 "chỉ IMU": tuần 2 tích phân IMU đọc từ CSV đã làm tròn, lệch 0.0028 m
        assert data["refs"]["imu_only"]["rmse_h"] == pytest.approx(
            float(row["imu_only_h"]), abs=5e-3 if item["name"] == "S1" else 1e-3)
        status, fused = solve(matlab_server, data["data_id"])
        assert status == 200 and fused["data_id"] == data["data_id"], fused
        for key, column in (("rmse_h", "rmse_h"), ("rmse_3d", "rmse_3d"), ("max_h", "max_h"),
                            ("rmse_gap", "rmse_h_outage"), ("yaw_deg", "rmse_yaw_deg"),
                            ("roll_deg", "rmse_roll_deg"), ("pitch_deg", "rmse_pitch_deg"), ("vel", "rmse_vel")):
            if row.get(column) not in (None, "", "nan", "NaN"):
                assert fused["metrics"][key] == pytest.approx(float(row[column]), abs=1e-3), (item["name"], key)


def test_2d_request_while_solving(matlab_server, gtsam):
    base = {r["key"]: r["default"] for r in server.read_json(os.path.join(server.GLUE, "sim_parameters.json"))["parameters"]}
    assert post(matlab_server, "/api/sim/run", {"params": base})[0] == 200
    thread, out = later(lambda: solve(matlab_server, "stored-S3", solver="fixedlag", lag=30))
    time.sleep(0.5)
    status, _ = post(matlab_server, "/api/sim/run", {"params": base})
    assert status == 200 and thread.is_alive()         # trả lời khi bộ giải 3D còn đang chạy
    thread.join(60)
    assert out["answer"][0] == 200


def test_only_six_sets_are_kept(matlab_server):
    ids = [post(matlab_server, "/api/sim3d/data", {"params": PARAMS})[1]["data_id"] for _ in range(7)]
    assert solve(matlab_server, ids[0])[0] == 410


def leave(port, client):
    return post(port, "/api/sim3d/leave", {"client": client})


def ask_solve(port, client, **change):
    return post(port, "/api/sim3d/solve", {"request": 1, "client": client, "data_id": "stored-S2",
                                           "options": dict(OPTIONS, **change)})


def test_leave_over_http(gtsam):
    first, a = later(lambda: ask_solve(gtsam, "client-a-http", solver="fixedlag", lag=30))
    time.sleep(0.5)
    second, b = later(lambda: ask_solve(gtsam, "client-a-http", robust="none"))
    time.sleep(0.3)
    third, c = later(lambda: ask_solve(gtsam, "client-b-http"))
    time.sleep(0.3)
    assert leave(gtsam, "client-z-http") == (200, {"left": False})
    assert leave(gtsam, "client-a-http") == (200, {"left": True})
    second.join(10)
    assert b["answer"][0] == 409 and b["answer"][1]["replaced"] is True and first.is_alive()
    first.join(60)
    third.join(60)
    assert a["answer"][0] == 200 and c["answer"][0] == 200
    assert ask_solve(gtsam, "client-a-http")[0] == 409          # tới muộn
    status, body = post(gtsam, "/api/sim3d/leave", {})
    assert status == 400 and body["key"] == "client"


def test_waiting_data_is_dropped_on_leave(port):
    """Việc tạo dữ liệu đang chờ MATLAB (ở đây khoá bị giữ sẵn, MATLAB giả) không chạy sau khi rời."""
    called = []
    fake = server.Matlab(False)
    fake.status = "ready"
    fake.eng = type("Engine", (), {"ui_generate": lambda *a, **k: called.append(a)})()
    old, server.MATLAB = server.MATLAB, fake
    try:
        fake.lock.acquire()
        body = {"client": "client-d-http", "params": PARAMS}
        first, a = later(lambda: post(port, "/api/sim3d/data", body))
        time.sleep(0.3)
        second, b = later(lambda: post(port, "/api/sim3d/data", body))      # thay việc đang chờ
        first.join(10)
        assert a["answer"][0] == 409 and second.is_alive()
        assert leave(port, "client-d-http") == (200, {"left": True})
        second.join(10)
        assert b["answer"][0] == 409 and b["answer"][1]["replaced"] is True
        assert post(port, "/api/sim3d/data", body)[0] == 409                 # tới muộn
        fake.lock.release()
        assert called == [] and fake.lock.acquire(2)                         # khoá không bị kẹt
    finally:
        server.MATLAB = old
