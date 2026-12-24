# Bộ sinh dữ liệu thử thách 2D (Nhóm 5C)

Mã MATLAB cơ bản (không cần toolbox) sinh 5 bộ dữ liệu thử thách 2D theo đúng định dạng chung trong [../../../data/baseline/baseline-spec.txt](../../../data/baseline/baseline-spec.txt), dùng lại các hàm ghi/đọc ở `src/data_generator/baseline/` (chỉ đọc, không chỉnh sửa).

## Các file trong thư mục

| File | Việc làm |
|---|---|
| `challenge_config_2d.m` | cấu hình cố định của 5 kịch bản (hạt giống 5001–5005), kèm ghi chú nguồn hoặc lựa chọn của nhóm cho từng tham số |
| `route_2d.m` | dựng đường đi thật tuyến phố 2D từ biên dạng tốc độ (chuyển tiếp cosin nâng) và tốc độ quay trơn (ramp ≥ 1 s), tích phân vị trí bước 1 ms bằng RK4 |
| `add_imu_errors_2d.m` | thêm nhiễu trắng IMU (luồng `seed`), độ lệch cố định và trôi chậm con quay Gauss–Markov bậc 1 (luồng `seed + 2`) |
| `add_gps_errors_2d.m` | lấy mẫu GPS theo thời gian vật lý và thêm nhiễu trắng (`seed + 1`), sai số tương quan chậm (`seed + 3`), cửa sổ mất sóng và 4 đợt số đọc sai (`seed + 4`), rớt mẫu ngẫu nhiên (`seed + 5`), cộng độ trễ khai báo vào dấu thời gian ghi ra |
| `make_challenge_2d.m` | ghép thành `data` (cùng cấu trúc với `make_dataset_2d`, `meta` sạch không lộ sự kiện) và `events` |
| `check_challenge_2d.m` | chạy toàn bộ tự kiểm tra cố định (vòng kín, nhất quán đường thật, mức nhiễu, động học, thời gian, báo cáo sai số hẻm đô thị) trên chính các file CSV/JSON đọc lại từ đĩa |
| `generate_challenge_2d.m` | hàm chạy mức cao: sinh, ghi (`write_dataset_2d`), tự kiểm tra, lưu `events.json` (kèm `self_checks`) và xuất manifest `README.md` cho cả 5 bộ |

## Luồng thực thi

1. `challenge_config_2d(name)` → đọc thông số kịch bản cố định.
2. `make_challenge_2d(cfg)` → gọi `route_2d`, `add_imu_errors_2d`, `add_gps_errors_2d` → tạo `data`, `events`, `realised`.
3. `write_dataset_2d(folder, data)` → ghi `imu.csv`, `gps.csv`, `ground_truth.csv`, `metadata.json`.
4. `check_challenge_2d(folder, cfg, realised)` → đọc lại các file đã ghi qua `read_dataset_2d` và `read_csv_2d`, kiểm tra mọi ngưỡng cố định (thất bại sẽ báo lỗi).
5. Ghi `events.json` (có `self_checks`) và `README.md` (manifest chép số liệu trực tiếp từ kết quả tự kiểm tra).

## Cách chạy

Từ thư mục gốc của kho (`5C_repo`):

```matlab
addpath('src/data_generator/baseline','src/algorithm/baseline','src/evaluator','src/data_generator/challenge');
generate_challenge_2d('data/challenge/team-5C');
```

Chạy kiểm thử bộ sinh:

```matlab
assertSuccess(runtests('tests/matlab/test_challenge_gen_2d.m'));
```

## Liên kết tới các manifest

- Tổng quan bộ dữ liệu thử thách: [../../../data/challenge/README.md](../../../data/challenge/README.md)
- Manifest từng bộ:
  - [`urban_canyon`](../../../data/challenge/team-5C/urban_canyon/README.md)
  - [`city_stop_and_turn`](../../../data/challenge/team-5C/city_stop_and_turn/README.md)
  - [`cheap_imu_moving_start`](../../../data/challenge/team-5C/cheap_imu_moving_start/README.md)
  - [`gps_timing`](../../../data/challenge/team-5C/gps_timing/README.md)
  - [`combined`](../../../data/challenge/team-5C/combined/README.md)
