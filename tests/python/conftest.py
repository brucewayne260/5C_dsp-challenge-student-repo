"""Đặt đường dẫn cho các bài kiểm thử Python của bộ ước lượng 3D (nhập trực tiếp mã trong src/ và web/sim3d.py)."""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for folder in (os.path.join(ROOT, "src", "evaluator"), os.path.join(ROOT, "src", "algorithm", "advanced"),
               os.path.join(ROOT, "web")):
    if folder not in sys.path:
        sys.path.append(folder)
sys.dont_write_bytecode = True
