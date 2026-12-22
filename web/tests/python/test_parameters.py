"""Kiểm thử bảng tham số của trang Documentation."""
import json
import os

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
TABLE = os.path.join(ROOT, "web", "content", "documentation", "parameters.json")
SRC = os.path.join(ROOT, "src")
CORE_DIRS = [os.path.join(SRC, "data_generator", "baseline"), os.path.join(SRC, "algorithm", "baseline"),
             os.path.join(SRC, "evaluator"), os.path.join(ROOT, "tests", "matlab")]


def source_path(name):
    """File MATLAB của một dòng bảng: tên trần (fuse_2d.m) tìm trong các thư mục mã; tests/x.m nằm ở tests/matlab/."""
    if name.startswith("tests/"):
        return os.path.join(ROOT, "tests", "matlab", name[len("tests/"):])
    for folder in CORE_DIRS[:3]:
        if os.path.isfile(os.path.join(folder, name)):
            return os.path.join(folder, name)
    return os.path.join(CORE_DIRS[1], name)
with open(TABLE, encoding="utf-8") as fh:
    ROWS = json.load(fh)


@pytest.mark.parametrize("row", ROWS, ids=[r["key"] for r in ROWS])
def test_find_occurs_once_and_source_is_complete(row):
    with open(source_path(row["file"]), encoding="utf-8") as fh:
        assert fh.read().count(row["find"]) == 1
    source = row["source"]
    if source is not None:
        assert source.get("label")
        if source.get("url") is not None:   # nguồn không có link: đề bài
            assert source["url"] and source.get("page")


@pytest.mark.matlab
def test_values_equal_the_matlab_config():
    engine = pytest.importorskip("matlab.engine")
    eng = engine.start_matlab("-nodesktop -nosplash")
    try:
        for folder in CORE_DIRS:
            eng.addpath(folder, nargout=0)
        cfg = json.loads(eng.eval("jsonencode(default_config_2d())", nargout=1))
    finally:
        eng.quit()
    for row in ROWS:
        if row["config"]:
            value = cfg
            for part in row["config"].split("."):
                value = value[part]
            expected = row["value"]
            if not isinstance(expected, str):
                expected = pytest.approx(expected, rel=1e-12)
            assert value == expected, row["key"]
