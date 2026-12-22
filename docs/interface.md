# Interface specification

Phiên bản giao diện: 0.1. Mô tả này áp dụng cho bản 2D (baseline). Phần bản 3D ở cuối mục 2 và 3.

## 1. Problem definition

Cho số đo IMU (gia tốc theo trục xe và tốc độ quay) và số đo vị trí GPS có nhiễu của một xe chạy trên mặt phẳng. Tìm đường đi của xe: góc hướng, vận tốc và vị trí ở mỗi lần có GPS. Bộ dữ liệu mô phỏng có đường đi thật nên chấm được sai số vị trí. Thuật toán không được đọc đường đi thật; nó chỉ nhận `imu.csv`, `gps.csv` và mức nhiễu trong `metadata.json`.

## 2. Input data

Một bộ dữ liệu là một thư mục (ví dụ `data/baseline/baseline_seed42/`) gồm bốn file. Mọi thời gian tính bằng giây từ 0, mọi file có dòng tiêu đề, dấu phẩy ngăn cột.

| Field | Type/shape | Unit | Required | Description |
|---|---|---|---|---|
| `measured` (`imu.csv`) | bảng 3001 dòng × 4 cột `t, ax, ay, gyro` (60 s, 50 Hz) | s, m/s², m/s², rad/s | Yes | số đo IMU: gia tốc theo trục xe (`x` về phía trước, `y` sang trái) và tốc độ quay |
| `measured` (`gps.csv`) | bảng 121 dòng × 3 cột `t, x, y` (60 s, 2 Hz) | s, m, m | Yes | số đo vị trí GPS trên bản đồ; nếu GPS mất một đoạn thì không có dòng ở đoạn đó |
| `true` (`ground_truth.csv`) | bảng × 7 cột `t, x, y, vx, vy, theta, omega`, cùng thời điểm với IMU | s, m, m, m/s, m/s, rad, rad/s | If available | đường đi thật; chỉ dùng để chấm điểm |
| `metadata` (`metadata.json`) | đối tượng JSON | xem dưới | Yes | tên, hạt giống, quỹ đạo, tần số, mức nhiễu, quy ước hệ trục, đơn vị |

Số dòng ở trên là của bộ mặc định (60 giây); bộ khác có số dòng khác. `theta` là góc hướng, ngược chiều kim đồng hồ tính từ trục `x` của bản đồ. Các khóa của `metadata.json`:

| Khóa | Nội dung |
|---|---|
| `name`, `seed` | tên và hạt giống của bộ dữ liệu |
| `trajectory` | `type` (`figure8`, `circle`, `line`), `half_width_m`, `lap_time_s`, `duration_s` |
| `sampling_rate` | `imu_hz`, `gps_hz` |
| `noise` | `type`, `accel_sigma`, `gyro_sigma` (độ lệch chuẩn mỗi mẫu IMU), `gps_sigma` (mỗi trục, m), `accel_noise_density`, `gyro_noise_density` |
| `frame` | quy ước trục: `accel` là `vehicle`, `x` là `forward`, `y` là `left`, `theta` ngược chiều kim đồng hồ từ trục `x` |
| `units` | `t` s, `position` m, `velocity` m/s, `accel` m/s², `gyro` rad/s, `theta` rad |
| `faults` | chỉ có khi bật lỗi: `offset`, `gap`, `wrong_t` |

Thuật toán đọc mức nhiễu từ `noise` nên phải biết đúng mức nhiễu của dữ liệu. Chi tiết từng cột: [data-generator.md](data-generator.md), mục 9.

**Bản 3D.** Mỗi kịch bản trong `data/advanced/<tên>/` có `dataset.mat` (cùng nội dung các file CSV, dùng trong MATLAB) và `config.json` (mọi thông số đã dùng). Các file CSV (`imu.csv`: `t`, ba gia tốc, ba tốc độ quay; `gps.csv`: `t`, vĩ độ, kinh độ, độ cao, `E`, `N`, `U`, ba vận tốc; `ground_truth.csv`) do `src/data_generator/advanced/save_dataset.m` ghi ra thư mục `datasets/<tên kịch bản>/` khi chạy bộ sinh; kho chỉ lưu `dataset.mat` và `config.json`. Chi tiết: [data-generator.md](data-generator.md), mục 10.

## 3. Algorithm output

Kết quả của `fuse_2d` (trường `est`) và file `estimate.csv` ghi từ nó:

| Field | Type/shape | Unit | Description |
|---|---|---|---|
| `t` | cột, một giá trị mỗi lần có GPS | s | thời điểm |
| `x`, `y` | cột | m | vị trí ước lượng |
| `vx`, `vy` | cột | m/s | vận tốc ước lượng trên bản đồ |
| `theta` | cột | rad | góc hướng ước lượng (không đưa về khoảng từ −π đến π) |
| `sigma_x`, `sigma_y` | cột (chỉ trong `est`, không có trong `estimate.csv`) | m | độ lệch chuẩn của vị trí ước lượng |
| `converged` | đúng/sai (chỉ trong `est`) | | bộ giải đã hội tụ hay chưa |

`estimate.csv` có sáu cột `t, x, y, vx, vy, theta`. Chấm điểm (`evaluate_2d`) trả `metrics` với ba mục `fused` (kết hợp), `gps_only` và `imu_only`; mỗi mục có `rmse`, `mean`, `max` (m). Công thức ở `src/evaluator/README.md`.

**Bản 3D.** File kết quả có mười cột `t,pE,pN,pU,vE,vN,vU,roll_deg,pitch_deg,yaw_deg` (m, m/s, độ), mỗi nút một dòng (1 nút mỗi giây). Ví dụ: `artifacts/3d-baseline/` và `artifacts/3d-results/estimates/`.

## 4. Program entry point

Bản 2D, trong MATLAB, ở thư mục `src/algorithm/baseline`:

```matlab
run_baseline_2d
```

Chương trình tạo dữ liệu mặc định vào `data/baseline/baseline_seed42/`, chạy thuật toán, in bảng sai số, lưu `estimate.csv` và `trajectory.png`.

Chạy thuật toán trên một thư mục dữ liệu có sẵn:

```matlab
data = read_dataset_2d('data/baseline/baseline_seed42');
out  = run_pipeline_2d(data);        % tùy chọn: run_pipeline_2d(data, opts)
out.metrics.fused.rmse               % sai số vị trí (m) của cách kết hợp
```

`opts` có các trường tùy chọn: `filter`, `max_iterations`, `estimate_offset`, `huber`, `huber_limit`, `fill_gaps`, `fast` (xem `fuse_2d.m`).

## 5. Versioning and compatibility

- Interface version: 0.1
- Latest change: chưa có thay đổi nào được ghi kể từ phiên bản đầu.
- Backward-compatibility policy: chưa có quy định riêng của nhóm.
