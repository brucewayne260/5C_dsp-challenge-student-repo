# Data model

Tài liệu này tóm tắt mô hình dữ liệu của đề tài. Công thức đầy đủ, từng tham số và nguồn của chúng nằm ở [data-generator.md](data-generator.md) (bản PDF: [data-generator.pdf](data-generator.pdf)). Mã sinh dữ liệu nằm ở `src/data_generator/`.

## Baseline

Bản baseline là 2D (mã MATLAB ở `src/data_generator/baseline/`). Một xe chạy trên mặt phẳng; ta sinh số đo IMU và GPS từ một đường đi thật đã biết.

Chuỗi tạo dữ liệu (`make_dataset_2d.m`):

1. **Đường đi thật**: `generate_trajectory_2d.m` cho vị trí, vận tốc, góc hướng, tốc độ quay và gia tốc theo thời gian. Mặc định là hình số 8 rộng 100 m, một vòng 60 giây, kéo dài 60 giây. Có thêm hình tròn và đường thẳng.
2. **IMU**: `generate_imu_2d.m` lấy gia tốc theo trục xe (`ax`, `ay`) và tốc độ quay (`gyro`) của đường thật, cộng nhiễu trắng. Lấy mẫu 50 Hz.
3. **GPS**: `generate_gps_2d.m` lấy vị trí thật cộng nhiễu trắng, độc lập mỗi trục. Lấy mẫu 2 Hz; mỗi lần đo GPS trùng một mẫu IMU.

Tham số mặc định (`default_config_2d.m`):

| Đại lượng | Giá trị | Ghi chú |
|---|---|---|
| Tần số IMU, GPS | 50 Hz, 2 Hz | theo đề bài chung (`data/baseline/baseline-spec.txt`) |
| Mật độ nhiễu gia tốc kế | 400 µg/√Hz, tức 0.003924 m/s²/√Hz | `cfg.noise.accel_noise_density` |
| Mật độ nhiễu con quay | 0.005 °/s/√Hz, tức 8.7266e-5 rad/s/√Hz | `cfg.noise.gyro_noise_density` |
| Độ lệch chuẩn mỗi mẫu IMU | mật độ × √(tần số lấy mẫu): 0.02775 m/s², 6.171e-4 rad/s | `generate_imu_2d.m` |
| Nhiễu GPS | CEP 2.5 m, độ lệch chuẩn mỗi trục = CEP / 1.1774 = 2.123 m | `cfg.noise.gps_sigma` |
| Hạt giống | 42 | `cfg.seed`; IMU dùng luồng ngẫu nhiên `seed`, GPS dùng `seed + 1` |

Cùng hạt giống thì dữ liệu giống hệt. Nguồn của từng giá trị nằm ở [data-generator.md](data-generator.md), mục 5, 6, 8 và 13.

## Advanced model

Bản mở rộng có hai hướng.

**2D, các tình huống khó** (mặc định tắt, `cfg.faults` trong `default_config_2d.m`, thêm ở `make_dataset_2d.m`):

- độ lệch cố định của IMU: `offset_ax`, `offset_ay` (m/s²), `offset_gyro` (rad/s);
- mất GPS: từ giây `gap_start_s`, kéo dài `gap_length_s`;
- GPS báo sai: tỉ lệ `wrong_share` (%), mỗi số đọc sai bị lệch một quãng từ `wrong_min_m` đến `wrong_max_m` (mặc định 15 và 40 m) theo hướng ngẫu nhiên, dùng luồng ngẫu nhiên riêng (`seed + 2`).

**3D** (mã MATLAB ở `src/data_generator/advanced/`, bốn kịch bản trong `data/advanced/`): xe chạy hình số 8 trong 120 giây, IMU 100 Hz và GPS 1 Hz, gia tốc kế đo cả trọng lực, hệ tọa độ ENU. Bốn kịch bản chỉ khác điều kiện:

| Kịch bản | Điều kiện |
|---|---|
| `S1_figure8_ideal` | IMU lý tưởng, GPS không báo sai, không mất sóng |
| `S2_figure8_consumer` | IMU loại rẻ, 3 % số đọc GPS báo sai, mất GPS từ giây 40 đến 55 |
| `S3_figure8_tunnel` | như S2 nhưng mất GPS 30 giây (giây 40 đến 70) |
| `S4_figure8_outliers` | như S2 nhưng 10 % số đọc báo sai, không mất sóng |

Thông số đã dùng của từng kịch bản nằm trong `data/advanced/<kịch bản>/config.json`. GPS 3D có nhiễu trắng, nhiễu trôi chậm có tương quan theo thời gian, khoảng lệch ăng-ten và số đọc báo sai; chi tiết ở [data-generator.md](data-generator.md), mục 10.

## Real-world justification

- Mức nhiễu IMU lấy từ tờ thông số của một cảm biến thật; mức nhiễu GPS lấy từ độ chính xác ghi của một mô-đun GPS. Tên tài liệu, trang và trạng thái từng giá trị ghi ở [data-generator.md](data-generator.md), mục 5, 6 và 13. Giá trị nào không có nguồn thì được ghi là giá trị chọn cho mô phỏng.
- Độ lệch cố định, mất GPS và GPS báo sai là các lỗi thường gặp của cảm biến thật; cách mô phỏng của từng lỗi ở [data-generator.md](data-generator.md), mục 7.
- Trang web có thêm một tab chạy thuật toán trên một bản ghi xe thật (bộ KITTI): chỉ lấy số đo IMU và đường đi, GPS được tạo lại bằng cách cộng nhiễu (mục 11 của tài liệu trên).

## Model limitations

- Bản 2D chỉ có chuyển động trên mặt phẳng, không có trọng lực, nghiêng hay xoay ngoài mặt phẳng.
- Nhiễu của bản 2D là nhiễu trắng độc lập, không có nhiễu GPS trôi chậm. Độ lệch cố định (nếu bật) là một hằng số suốt đường chạy, chưa trôi theo thời gian.
- Số đọc GPS 2D lấy đúng vào một mẫu IMU, không có độ trễ giữa hai cảm biến.
- Bản 3D chỉ có bốn kịch bản hình số 8, 120 giây.
- Dữ liệu thật của tab web không có đường đi thật tuyệt đối: đường đi của bộ dữ liệu cũng là số đo GPS, nên sai số tính ra là khoảng cách tới đường tham chiếu đó.
