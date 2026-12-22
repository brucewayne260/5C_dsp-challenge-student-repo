# Evaluator and validator

Bộ chấm điểm so đường đi ước lượng với đường đi thật của dữ liệu mô phỏng.

| File | Việc làm |
|---|---|
| `evaluate_2d.m` | chấm điểm bản 2D: sai số vị trí, RMSE, trung bình, lớn nhất |
| `sweep_noise_2d.m` | chạy nhiều lần theo mức nhiễu tăng dần, 50 hạt giống mỗi mức |
| `metrics.py` | chấm điểm bản 3D (`score`, `references`) và đọc, ghi file kết quả 3D |

## Metric formulas

Bản 2D (`evaluate_2d.m`). Với mỗi lần có GPS (nút) $k = 1,\dots,K$, đường thật được đọc ở mẫu IMU gần nhất về thời gian. Sai số vị trí là khoảng cách:

$$e_k = \sqrt{(x_k - x_k^{*})^2 + (y_k - y_k^{*})^2}$$

$$\mathrm{RMSE} = \sqrt{\frac{1}{K}\sum_{k=1}^{K} e_k^2}, \qquad \bar e = \frac{1}{K}\sum_{k=1}^{K} e_k, \qquad e_{\max} = \max_k e_k$$

Dấu $*$ chỉ vị trí thật. Tính cho ba cách: kết hợp IMU và GPS (`fused`), chỉ dùng GPS (`gps_only`: khoảng cách từ số đọc GPS tới đường thật), chỉ dùng IMU (`imu_only`: cộng dồn từ trạng thái đầu đoán được). RMSE là số chính; nó không bao giờ nhỏ hơn trung bình.

`sweep_noise_2d` nhân độ lệch chuẩn GPS (các hệ số 0.25, 0.5, 1, 2, 4, 8) rồi nhân mật độ nhiễu IMU (1, 3, 10, 30, 100). Mỗi mức chạy 50 hạt giống, ghi trung bình, phân vị 10 % và 90 % của RMSE, số lần chưa hội tụ và số lần phải thử hướng đầu khác.

Bản 3D (`metrics.py`, hàm `score`): tại các nút (1 Hz), với $e = \hat p - p$ (vị trí ENU ước lượng trừ vị trí thật):

$$\mathrm{RMSE}_h = \sqrt{\frac{1}{n}\sum_k (e_{E,k}^2 + e_{N,k}^2)}, \qquad \mathrm{RMSE}_{3D} = \sqrt{\frac{1}{n}\sum_k \lVert e_k \rVert^2}$$

cùng sai số lớn nhất theo phương ngang (`max_h`), RMSE ngang trong các đoạn mất GPS (`rmse_h_outage`), RMSE vận tốc 3D (`rmse_vel`) và RMSE của roll, pitch, yaw (`rmse_roll_deg`, `rmse_pitch_deg`, `rmse_yaw_deg`, hiệu góc quy về nửa vòng).

## Units

Vị trí và sai số vị trí: mét. Vận tốc: m/s. Góc: radian trong mã 2D, độ trong các cột `*_deg` của bản 3D. Thời gian: giây.

## Validity conditions and error handling

- `evaluate_2d` trả về rỗng (`errors = []`, `metrics = []`) nếu không có đường thật, hoặc đường thật không phủ đủ thời gian (cách thời điểm của nút quá một khoảng giữa hai mẫu IMU). Khi đó thuật toán vẫn chạy được, chỉ không có điểm.
- Ở đoạn mất GPS có nút mà không có số đọc, sai số `gps_only` là `NaN` tại đó và không tính vào số liệu của cách chỉ dùng GPS.
- `sweep_noise_2d`: lần chạy chưa hội tụ vẫn được tính, số lần ghi ở `not_converged`; lần chạy nào báo lỗi thì dừng luôn, không bỏ qua.
- Thuật toán không được đọc đường thật; chỉ bộ chấm điểm đọc nó.

## Running the evaluator

```matlab
addpath('src/data_generator/baseline', 'src/algorithm/baseline', 'src/evaluator');
data = read_dataset_2d('data/baseline/baseline_seed42');
out  = run_pipeline_2d(data);        % bên trong gọi evaluate_2d
out.metrics.fused                    % rmse, mean, max (m)
```

Bản 3D: nhập `metrics.py` (cùng thư mục với `baseline_io.py`), gọi `metrics.score(ds, t, p, v, eul)` với kết quả của bộ ước lượng.

## Example result

Lần chạy 2D đã lưu của trang web, hạt giống 42, cấu hình mặc định (đọc từ `web/sample/run.json`, trường `metrics`; đơn vị mét):

| Cách | RMSE | Trung bình | Lớn nhất |
|---|---|---|---|
| Kết hợp IMU và GPS | 0.308 | 0.264 | 0.610 |
| Chỉ dùng GPS | 3.096 | 2.777 | 6.959 |
| Chỉ dùng IMU | 99.648 | 85.226 | 173.476 |

Bản 3D: bảng `artifacts/3d-results/results.csv` có các chỉ số trên cho bốn kịch bản và từng cách cải tiến.
