"""MATLAB của máy chủ không để lại tiến trình nào (web/process_guard.py).

Danh sách tiến trình lấy từ chính job của Windows, không suy ra từ số của tiến trình cha (Windows
dùng lại số). Kiểm thử chỉ quan sát, không tắt tiến trình nào ngoài tiến trình python con của nó."""
import json
import os
import subprocess
import sys
import time

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

import process_guard  # noqa: E402
import server  # noqa: E402

pytestmark = pytest.mark.skipif(os.name != "nt", reason="chỉ Windows")

CASE = r'''
import ctypes, json, os, sys, time
from ctypes import wintypes
sys.path.insert(0, sys.argv[1])
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

import server  # noqa: E402
matlab = server.Matlab(enabled=True)
matlab.ready.wait(120)
if matlab.status != "ready":
    print("SKIP", matlab.error); sys.exit(0)
assert matlab.job, "khong co job"
matlab.eng.eval("f = figure('Visible','off'); plot(1:10); exportgraphics(f, '%s'); close(f)" % sys.argv[2], nargout=0)
time.sleep(3)

k32 = ctypes.WinDLL("kernel32")
k32.OpenProcess.restype = wintypes.HANDLE
k32.QueryInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p]

class Ids(ctypes.Structure):
    _fields_ = [("assigned", wintypes.DWORD), ("listed", wintypes.DWORD), ("pid", ctypes.c_size_t * 200)]

ids = Ids()
assert k32.QueryInformationJobObject(matlab.job, 3, ctypes.byref(ids), ctypes.sizeof(ids), None)
members = []
for pid in ids.pid[:ids.listed]:
    handle = wintypes.HANDLE(k32.OpenProcess(0x1000, False, pid))
    name = ctypes.create_unicode_buffer(500)
    size = wintypes.DWORD(500)
    times = [wintypes.FILETIME() for _ in range(4)]
    k32.QueryFullProcessImageNameW(handle, 0, name, ctypes.byref(size))
    k32.GetProcessTimes(handle, *[ctypes.byref(t) for t in times])
    k32.CloseHandle(handle)
    members.append([pid, os.path.basename(name.value), times[0].dwHighDateTime, times[0].dwLowDateTime])
print("MEMBERS", json.dumps(members), flush=True)
if sys.argv[3] == "quit":
    matlab.eng.quit()
'''


def alive(pid, high, low):
    """Còn đúng tiến trình đó (cùng số và cùng thời điểm tạo) đang chạy không."""
    import ctypes
    from ctypes import wintypes
    k32 = ctypes.WinDLL("kernel32")
    k32.OpenProcess.restype = wintypes.HANDLE
    handle = k32.OpenProcess(0x1000, False, pid)
    if not handle:
        return False
    handle = wintypes.HANDLE(handle)
    times = [wintypes.FILETIME() for _ in range(4)]
    code = wintypes.DWORD()
    k32.GetProcessTimes(handle, *[ctypes.byref(t) for t in times])
    k32.GetExitCodeProcess(handle, ctypes.byref(code))
    k32.CloseHandle(handle)
    return code.value == 259 and (times[0].dwHighDateTime, times[0].dwLowDateTime) == (high, low)


@pytest.mark.matlab
@pytest.mark.parametrize("mode", ["quit", "exit", "kill"])
def test_no_process_is_left(tmp_path, mode):
    script = tmp_path / "case.py"
    script.write_text(CASE, encoding="utf-8")
    png = str(tmp_path / "f.png").replace("\\", "/")
    code = CASE
    if mode == "kill":
        code = code.replace('if sys.argv[3] == "quit":', 'time.sleep(60)\nif False:')
        script.write_text(code, encoding="utf-8")
    run = subprocess.Popen([sys.executable, "-u", str(script), server.WEB, png, mode],
                           stdout=subprocess.PIPE, text=True, errors="replace")
    members = None
    for line in run.stdout:
        if line.startswith("SKIP"):
            pytest.skip(line)
        if line.startswith("MEMBERS "):
            members = json.loads(line[8:])
            break
    assert members is not None
    names = [m[1] for m in members]
    assert "MATLAB.exe" in names and "MATLABWindow.exe" in names, names
    if mode == "kill":
        run.kill()                      # như khi đóng cửa sổ hay tắt python
    run.wait(120)
    for _ in range(60):
        left = [m[1] for m in members if alive(m[0], m[2], m[3])]
        if not left:
            break
        time.sleep(0.5)
    assert left == []


# ---- giả lập Windows và Engine: không mở, cấp hay tắt tiến trình thật nào
class FakeKernel:
    def __init__(self, fail=None, error=None, wait=258, image="C:/Program Files/MATLAB/bin/win64/MATLAB.exe"):
        self.calls, self.fail, self.error, self.wait, self.image = [], fail, error, wait, image
        for name, value in (("CreateJobObjectW", 401), ("OpenProcess", 402), ("SetInformationJobObject", 1),
                            ("AssignProcessToJobObject", 1), ("WaitForSingleObject", wait), ("CloseHandle", 1),
                            ("QueryFullProcessImageNameW", 1)):
            setattr(self, name, self._function(name, value))

    def _function(self, name, value):
        def function(*args):
            self.calls.append((name,) + tuple(a for a in args if isinstance(a, int)))
            if name == self.error:
                raise OSError("loi gia lap")
            if name == "QueryFullProcessImageNameW":
                args[2].value = self.image
            return 0 if name == self.fail else value
        return lambda *args: function(*args)

    def names(self):
        return [c[0] for c in self.calls]


class FakeEngine:
    def __init__(self, kernel, pids=(101, 101)):
        self.kernel, self.pids = kernel, list(pids)

    def feature(self, name):
        self.kernel.calls.append(("feature",))
        value = self.pids.pop(0)
        if isinstance(value, Exception):
            raise value
        return value

    def addpath(self, *args, **kwargs):
        pass


class Functions(FakeKernel):
    """Đối tượng hàm cho phép gán restype, argtypes như ctypes."""

    def _function(self, name, value):
        inner = super()._function(name, value)

        class Function:
            def __call__(self, *args):
                return inner(*args)
        return Function()


def run_guard(monkeypatch, kernel, engine):
    monkeypatch.setattr(process_guard.ctypes, "WinDLL", lambda *a, **k: kernel)
    return process_guard.guard(engine)


def test_job_gets_the_confirmed_handle(monkeypatch):
    kernel = Functions()
    pid, job = run_guard(monkeypatch, kernel, FakeEngine(kernel))
    assert (pid, job) == (101, 401)
    names = kernel.names()
    assert names.count("OpenProcess") == 1
    assert names.index("OpenProcess") < len(names) - 1 - names[::-1].index("feature") < names.index("AssignProcessToJobObject")
    assert ("AssignProcessToJobObject", 401, 402) in kernel.calls
    assert ("CloseHandle", 402) in kernel.calls and ("CloseHandle", 401) not in kernel.calls


@pytest.mark.parametrize("pids, wait", [((101, 202), 258), ((101, RuntimeError("Engine da dong")), 258),
                                        ((101, 101), 0)])
def test_reused_number_is_never_assigned(monkeypatch, pids, wait):
    kernel = Functions(wait=wait)
    pid, job = run_guard(monkeypatch, kernel, FakeEngine(kernel, pids))
    assert job is None and "AssignProcessToJobObject" not in kernel.names()
    assert ("CloseHandle", 402) in kernel.calls and ("CloseHandle", 401) in kernel.calls


@pytest.mark.parametrize("image", ["C:/opt/envs/ins_gps/python.exe", "C:/Windows/explorer.exe", ""])
def test_only_matlab_exe_is_assigned(monkeypatch, image):
    kernel = Functions(image=image)
    pid, job = run_guard(monkeypatch, kernel, FakeEngine(kernel))
    assert job is None and "AssignProcessToJobObject" not in kernel.names()


def test_own_number_is_never_assigned(monkeypatch):
    kernel = Functions()
    pid, job = run_guard(monkeypatch, kernel, FakeEngine(kernel, (os.getpid(), os.getpid())))
    assert job is None and "AssignProcessToJobObject" not in kernel.names()


@pytest.mark.parametrize("how", ["fail", "error"])
@pytest.mark.parametrize("where", ["CreateJobObjectW", "OpenProcess", "SetInformationJobObject",
                                   "QueryFullProcessImageNameW", "AssignProcessToJobObject"])
def test_guard_failure_is_only_a_warning(monkeypatch, capsys, how, where):
    kernel = Functions(**{how: where})
    pid, job = run_guard(monkeypatch, kernel, FakeEngine(kernel))
    assert (pid, job) == (101, None) and "Canh bao" in capsys.readouterr().out
    closed = [c[1] for c in kernel.calls if c[0] == "CloseHandle"]
    assert sorted(closed) == sorted(c for c, used in ((401, where != "CreateJobObjectW"),
                                                     (402, where in ("QueryFullProcessImageNameW", "AssignProcessToJobObject"))) if used)


@pytest.mark.parametrize("broken", ["guard", "windll"])
def test_matlab_stays_ready_when_the_guard_breaks(monkeypatch, broken):
    import types
    engine = FakeEngine(Functions())
    module = types.ModuleType("matlab.engine")
    module.start_matlab = lambda *args: engine
    package = types.ModuleType("matlab")
    package.engine = module
    monkeypatch.setitem(sys.modules, "matlab", package)
    monkeypatch.setitem(sys.modules, "matlab.engine", module)

    def boom(*args, **kwargs):
        raise OSError("loi gia lap")

    monkeypatch.setattr(*((process_guard, "guard") if broken == "guard" else (process_guard.ctypes, "WinDLL")), boom)
    matlab = server.Matlab(False)
    matlab._start()
    assert matlab.status == "ready" and matlab.eng is engine and matlab.job is None
