"""Tiến trình riêng chạy bộ giải GTSAM, để máy chủ vẫn trả lời các yêu cầu khác.

Giao thức qua một multiprocessing.Pipe:
  cha -> con: job (dict) hoặc None để dừng
  con -> cha: ("ok", kết quả), ("error", câu báo lỗi) hoặc ("missing", câu báo lỗi: chưa cài GTSAM)
Một việc đang chạy. Mỗi client (một lượt mở tab 3D) có nhiều nhất một việc chờ: việc mới của chính nó
thay việc cũ (việc bị thay nhận Replaced), các client không thay việc của nhau, ai tới trước giải trước,
nhiều nhất 4 client chờ. leave(client) bỏ việc đang chờ của client đó; việc đang giải thì chạy xong.
Tiến trình con chết thì việc đó nhận WorkerError, việc sau dùng tiến trình mới.
"""
import collections
import multiprocessing
import os
import sys
import threading
import traceback

import sim3d  # noqa: F401  thêm thư mục DLL vào PATH trước khi tiến trình con đọc mảng numpy


class WorkerError(Exception):
    status = 500


class SolverMissing(WorkerError):
    status = 503


class Replaced(Exception):
    """Việc đang chờ bị việc mới hơn thay: trả 409 {"error", "key": null, "replaced": true}."""
    status = 409

    def __init__(self):
        super().__init__("Đã có yêu cầu mới hơn thay thế yêu cầu này.")


def solve_week2(job):
    """job: {"ds": ..., "arguments": đối số của Options, "project": thư mục dự án},
    hoặc {"ping": True, "project": ...} để khởi động sẵn tiến trình và xem có GTSAM không."""
    folder = os.path.join(job["project"], "legacy", "w2_phong")
    if folder not in sys.path:
        sys.path.append(folder)
    from estimator import FactorGraphINS, Options      # nhập ở tiến trình con: cha không cần GTSAM
    if job.get("ping"):
        return True
    return FactorGraphINS(job["ds"], Options(**job["arguments"])).run()


def child(pipe, solve):
    while True:
        try:
            job = pipe.recv()
        except (EOFError, OSError):        # tiến trình cha đã tắt
            return
        if job is None:
            return
        try:
            pipe.send(("ok", solve(job)))
        except ImportError as exc:
            pipe.send(("missing", str(exc)))
        except Exception as exc:
            traceback.print_exc()
            pipe.send(("error", str(exc) or type(exc).__name__))


class Busy(Exception):
    status = 503

    def __init__(self):
        super().__init__("Máy đang có quá nhiều trang chờ tính, hãy thử lại sau ít giây.")


MAX_WAITING = 4


class Left:
    """Nhớ 100 client đã rời tab 3D: yêu cầu của chúng tới muộn thì không được chạy."""

    def __init__(self, keep=100):
        self.names = collections.deque(maxlen=keep)

    def add(self, client):
        if client not in self.names:
            self.names.append(client)

    def __contains__(self, client):
        return client in self.names


class _Ticket:
    def __init__(self, job, owner=None, number=0):
        self.job, self.result, self.error = job, None, None
        self.owner, self.number = owner, number
        self.done = threading.Event()

    def finish(self, result=None, error=None):
        self.result, self.error = result, error
        self.done.set()


class Solver:
    def __init__(self, solve=solve_week2):
        self.solve_function = solve
        self.cond = threading.Condition()
        self.waiting = {}             # client -> ticket, theo thứ tự tới trước (dict giữ thứ tự)
        self.left = Left()
        self.closed = False
        self.process = self.pipe = None
        threading.Thread(target=self._serve, daemon=True).start()

    def solve(self, job, timeout=180, client=None):
        """Gọi từ luồng của một yêu cầu HTTP; chờ tới khi có kết quả."""
        ticket = _Ticket(job)
        with self.cond:
            if client is not None and client in self.left:
                raise Replaced()      # yêu cầu tới muộn của trang đã rời
            old = self.waiting.get(client)
            if old is not None:
                old.finish(error=Replaced())
            elif len(self.waiting) >= MAX_WAITING:
                raise Busy()
            self.waiting[client] = ticket
            self.cond.notify()
        if not ticket.done.wait(timeout):
            raise WorkerError("Bộ giải chạy quá lâu.")
        if ticket.error is not None:
            raise ticket.error
        return ticket.result

    def leave(self, client):
        """Trang client rời tab 3D. True nếu có việc đang chờ bị bỏ."""
        with self.cond:
            self.left.add(client)
            ticket = self.waiting.pop(client, None)
            if ticket is not None:
                ticket.finish(error=Replaced())
            return ticket is not None

    def close(self):
        with self.cond:
            self.closed = True
            self.cond.notify()

    def _start(self):
        self.pipe, other = multiprocessing.Pipe()
        self.process = multiprocessing.Process(target=child, args=(other, self.solve_function), daemon=True)
        self.process.start()
        other.close()                 # để recv báo EOFError khi tiến trình con chết

    def _serve(self):
        while True:
            with self.cond:
                self.cond.wait_for(lambda: self.waiting or self.closed)
                if self.closed:
                    break
                ticket = self.waiting.pop(next(iter(self.waiting)))
            try:
                if self.process is None or not self.process.is_alive():
                    self._start()
                self.pipe.send(ticket.job)
                status, value = self.pipe.recv()
            except (EOFError, OSError):
                self.process = None
                ticket.finish(error=WorkerError("Bộ giải bị dừng đột ngột, hãy thử lại."))
                continue
            if status == "ok":
                ticket.finish(result=value)
            elif status == "missing":
                ticket.finish(error=SolverMissing("Máy này chưa cài GTSAM nên không kết hợp được: " + value))
            else:
                ticket.finish(error=WorkerError("Bộ giải báo lỗi: " + value))
        if self.process is not None and self.process.is_alive():
            self.pipe.send(None)
            self.process.join(5)
