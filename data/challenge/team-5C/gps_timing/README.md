# Bộ dữ liệu thử thách 2D — `gps_timing` (Nhóm 5C)

## 1. Mô tả kịch bản

- **Tên bộ dữ liệu:** `gps_timing`
- **Hạt giống cố định (seed):** `5004` (các luồng ngẫu nhiên tách riêng `seed + 0 .. seed + 5`).
- **Nội dung:** Xe chạy tuyến phố B; dấu thời gian GPS bị trễ 0.33 s (đã khai báo trong metadata.json) và 10 % số đọc GPS bị rớt ngẫu nhiên.
- **Quy ước thời gian:** Mọi sự kiện (cửa sổ mất sóng, đợt số đọc sai, mẫu bị rớt) được xác định theo **thời gian đo vật lý** (`"time_convention": "physical"` trong `events.json`). Dấu thời gian ghi trong `gps.csv` bằng thời gian vật lý cộng độ trễ khai báo `gps_time_offset_s` (nếu có).

## 2. Phân loại file (đầu vào và chấm điểm)

| File | Vai trò | Cột / Nội dung chính |
|---|---|---|
| `imu.csv` | **Đầu vào thuật toán** | `t,ax,ay,gyro` (50 Hz, `ax` hướng tới, `ay` hướng trái, `gyro` rad/s ngược chiều kim đồng hồ) |
| `gps.csv` | **Đầu vào thuật toán** | `t,x,y` (danh định 2 Hz, tọa độ phẳng m; nếu có trễ thì `t = t_vật_lý + gps_time_offset_s`) |
| `metadata.json` | **Đầu vào thuật toán** | Tần số, mức nhiễu trắng (cả hai bộ khóa), quy ước trục, thông số datasheet, danh sách loại hiệu ứng (không lộ thời điểm/độ lớn sự kiện), `gps_time_offset_s` khi có trễ |
| `ground_truth.csv` | **Chỉ dùng chấm điểm** | `t,x,y,vx,vy,theta,omega` tại các mốc thời gian IMU. **Thuật toán không được đọc file này.** |
| `events.json` | **Chỉ dùng chấm điểm và giải thích** | Sự kiện thực tế đã sinh (bias, đợt số đọc sai, mất sóng, rớt mẫu) và kết quả tự kiểm tra `self_checks`. **Thuật toán không được đọc file này.** |

## 3. Bảng tham số và nguồn gốc

Quy ước phân loại trong bảng: **Giá trị đo/thông số từ nguồn đã mở**, **Giá trị làm tròn gợi ý từ nguồn**, **Nguồn dẫn lại gián tiếp**, **Lựa chọn của nhóm** (kèm lý do; nguồn không mở được ghi rõ *chưa kiểm tra*).

| Tham số | Giá trị | Loại / Nguồn gốc |
|---|---|---|
| Thời lượng | `120 s` | **Lựa chọn của nhóm**: xấp xỉ 1 km xe chạy nội đô |
| Tần số lấy mẫu | IMU `50 Hz`, GPS danh định `2 Hz` | **Đặc tả chung 2D**: `data/baseline/baseline-spec.txt` |
| Nhiễu trắng gia tốc kế | `400 µg/√Hz` → `σ = 0.02775 m/s²` mỗi mẫu | **Thông số từ nguồn đã mở**: datasheet MPU-6000/6050 rev 3.2, trang 13 (đã đối chiếu trong `docs/data-generator.md` mục 13) |
| Nhiễu trắng con quay | `0.005 °/s/√Hz` → `σ = 0.000617 rad/s` mỗi mẫu | **Thông số từ nguồn đã mở**: datasheet MPU-6000/6050 rev 3.2, trang 12 (`docs/data-generator.md` mục 13) |
| Nhiễu trắng GPS | CEP `2.5 m` → `σ = 2.1233 m` mỗi trục (`2.5 / 1.1774`) | **Thông số từ nguồn đã mở + quy đổi chuẩn**: u-blox NEO-M8 product summary trang 2 (`docs/data-generator.md` mục 13) |
| Tốc độ hành trình | `11.0 m/s` (~40 km/h) | **Lựa chọn của nhóm**: tốc độ chạy nội đô |
| Cua 90° | Tốc độ `5.0 m/s`, bán kính `15 m` (gia tốc ngang đỉnh `1.67 m/s² ≈ 0.17 g`) | Tốc độ trong dải `4.6–6.6 m/s` (**nguồn dẫn lại gián tiếp**: Happer et al. qua Carter et al., SAE 2019-01-0421, mục Introduction trang 1); bán kính `15 m` là **lựa chọn của nhóm** để khớp trung bình đỉnh `0.17 g` (**giá trị đo từ nguồn đã mở**: Carter et al., Summary trang 9) |
| Tăng tốc từ lúc dừng | Đỉnh `1.0 m/s²` (chuyển tiếp cosin nâng) | **Nguồn dẫn lại gián tiếp**: nằm trong khoảng `0.85–1.20 m/s²` của Happer et al. qua Carter et al., SAE 2019-01-0421, trang 1 |
| Phanh giảm tốc | Đỉnh `1.5 m/s²` (chuyển tiếp cosin nâng) | **Lựa chọn của nhóm**: phanh êm nội đô (Bae et al., Electronics 2019 8(9) 943 / Bosetti: *chưa kiểm tra*, MDPI trả HTTP 403) |
| Quay đầu chữ U (U-turn) | Tốc độ `3.5 m/s`, bán kính `9.0 m` (góc `180°`) | **Lựa chọn của nhóm**: quay đầu gọn trong phố (TxDOT Roadway Design Manual 13.10.1 Table 13-7: *chưa kiểm tra*, quá giờ kết nối) |
| Dừng xe giữa tuyến | 2 lần dừng, mỗi lần `8.0 s` (`v = 0, ω = 0`) | **Lựa chọn của nhóm**: mô phỏng dừng đèn đỏ / giao lộ |
| Trạng thái lúc `t = 0` | Xe đứng yên rồi tăng tốc êm | **Lựa chọn của nhóm**: xuất phát từ điểm đỗ |
| Độ trễ dấu thời gian GPS | `+0.33 s` (khai báo trong `gps_time_offset_s`) | **Giá trị làm tròn của nhóm**, gợi ý từ ước lượng `0.326 s` trên u-blox M8M dùng dấu thời gian phần mềm (**giá trị đo từ nguồn đã mở**: Liao et al., arXiv:2008.10469, mục 3 Bảng 5 trang 8) |
| Rớt mẫu GPS ngẫu nhiên | Xác suất mục tiêu `10 %` ngoài đoạn mất sóng (thực tế `21/240 = 8.75 %`) | **Lựa chọn của nhóm**: mô phỏng mất gói tin truyền |

### Bảng tham số dựng biên dạng tuyến đường (`route_b`)

| Tham số dựng tuyến | Giá trị | Phân loại và lý do |
|---|---|---|
| Bước tích phân RK4 (`rk4_step_s`) | `0.001 s` (`1 ms`) | Theo quy cách dựng quỹ đạo mượt ở bước `1 ms` |
| Thời gian tăng/giảm tốc độ quay (`yaw_ramp_s`) | `1.05 s` | **Lựa chọn của nhóm** (`≥ 1 s`): vào và ra cua mượt, không nhảy bậc tốc độ quay |
| Thứ tự chiều 4 khúc cua 90° (`turn90_signs`) | `+90°, -90°, -90°, +90°` | **Lựa chọn của nhóm**: cua đủ hai chiều trái và phải |
| Đứng yên đầu & chạy đều đầu (`initial_still_s`, `initial_cruise_s`) | `2.5 s` đứng yên; `2.0 s` chạy đều `11.0 m/s` | **Lựa chọn của nhóm**: pha đứng yên ngắn và đoạn hành trình trước cua 1 |
| Đoạn thẳng trung gian trước quay đầu (`mid_speed_mps`, `mid_cruise_s`) | `9.5 m/s`, giữ `1.0 s` | **Lựa chọn của nhóm**: tốc độ trung gian giữa cua 2 và quay đầu chữ U để xếp gọn đủ 4 cua, 1 quay đầu và 2 lần dừng `8 s` trong `120 s` |
| Chiều quay đầu chữ U (`uturn_sign`) | `+180°` (sang trái); phần còn lại sau cua 4 chạy đều `5.0 m/s` tới `120 s` | **Lựa chọn của nhóm**: hoàn tất đúng thời lượng `120 s` |

## 4. Vì sao kịch bản sát thực tế và kiểm tra điều gì

- **Tính thực tế:** Quỹ đạo được dựng từ biên dạng tốc độ và tốc độ quay trơn có giới hạn gia tốc dọc, gia tốc ngang, tốc độ quay và tốc độ tương đương xe con chạy nội đô; nhiễu trắng dùng thông số của cặp cảm biến phổ biến MPU-6050 và u-blox NEO-M8; các hiệu ứng hẻm đô thị, mất sóng, trễ thời gian và độ lệch IMU bám theo các hiện tượng đã ghi nhận trong thực nghiệm xe ngoài trời.
- **Kịch bản kiểm tra:** Khả năng đọc đúng độ trễ GPS đã khai báo và xử lý khoảng thời gian GPS không đều khi bị rớt mẫu.

## 5. Kết quả tự kiểm tra (`check_challenge_2d`, trích từ `events.json`)

Mọi chỉ số dưới đây được đo trên chính các file CSV và JSON đã ghi ra đĩa (đọc lại qua `read_dataset_2d` và `read_csv_2d`).

| Kiểm tra | Giá trị đo được | Giới hạn | Kết quả |
|---|---:|---:|---|
| Vòng kín 50 Hz — sai số vị trí lớn nhất | `0.001579 m` | `≤ 0.10 m` | ĐẠT |
| Vòng kín 50 Hz — sai số góc hướng lớn nhất | `0.001118 °` | `≤ 0.10 °` | ĐẠT |
| Nhất quán đường thật — RMS vận tốc | `0.000043 m/s` | `≤ 0.020 m/s` | ĐẠT |
| Nhất quán đường thật — RMS tốc độ quay | `0.000021 rad/s` | `≤ 0.0050 rad/s` | ĐẠT |
| Nhiễu trắng IMU `ax` (lệch so với khai báo) | `0.02738 m/s²` (`1.32 %`) | `≤ 5.00 %` | ĐẠT |
| Nhiễu trắng IMU `ay` (lệch so với khai báo) | `0.02822 m/s²` (`1.71 %`) | `≤ 5.00 %` | ĐẠT |
| Nhiễu trắng IMU `gyro` (lệch so với khai báo) | `0.000622 rad/s` (`0.74 %`) | `≤ 5.00 %` | ĐẠT |
| Nhiễu trắng GPS `x` (mẫu phát, so với 2.12 m) | `2.0531 m` (`3.15 %`) | `≤ 15.00 %` | ĐẠT |
| Nhiễu trắng GPS `y` (mẫu phát, so với 2.12 m) | `2.2426 m` (`5.78 %`) | `≤ 15.00 %` | ĐẠT |
| Động học — gia tốc ngang lớn nhất | `1.6667 m/s²` | `≤ 2.00 m/s²` | ĐẠT |
| Động học — tăng tốc lớn nhất | `1.0000 m/s²` | `≤ 1.20 m/s²` | ĐẠT |
| Động học — phanh lớn nhất | `1.5000 m/s²` | `≤ 2.00 m/s²` | ĐẠT |
| Động học — tốc độ quay lớn nhất | `0.3889 rad/s` | `≤ 0.70 rad/s` | ĐẠT |
| Động học — tốc độ lớn nhất | `11.0000 m/s` | `≤ 12.00 m/s` | ĐẠT |
| Thời gian — cảnh báo `read_dataset_2d` | `0` | `0` | ĐẠT |
| Thời gian — sai lệch chu kỳ IMU | `1.023e-14 s` | `≤ 1e-9 s` | ĐẠT |
| Thời gian — mẫu GPS rơi vào cửa sổ mất sóng | `0` | `0` | ĐẠT |
| Thời gian — số mẫu GPS trong 5 s đầu | `10` | `≥ 3` | ĐẠT |
| Thời gian — tỉ lệ rớt GPS ngoài đoạn mất sóng | `8.75 %` | `[5, 15] %` | ĐẠT |

## 6. Cách tái tạo bộ dữ liệu

Chạy từ thư mục gốc của kho (`5C_repo`):

```matlab
addpath('src/data_generator/baseline','src/algorithm/baseline','src/evaluator','src/data_generator/challenge');
generate_challenge_2d('data/challenge/team-5C');
```

## 7. Tài liệu tham chiếu

- MPU-6000/6050 Product Specification rev 3.2, trang 12–13 (đã mở trong `docs/data-generator.md` mục 13): <https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf>
- u-blox NEO-M8 Product Summary, trang 2 (đã mở trong `docs/data-generator.md` mục 13): <https://cdn.shopify.com/s/files/1/1560/1473/files/NEO-M8_ProductSummary_UBX-16000345.pdf>
- Carter et al., SAE 2019-01-0421, trang 1 và 9 (đã mở; dẫn lại Happer et al. ở trang 1): <https://jsheld.com/uploads/PDFs/Lateral-and-Tangential-Accelerations-of-Left-Turning-Vehicles-from-Naturalistic-Observations.pdf>
- Liao et al., arXiv:2008.10469, mục 3 Bảng 5 trang 8 (đã mở): <https://arxiv.org/pdf/2008.10469>
- Bae et al., Electronics 2019 8(9) 943 (*chưa kiểm tra*, MDPI trả HTTP 403): <https://www.mdpi.com/2079-9292/8/9/943/htm>
- TxDOT Roadway Design Manual 13.10.1 Table 13-7 (*chưa kiểm tra*, quá giờ kết nối).
