# IMU và nhiễu trắng

**Nói ngắn gọn:** IMU đo xe đang tăng tốc và quay thế nào, rất nhiều lần mỗi giây. Số nào cũng kèm một ít sai ngẫu nhiên gọi là nhiễu trắng. Muốn tin IMU đúng mức thì phải biết nhiễu đó lớn bao nhiêu.

## Ví dụ đời thường

Ngồi trên xe khách mà nhắm mắt, bạn vẫn cảm được xe tăng tốc (người dồn ra sau) và xe cua (người nghiêng sang bên). Đó là việc của [gia tốc kế](thuat-ngu:gia-toc-ke) và [con quay](thuat-ngu:con-quay). Nhưng cảm giác của bạn không chính xác: lúc hơi quá, lúc hơi thiếu. Cảm biến cũng vậy.

## Lý thuyết

### IMU đo gì

Trong bản 2D, [IMU](thuat-ngu:imu) cho ba số mỗi lần đo: `ax` (gia tốc hướng trước), `ay` (gia tốc sang trái) và `gyro` (tốc độ quay). Nó không đo vị trí hay vận tốc. Hai thứ đó phải [cộng dồn](thuat-ngu:tich-phan) mà ra.

### Nhiễu trắng

$$m = g + n$$

- $m$: số đo được.
- $g$: giá trị thật.
- $n$: nhiễu, mỗi mẫu một số ngẫu nhiên mới.

[Nhiễu trắng](thuat-ngu:nhieu-trang) có ba đặc điểm: trung bình bằng 0, mẫu này không liên quan mẫu trước, và độ lớn điển hình không đổi theo thời gian. Ở đây ta còn cho nhiễu theo hình chuông (phân bố Gauss): lệch ít thì hay gặp, lệch nhiều thì hiếm.

Độ lớn điển hình gọi là [độ lệch chuẩn](thuat-ngu:do-lech-chuan) $\sigma$. Khoảng 68 phần trăm số mẫu lệch không quá $\sigma$.

![Hình minh họa: số đo rung quanh giá trị thật, bên cạnh là biểu đồ hình chuông của độ lệch](/content/img/doc-imu-hinh-chuong.svg)

### Từ tờ thông số ra độ lệch chuẩn

Nhà sản xuất không ghi $\sigma$, họ ghi [mật độ nhiễu](thuat-ngu:mat-do-nhieu) $N$, vì $\sigma$ còn phụ thuộc bạn đọc nhanh hay chậm:

$$\sigma = N \sqrt{f}$$

- $N$: mật độ nhiễu, ví dụ đơn vị (m/s²)/√Hz.
- $f$: [tần số lấy mẫu](thuat-ngu:tan-so-lay-mau), Hz.
- $\sigma$: độ lệch chuẩn của mỗi mẫu.

Ví dụ: nếu $N = 0.004$ và đọc $f = 100$ lần mỗi giây thì $\sigma = 0.004 \times 10 = 0.04$ m/s².

Với số của dự án: gia tốc kế $N = 400$ µg/√Hz, tức khoảng 0.0039 (m/s²)/√Hz, đọc 50 Hz nên $\sigma \approx 0.028$ m/s². Con quay $N = 0.005$ °/s/√Hz nên $\sigma \approx 0.035$ °/s.

<details>
<summary>Phần nâng cao</summary>

Có hai cách hiểu mật độ nhiễu. Nếu $N$ là mật độ của phổ **một phía** (chỉ tính tần số dương), thì dải tần có ích là từ 0 tới [tần số Nyquist](thuat-ngu:nyquist) $f/2$ và $\sigma = N\sqrt{f/2}$, nhỏ hơn 1.41 lần. Dự án dùng $\sigma = N\sqrt{f}$ như tài liệu Kalibr. Đây là cách phổ biến trong robot, và nó cho nhiễu lớn hơn, tức là không làm bài toán dễ đi. Vì vậy trên trang [Mô phỏng](/mo-phong), phổ một phía của nhiễu thô nằm ngang quanh mức $2N^2$ chứ không phải $N^2$.

Cộng dồn nhiễu trắng không làm nó biến mất. Sau thời gian $t$, sai số vận tốc lớn theo $\sqrt{t}$, còn sai số vị trí theo $t^{1.5}$. Xem trang [Chỉ dùng IMU](/documentation/chi-dung-imu).

</details>

## Thử ngay

```tuong-tac
nhieu-trang
```

- Tăng mật độ nhiễu lên gấp đôi: hình chuông rộng gấp đôi.
- Tăng tần số lấy mẫu lên gấp bốn: $\sigma$ mỗi mẫu gấp đôi.
- So $\sigma$ tính theo công thức với $\sigma$ đo từ các mẫu. Hai số gần nhau nhưng không trùng, vì số mẫu có hạn.

## Trong dự án này

File `generate_imu_2d.m` lấy giá trị thật rồi cộng nhiễu. Cùng một [seed](thuat-ngu:seed) thì ra cùng một chuỗi nhiễu. Thuật toán dùng chính $\sigma$ này để biết nên tin IMU bao nhiêu.

Baseline không có [độ lệch cố định](thuat-ngu:bias), nhưng bạn bật thử được trên trang [Mô phỏng](/mo-phong). Chưa mô phỏng: độ lệch trôi chậm, sai tỉ lệ và lệch trục. Cách chúng làm hỏng đường đi và cách chữa: [Khi cảm biến có lỗi](/documentation/khi-cam-bien-co-loi). IMU thật có cả những thứ đó, nên kết quả ở đây đẹp hơn ngoài đời.

```ma-nguon
file:generate_imu_2d.m
```

## Tham số cần lưu ý

```tham-so
imu_hz
accel_noise_density
gyro_noise_density
sigma_accel
sigma_gyro
```

## Câu hỏi hay gặp

**Nhiễu ở đây là nhiễu gì?** Nhiễu trắng Gauss, cộng vào từng mẫu, độc lập giữa các mẫu và giữa ba kênh.

**Sao gọi là "trắng"?** Phổ tần số của nó đều ở mọi tần số, giống ánh sáng trắng gồm nhiều màu.

**Tăng tần số đọc thì nhiễu mỗi mẫu tăng, vậy đọc chậm cho lợi?** Không. Sau khi cộng dồn trong thời gian $t$, hai cách đọc cho cùng một sai số vận tốc: $N\sqrt{f} \times \sqrt{f t} \times \frac{1}{f} = N\sqrt{t}$ (nhiễu mỗi mẫu, nhân căn của số mẫu, nhân khoảng cách giữa hai mẫu). Đọc chậm không được lợi gì, lại bỏ lỡ chuyển động nhanh.

**Lọc có khử hết nhiễu không?** Không. Phần nhiễu nằm cùng vùng tần số với chuyển động thật vẫn còn. Xem [Lọc nhiễu](/documentation/loc-nhieu).

**Vì sao chọn MPU-6050?** Nhóm chọn vì tờ thông số của nó công khai và ghi đủ cả hai giá trị nhiễu. Cho drone, Bosch BMI088 cũng phù hợp: [trang của hãng](https://www.bosch-sensortec.com/products/motion-sensors/imus/bmi088/) nêu rõ nó dành cho drone.

## Nguồn

- [Datasheet MPU-6000/6050 bản 3.2](https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf): gia tốc kế 400 µg/√Hz (trang 13), con quay 0.005 °/s/√Hz (trang 12).
- [Trang sản phẩm Bosch BMI088](https://www.bosch-sensortec.com/products/motion-sensors/imus/bmi088/): dùng cho drone.
- [Kalibr wiki, IMU Noise Model](https://github.com/ethz-asl/kalibr/wiki/IMU-Noise-Model): công thức đổi mật độ nhiễu sang độ lệch chuẩn mỗi mẫu.
- [Woodman 2007](https://www.cl.cam.ac.uk/techreports/UCAM-CL-TR-696.pdf), công thức 18, trang 16: sai số vị trí lớn theo $t^{1.5}$.
