# Thuật toán 3D (advanced)

Factor graph cho chuyển động ba chiều: mỗi nút (mỗi giây) có tư thế, vận tốc và độ lệch IMU; có trọng lực, độ lệch chậm đổi, khoảng lệch ăng-ten GPS, hàm chống số đọc GPS sai (Huber, Cauchy) và hai cách giải (cả quãng đường, hoặc cửa sổ trượt). Mô tả và công thức: [../../../docs/algorithm.md](../../../docs/algorithm.md), mục 10.

| File | Việc làm |
|---|---|
| `estimator.py` | bộ ước lượng chính: lớp `Options` (các tùy chọn) và `FactorGraphINS` (dựng graph và giải bằng GTSAM 4.3) |
| `baseline_io.py` | đọc một kịch bản (`config.json`, `imu.csv`, `gps.csv`, `ground_truth.csv`, `gps_truth.csv`); tách phần thuật toán được dùng khỏi phần chỉ để chấm điểm |
| `fg_simple.m` | thuật toán mốc bằng MATLAB: factor graph đơn giản, không có độ lệch IMU |
| `run_fg_simple_all.m` | chạy `fg_simple` trên bốn kịch bản S1 đến S4 và in bảng so sánh |
| `ui/matlab/ui_build.m`, `ui_generate.m` | sinh dữ liệu 3D theo thông số từ trang web, dùng đúng các hàm của bộ sinh dữ liệu 3D |

Chấm điểm 3D nằm ở `src/evaluator/metrics.py` (`estimator.py` nhập nó). Cần môi trường `ins_gps` (có GTSAM).

Chạy từ Python, ví dụ (thư mục chứa `estimator.py`, `baseline_io.py` và `metrics.py` phải nằm trong `sys.path`):

```python
import baseline_io, estimator
ds = baseline_io.load("data/advanced/S2_figure8_consumer")   # cần đủ các file CSV của kịch bản
out = estimator.FactorGraphINS(ds, estimator.Options(bias="rw", lever=True, robust="huber", init="self")).run()
```

Kho chỉ lưu `dataset.mat` và `config.json` của bốn kịch bản, không lưu các file CSV; sinh lại bằng `src/data_generator/advanced/generate_scenario_suite.m`. Trang web gọi bộ giải này trong một tiến trình riêng (`web/sim3d_worker.py`).
