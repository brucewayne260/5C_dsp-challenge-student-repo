# Thuật toán 2D (baseline): kết hợp IMU và GPS

Xe chuyển động trên mặt phẳng x-y. IMU (bộ đo quán tính: gia tốc kế và con quay) đo 50 lần một giây. GPS đo vị trí 2 lần một giây. Cả hai đều có nhiễu trắng. Chương trình ghép hai nguồn để tìm đường đi của xe, rồi chấm điểm bằng đường đi thật.

Chỉ cần MATLAB cơ bản, không cần toolbox.

## Cách chạy

Trong MATLAB, chuyển tới thư mục này rồi gõ:

```matlab
run_baseline_2d
```

Chương trình tạo dữ liệu trong `data/baseline/baseline_seed42/` (ở gốc của kho), in bảng sai số, lưu `estimate.csv` và hình `trajectory.png` vào cùng thư mục. Kiểm thử: `assertSuccess(runtests('tests/matlab'))` ở gốc của kho.

## Cách kết hợp

- Ẩn số: hướng, vận tốc, vị trí của xe ở mỗi lần có GPS (gọi là "chấm" hay nút).
- Ràng buộc IMU: 25 bước IMU giữa hai nút được gộp thành một phép đo: góc quay, vận tốc thay đổi, quãng dịch chuyển.
- Ràng buộc GPS: vị trí của nút phải gần số đọc GPS.
- Bộ giải tìm ẩn số sao cho một nửa tổng bình phương độ lệch (đã chia cho độ tin cậy) là nhỏ nhất. Đây là phương pháp Gauss-Newton, có giảm chấn Levenberg-Marquardt khi một bước sửa làm kết quả xấu đi.

Nếu tổng độ lệch cuối lớn hơn nhiều so với mức nhiễu khai báo (thường do hướng đầu đoán từ GPS sai quá xa), `fuse_2d.m` giải lại với hướng đầu quay thêm 90, âm 90 và 180 độ, rồi giữ nghiệm tốt nhất.

## Các bước và file

| Tên bước | Việc làm | File |
|---|---|---|
| `doc-du-lieu` | Đọc và kiểm tra dữ liệu | `read_dataset_2d.m` |
| `loc-nhieu` | Lọc thông thấp số đo IMU | `filter_imu_2d.m` |
| `khoi-tao` | Đoán trạng thái đầu từ GPS | `initial_state_2d.m` |
| `gop-imu` | Gộp các mẫu IMU giữa hai nút | `preintegrate_2d.m` |
| `dat-cham` | Đặt nghiệm đoán ban đầu | `fuse_2d.m` |
| `tinh-do-lech` | Tính độ lệch và đạo hàm | `linearize_2d.m` |
| `giai-he` | Giải hệ phương trình | `fuse_2d.m` |
| `cap-nhat` | Sửa ẩn số, nhận hoặc bỏ | `fuse_2d.m` |
| `cham-diem` | Tính sai số vị trí | `evaluate_2d.m` (ở `src/evaluator/`) |

Trong mã, mỗi bước nằm giữa hai dòng `% >>> tên-bước` và `% <<< tên-bước`. Trang web dựa vào đó để tô sáng mã, nên đừng xoá hay đổi tên các dòng này. (Tên bước là nhãn trong mã, không phải tên file.)

## Các file khác

| File | Việc làm |
|---|---|
| `read_dataset_2d.m`, `read_csv_2d.m` | đọc dữ liệu và kiểm tra |
| `imu_only_2d.m` | đường đi nếu chỉ cộng dồn IMU |
| `run_pipeline_2d.m` | chạy kết hợp, chỉ dùng IMU và chấm điểm |
| `run_baseline_2d.m` | chạy từ đầu đến cuối với cấu hình mặc định |
| `plot_result_2d.m` | vẽ hình so sánh quỹ đạo |
| `initial_state_robust_2d.m`, `linearize_extra_2d.m` | mã cho các tình huống khó (bias, Huber) |
| `linearize_fast_2d.m` | cùng phép tính với `linearize_2d.m`, dựng mọi ràng buộc một lượt; thanh trượt trên web dùng nó (`opts.fast = 'on'`) |

Bộ sinh dữ liệu ở `src/data_generator/baseline/`, bộ chấm điểm ở `src/evaluator/`.

## Tình huống khó (mặc định tắt)

Tắt hết thì mọi con số đúng bằng baseline.

| Lỗi (đặt ở `cfg.faults`) | Cách chữa (đặt ở `opts` của `fuse_2d`) |
|---|---|
| IMU bị lệch: `offset_ax`, `offset_ay` (m/s^2), `offset_gyro` (rad/s) | `estimate_offset = 'on'`: ba độ lệch là ẩn số, tìm cùng đường đi |
| Mất GPS: `gap_start_s`, `gap_length_s` | `fill_gaps = 'on'`: vẫn đặt nút trong đoạn mất, chỉ có ràng buộc IMU |
| GPS báo sai: `wrong_share` (%), `wrong_min_m`, `wrong_max_m` | `huber = 'on'`, `huber_limit`: số đọc ở quá xa chỉ kéo với lực không đổi |

```matlab
cfg = default_config_2d();
cfg.faults.offset_gyro = deg2rad(0.25);
cfg.faults.wrong_share = 10;
data = make_dataset_2d(cfg);
out = run_pipeline_2d(data, struct('estimate_offset', 'on', 'huber', 'on'));
out.trace.offset    % độ lệch ước lượng được và độ tin cậy
```

Thuật toán không đọc độ lệch thật, danh sách số đọc sai hay đường thật. Tham số mặc định và nguồn của chúng: [../../../docs/data-generator.md](../../../docs/data-generator.md), mục 8. Mô tả thuật toán: [../../../docs/algorithm.md](../../../docs/algorithm.md).
