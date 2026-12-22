"""Phần 3D: các hàm của sim3d.py và tiến trình giải giả, không MATLAB, không GTSAM."""
import os
import subprocess
import sys
import threading
import time

import numpy as np
import pytest

WEB = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, WEB)

import sim3d  # noqa: E402
import sim3d_worker  # noqa: E402

PROJECT = os.path.dirname(WEB)
TABLE = sim3d.read_table(os.path.join(WEB, "matlab", "sim3d_parameters.json"))
PARAMS = {r["key"]: r["default"] for r in TABLE["parameters"]}
OPTIONS = {r["key"]: r["default"] for r in TABLE["options"]}


def echo(job):
    if job == "die":
        os._exit(1)
    if job == "nogtsam":
        raise ImportError("gtsam")
    if job == "bad":
        raise ValueError("hỏng")
    time.sleep(0.3)
    return job


def fake():
    n = 2001
    t = np.arange(n) / 100
    zero = np.zeros((n, 3))
    a = {"t": t, "pos": np.c_[t, 2 * t, 3 + 0 * t], "vel": np.tile([1.0, 2, 0], (n, 1)), "eul": zero,
         "acc": zero, "gyro": zero, "acc_true": zero, "gyro_true": zero, "bias_acc": zero + 0.1,
         "bias_gyro": zero, "gps_t": t[::100], "gps_out": np.zeros(21), "gps_vel": np.zeros((21, 3)),
         "outages": np.array([[5.0, 8.0]]), "lever": np.zeros(3), "lla0": np.zeros(3), "gps_sigma": np.ones(3),
         "acc_nd": 1.0, "gyro_nd": 1.0, "acc_rw": 0.0, "gyro_rw": 0.0, "acc_bi": 0.0, "gyro_bi": 0.0, "tau": 1.0}
    a["gps_enu"] = a["pos"][::100] + [3, 4, 0]
    a["imu_only"] = a["pos"] + [0, 0, 2]
    return a


def test_defaults_and_sets_are_accepted():
    assert sim3d.check_params(dict(PARAMS), TABLE) == PARAMS
    for item in TABLE["sets"]:
        sim3d.check_params(dict(PARAMS, **item["values"]), TABLE)
    assert sim3d.check_options(dict(OPTIONS), TABLE, PARAMS) == OPTIONS


@pytest.mark.parametrize("change, key", [
    ({"size": 10}, "size"), ({"seed": 1.5}, "seed"), ({"scenario": "car"}, "scenario"), ({"seed": True}, "seed"),
    ({"outlierMin": 50, "outlierMax": 20}, "outlierMin"), ({"outageStart": 0, "outageEnd": 300}, "outageEnd"),
    ({"x": 1}, "x")])
def test_refusals_name_the_key(change, key):
    with pytest.raises(sim3d.ParamError) as error:
        sim3d.check_params(dict(PARAMS, **change), TABLE)
    assert error.value.key == key


def test_self_start_needs_a_still_beginning():
    with pytest.raises(sim3d.ParamError):
        sim3d.check_options(dict(OPTIONS), TABLE, dict(PARAMS, tStill=0))
    assert sim3d.solver_arguments(OPTIONS, PARAMS)["static_s"] == 4.5
    assert sim3d.solver_arguments(dict(OPTIONS, robust="none"), PARAMS)["robust"] == ""


def test_reduction_and_references():
    a = fake()
    out = sim3d.data_payload(a, sim3d.make_ds(a, "consumer"))
    assert len(out["truth"]["t"]) <= 600 and out["truth"]["t"][0] == 0 and out["truth"]["t"][-1] == 20
    assert out["refs"]["gps_only"]["rmse_h"] == pytest.approx(5) and out["refs"]["imu_only"] == {"rmse_h": 0, "rmse_3d": 2}
    assert out["gap"] == {"start": 5, "end": 8} and out["height"] == {"min": 3, "max": 3}


def test_scoring():
    a = fake()
    ds = sim3d.make_ds(a, "consumer")
    nodes = np.arange(0, 2001, 100)
    r = {"t": a["t"][nodes], "p": a["pos"][nodes] + [3, 4, 1], "v": a["vel"][nodes], "eul": a["eul"][nodes],
         "ba": np.zeros((21, 3)), "bg": np.zeros((21, 3))}
    out = sim3d.solve_payload(ds, r, sim3d.week2_metrics(PROJECT), True)
    assert out["metrics"]["rmse_h"] == pytest.approx(5) and out["metrics"]["rmse_gap"] == pytest.approx(5)
    assert out["errors"]["v"][0] == 1 and out["offset"]["acc_true"][0][0] == pytest.approx(0.1) and out["start"] is None


def test_worker_replaces_waiting_job_and_survives_a_crash():
    solver = sim3d_worker.Solver(echo)
    try:
        results = {}

        def ask(name):
            try:
                results[name] = solver.solve(name, timeout=30)
            except Exception as exc:
                results[name] = type(exc).__name__

        first = threading.Thread(target=ask, args=("a",))
        first.start()
        time.sleep(0.1)
        second = threading.Thread(target=ask, args=("b",))
        second.start()
        time.sleep(0.05)
        ask("c")
        first.join()
        second.join()
        assert results == {"a": "a", "b": "Replaced", "c": "c"}
        for bad in ("bad", "die"):
            with pytest.raises(sim3d_worker.WorkerError):
                solver.solve(bad, timeout=30)
        assert solver.solve("again", timeout=30) == "again"
        with pytest.raises(sim3d_worker.SolverMissing):
            solver.solve("nogtsam", timeout=30)
    finally:
        solver.close()


def test_data_store_keeps_six():
    store = sim3d.DataStore()
    ids = [store.add(k) for k in range(8)]
    assert store.get(ids[-1]) == 7 and store.get(ids[2]) == 2
    for gone in (ids[0], ids[1], None, "x"):
        with pytest.raises(sim3d.Gone) as error:
            store.get(gone)
        assert error.value.status == 410


def test_sample_list():
    items = sim3d.sample_list(TABLE)
    assert [s["name"] for s in items] == ["S1", "S2", "S3", "S4"]
    for item in items:
        sim3d.check_params(item["params"], TABLE)
        sim3d.check_options(item["options"], TABLE, item["params"])


def test_stored_sets_read_as_week2():
    """Đọc dữ liệu thật của tuần 2 (chỉ đọc): hai dòng tham chiếu và RMSE phải khớp ket_qua.csv."""
    import csv
    path = os.path.join(PROJECT, "legacy", "w2_phong", "results", "ket_qua.csv")
    with open(path, encoding="utf-8-sig") as fh:
        rows = {r["scenario"]: r for r in csv.DictReader(fh) if r["slug"] == "tu_khoi_tao"}
    metrics = sim3d.week2_metrics(PROJECT)
    for name, folder in sim3d.SAMPLES.items():
        data, fusion, _ = sim3d.load_sample(name, metrics, PROJECT)
        refs, fused = data["refs"], fusion["metrics"]
        assert refs["gps_only"]["rmse_h"] == pytest.approx(float(rows[folder]["gps_only_h"]), abs=1e-3)
        # tuần 2 đọc IMU từ CSV làm tròn, ở đây đọc dataset.mat: IMU lý tưởng (S1) lệch vài mm
        assert refs["imu_only"]["rmse_h"] == pytest.approx(float(rows[folder]["imu_only_h"]), abs=5e-3)
        for key, column in (("rmse_h", "rmse_h"), ("rmse_3d", "rmse_3d"), ("yaw_deg", "rmse_yaw_deg")):
            assert fused[key] == pytest.approx(float(rows[folder][column]), abs=1e-3)


def test_angles_are_degrees_continuous_and_named():
    a = fake()
    a["eul"] = a["eul"].copy()
    a["eul"][:, 2] = np.angle(np.exp(1j * np.linspace(0, 4 * np.pi, 2001)))      # hai vòng, gói trong +-180
    ds = sim3d.make_ds(a, "consumer")
    yaw = sim3d.data_payload(a, ds)["truth"]["yaw_deg"]
    assert yaw[-1] == pytest.approx(720) and np.all(np.diff(yaw) > 0)
    nodes = np.arange(0, 2001, 100)
    r = {"t": a["t"][nodes], "p": a["pos"][nodes], "v": a["vel"][nodes], "eul": a["eul"][nodes]}
    out = sim3d.solve_payload(ds, r, sim3d.week2_metrics(PROJECT), False)
    assert out["estimate"]["yaw_deg"][-1] == pytest.approx(720) and "yaw" not in out["estimate"]
    assert sim3d_worker.Replaced().status == 409


@pytest.mark.parametrize("change, key", [
    ({"duration": 30}, "duration"), ({"duration": 30, "tStill": 20}, "duration"),
    ({"outageStart": 50, "outageEnd": 40}, "outageEnd"), ({"outageStart": 200, "outageEnd": 250}, "outageStart"),
    ({"outageStart": 100, "outageEnd": 130}, "outageEnd")])
def test_runs_that_matlab_would_refuse(change, key):
    with pytest.raises(sim3d.ParamError) as error:
        sim3d.check_params(dict(PARAMS, **change), TABLE)
    assert error.value.key == key


def outside(row):
    if row.get("min") is None:
        return ["khong-co", 1, None]
    step = 1 if row.get("type") == "int" else 0.001
    return [row["min"] - step, row["max"] + step, "1", None]


@pytest.mark.parametrize("kind", ["parameters", "options"])
def test_every_range(kind):
    base = PARAMS if kind == "parameters" else OPTIONS
    run = (lambda v: sim3d.check_params(v, TABLE)) if kind == "parameters" else (
        lambda v: sim3d.check_options(v, TABLE, PARAMS))
    for row in TABLE[kind]:
        for value in outside(row):
            with pytest.raises(sim3d.ParamError) as error:
                run(dict(base, **{row["key"]: value}))
            assert error.value.key == row["key"], (row["key"], value)
        with pytest.raises(sim3d.ParamError) as error:
            run({k: v for k, v in base.items() if k != row["key"]})
        assert error.value.key == row["key"]


@pytest.mark.skipif(os.name != "nt", reason="chỉ Windows")
def test_worker_ends_with_its_parent(tmp_path):
    """Máy chủ bị tắt ngang thì tiến trình giải cũng tự thoát. Chỉ quan sát, không tắt nó."""
    from test_process_guard import alive
    script = tmp_path / "parent.py"
    script.write_text('''
import sys, time
sys.path.insert(0, sys.argv[1])

if __name__ == "__main__":
    import sim3d_worker
    solver = sim3d_worker.Solver()
    try:
        solver.solve({"ping": True, "project": sys.argv[2]})
    except sim3d_worker.SolverMissing:
        pass
    import ctypes
    from ctypes import wintypes
    k32 = ctypes.WinDLL("kernel32")
    k32.OpenProcess.restype = wintypes.HANDLE
    handle = wintypes.HANDLE(k32.OpenProcess(0x1000, False, solver.process.pid))
    times = [wintypes.FILETIME() for _ in range(4)]
    k32.GetProcessTimes(handle, *[ctypes.byref(t) for t in times])
    print(solver.process.pid, times[0].dwHighDateTime, times[0].dwLowDateTime, flush=True)
    time.sleep(60)
''', encoding="utf-8")
    run = subprocess.Popen([sys.executable, "-u", str(script), WEB, PROJECT], stdout=subprocess.PIPE, text=True)
    worker = [int(x) for x in run.stdout.readline().split()]
    assert alive(*worker)
    run.kill()
    run.wait(30)
    for _ in range(60):
        if not alive(*worker):
            break
        time.sleep(0.5)
    assert not alive(*worker)


def start_ask(solver, results, ran, name, client):
    def work():
        try:
            solver.solve(name, timeout=30, client=client)
            results[name] = "done"
            ran.append(name)
        except (sim3d_worker.Replaced, sim3d_worker.Busy) as exc:
            results[name] = type(exc).__name__

    thread = threading.Thread(target=work)
    thread.start()
    time.sleep(0.03)
    return thread


def test_waiting_jobs_per_client():
    results, ran = {}, []
    solver = sim3d_worker.Solver(echo)
    try:
        solver.solve("warm", timeout=30)
        ask = lambda name, client: start_ask(solver, results, ran, name, client)
        threads = [ask("a1", "client-a"), ask("a2", "client-a"), ask("b1", "client-b"), ask("a3", "client-a"),
                   ask("c1", "client-c"), ask("d1", "client-d"), ask("e1", "client-e")]
        for thread in threads:
            thread.join(30)
        # a1 đang giải; chờ: a (a3 thay a2), b, c, d; e là client thứ năm
        assert results == {"a1": "done", "a2": "Replaced", "a3": "done", "b1": "done", "c1": "done",
                           "d1": "done", "e1": "Busy"}
        assert ran == ["a1", "a3", "b1", "c1", "d1"]
    finally:
        solver.close()


def test_leaving_drops_only_own_waiting_job():
    results, ran = {}, []
    solver = sim3d_worker.Solver(echo)
    try:
        solver.solve("warm", timeout=30)
        ask = lambda name, client: start_ask(solver, results, ran, name, client)
        active = ask("active", "client-a")
        waiting = ask("waiting", "client-a")
        assert solver.leave("client-z") is False          # trang khác không bỏ được
        other = ask("other", "client-b")
        assert solver.leave("client-a") is True
        late = ask("late", "client-a")                    # tới muộn: không được chạy
        for thread in (active, waiting, other, late):
            thread.join(30)
        assert results == {"active": "done", "waiting": "Replaced", "other": "done", "late": "Replaced"}
        assert ran == ["active", "other"]
    finally:
        solver.close()


def test_only_last_hundred_names_are_remembered():
    left = sim3d_worker.Left()
    for k in range(101):
        left.add("client-%d" % k)
    assert "client-0" not in left and "client-1" in left and "client-100" in left
