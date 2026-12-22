"""Kiểm thử máy chủ web/server.py."""
import http.client
import json
import os
import sys
import threading

import pytest

WEB = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, WEB)

import server  # noqa: E402

JSON = {"Content-Type": "application/json"}


@pytest.fixture(scope="module")
def port():
    httpd = server.Server(("127.0.0.1", 0), server.Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield httpd.server_address[1]
    httpd.shutdown()
    httpd.server_close()


def ask(port, method, path, body=None, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=150)
    conn.request(method, path, body=body, headers=headers or {})
    answer = conn.getresponse()
    data = answer.read()
    conn.close()
    return answer.status, data, dict(answer.getheaders())


def post(port, path, obj, headers=JSON):
    status, data, _ = ask(port, "POST", path, json.dumps(obj).encode("utf-8"), headers)
    return status, json.loads(data)


def test_status_without_matlab(port):
    status, data, headers = ask(port, "GET", "/api/status")
    body = json.loads(data)
    assert status == 200 and headers["Cache-Control"] == "no-store"
    assert body["matlab"] == "off" and isinstance(body["katex"], bool)
    assert body["sample"] is True


@pytest.mark.parametrize("path", ["/", "/gioi-thieu", "/quickstart", "/documentation",
                                  "/documentation/bo-giai", "/mo-phong", "/glossary"])
def test_page_routes_serve_index(port, path):
    status, data, _ = ask(port, "GET", path)
    index = os.path.join(server.STATIC, "index.html")
    if os.path.isfile(index):
        with open(index, "rb") as fh:
            assert (status, data) == (200, fh.read())
    else:
        assert status == 404


@pytest.mark.parametrize("path", [
    "/nope", "/api/nope", "/documentation/a/b", "/server.py", "/static/index.html",
    "/static/../server.py", "/static/%2e%2e/server.py", "/static/%2e%2e%2fserver.py",
    "/static/..%5cserver.py", "/content/../sample/run.json", "/content/C:/Windows/win.ini",
    "/content/%00.md", "/api/baseline/files/sample/run.json", "/api/baseline/files/../imu.csv",
    "/api/baseline/files/SAMPLE/imu.csv", "/api/baseline/files/0123abc/imu.csv",
])
def test_unknown_paths_and_escapes_are_404(port, path):
    status, data, _ = ask(port, "GET", path)
    assert status == 404
    assert "error" in json.loads(data)


def test_unknown_page_asked_by_a_browser_gets_the_site_with_404(port, tmp_path, monkeypatch):
    (tmp_path / "index.html").write_bytes(b"<!doctype html>")
    monkeypatch.setattr(server, "STATIC", str(tmp_path))
    accept = {"Accept": "text/html,application/xhtml+xml,*/*;q=0.8"}
    for path in ("/nope", "/documentation/a/b"):
        status, data, headers = ask(port, "GET", path, headers=accept)
        assert (status, data) == (404, b"<!doctype html>")
        assert headers["Content-Type"].startswith("text/html")
    for path in ("/api/nope", "/static/nope.js", "/content/nope.md"):
        status, data, _ = ask(port, "GET", path, headers=accept)
        assert status == 404 and "error" in json.loads(data)
    assert "error" in json.loads(ask(port, "GET", "/nope")[1])


def test_noise_sweep_is_served_without_matlab(port):
    status, data, _ = ask(port, "GET", "/api/noise-sweep")
    body = json.loads(data)
    assert status == 200 and body["version"] == 1 and body["seeds"] == 50
    assert [(s["vary"], [level["factor"] for level in s["levels"]]) for s in body["sweeps"]] == [
        ("gps", [0.25, 0.5, 1, 2, 4, 8]), ("imu", [1, 3, 10, 30, 100])]
    for sweep in body["sweeps"]:
        for level in sweep["levels"]:
            assert set(level) == {"factor", "gps_sigma", "accel_sigma", "gyro_sigma",
                                  "runs", "not_converged", "restarted", "fused", "gps_only"}
            assert level["runs"] == 50
            for name in ("fused", "gps_only"):
                assert level[name]["p10"] <= level[name]["p90"] and level[name]["mean"] > 0


def test_noise_sweep_missing_is_404(port, tmp_path, monkeypatch):
    monkeypatch.setattr(server, "SAMPLE", str(tmp_path))
    status, data, _ = ask(port, "GET", "/api/noise-sweep")
    assert status == 404 and "error" in json.loads(data)


def test_unknown_documentation_name_is_404_with_the_site(port):
    accept = {"Accept": "text/html"}
    with open(os.path.join(server.STATIC, "index.html"), "rb") as fh:
        index = fh.read()
    for name in ("khong-co", "BO-GIAI", "bo_giai", "tham-so"):
        status, data, _ = ask(port, "GET", "/documentation/" + name, headers=accept)
        assert (status, data) == (404, index), name
    assert ask(port, "GET", "/documentation/bo-giai", headers=accept)[0] == 200


def test_wrong_host_is_refused(port):
    assert ask(port, "GET", "/api/status", headers={"Host": "example.com"})[0] == 403
    assert ask(port, "GET", "/api/status", headers={"Host": "localhost:%d" % port})[0] == 200


def test_wrong_content_type_and_origin_are_refused(port):
    assert post(port, "/api/baseline/run", {}, {"Content-Type": "text/plain"})[0] == 415
    headers = dict(JSON, Origin="http://example.com")
    assert post(port, "/api/baseline/run", {}, headers)[0] == 403


def test_too_large_body_is_413(port):
    body = b"x" * (server.MAX_BODY + 1)
    assert ask(port, "POST", "/api/baseline/run", body, JSON)[0] == 413


@pytest.mark.parametrize("body", [b"not json", b"[1]"])
def test_bad_json_is_400(port, body):
    assert ask(port, "POST", "/api/baseline/run", body, JSON)[0] == 400


@pytest.mark.parametrize("path, obj", [
    ("/api/baseline/run", {"seed": -1}), ("/api/baseline/run", {"seed": 1.5}),
    ("/api/baseline/run", {"filter": {"type": "abc"}}),
    ("/api/baseline/run", {"filter": {"type": "fir", "cutoff_hz": "5"}}),
    ("/api/baseline/run-files", {"imu": "t,ax,ay,gyro"}),
])
def test_bad_values_are_400(port, path, obj):
    status, body = post(port, path, obj)
    assert status == 400 and body["error"]


def test_run_without_matlab_is_503_and_mentions_stored_run(port):
    status, body = post(port, "/api/baseline/run", {"seed": 1})
    assert status == 503 and "đã lưu sẵn" in body["error"]


def test_code_returns_one_region_per_step(port):
    status, data, _ = ask(port, "GET", "/api/code")
    body = json.loads(data)
    assert status == 200
    assert list(body["steps"]) == server.STEP_NAMES
    for name, step in body["steps"].items():
        lines = body["files"][step["file"]].split("\n")
        assert lines[step["start"] - 2].strip() == "% >>> " + name
        assert lines[step["end"]].strip() == "% <<< " + name


def test_code_fails_loudly_when_a_marker_is_missing(port, tmp_path, monkeypatch):
    (tmp_path / "a.m").write_text("% >>> doc-du-lieu\nx = 1;\n", encoding="utf-8")
    monkeypatch.setattr(server, "CORE_DIRS", [str(tmp_path)])
    status, data, _ = ask(port, "GET", "/api/code")
    assert status == 500 and "doc-du-lieu" in json.loads(data)["error"]


def check_result(run, source, with_truth=True):
    assert set(run) == {"version", "run_id", "source", "warnings", "seconds", "meta", "options",
                        "imu", "gps", "truth", "initial", "intervals", "iterations", "converged",
                        "estimate", "imu_only", "errors", "metrics", "restart"}
    if run["restart"] is not None:
        assert set(run["restart"]) == {"theta", "tried"} and run["restart"]["tried"] == 4
    assert run["version"] == 1 and run["source"] == source and isinstance(run["warnings"], list)
    assert set(run["options"]) == {"filter", "max_iterations"}
    assert set(run["options"]["filter"]) == {"type", "cutoff_hz", "window"}
    n, k = len(run["imu"]["t"]), len(run["gps"]["t"])
    assert set(run["imu"]) == {"t", "ax", "ay", "gyro", "ax_used", "ay_used", "gyro_used",
                               "ax_true", "ay_true", "gyro_true"}
    for key, value in run["imu"].items():
        if key.endswith("_true") and not with_truth:
            assert value is None
        else:
            assert len(value) == n, key
    assert set(run["gps"]) == {"t", "x", "y"} and len(run["gps"]["x"]) == len(run["gps"]["y"]) == k
    assert set(run["initial"]) == {"theta", "vx", "vy", "x", "y", "gps_used"}
    assert len(run["intervals"]) == k - 1
    for number, item in enumerate(run["intervals"]):
        assert set(item) == {"start", "end", "dtheta", "dvx", "dvy", "dx", "dy", "sigma"}
        assert len(item["sigma"]) == 5 and 0 <= item["start"] < item["end"] < n
        if number:
            assert item["start"] == run["intervals"][number - 1]["end"]
    assert run["iterations"][0]["step"] is None
    for item in run["iterations"]:
        assert set(item) == {"cost", "cost_imu", "cost_gps", "step", "x", "y", "theta", "vx", "vy"}
        assert all(len(item[key]) == k for key in ("x", "y", "theta", "vx", "vy"))
    last = run["iterations"][-1]
    assert last["vx"] == run["estimate"]["vx"] and last["vy"] == run["estimate"]["vy"]
    assert set(run["estimate"]) == {"t", "x", "y", "vx", "vy", "theta", "sigma_x", "sigma_y"}
    assert all(len(v) == k for v in run["estimate"].values())
    assert set(run["imu_only"]) == {"t", "x", "y"} and all(len(v) == k for v in run["imu_only"].values())
    if with_truth:
        assert set(run["truth"]) == {"t", "x", "y", "theta"}
        assert set(run["errors"]) == {"t", "fused", "gps_only", "imu_only"}
        assert all(len(v) == k for v in run["errors"].values())
        for name in ("fused", "gps_only", "imu_only"):
            assert set(run["metrics"][name]) == {"rmse", "mean", "max"}
    else:
        assert run["truth"] is None and run["errors"] is None and run["metrics"] is None


def test_stored_run_fits_the_contract(port):
    status, data, _ = ask(port, "GET", "/api/baseline/sample")
    run = json.loads(data)
    assert status == 200 and run["run_id"] == "sample"
    check_result(run, "sample")
    assert len(run["imu"]["t"]) == 3001 and len(run["gps"]["t"]) == 121
    assert run["intervals"][0]["start"] == 0 and run["intervals"][0]["end"] == 25
    for name in server.FILE_NAMES:
        status, body, headers = ask(port, "GET", "/api/baseline/files/sample/" + name)
        assert status == 200 and body and name in headers["Content-Disposition"]


@pytest.fixture(scope="module")
def matlab_server(port):
    old = server.MATLAB
    server.MATLAB = server.Matlab(enabled=True)
    server.MATLAB.ready.wait(120)
    if server.MATLAB.status != "ready":
        pytest.skip("Không có MATLAB: " + server.MATLAB.error)
    yield port
    server.MATLAB.eng.quit()
    server.MATLAB = old


def download(port, run, name):
    status, data, _ = ask(port, "GET", "/api/baseline/files/%s/%s" % (run["run_id"], name))
    assert status == 200 and data, name
    return data


def check_downloads(port, run):
    """Mọi link tải mà trang web đưa ra đều phải có file."""
    for name in server.FILE_NAMES:
        if name != "ground_truth.csv" or run["truth"] is not None:
            download(port, run, name)


@pytest.mark.matlab
def test_matlab_run_with_new_seed(matlab_server):
    status, run = post(matlab_server, "/api/baseline/run",
                       {"seed": 7, "filter": {"type": "fir", "cutoff_hz": 5, "window": 5}})
    assert status == 200, run
    check_result(run, "matlab")
    check_downloads(matlab_server, run)
    assert run["meta"]["seed"] == 7 and run["options"]["filter"]["type"] == "fir"
    assert run["metrics"]["fused"]["rmse"] < run["metrics"]["gps_only"]["rmse"]
    status, data, _ = ask(matlab_server, "GET", "/api/baseline/files/%s/estimate.csv" % run["run_id"])
    assert status == 200 and data.startswith(b"t,x,y,vx,vy,theta")


@pytest.mark.matlab
def test_matlab_run_on_uploaded_files(matlab_server):
    def text(name):
        with open(os.path.join(server.SAMPLE, name), encoding="utf-8") as fh:
            return fh.read()

    status, run = post(matlab_server, "/api/baseline/run-files",
                       {"imu": text("imu.csv"), "gps": text("gps.csv")})
    assert status == 200, run
    check_result(run, "matlab", with_truth=False)
    assert run["restart"] is None
    assert run["warnings"]
    check_downloads(matlab_server, run)
    meta = json.loads(download(matlab_server, run, "metadata.json"))
    assert meta == run["meta"]
    assert meta["name"] == "uploaded" and meta["trajectory"] is None and meta["seed"] is None
    assert meta["sampling_rate"] == {"imu_hz": pytest.approx(50), "gps_hz": pytest.approx(2)}
    assert set(meta["noise"]) == {"accel_sigma", "gyro_sigma", "gps_sigma"} and "mặc định" in meta["note"]

    # File do chương trình tạo phải gửi lại được và cho cùng kết quả
    status, again = post(matlab_server, "/api/baseline/run-files",
                         {"imu": text("imu.csv"), "gps": text("gps.csv"),
                          "metadata": download(matlab_server, run, "metadata.json").decode("utf-8")})
    assert status == 200, again
    assert again["estimate"] == run["estimate"] and again["warnings"] == []

    # Khai báo nhiễu nhỏ hơn thật mười lần: phải thử lại và báo cho người dùng
    small = dict(meta, noise={key: value / 10 for key, value in meta["noise"].items()})
    status, wrong = post(matlab_server, "/api/baseline/run-files",
                         {"imu": text("imu.csv"), "gps": text("gps.csv"), "metadata": json.dumps(small)})
    assert status == 200, wrong
    check_result(wrong, "matlab", with_truth=False)
    assert wrong["restart"]["tried"] == 4
    assert any("mức mong đợi" in line for line in wrong["warnings"])

    # File gửi lên thiếu vài độ nhiễu vẫn được giữ nguyên
    partial = '{"noise": {"gps_sigma": 3}}'
    status, part = post(matlab_server, "/api/baseline/run-files",
                        {"imu": text("imu.csv"), "gps": text("gps.csv"), "metadata": partial})
    assert status == 200 and part["warnings"], part
    assert download(matlab_server, part, "metadata.json").decode("utf-8") == partial

    # Có đủ file tuỳ chọn: metadata.json người dùng gửi phải được giữ nguyên
    supplied = text("metadata.json")
    status, full = post(matlab_server, "/api/baseline/run-files",
                        {"imu": text("imu.csv"), "gps": text("gps.csv"),
                         "ground_truth": text("ground_truth.csv"), "metadata": supplied})
    assert status == 200, full
    check_result(full, "matlab")
    check_downloads(matlab_server, full)
    assert download(matlab_server, full, "metadata.json").decode("utf-8") == supplied
    status, body = post(matlab_server, "/api/baseline/run-files",
                        {"imu": text("imu.csv"), "gps": "t,x\n0,0\n"})
    assert status == 400 and "MATLAB báo lỗi" in body["error"] and "cột" in body["error"]


# ---- giai đoạn 8: nhớ tạm, ETag, 304, gzip
import gzip  # noqa: E402
import re  # noqa: E402


def _first(folder, names, ext, minimum=0):
    for root, _, files in os.walk(folder):
        for name in sorted(files):
            full = os.path.join(root, name)
            if name.endswith(ext) and os.path.getsize(full) > minimum and (not names or name in names):
                return "/" + os.path.relpath(full, os.path.dirname(folder)).replace(os.sep, "/")
    return None


def _web_path(sub, ext, minimum=0):
    base = os.path.join(server.STATIC, sub)
    for root, _, files in os.walk(base):
        for name in sorted(files):
            full = os.path.join(root, name)
            if name.endswith(ext) and os.path.getsize(full) > minimum:
                return "/static/" + os.path.relpath(full, server.STATIC).replace(os.sep, "/")
    pytest.skip("không có file mẫu " + sub + ext)


def test_cache_policy_per_path_class(port):
    cases = [(_web_path("vendor", ".js", 2000), "private, max-age=86400"),
             (_web_path("js", ".js", 2000), "private, max-age=600"),
             (_web_path("css", ".css"), "private, max-age=600"),
             ("/static/login.js", "private, max-age=600"), ("/static/login.css", "private, max-age=600")]
    img = None
    for root, _, files in os.walk(os.path.join(server.CONTENT, "img")):
        for name in sorted(files):
            img = "/content/img/" + os.path.relpath(os.path.join(root, name), os.path.join(server.CONTENT, "img")).replace(os.sep, "/")
            break
        if img:
            break
    if img:
        cases.append((img, "private, max-age=3600"))
    for path, want in cases:
        status, _, headers = ask(port, "GET", path)
        assert status == 200 and headers["Cache-Control"] == want, path
        assert "public" not in headers["Cache-Control"] and re.fullmatch(r'"[0-9a-f]{20}"', headers["ETag"]), path
    for path in ("/", "/mo-phong", "/content/nav.json", "/api/status", "/api/baseline/sample", "/nope", "/static/index.html"):
        status, _, headers = ask(port, "GET", path)
        assert headers["Cache-Control"] == "no-store" and "ETag" not in headers, path
    status, _, headers = ask(port, "GET", "/static/login.html")
    assert headers["Cache-Control"] == "no-store" and "ETag" not in headers


def test_content_markdown_is_never_cached(port):
    found = None
    for root, _, files in os.walk(server.CONTENT):
        for name in files:
            if name.endswith(".md"):
                found = "/content/" + os.path.relpath(os.path.join(root, name), server.CONTENT).replace(os.sep, "/")
                break
        if found:
            break
    assert found
    status, _, headers = ask(port, "GET", found)
    assert status == 200 and headers["Cache-Control"] == "no-store" and "ETag" not in headers


def test_etag_is_stable_and_304_has_no_body(port):
    path = _web_path("js", ".js", 2000)
    _, data, first = ask(port, "GET", path)
    _, _, second = ask(port, "GET", path)
    assert first["ETag"] == second["ETag"] and "Vary" in first and first["Vary"] == "Accept-Encoding"
    for header in (first["ETag"], "W/" + first["ETag"], '"x", ' + first["ETag"], "*"):
        status, body, headers = ask(port, "GET", path, headers={"If-None-Match": header})
        assert status == 304 and body == b"", header
        assert headers["ETag"] == first["ETag"] and headers["Cache-Control"] == "private, max-age=600"
        assert headers["Vary"] == "Accept-Encoding" and headers["X-Content-Type-Options"] == "nosniff"
        assert "Content-Length" not in headers or headers["Content-Length"] == "0"
    status, body, _ = ask(port, "GET", path, headers={"If-None-Match": '"0000"'})
    assert status == 200 and body == data
    status, body, _ = ask(port, "GET", "/api/status", headers={"If-None-Match": "*"})
    assert status == 200 and body                           # API không có ETag/304


def test_gzip_inflates_to_the_file_and_has_its_own_etag(port):
    path = _web_path("js", ".js", 2000)
    with open(os.path.join(server.STATIC, path[len("/static/"):]), "rb") as fh:
        raw = fh.read()
    _, plain, ph = ask(port, "GET", path)
    status, packed, gh = ask(port, "GET", path, headers={"Accept-Encoding": "gzip, deflate"})
    assert plain == raw and status == 200 and gh["Content-Encoding"] == "gzip" and gh["Vary"] == "Accept-Encoding"
    assert gzip.decompress(packed) == raw and len(packed) < len(raw)
    assert gh["ETag"] == ph["ETag"][:-1] + '-gz"' and "Content-Encoding" not in ph
    status, body, headers = ask(port, "GET", path, headers={"Accept-Encoding": "gzip", "If-None-Match": gh["ETag"]})
    assert status == 304 and body == b"" and headers["ETag"] == gh["ETag"]
    status, body, _ = ask(port, "GET", path, headers={"Accept-Encoding": "gzip", "If-None-Match": ph["ETag"]})
    assert status == 200 and gzip.decompress(body) == raw   # etag của bản không nén không khớp bản nén
    status, body, h = ask(port, "GET", path, headers={"Accept-Encoding": "gzip;q=0"})
    assert body == raw and "Content-Encoding" not in h


def test_gzip_skips_small_files_and_binary_types(port):
    tiny = os.path.join(server.STATIC, "vendor", "tiny_test.js")
    with open(tiny, "wb") as fh:
        fh.write(b"var a=1;")
    try:
        status, body, headers = ask(port, "GET", "/static/vendor/tiny_test.js", headers={"Accept-Encoding": "gzip"})
        assert status == 200 and body == b"var a=1;" and "Content-Encoding" not in headers
    finally:
        os.remove(tiny)
    for root, _, files in os.walk(os.path.join(server.CONTENT, "img")):
        for name in files:
            if name.endswith(".webp"):
                rel = os.path.relpath(os.path.join(root, name), server.CONTENT).replace(os.sep, "/")
                _, _, headers = ask(port, "GET", "/content/" + rel, headers={"Accept-Encoding": "gzip"})
                assert "Content-Encoding" not in headers and "Vary" not in headers
                return


def test_query_is_ignored_and_changed_file_gets_new_etag(port, tmp_path, monkeypatch):
    (tmp_path / "js").mkdir()
    target = tmp_path / "js" / "x.js"
    target.write_bytes(b"a" * 3000)
    monkeypatch.setattr(server, "STATIC", str(tmp_path))
    _, one, h1 = ask(port, "GET", "/static/js/x.js")
    _, two, h2 = ask(port, "GET", "/static/js/x.js?r=1")
    assert one == two and h1["ETag"] == h2["ETag"]
    target.write_bytes(b"b" * 3001)
    _, three, h3 = ask(port, "GET", "/static/js/x.js?r=2")
    assert three == b"b" * 3001 and h3["ETag"] != h1["ETag"]
    status, body, _ = ask(port, "GET", "/static/js/x.js", headers={"If-None-Match": h1["ETag"]})
    assert status == 200 and body == three


def test_helpers():
    assert server.accepts_gzip("gzip") and server.accepts_gzip("br, GZIP;q=0.5") and not server.accepts_gzip("gzip;q=0")
    assert not server.accepts_gzip("") and not server.accepts_gzip(None) and not server.accepts_gzip("br")
    assert server.etag_matches('"a"', '"a"') and server.etag_matches('W/"a"', '"a"') and not server.etag_matches('"b"', '"a"')
    assert not server.etag_matches(None, '"a"') and server.etag_matches("*", '"a"')


@pytest.mark.parametrize("path", [
    "/content/img/../nav.json", "/content/img/%2e%2e/nav.json", "/static/js/../index.html", "/static/js/%2e%2e/index.html",
    "/static/vendor/../login.html", "/static/css/../../server.py", "/static/js/nope.js", "/content/img/nope.webp",
    "/api/baseline/sample", "/api/noise-sweep", "/api/fault-study", "/api/real-study", "/api/sim3d/samples/S1",
    "/api/status", "/api/baseline/files/abc123/run.json", "/static/index.html", "/content/gioi-thieu.md"])
def test_alias_error_and_api_answers_never_get_etag_or_304(port, path):
    for extra in ({}, {"If-None-Match": "*"}, {"If-None-Match": '"0123456789abcdef0123"', "Accept-Encoding": "gzip"}):
        status, _, headers = ask(port, "GET", path, headers=extra)
        assert status != 304 and "ETag" not in headers and "Vary" not in headers, (path, status)
        assert headers["Cache-Control"] == "no-store", (path, status)


def test_non_asset_files_in_asset_folders_are_not_cached(port, tmp_path, monkeypatch):
    (tmp_path / "js").mkdir()
    (tmp_path / "js" / "a.json").write_bytes(b"{}" * 2000)
    (tmp_path / "js" / "a.md").write_bytes(b"x" * 3000)
    monkeypatch.setattr(server, "STATIC", str(tmp_path))
    for path in ("/static/js/a.json", "/static/js/a.md"):
        status, _, headers = ask(port, "GET", path, headers={"Accept-Encoding": "gzip"})
        assert status == 200 and headers["Cache-Control"] == "no-store" and "ETag" not in headers
    assert server.static_policy("js/../nav.json", "static") is None and server.static_policy("img/a.json", "content") is None


def test_gzip_is_deterministic_and_lengths_match(port):
    path = _web_path("js", ".js", 2000)
    _, a, ha = ask(port, "GET", path, headers={"Accept-Encoding": "gzip"})
    server.STATIC_CACHE.items.clear()
    _, b, hb = ask(port, "GET", path, headers={"Accept-Encoding": "gzip"})
    assert a == b and ha["ETag"] == hb["ETag"] and a[4:8] == b"\0\0\0\0"        # mtime 0 trong tiêu đề gzip
    assert int(ha["Content-Length"]) == len(a) and ha["Vary"] == "Accept-Encoding"
    _, raw, hr = ask(port, "GET", path)
    assert int(hr["Content-Length"]) == len(raw) and hr["Vary"] == "Accept-Encoding"
    status, body, h304 = ask(port, "GET", path, headers={"If-None-Match": hr["ETag"]})
    assert status == 304 and body == b"" and h304["Vary"] == "Accept-Encoding"


def test_exactly_one_cache_control_on_200_and_304(port):
    import http.client as hc
    for path, want in ((_web_path("js", ".js", 2000), "private, max-age=600"), ("/static/login.css", "private, max-age=600"),
                       (_web_path("vendor", ".js", 2000), "private, max-age=86400")):
        for extra in ({}, {"Accept-Encoding": "gzip"}):
            conn = hc.HTTPConnection("127.0.0.1", port, timeout=30)
            conn.request("GET", path, headers=extra)
            first = conn.getresponse()
            first.read()
            conn.close()
            tag = first.getheader("ETag")
            for headers, status in ((extra, 200), (dict(extra, **{"If-None-Match": tag}), 304)):
                conn = hc.HTTPConnection("127.0.0.1", port, timeout=30)
                conn.request("GET", path, headers=headers)
                answer = conn.getresponse()
                answer.read()
                conn.close()
                assert answer.status == status
                assert answer.msg.get_all("Cache-Control") == [want], (path, status)
                assert len(answer.msg.get_all("ETag")) == 1 and len(answer.msg.get_all("X-Content-Type-Options")) == 1
