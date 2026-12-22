# Advanced data

Bốn kịch bản 3D do nhóm sinh ra, đều là quỹ đạo hình số 8 trong 120 giây, IMU 100 Hz, GPS 1 Hz, hệ tọa độ ENU. Mỗi kịch bản có `config.json` (mọi thông số đã dùng để sinh) và `dataset.mat` (các cấu trúc `traj`, `imu`, `gps`, `cfg` cho MATLAB).

## Manifest

| Kịch bản | Loại IMU | Số đọc GPS báo sai | Mất GPS (giây) | Mục đích |
|---|---|---|---|---|
| `S1_figure8_ideal` | lý tưởng (`ideal`) | 0 % | không | kiểm tra mã đúng |
| `S2_figure8_consumer` | loại rẻ (`consumer`) | 3 % | 40 đến 55 | kịch bản chính |
| `S3_figure8_tunnel` | loại rẻ | 3 % | 40 đến 70 | thử chịu mất sóng lâu |
| `S4_figure8_outliers` | loại rẻ | 10 % | không | thử chống số đọc báo sai |

Cả bốn dùng hạt giống 42, khoảng lệch ăng-ten GPS `[0.3, 0, 0.5]` m, nhiễu GPS trắng 1.5 m ngang và 3 m dọc, nhiễu có tương quan 1 m ngang và 2 m dọc với thời gian tương quan 30 giây (xem `config.json`).

## Cách tạo lại

Trong MATLAB, chuyển tới `src/data_generator/advanced` rồi gõ `generate_scenario_suite`. Dữ liệu ra thư mục `datasets/<kịch bản>/` (đủ các file CSV, `config.json`, `dataset.mat`). Kho chỉ giữ `dataset.mat` và `config.json`.

## Vì sao các kịch bản này thực tế

Mỗi kịch bản bật một nhóm lỗi thường gặp của cảm biến thật: IMU rẻ có độ lệch cố định, độ lệch trôi chậm và nhiễu; GPS có nhiễu trôi chậm, số đọc báo sai và đoạn mất sóng (ví dụ trong hầm). Công thức, giá trị và nguồn: [../../docs/data-generator.md](../../docs/data-generator.md), mục 10. Kết quả của thuật toán mốc trên bốn kịch bản: [../../reports/baseline-3d.md](../../reports/baseline-3d.md).
