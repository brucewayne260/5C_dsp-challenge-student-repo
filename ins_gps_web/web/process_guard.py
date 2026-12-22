"""Không để MATLAB của máy chủ để lại tiến trình nào trên máy (chỉ Windows).

MATLAB R2025a vẽ mọi hình bằng các tiến trình MATLABWindow.exe, kể cả hình ẩn. Khi MATLAB tự
thoát, thỉnh thoảng một vài tiến trình này sống sót và ngốn CPU. Cách chữa: đưa MATLAB của
chính máy chủ này vào một "job" của Windows. Mọi tiến trình nó sinh ra sau đó cũng ở trong job,
và khi python kết thúc (Ctrl+C, đóng cửa sổ, bị tắt) thì Windows tắt cả job.
Không đụng tới tiến trình nào khác, kể cả MATLAB do người dùng tự mở.
"""
import ctypes
import os

KILL_ON_JOB_CLOSE = 0x2000
EXTENDED_LIMIT_INFORMATION = 9
# cấp vào job (SET_QUOTA, TERMINATE), hỏi còn chạy không (QUERY_LIMITED_INFORMATION, SYNCHRONIZE)
ACCESS = 0x0100 | 0x0001 | 0x1000 | 0x00100000
STILL_RUNNING = 258                      # WAIT_TIMEOUT


def guard(eng):
    """Đưa MATLAB của Engine eng vào job mới. Trả về (pid, job); job giữ tới khi python kết thúc.

    Gọi ngay sau khi khởi động MATLAB, trước khi vẽ hình nào. Không bao giờ ném lỗi: không chắc
    được thì job là None, chỉ in cảnh báo, MATLAB vẫn dùng bình thường."""
    pid = None
    try:
        pid = int(eng.feature("getpid"))
        if os.name != "nt":
            return pid, None
        return pid, _new_job(eng, pid)
    except Exception as exc:
        print("Canh bao: khong gom duoc tien trinh MATLAB (%s)." % exc)
        return pid, None


def _new_job(eng, pid):
    """Windows dùng lại số tiến trình, nên phải chắc handle mở theo số pid đúng là MATLAB của eng:
    mở handle trước, hỏi lại chính eng, rồi xem tiến trình của handle còn chạy. eng trả lời được
    nghĩa là MATLAB của nó đang sống với số pid, mà hai tiến trình đang sống không trùng số.
    Cấp vào job bằng chính handle đó, không mở lại theo số."""
    from ctypes import wintypes

    class Basic(ctypes.Structure):
        _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                    ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                    ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                    ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD),
                    ("SchedulingClass", wintypes.DWORD)]

    class Extended(ctypes.Structure):
        _fields_ = [("Basic", Basic), ("IoInfo", ctypes.c_uint64 * 6), ("ProcessMemoryLimit", ctypes.c_size_t),
                    ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t),
                    ("PeakJobMemoryUsed", ctypes.c_size_t)]

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateJobObjectW.restype = k32.OpenProcess.restype = wintypes.HANDLE
    k32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    k32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    k32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    k32.CloseHandle.argtypes = [wintypes.HANDLE]
    job = process = None
    assigned = False
    try:
        job = k32.CreateJobObjectW(None, None)
        if not job:
            raise OSError("CreateJobObject, loi %d" % ctypes.get_last_error())
        info = Extended()
        info.Basic.LimitFlags = KILL_ON_JOB_CLOSE
        if not k32.SetInformationJobObject(job, EXTENDED_LIMIT_INFORMATION, ctypes.byref(info), ctypes.sizeof(info)):
            raise OSError("SetInformationJobObject, loi %d" % ctypes.get_last_error())
        process = k32.OpenProcess(ACCESS, False, pid)
        if not process:
            raise OSError("OpenProcess, loi %d" % ctypes.get_last_error())
        if int(eng.feature("getpid")) != pid or k32.WaitForSingleObject(process, 0) != STILL_RUNNING:
            raise OSError("khong xac nhan duoc tien trinh %d la MATLAB vua khoi dong" % pid)
        name, size = ctypes.create_unicode_buffer(1000), wintypes.DWORD(1000)
        if (pid == os.getpid() or not k32.QueryFullProcessImageNameW(process, 0, name, ctypes.byref(size))
                or os.path.basename(name.value).lower() != "matlab.exe"):
            raise OSError("tien trinh %d khong phai MATLAB.exe" % pid)
        if not k32.AssignProcessToJobObject(job, process):
            raise OSError("AssignProcessToJobObject, loi %d" % ctypes.get_last_error())
        assigned = True
        return job          # không đóng: Windows tự đóng khi python kết thúc, lúc đó job bị tắt
    finally:
        if process:
            k32.CloseHandle(process)
        if job and not assigned:
            k32.CloseHandle(job)          # job rỗng
