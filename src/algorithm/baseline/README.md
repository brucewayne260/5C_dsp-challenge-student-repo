# Baseline 2D: kết hợp IMU và GPS

Xe chuyển động trên mặt phẳng x-y. IMU (bộ đo quán tính: gia tốc kế và con quay) đo 50 lần một giây. GPS đo vị trí 2 lần một giây. Cả hai đều có nhiễu trắng (white noise: sai số ngẫu nhiên). Chương trình ghép hai nguồn để tìm đường đi của xe, rồi chấm điểm bằng đường đi thật.

Chỉ cần MATLAB cơ bản, không cần toolbox.

## Cách chạy

Trong MATLAB, chuyển tới thư mục này rồi gõ:

```matlab
run_baseline_2d
```

Chương trình tạo dữ liệu trong `datasets/baseline_seed42/`, in bảng sai số, lưu `estimate.csv` và hình `trajectory.png`.

Kiểm thử, gõ ở thư mục dự án:

```matlab
addpath('ins_gps_2d'); assertSuccess(runtests('ins_gps_2d/tests'))
```

## Cách kết hợp

- Ẩn số: hướng, vận tốc, vị trí của xe ở mỗi lần có GPS (gọi là "chấm").
- Dây IMU: 25 bước IMU giữa hai chấm được gộp thành một phép đo: góc quay, vận tốc thay đổi, quãng dịch chuyển.
- Dây GPS: vị trí của chấm phải gần số đọc GPS.
- Bộ giải tìm ẩn số sao cho một nửa tổng bình phương độ lệch (đã chia cho độ tin cậy) là nhỏ nhất. Đây là phương pháp Gauss-Newton, có giảm chấn Levenberg-Marquardt khi một bước sửa làm kết quả xấu đi.

Đồ thị gồm các ẩn số và các dây nối như vậy gọi là factor graph.

Nếu tổng độ lệch cuối lớn hơn nhiều so với mức nhiễu khai báo (thường do hướng đầu đoán từ GPS sai quá xa), `fuse_2d.m` giải lại với hướng đầu quay thêm 90, âm 90 và 180 độ, rồi giữ nghiệm tốt nhất.

## Các bước và file

| Tên bước | Việc làm | File |
|---|---|---|
| `doc-du-lieu` | Đọc và kiểm tra dữ liệu | `read_dataset_2d.m` |
| `loc-nhieu` | Lọc thông thấp số đo IMU | `filter_imu_2d.m` |
| `khoi-tao` | Đoán trạng thái đầu từ GPS | `initial_state_2d.m` |
| `gop-imu` | Gộp các mẫu IMU giữa hai chấm | `preintegrate_2d.m` |
| `dat-cham` | Đặt nghiệm đoán ban đầu | `fuse_2d.m` |
| `tinh-do-lech` | Tính độ lệch và đạo hàm | `linearize_2d.m` |
| `giai-he` | Giải hệ phương trình | `fuse_2d.m` |
| `cap-nhat` | Sửa ẩn số, nhận hoặc bỏ | `fuse_2d.m` |
| `cham-diem` | Tính sai số vị trí | `evaluate_2d.m` |

Trong mã, mỗi bước nằm giữa hai dòng `% >>> tên-bước` và `% <<< tên-bước`. Trang web dựa vào đó để tô sáng mã, nên đừng xoá.

## Các file khác

| File | Việc làm |
|---|---|
| `default_config_2d.m` | Mọi tham số mặc định |
| `generate_trajectory_2d.m` | Đường đi thật: hình số 8, hình tròn, đường thẳng |
| `generate_imu_2d.m`, `generate_gps_2d.m` | Số đo giả lập có nhiễu |
| `make_dataset_2d.m` | Tạo trọn một bộ dữ liệu |
| `write_dataset_2d.m`, `write_csv_2d.m`, `read_csv_2d.m` | Ghi và đọc file |
| `imu_only_2d.m` | Đường đi nếu chỉ cộng dồn IMU |
| `run_pipeline_2d.m` | Chạy kết hợp, chỉ dùng IMU và chấm điểm |
| `plot_result_2d.m` | Vẽ hình so sánh quỹ đạo |

## Tham số

| Tham số | Giá trị | Nguồn |
|---|---|---|
| Tần số IMU, GPS | 50 Hz, 2 Hz | Đề bài (`baseline.txt`) |
| Mật độ nhiễu gia tốc kế | 400 µg/√Hz | [Datasheet MPU-6000/6050 bản 3.2](https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf), trang 13 |
| Mật độ nhiễu con quay | 0.005 °/s/√Hz | Cùng datasheet, trang 12 |
| Độ lệch chuẩn mỗi mẫu IMU | mật độ × √(tần số lấy mẫu) | [Kalibr wiki](https://github.com/ethz-asl/kalibr/wiki/IMU-Noise-Model) |
| Nhiễu GPS | CEP 2.5 m (một nửa số lần đo nằm trong bán kính này) | [u-blox NEO-M8 product summary](https://cdn.shopify.com/s/files/1/1560/1473/files/NEO-M8_ProductSummary_UBX-16000345.pdf), trang 2 |
| Đổi CEP ra độ lệch chuẩn mỗi trục | chia cho 1.1774 = căn(2 ln 2) | [Wikipedia: CEP](https://en.wikipedia.org/wiki/Circular_error_probable) ghi làm tròn 1.18 |
| Quỹ đạo | hình số 8 rộng 100 m, 60 giây một vòng | Nhóm tự chọn |
| Bộ lọc | Butterworth bậc 2, cắt ở 5 Hz | Nhóm tự chọn |
| Số điểm GPS để đoán trạng thái đầu | 9 | Nhóm tự chọn |
| Độ giữ hướng của chấm đầu | 30 độ | Nhóm tự chọn |
| Số vòng lặp tối đa | 30 | Nhóm tự chọn |
| Hạt giống (seed) | 42 | Nhóm tự chọn |

## Điều cần biết

- Chỉ dùng IMU sai rất nhiều vì hướng và vận tốc đầu được đoán từ vài điểm GPS có nhiễu. Sai số nhỏ lúc đầu lớn dần theo thời gian. Mọi cách đều không được biết đường thật.
- Baseline chỉ có nhiễu trắng. Độ lệch cố định (bias), mất GPS và GPS báo sai mặc định tắt; phần "Tình huống khó" dưới đây cho bật thử.

## Tình huống khó (mặc định tắt)

Tắt hết thì mọi con số đúng bằng baseline.

| Lỗi (đặt ở `cfg.faults`) | Cách chữa (đặt ở `opts` của `fuse_2d`) |
|---|---|
| IMU bị lệch: `offset_ax`, `offset_ay` (m/s^2), `offset_gyro` (rad/s) | `estimate_offset = 'on'`: ba độ lệch là ẩn số, tìm cùng đường đi |
| Mất GPS: `gap_start_s`, `gap_length_s` | `fill_gaps = 'on'`: vẫn đặt chấm trong đoạn mất, chỉ có dây IMU |
| GPS báo sai: `wrong_share` (%), `wrong_min_m`, `wrong_max_m` | `huber = 'on'`, `huber_limit`: số đọc ở quá xa chỉ kéo với lực không đổi |

```matlab
cfg = default_config_2d();
cfg.faults.offset_gyro = deg2rad(0.25);
cfg.faults.wrong_share = 10;
data = make_dataset_2d(cfg);
out = run_pipeline_2d(data, struct('estimate_offset', 'on', 'huber', 'on'));
out.trace.offset    % độ lệch ước lượng được và độ tin cậy
```

`linearize_fast_2d.m` là cùng phép tính với `linearize_2d.m`, dựng mọi dây một lượt; thanh trượt trên trang web dùng nó (`opts.fast = 'on'`), còn `run_baseline_2d` và Quickstart dùng bản dễ đọc.

Mã cộng thêm: `linearize_extra_2d.m` (độ lệch, Huber), `initial_state_robust_2d.m` (đoán lúc đầu), đạo hàm `B` trong `preintegrate_2d.m`, và `tests/measure_limits.m` (đo tác dụng của hai cách chữa). Thuật toán không đọc độ lệch thật, danh sách số đọc sai hay đường thật.
