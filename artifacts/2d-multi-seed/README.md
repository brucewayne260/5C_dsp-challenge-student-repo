# Nghiên cứu nhiều hạt giống của bản 2D

Hai bảng CSV dưới đây là kết quả **đã lưu** của hai nghiên cứu chạy nhiều hạt giống trên dữ liệu baseline 2D (60 s, IMU 50 Hz, GPS 2 Hz, nhiễu mặc định). Chúng được đổi từ hai file JSON của trang web, không phải lần chạy mới.

| File | Nguồn | Số dòng |
|---|---|---|
| `fault_study.csv` | `web/sample/fault_study.json` | 10: 5 trường hợp × 2 phần (`first`, `held_out`) |
| `noise_sweep.csv` | `web/sample/noise_sweep.json` | 11: 6 mức nhiễu GPS và 5 mức nhiễu IMU |

## Nghiên cứu lỗi (`fault_study.csv`)

Tạo bằng `web/matlab/make_fault_study.m` (đo ở `tests/matlab/measure_limits.m`). Mỗi trường hợp chạy trên 20 hạt giống 1 đến 20 (`first`) và 20 hạt giống 101 đến 120 (`held_out`). Lỗi được thêm vào dữ liệu: độ lệch IMU (+15 mg trên `ax`, -10 mg trên `ay`, +0.25 độ/s trên con quay), mất GPS từ giây 20 đến 35, 10 % số đọc GPS sai từ 15 đến 40 m. Ngưỡng Huber 2.5.

| Trường hợp (`case`) | Lỗi | Cách chữa (`remedy_kind`) | Đo trên (`measure`) |
|---|---|---|---|
| `offset` | độ lệch IMU | `offset` (ước lượng độ lệch) | cả lần chạy (`whole`) |
| `offset_gap` | độ lệch IMU và mất GPS | `offset` | đoạn mất GPS (`gap`) |
| `wrong` | số đọc GPS sai | `huber` | cả lần chạy |
| `all` | cả ba lỗi | `both` | cả lần chạy |
| `none` | không lỗi | `both` | cả lần chạy |

Cột của `fault_study.csv`:

| Cột | Ý nghĩa |
|---|---|
| `case`, `partition`, `remedy_kind`, `measure` | như trên; `partition` là `first` hoặc `held_out` |
| `seed_count` | số hạt giống của phần đó (đếm từ danh sách hạt giống trong JSON) |
| `plain_mean_rmse_m`, `remedy_mean_rmse_m` | trung bình của RMSE vị trí (m) trên các hạt giống, không chữa và có chữa |
| `ratio_remedy_over_plain` | `remedy_mean_rmse_m` chia `plain_mean_rmse_m` |
| `remedy_worst_m` | RMSE lớn nhất của một hạt giống khi có chữa (m) |
| `not_converged_runs_plain_and_remedy` | số lần chạy chưa hội tụ, đếm cả lần không chữa và lần có chữa |
| `restarted_runs_plain_and_remedy` | số lần phải thử hướng đầu khác, đếm cả hai loại lần chạy |

Hai cột đếm gộp cả hai loại lần chạy nên có thể tới gấp đôi `seed_count`. File JSON không lưu phân vị cho nghiên cứu này, nên bảng không có.

## Quét theo mức nhiễu (`noise_sweep.csv`)

Tạo bằng `web/matlab/make_noise_sweep.m`, gọi `src/evaluator/sweep_noise_2d.m`. Mỗi mức chạy 50 hạt giống 1 đến 50 và thuật toán được biết đúng mức nhiễu. Dòng `gps` nhân độ lệch chuẩn GPS với hệ số 0.25, 0.5, 1, 2, 4, 8 (giữ IMU). Dòng `imu` nhân mật độ nhiễu của gia tốc kế và con quay với hệ số 1, 3, 10, 30, 100 (giữ GPS).

| Cột | Ý nghĩa |
|---|---|
| `vary`, `factor` | đại lượng được nhân (`gps` hoặc `imu`) và hệ số |
| `gps_sigma_m`, `accel_sigma`, `gyro_sigma` | mức nhiễu thật sự dùng ở mức đó |
| `runs`, `not_converged`, `restarted` | số lần chạy, số lần chưa hội tụ, số lần thử hướng khác |
| `fused_*`, `gps_only_*` | `mean`, `p10`, `p90` của RMSE vị trí (m) trên các lần chạy: cách kết hợp IMU và GPS, và cách chỉ dùng GPS |

`p10` và `p90` là phân vị 10 % và 90 % của RMSE của từng lần chạy, cho biết độ rộng của kết quả giữa các hạt giống. Chúng không phải khoảng tin cậy. File JSON không lưu giá trị lớn nhất nên bảng không có cột đó.

## Tạo lại hai bảng

Ở thư mục gốc của kho (cần Python, không cần thư viện ngoài):

```text
python tools/export_multi_seed.py
```

Chạy lại cho ra đúng từng byte các file CSV. Muốn có JSON mới thì chạy `make_fault_study` và `make_noise_sweep` trong MATLAB (mỗi cái mất vài phút), rồi chạy lệnh trên.
