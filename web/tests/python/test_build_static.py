"""Bản web tĩnh: đủ file, đúng gốc, không lẫn thứ chỉ dùng trên máy, và không xoá thư mục của người khác."""
import json
import os
import re
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "tools"))
import build_static  # noqa: E402
import server  # noqa: E402

REPO = "https://example.org/kho"


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    return build_static.build(str(tmp_path_factory.mktemp("site")), "ins-gps-5c", REPO)


def load(site, *path):
    with open(os.path.join(site, *path), encoding="utf-8") as fh:
        return json.load(fh)


def test_every_page_has_its_own_file(site):
    nav = load(site, "content", "nav.json")
    for path, title in build_static.pages(nav):
        with open(os.path.join(site, *path.strip("/").split("/"), "index.html"), encoding="utf-8") as fh:
            text = fh.read()
        assert "<title>%s · " % title in text
    for name in ("index.html", "404.html", ".nojekyll", "licenses.txt"):
        assert os.path.isfile(os.path.join(site, name))


def test_shell_points_inside_the_base(site):
    with open(os.path.join(site, "index.html"), encoding="utf-8") as fh:
        text = fh.read()
    assert 'window.__site = {"static": true, "base": "/ins-gps-5c/", "repo": "%s"}' % REPO in text
    assert not re.search(r"""["']/(static|content|api)/""", text)
    assert "{TITLE}" not in text


def test_root_base_keeps_addresses():
    text = build_static.shell("/", REPO)
    assert '"/static/css/site.css"' in text and '"base": "/"' in text


def test_saved_answers_match_the_server(site):
    assert load(site, "api", "sim", "samples.json") == server.api_samples()
    for item in server.api_samples()["samples"]:
        assert load(site, "api", "sim", "samples", item["name"] + ".json")["metrics"]["fused"]["rmse"] > 0
    for item in server.api_sim3d_samples()["samples"]:
        assert load(site, "api", "sim3d", "samples", item["name"] + ".json")["fusion"]["metrics"]["rmse_h"] > 0
    assert load(site, "api", "status.json")["matlab"] == "off"
    for name in server.FILE_NAMES:
        with open(os.path.join(server.SAMPLE, name), "rb") as a, open(os.path.join(site, "api", "baseline", "files", "sample", name), "rb") as b:
            assert a.read() == b.read()


def test_stills_exist_and_cover_every_saved_scenario(site):
    still = load(site, "content", "still.json")
    assert list(still["2d"]) == [s["name"] for s in server.api_samples()["samples"]]
    assert list(still["3d"]) == [s["name"] for s in server.api_sim3d_samples()["samples"]]
    images = [i for group in (still["2d"], still["3d"]) for items in group.values() for i in items]
    images += [i for run in still["real"]["runs"] for i in run["images"]]
    images += [size for figure in still["figures"].values() for size in figure.values()]
    folder = os.path.join(site, "content", "img", "still")
    assert sorted(i["file"] for i in images) == sorted(os.listdir(folder))


def repeats(pixels):
    """Ảnh có phải là một mảnh lặp lại không (trình duyệt chụp đúng lúc khung hình đang đổi cỡ thì ra như vậy)."""
    ink = 255 - pixels.astype("int16")
    for part in (ink[:, ::16], ink.T[:, ::16]):
        size = len(part)
        for shift in range(size // 4, size - size // 8):
            top, below = part[:size - shift], part[shift:]
            if abs(top - below).sum() < 0.1 * max(top.sum(), 1):
                return True
    return False


def test_stills_are_whole_pictures():
    np, image = pytest.importorskip("numpy"), pytest.importorskip("PIL.Image")
    folder = os.path.join(server.CONTENT, "img", "still")
    good = np.full((400, 400), 255, "uint8")
    good[20:30, 20:200] = good[100:300, 50:55] = good[295:300, 50:350] = 0
    assert not repeats(good) and repeats(np.tile(good[:250, :300], (2, 2))[:400, :400])
    assert [n for n in sorted(os.listdir(folder)) if repeats(np.asarray(image.open(os.path.join(folder, n)).convert("L")))] == []


def test_no_recording_data_and_nothing_local(site):
    """Với KITTI chỉ có ảnh và sai số; không đường dẫn máy, không trang đăng nhập, không Plotly."""
    for run in load(site, "content", "still.json")["real"]["runs"]:
        assert set(run) == {"name", "title", "params", "metrics", "offset", "block", "warnings", "converged", "images"}
        assert set(run["block"]) == {"start_s", "end_s"}
    names = [f for _, _, files in os.walk(site) for f in files]
    assert not {"login.html", "login.css", "plotly.min.js"} & set(names)
    local = re.compile(rb"[A-Za-z]:[\\/]+Users|\.ts\.net|mat_khau")
    for folder, _, files in os.walk(site):
        for name in files:
            if name.endswith((".html", ".js", ".json", ".md", ".txt", ".csv", ".css")):
                with open(os.path.join(folder, name), "rb") as fh:
                    assert not local.search(fh.read()), name


def test_refuses_a_folder_it_did_not_make(tmp_path):
    (tmp_path / "bai-tap.txt").write_text("x")
    with pytest.raises(SystemExit):
        build_static.build(str(tmp_path))
    assert (tmp_path / "bai-tap.txt").read_text() == "x"


def test_rebuild_keeps_git(tmp_path):
    out = tmp_path / "site"
    build_static.build(str(out))
    (out / ".git").mkdir()
    (out / "cu.txt").write_text("x")
    build_static.build(str(out))
    assert (out / ".git").is_dir() and not (out / "cu.txt").exists()
