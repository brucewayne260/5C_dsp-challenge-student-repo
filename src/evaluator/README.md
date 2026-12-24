# Evaluator and validator

Bộ chấm điểm so đường đi ước lượng với đường đi thật của dữ liệu mô phỏng.

| File | Việc làm |
|---|---|
| `evaluate_2d.m` | chấm điểm bản 2D: sai số vị trí, RMSE, trung bình, lớn nhất |
| `validate_dataset_2d.m` | kiểm tra một thư mục dữ liệu 2D có hợp lý về vật lý không (không cần chạy thuật toán) |
| `run_challenge_2d.m` | kiểm tra, đọc, chạy hai cấu hình cố định, chấm điểm và ghi `result.json`, `estimate.csv`, `trajectory.png` |
| `sweep_noise_2d.m` | chạy nhiều lần theo mức nhiễu tăng dần, 50 hạt giống mỗi mức |
| `metrics.py` | chấm điểm bản 3D (`score`, `references`) và đọc, ghi file kết quả 3D |

## Metric formulas

Bản 2D (`evaluate_2d.m`). Với mỗi lần có GPS (nút) $k = 1,\dots,K$, đường thật được đọc ở mẫu IMU gần nhất về thời gian. Sai số vị trí là khoảng cách:

$$e_k = \sqrt{(x_k - x_k^{*})^2 + (y_k - y_k^{*})^2}$$

$$\mathrm{RMSE} = \sqrt{\frac{1}{K}\sum_{k=1}^{K} e_k^2}, \qquad \bar e = \frac{1}{K}\sum_{k=1}^{K} e_k, \qquad e_{\max} = \max_k e_k$$

Dấu $*$ chỉ vị trí thật. Tính cho ba cách: kết hợp IMU và GPS (`fused`), chỉ dùng GPS (`gps_only`: khoảng cách từ số đọc GPS tới đường thật), chỉ dùng IMU (`imu_only`: cộng dồn từ trạng thái đầu đoán được). RMSE là số chính; nó không bao giờ nhỏ hơn trung bình.

`sweep_noise_2d` nhân độ lệch chuẩn GPS (các hệ số 0.25, 0.5, 1, 2, 4, 8) rồi nhân mật độ nhiễu IMU (1, 3, 10, 30, 100). Mỗi mức chạy 50 hạt giống, ghi trung bình, phân vị 10 % và 90 % của RMSE, số lần chưa hội tụ và số lần phải thử hướng đầu khác.

Bản 3D (`metrics.py`, hàm `score`): tại các nút (lưới 1 giây hợp với mẫu IMU gần nhất của mỗi lần đo GPS sau khi trừ độ trễ đã khai báo; với các kết quả 1 Hz đã lưu thì là một nút mỗi giây), với $e = \hat p - p$ (vị trí ENU ước lượng trừ vị trí thật):

$$\mathrm{RMSE}_h = \sqrt{\frac{1}{n}\sum_k (e_{E,k}^2 + e_{N,k}^2)}, \qquad \mathrm{RMSE}_{3D} = \sqrt{\frac{1}{n}\sum_k \lVert e_k \rVert^2}$$

cùng sai số lớn nhất theo phương ngang (`max_h`), RMSE ngang trong các đoạn mất GPS (`rmse_h_outage`), RMSE vận tốc 3D (`rmse_vel`) và RMSE của roll, pitch, yaw (`rmse_roll_deg`, `rmse_pitch_deg`, `rmse_yaw_deg`, hiệu góc quy về nửa vòng).

## Validity conditions of a dataset (`validate_dataset_2d`)

`report = validate_dataset_2d(folder)` trả về `report.checks` (mỗi mục có `name`, `level` là `pass`, `warn` hoặc `fail`, `value`, `limit`, `note`), `report.ok` (đúng khi không có `fail`) và `report.summary`. Hàm chỉ báo lỗi khi thiếu hoặc không đọc được `imu.csv`, `gps.csv`. Nội dung hỏng (thiếu cột, NaN, thời gian đi lùi, file rỗng, số dòng khác nhau) cho ra một mục `fail` có tên. Hàm không xét tên bộ dữ liệu, chỉ xét sự nhất quán vật lý. Thời gian GPS được trừ độ trễ đã khai báo trước khi kiểm.

| Kiểm tra | Ngưỡng | Mức nếu vượt | Lý do |
|---|---|---|---|
| cột có đủ, số ô đúng, giá trị hữu hạn, thời gian tăng (IMU, GPS) | không có ngoại lệ | `fail` | bộ đọc không đọc được |
| chu kỳ IMU đều | lệch tối đa 1 % so với trung vị | `warn` | thuật toán dùng một chu kỳ chung |
| tần số | IMU 10 đến 1000 Hz, GPS 0.1 đến 20 Hz | `fail` | ngoài khoảng cảm biến thật |
| GPS nằm trong thời gian IMU | trong nửa chu kỳ IMU, sau khi trừ độ trễ | `fail` | bộ đọc báo lỗi |
| hai lần đo GPS cùng một mẫu IMU | không có | `fail` | bộ đọc báo lỗi |
| `ax`, `ay` | tới 2 g | `fail` | xe không vượt mức này |
| `gyro` | tới 3 rad/s | `fail` | xe không quay nhanh hơn |
| GPS nhảy | tốc độ bước trên 70 m/s | `warn` (kèm số lần) | số đọc sai là lỗi thực tế, không phải dữ liệu hỏng |
| mức nhiễu khai báo (khóa của nhóm hoặc của nhóm khác) | có đủ ba mức | `warn` nếu thiếu | thuật toán dùng giá trị mặc định |

Nếu có `ground_truth.csv`, kiểm tra thêm (chỉ sau khi cột, giá trị hữu hạn, số dòng và thứ tự thời gian đã đạt):

| Kiểm tra | Ngưỡng | Mức nếu vượt |
|---|---|---|
| đạo hàm hữu hạn của `x, y` so với `vx, vy` (RMS) | lớn hơn giữa 0.05 m/s và 2 % tốc độ RMS | `fail` |
| `theta` so với hướng của vận tốc, khi tốc độ trên 0.5 m/s (RMS) | 2 độ | `warn` |
| `omega` so với đạo hàm của `theta` (RMS) | 0.02 rad/s | `fail` |
| phần dư của IMU so với đường thật (gia tốc suy từ vận tốc, quay về trục xe; và `omega`): độ lệch chuẩn | tới 3 lần mức nhiễu khai báo là `pass`, tới 10 lần là `warn`, hơn nữa là `fail` | theo bậc. Trung bình phần dư chỉ báo cáo. Không khai báo nhiễu thì chỉ báo cáo |
| GPS so với đường thật tại thời gian GPS: độ rộng vững (1.4826 lần độ lệch tuyệt đối trung vị) theo từng trục | 0.5 đến 2 lần mức nhiễu GPS khai báo | `warn` |

Mọi ngưỡng là hằng số có tên ở đầu `validate_dataset_2d.m`, mỗi hằng một dòng lý do.

## Running the challenge runner (`run_challenge_2d`)

```matlab
addpath('src/data_generator/baseline', 'src/algorithm/baseline', 'src/evaluator');
result = run_challenge_2d('data/baseline/baseline_seed42', 'artifacts/tmp/seed42');
result.configs.plain.metrics.fused.rmse
```

Hàm chạy `validate_dataset_2d`, `read_dataset_2d`, rồi hai cấu hình đã khai báo từ trước và không đổi sau khi xem điểm: `plain` (mặc định) và `remedies` (`estimate_offset`, `huber`, `fill_gaps` đều bật). Dữ liệu không hợp lệ vẫn được chạy (nếu đọc được) nhưng `result.valid = false`. Kết quả kiểm tra không dùng để chọn tuỳ chọn.

Thư mục kết quả có `result.json` (tên thư mục, sha256 của từng file vào, báo cáo kiểm tra, cảnh báo, ghi chú, và mỗi cấu hình: tuỳ chọn, đã hội tụ chưa, số vòng lặp, thời gian, các điểm `fused`, `gps_only`, `imu_only`, phiên bản MATLAB), cùng `plain/` và `remedies/` mỗi thư mục có `estimate.csv` (`t,x,y,vx,vy,theta`) và `trajectory.png`. Số trong `result.json` không làm tròn. Thuật toán không đọc `ground_truth.csv`: bỏ file này đi thì ước lượng giống hệt, chỉ không có điểm.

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
