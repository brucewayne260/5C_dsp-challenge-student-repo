# Thuật toán 3D (advanced)

Factor graph cho chuyển động ba chiều: mỗi nút (lưới 1 giây, thêm nút ở mẫu IMU của mỗi lần đo GPS) có tư thế, vận tốc và độ lệch IMU; có trọng lực, độ lệch chậm đổi, khoảng lệch ăng-ten GPS, hàm chống số đọc GPS sai (Huber, Cauchy) và hai cách giải (cả quãng đường, hoặc cửa sổ trượt). Mô tả và công thức: [../../../docs/algorithm.md](../../../docs/algorithm.md), mục 10.

| File | Việc làm |
|---|---|
| `estimator.py` | bộ ước lượng chính: lớp `Options` (các tùy chọn) và `FactorGraphINS` (dựng graph và giải bằng GTSAM 4.3) |
| `baseline_io.py` | đọc một kịch bản (`config.json`, `imu.csv`, `gps.csv`, `ground_truth.csv`, `gps_truth.csv`); tách phần thuật toán được dùng khỏi phần chỉ để chấm điểm. `ground_truth.csv` và `gps_truth.csv` không bắt buộc (thiếu thì `truth = None`). Có hàm `associate_gps` ghép lần đo GPS vào mẫu IMU |
| `formats.py` | nhận dạng và đọc hai kiểu thư mục: `5a5c` (có `config.json`) và `5b` (có `metadata.json`, `imu.csv` tiêu đề `t,ax,ay,az,gx,gy,gz`, `gps.csv` là `t,x,y,z`): `detect`, `load_any`, `load_5b`. File hỏng báo bằng `DataFormatError` có tên lỗi |
| `fg_simple.m` | thuật toán mốc bằng MATLAB: factor graph đơn giản, không có độ lệch IMU |
| `run_fg_simple_all.m` | chạy `fg_simple` trên bốn kịch bản S1 đến S4 và in bảng so sánh |
| `ui/matlab/ui_build.m`, `ui_generate.m` | sinh dữ liệu 3D theo thông số từ trang web, dùng đúng các hàm của bộ sinh dữ liệu 3D |

Hành vi khi đọc dữ liệu của các định dạng khác nhau:

- **Giờ GPS**: lần đo GPS ghép vào mẫu IMU gần nhất sau khi trừ độ trễ giờ GPS mà dữ liệu khai báo (`gps.timeOffset` của 5A/5C, `gps_time_offset_s` của 5B; không khai báo là 0). Bỏ lần đo ngoài khoảng IMU hoặc cách mẫu gần nhất hơn nửa chu kỳ; hai lần đo cùng mẫu thì giữ lần đầu. `run()` trả thêm `gps_info` (`total`, `attached`, `dropped`, `offset_s`, `max_snap_s`). GPS 1 Hz đúng giây cho cùng tập nút và cùng kết quả như trước.
- **Tự khởi tạo khi xe đang chạy**: `init="self"` tự phân biệt đứng yên và đang chạy ở `static_s` giây đầu (`init_info["start"]` là `still` hoặc `moving`). Đang chạy thì vận tốc, hướng, roll, pitch, vị trí lấy từ GPS và IMU, không cần truth và không cần vận tốc GPS.
- **Gốc thời gian**: `static_s` tính từ mẫu IMU đầu tiên, nên dữ liệu không bắt đầu từ 0 vẫn khởi tạo đúng; kết quả của dữ liệu bắt đầu từ 0 không đổi.
- **Đọc nghiêm ngặt**: `formats.py` kiểm tên cột bắt buộc (đúng thứ tự, không trùng) của từng file; sai thì báo `DataFormatError` (`columns_names`, `columns_duplicate`...). Sigma GPS bằng 0 được nâng lên sàn 0.05 m trong bộ ước lượng.
- **Không cần truth**: bộ ước lượng chạy khi `ds.truth` là `None`, `gps_lla` hoặc `gps_vel` là `None`.

Chạy trên thư mục lạ, có kiểm tra dữ liệu và chấm điểm: `python src/evaluator/run_challenge_3d.py <thư mục> --out <thư mục kết quả>` (xem `src/evaluator/validate_dataset_3d.py`).

Chấm điểm 3D nằm ở `src/evaluator/metrics.py` (`estimator.py` nhập nó). Cần môi trường `ins_gps` (có GTSAM).

Chạy từ Python, ví dụ (thư mục chứa `estimator.py`, `baseline_io.py` và `metrics.py` phải nằm trong `sys.path`):

```python
import baseline_io, estimator
ds = baseline_io.load("data/advanced/S2_figure8_consumer")   # cần đủ các file CSV của kịch bản
out = estimator.FactorGraphINS(ds, estimator.Options(bias="rw", lever=True, robust="huber", init="self")).run()
```

Kho chỉ lưu `dataset.mat` và `config.json` của bốn kịch bản, không lưu các file CSV; sinh lại bằng `src/data_generator/advanced/generate_scenario_suite.m`. Trang web gọi bộ giải này trong một tiến trình riêng (`web/sim3d_worker.py`).
