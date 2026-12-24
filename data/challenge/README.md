# Bộ dữ liệu thử thách 2D — Nhóm 5C (`data/challenge/`)

Thư mục này chỉ lưu 5 bộ dữ liệu thử thách 2D do **Nhóm 5C** tự xây dựng (trong `data/challenge/team-5C/`), theo đúng định dạng chung 2D của [../baseline/baseline-spec.txt](../baseline/baseline-spec.txt).

> **Lưu ý về dữ liệu của các nhóm khác:** Bộ dữ liệu của Nhóm 5A và Nhóm 5B **không** được lưu trong kho này; chúng chỉ được nêu tên, nguồn và kết quả đối chiếu trong `reports/cross-team-testing.md`.

## 1. Tổng quan 5 bộ dữ liệu của Nhóm 5C

Mọi bộ đều dài `120 s` (~1 km chạy nội đô), IMU `50 Hz` (nhiễu trắng MPU-6050: `400 µg/√Hz`, `0.005 °/s/√Hz`), GPS danh định `2 Hz` (nhiễu trắng u-blox NEO-M8: CEP `2.5 m` → `σ = 2.1233 m` mỗi trục), hạt giống cố định `5001–5005`.

| # | Thư mục | Seed | Tuyến phố | Sai số IMU | Sai số GPS | Kiểm tra điều gì | Manifest |
|---|---|---|---|---|---|---|---|
| 1 | `urban_canyon` | `5001` | Tuyến A (4 cua 90°, đứng yên đầu) | Chỉ nhiễu trắng | Nhiễu trắng + sai số tương quan chậm (Gauss–Markov `σ = 3 m`, `τ = 60 s`) + 4 đợt sai liên tiếp (`4–10` mẫu, `10–40 m`) + mất sóng `20 s` | Giảm trọng số bền vững trước chuỗi số đọc sai liên tiếp và trôi quán tính trong đoạn mất sóng | [README.md](team-5C/urban_canyon/README.md) |
| 2 | `city_stop_and_turn` | `5002` | Tuyến B (4 cua 90° hai chiều, 1 quay đầu chữ U, 2 lần dừng `8 s`, đứng yên đầu) | Chỉ nhiễu trắng | Chỉ nhiễu trắng | Giữ góc hướng khi xe đứng yên (`v = 0`), tốc độ quay cao và thay đổi tốc độ liên tục | [README.md](team-5C/city_stop_and_turn/README.md) |
| 3 | `cheap_imu_moving_start` | `5003` | Tuyến A, đang chạy sẵn `11 m/s` tại `t = 0` | Nhiễu trắng + độ lệch cố định (`+30 mg`, `-20 mg`, `+0.5 °/s`) + trôi con quay Gauss–Markov (`σ = 0.002 °/s`, `τ = 100 s`) | Chỉ nhiễu trắng | Ước lượng độ lệch IMU và khởi tạo khi không có pha đứng yên | [README.md](team-5C/cheap_imu_moving_start/README.md) |
| 4 | `gps_timing` | `5004` | Tuyến B (đứng yên đầu) | Chỉ nhiễu trắng | Nhiễu trắng + dấu thời gian trễ `0.33 s` (khai báo ở `gps_time_offset_s`) + rớt ngẫu nhiên `10 %` mẫu | Đọc đúng độ trễ GPS đã khai báo và xử lý khoảng thời gian GPS không đều | [README.md](team-5C/gps_timing/README.md) |
| 5 | `combined` | `5005` | Tuyến B, đang chạy sẵn `11 m/s` tại `t = 0` | Như bộ #3 | Như bộ #1 + bộ #4 | Tất cả các hiệu ứng khó cùng lúc | [README.md](team-5C/combined/README.md) |

## 2. Định dạng chung và phân loại file

Mỗi thư mục `data/challenge/team-5C/<set>/` gồm 6 file:

| File | Vai trò | Mô tả |
|---|---|---|
| `imu.csv` | **Đầu vào thuật toán** | `t,ax,ay,gyro` (50 Hz, `t` bắt đầu từ 0; `ax` hướng tới, `ay` hướng trái, `gyro` ngược chiều kim đồng hồ) |
| `gps.csv` | **Đầu vào thuật toán** | `t,x,y` (danh định 2 Hz; nếu có trễ thì `t = t_vật_lý + gps_time_offset_s`) |
| `metadata.json` | **Đầu vào thuật toán** | Chỉ gồm thông số cảm biến và thiết lập biết trước (cả bộ khóa `noise.*` lẫn bộ khóa `*_noise_std`, `gps_time_offset_s` khi có trễ, `frame`, `units`, `sensor_spec`, `challenge`). Không chứa thời điểm hay độ lớn sự kiện |
| `ground_truth.csv` | **Chỉ dùng chấm điểm** | `t,x,y,vx,vy,theta,omega` tại mọi mốc IMU. Thuật toán không được đọc file này |
| `events.json` | **Chỉ dùng chấm điểm và giải thích** | Sự kiện thực tế đã sinh theo quy ước thời gian vật lý (`"time_convention": "physical"`) cùng bảng kết quả tự kiểm tra `self_checks`. Thuật toán không được đọc file này |
| `README.md` | **Manifest** | Bảng tham số, nguồn gốc, lý do thực tế, số liệu tự kiểm tra và cách tái tạo |

## 3. Cách chạy thuật toán của Nhóm 5C trên một bộ dữ liệu

Từ thư mục gốc của kho (`5C_repo`), dùng bộ chạy `run_challenge_2d`:

```matlab
addpath('src/data_generator/baseline','src/algorithm/baseline','src/evaluator');
run_challenge_2d('data/challenge/team-5C/<set>', '<thư mục xuất kết quả>');
```

Ví dụ chạy trên bộ `urban_canyon`:

```matlab
run_challenge_2d('data/challenge/team-5C/urban_canyon', 'artifacts/challenge/team-5C/urban_canyon');
```

Kết quả chạy chính thức của Nhóm 5C trên cả 5 bộ được lưu tại `artifacts/challenge/team-5C/`.

## 4. Tái tạo dữ liệu

Xem hướng dẫn bộ sinh tại [../../src/data_generator/challenge/README.md](../../src/data_generator/challenge/README.md).
