# Factor graph

**Nói ngắn gọn:** ta vẽ bài toán thành các chấm và các sợi dây. Chấm là thứ chưa biết, dây là điều số đo cho biết. Giải bài toán là đặt các chấm sao cho các dây ít bị căng nhất.

## Ví dụ đời thường

Cắm vài hòn bi lên bàn, nối chúng với nhau bằng lò xo. Mỗi lò xo muốn giữ một độ dài riêng. Vài hòn bi còn bị lò xo khác kéo về những chiếc đinh đóng sẵn. Thả tay ra, các hòn bi tự tìm chỗ mà toàn bộ lò xo ít căng nhất. Lò xo cứng được "nghe lời" hơn lò xo mềm.

## Lý thuyết

### Chấm và dây

![Hình minh họa: các chấm nối nhau bằng dây IMU, mỗi chấm có một dây tới điểm GPS, chấm đầu có thêm một dây giữ hướng](/content/img/doc-factor-graph-factor-types.svg)

- [Chấm](thuat-ngu:cham): [trạng thái](/documentation/he-truc-va-trang-thai) của xe ở một lần có GPS, gồm 5 số.
- Dây IMU: nối hai chấm liền nhau, lấy từ [số đo IMU đã gộp](thuat-ngu:gop-imu).
- Dây GPS: kéo vị trí của một chấm về điểm GPS.
- Một dây nhẹ giữ hướng của chấm đầu quanh giá trị đoán.

Mỗi dây là một [ràng buộc](thuat-ngu:rang-buoc) (tiếng Anh là *factor*), nên hình này tên là [factor graph](thuat-ngu:factor-graph).

Trước khi giải, các chấm được đặt tạm: vị trí lấy theo điểm GPS, còn hướng và vận tốc nối tiếp nhau theo số đo IMU đã gộp. Từ chỗ tạm đó, bộ giải sửa dần.

### Độ lệch và trọng số

[Độ lệch](thuat-ngu:do-lech) $r$ của một dây là phần chênh giữa điều các chấm đang nói và điều số đo nói. Ta chia nó cho độ nhiễu để dây đáng tin được nặng hơn. Tổng cần làm nhỏ nhất:

$$F = F_{IMU} + F_{GPS} + F_0$$

$$F_{IMU} = \frac{1}{2}\sum r_{IMU}^{\top} C^{-1} r_{IMU}$$

$$F_{GPS} = \frac{1}{2}\sum \frac{\lVert p - z \rVert^2}{\sigma^2}$$

$$F_0 = \frac{1}{2}\left(\frac{\theta_1 - \theta_0}{\sigma_0}\right)^2$$

- $r_{IMU}$: 5 số lệch của một dây IMU (góc, hai vận tốc, hai vị trí).
- $C$: [hiệp phương sai](thuat-ngu:hiep-phuong-sai) của số đo gộp.
- $p$: vị trí của chấm. $z$: điểm GPS. $\sigma$: độ lệch chuẩn GPS.
- $\theta_1$: hướng của chấm đầu. $\theta_0$: hướng đoán. $\sigma_0$: mức nới lỏng của dây này.

### Ví dụ bằng số

Một chấm trên đường thẳng. Điểm GPS nói 10 m, $\sigma = 2$. Từ chấm trước, IMU nói 12 m, $\sigma = 1$. Ta cần làm nhỏ nhất $(x-10)^2/4 + (x-12)^2/1$. Đạo hàm bằng 0 cho:

$$x = \frac{10/4 + 12/1}{1/4 + 1/1} = 11.6$$

Kết quả nằm gần số đo ít nhiễu hơn. Đó là [trọng số](thuat-ngu:trong-so).

### Đếm ẩn và số đo

Lần chạy đã lưu có $K$ = {{gps.t.length}} chấm, mỗi chấm 5 số. Số đo gồm 5 số cho mỗi dây IMU, 2 số cho mỗi dây GPS và 1 số cho dây giữ hướng. Số đo nhiều hơn ẩn, nên các sai số ngẫu nhiên có dịp bù trừ nhau.

<details>
<summary>Phần nâng cao</summary>

Vì sao lại là tổng bình phương? Nếu nhiễu theo hình chuông, khả năng gặp một độ lệch $r$ tỉ lệ với $e^{-r^2/2}$. Các số đo độc lập thì khả năng chung là tích các số đó, tức $e^{-F}$. Làm $F$ nhỏ nhất cũng là làm khả năng lớn nhất. Vậy với nhiễu Gauss, lời giải [bình phương tối thiểu](thuat-ngu:binh-phuong-toi-thieu) chính là đường đi có khả năng cao nhất.

Trong MATLAB, mỗi $r$ được nhân sẵn với ma trận $W$ sao cho $W^{\top}W = C^{-1}$, nên $F$ chỉ còn là nửa tổng bình phương. Dây IMU đo theo trục xe của chấm trước, vì thế độ lệch có phép xoay $R^{\top}$, làm bài toán không tuyến tính.

Bảng $C$ được tính từ độ nhiễu của số đo IMU chưa lọc. Khi bật bộ lọc, mã nguồn vẫn giữ bảng này.

</details>

## Thử ngay

```tuong-tac
drag-nodes
```

- Kéo một chấm ra xa và xem tổng độ lệch tăng.
- Tăng độ tin cậy GPS rồi bấm "Để máy giải": các chấm sát điểm GPS hơn.
- Tăng độ tin cậy IMU: khoảng cách giữa các chấm giữ đúng theo IMU hơn.

## Trong dự án này

File `linearize_2d.m` tính độ lệch của mọi dây và cho biết mỗi độ lệch đổi thế nào khi xê dịch từng chấm. [Bộ giải](/documentation/bo-giai) dùng thông tin đó để sửa các chấm. Mỗi dây chỉ chạm một hai chấm, nên bảng số rất thưa và giải nhanh.

Baseline chưa có dây chống [GPS báo sai](thuat-ngu:outlier) và ẩn số cho [độ lệch cố định](thuat-ngu:bias). Trang [Mô phỏng](/mo-phong) cho bật thử cả hai. Cách chúng làm hỏng đường đi và cách chữa: [Khi cảm biến có lỗi](/documentation/khi-cam-bien-co-loi).

```ma-gia
dat-cham
```

```ma-gia
tinh-do-lech
```

```ma-nguon
tinh-do-lech
```

## Tham số cần lưu ý

```tham-so
gps_sigma
sigma_accel
sigma_gyro
prior_theta_sigma
```

## Câu hỏi hay gặp

**Khác gì bộ lọc Kalman?** Kalman đi tới, mỗi lần cập nhật một trạng thái. Ở đây giải lại mọi chấm cùng lúc, nên số đo sau sửa được chấm trước.

**Sao không đặt một chấm cho mỗi mẫu IMU?** Số ẩn tăng 25 lần mà không thêm thông tin. Vì vậy 25 bước IMU được gộp lại.

**Dây giữ hướng có phải gian lận không?** Không. Giá trị đoán lấy từ GPS, không lấy từ đáp án, và dây rất lỏng.

**Tổng độ lệch cuối bằng 0 được không?** Không, vì số đo có nhiễu nên không thể khớp hết. Nếu thuật toán tin số đo đúng mức, tổng này vào khoảng một nửa của (số đo trừ số ẩn).

## Nguồn

- [Forster 2017](https://arxiv.org/pdf/1512.02363), công thức 27 đến 38: số đo IMU gộp và độ tin cậy của nó.
- [Madsen 2004](https://www2.imm.dtu.dk/pubdb/edoc/imm3215.pdf), mục 3.1 và 3.2: bài toán bình phương nhỏ nhất và cách giải.
- Quan hệ giữa nhiễu Gauss và bình phương nhỏ nhất: được suy ra ngay trên trang này.
