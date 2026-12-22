# Dữ liệu và bảng tham số

**Nói ngắn gọn:** Một bộ dữ liệu là một thư mục có bốn file. Trang này giải thích từng cột, cách đưa dữ liệu của nhóm khác vào, và liệt kê mọi tham số cùng nguồn của nó.

## Ví dụ đời thường

Một công thức nấu ăn ghi rõ nguyên liệu, khối lượng và đơn vị thì người khác nấu lại được. Bốn file và bảng tham số đóng vai trò đó.

## Lý thuyết

### Bốn file

File [CSV](thuat-ngu:csv) là file chữ: dòng đầu là tên cột, mỗi dòng sau là một lần đo, các ô cách nhau bằng dấu phẩy, số thập phân dùng dấu chấm.

**`imu.csv`**, 50 dòng mỗi giây:

| Cột | Nghĩa | Đơn vị |
|---|---|---|
| `t` | thời gian | s |
| `ax` | gia tốc hướng trước xe | m/s² |
| `ay` | gia tốc sang trái | m/s² |
| `gyro` | tốc độ quay, ngược chiều kim đồng hồ là dương | rad/s |

```
t,ax,ay,gyro
0,-0.0149345833981,0.0199301468768,0.000520400801387
0.02,0.0200028575144,-0.0341010873399,-0.000145676077421
0.04,0.0189604372462,-0.0381854433309,-0.000611086294451
```

**`gps.csv`**, 2 dòng mỗi giây:

| Cột | Nghĩa | Đơn vị |
|---|---|---|
| `t` | thời gian | s |
| `x` | vị trí về hướng đông | m |
| `y` | vị trí về hướng bắc | m |

```
t,x,y
0,-2.50986545365,-2.52610922074
0.5,2.97420260995,-1.13540617815
1,3.83793104052,4.13291588492
```

**`ground_truth.csv`**, đường thật, cùng nhịp với [IMU](thuat-ngu:imu):

| Cột | Nghĩa | Đơn vị |
|---|---|---|
| `t` | thời gian | s |
| `x`, `y` | vị trí | m |
| `vx`, `vy` | vận tốc theo trục bản đồ | m/s |
| `theta` | góc hướng, tính từ trục x, ngược chiều kim đồng hồ | rad |
| `omega` | tốc độ quay | rad/s |

```
t,x,y,vx,vy,theta,omega
0,0,0,5.23598775598,5.23598775598,0.785398163397,0
0.02,0.104719678561,0.104719448885,5.23597627218,5.23594182083,0.785394873517,-0.000328989218543
0.04,0.20943889777,0.209437060369,5.23594182083,5.23580401616,0.785385003732,-0.000657992868381
```

**`metadata.json`** ghi tên bộ dữ liệu, [seed](thuat-ngu:seed), [quỹ đạo](thuat-ngu:quy-dao), tần số đo, mức nhiễu, quy ước trục và đơn vị.

Chương trình ghi kết quả ra `estimate.csv` với các cột `t,x,y,vx,vy,theta`.

### Đưa dữ liệu của nhóm khác vào

1. Đặt đúng tên cột như trên. Thứ tự cột tùy ý.
2. Đổi đơn vị cho đúng: gia tốc m/s², góc radian, vị trí mét (không phải kinh độ, vĩ độ).
3. `ax`, `ay` phải theo [trục xe](thuat-ngu:truc-xe). Nếu dữ liệu theo trục bản đồ thì phải quay lại trước.
4. Mỗi lần [GPS](thuat-ngu:gps) phải trùng với một mẫu IMU, lệch không quá nửa chu kỳ IMU, và cần ít nhất 3 điểm GPS.
5. Trên trang [Quickstart](/quickstart), chọn chạy với file của bạn. `ground_truth.csv` và `metadata.json` không bắt buộc. Thiếu `metadata.json` thì dùng mức nhiễu mặc định, và chương trình tạo một file ghi lại điều đó.

### Từ tên bước đến file

| Tên bước | Việc làm | File |
|---|---|---|
| `doc-du-lieu` | đọc và kiểm tra dữ liệu | `read_dataset_2d.m` |
| `loc-nhieu` | lọc số đo IMU | `filter_imu_2d.m` |
| `khoi-tao` | đoán trạng thái đầu | `initial_state_2d.m` |
| `gop-imu` | gộp số đo IMU | `preintegrate_2d.m` |
| `dat-cham` | đặt nghiệm đoán | `fuse_2d.m` |
| `tinh-do-lech` | tính độ lệch và đạo hàm | `linearize_2d.m` |
| `giai-he` | giải hệ phương trình | `fuse_2d.m` |
| `cap-nhat` | sửa ẩn số | `fuse_2d.m` |
| `cham-diem` | tính sai số | `evaluate_2d.m` |

<details>
<summary>Phần nâng cao</summary>

[Độ lệch chuẩn](thuat-ngu:do-lech-chuan) của một mẫu IMU bằng [mật độ nhiễu](thuat-ngu:mat-do-nhieu) nhân căn của [tần số lấy mẫu](thuat-ngu:tan-so-lay-mau). Vì vậy đổi tần số IMU thì độ lệch chuẩn đổi theo, còn mật độ giữ nguyên. Nhiễu IMU và nhiễu GPS dùng hai chuỗi ngẫu nhiên riêng.

</details>

## Thử ngay

Trang này không có hình bấm. Hãy tải các file của lần chạy đã lưu ở trang [Quickstart](/quickstart), mở bằng Excel hoặc trình soạn chữ, rồi tìm:

1. Trong `imu.csv`, hai dòng liền nhau cách nhau bao nhiêu giây? So với tần số IMU trong bảng dưới.
2. Trong `gps.csv`, có bao nhiêu dòng dữ liệu? Đối chiếu với tần số GPS và thời gian [mô phỏng](thuat-ngu:mo-phong).
3. Trong `metadata.json`, tìm `gps_sigma` và so với giá trị trong bảng.

## Trong dự án này

```ma-nguon
doc-du-lieu
```

## Tham số cần lưu ý

```tham-so
imu_hz
gps_hz
duration_s
half_width_m
lap_time_s
seed
accel_noise_density
gyro_noise_density
sigma_accel
sigma_gyro
gps_cep_m
gps_sigma
filter_type
filter_cutoff_hz
filter_window
gps_start_points
prior_theta_sigma
max_iterations
```

"Nhóm tự chọn" nghĩa là giá trị đó không lấy từ tài liệu nào.

## Câu hỏi hay gặp

**Đổi tham số ở đâu?** Trong `default_config_2d.m`, trừ số điểm GPS dùng để đoán và độ giữ hướng đầu, hai số này nằm ngay trong hàm dùng chúng.

**Cùng seed có ra cùng số không?** Có, trên cùng phiên bản MATLAB.

**Sao dùng CSV?** Mở được bằng mọi công cụ, và đề bài quy định tên cột.

## Nguồn

- [Datasheet MPU-6000/6050 bản 3.2](https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf), trang 12 và 13.
- [u-blox NEO-M8 product summary](https://cdn.shopify.com/s/files/1/1560/1473/files/NEO-M8_ProductSummary_UBX-16000345.pdf), trang 2.
- [Wikipedia: Circular error probable](https://en.wikipedia.org/wiki/Circular_error_probable): hệ số đổi CEP, ghi ở dạng làm tròn 1.18. Giá trị 1.1774 là $\sqrt{2 \ln 2}$, được suy ra ở trang [GPS và nhiễu](/documentation/gps-va-nhieu).
- [Kalibr wiki, IMU Noise Model](https://github.com/ethz-asl/kalibr/wiki/IMU-Noise-Model).
