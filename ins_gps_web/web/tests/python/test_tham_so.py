"""Kiểm thử bảng tham số của trang Documentation."""
import json
import os

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
TABLE = os.path.join(ROOT, "web", "content", "documentation", "tham-so.json")
CORE = os.path.join(ROOT, "ins_gps_2d")
with open(TABLE, encoding="utf-8") as fh:
    ROWS = json.load(fh)


@pytest.mark.parametrize("row", ROWS, ids=[r["key"] for r in ROWS])
def test_find_occurs_once_and_source_is_complete(row):
    with open(os.path.join(CORE, row["file"]), encoding="utf-8") as fh:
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
        eng.addpath(CORE, nargout=0)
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
