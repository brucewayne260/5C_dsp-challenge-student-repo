# Gộp số đo IMU

**Nói ngắn gọn:** Giữa hai lần có [GPS](thuat-ngu:gps), [IMU](thuat-ngu:imu) đo rất nhiều mẫu. Ta gộp tất cả thành một phép đo duy nhất: xe quay bao nhiêu, vận tốc đổi bao nhiêu, lệch đi bao xa. Cách này gọi là preintegration.

## Ví dụ đời thường

Đi taxi, bạn không ghi lại từng vòng bánh xe. Bạn chỉ cần biết: từ cột mốc này đến cột mốc sau, xe rẽ bao nhiêu và đi thêm bao xa.

## Lý thuyết

### Vì sao gộp

Ẩn số của bài toán là trạng thái ở mỗi lần có GPS, gọi là [chấm](thuat-ngu:cham). Nếu mỗi mẫu IMU cũng là một ẩn số thì bài toán lớn gấp hàng chục lần. [Gộp số đo IMU](thuat-ngu:gop-imu) giữ cho bài toán nhỏ.

Điểm khéo là mọi thứ được tính trong [trục xe](thuat-ngu:truc-xe) **lúc đầu đoạn**. Nhờ vậy không cần biết xe đang quay hướng nào trên bản đồ, và chỉ phải gộp một lần.

### Hai mẫu trước

Ban đầu góc quay $\Delta\theta = 0$, vận tốc đổi $\Delta v = 0$, quãng lệch $\Delta p = 0$. Một bước dài $\Delta t$ giữa mẫu 1 và mẫu 2:

1. Góc mới: $\Delta\theta' = \Delta\theta + \frac{\omega_1 + \omega_2}{2}\Delta t$
2. Đưa hai gia tốc về trục lúc đầu: $\alpha_1 = R(\Delta\theta)\,a_1$, $\alpha_2 = R(\Delta\theta')\,a_2$
3. Quãng lệch: $\Delta p' = \Delta p + \Delta v\,\Delta t + \frac{2\alpha_1 + \alpha_2}{6}\Delta t^2$
4. Vận tốc đổi: $\Delta v' = \Delta v + \frac{\alpha_1 + \alpha_2}{2}\Delta t$

$R(\theta)$ là phép quay một góc $\theta$. Bước 3 dùng giá trị $\Delta v$ cũ, nên nó phải làm trước bước 4. Hệ số $\frac{2}{6}$ và $\frac{1}{6}$ đến từ giả thiết gia tốc đổi đều trong một bước.

Ví dụ: không quay, $a_1 = a_2 = 2$ m/s², $\Delta t = 0.1$ s. Vận tốc đổi 0.2 m/s, quãng lệch 0.01 m.

### Rồi 25 bước

Với IMU 50 Hz và GPS 2 Hz, giữa hai chấm có 26 mẫu, tức 25 bước. Lặp bốn việc trên 25 lần là xong.

Lưu ý: $\Delta p$ **không phải quãng đường xe đi**. Nó chỉ là phần lệch so với khi cứ chạy thẳng đều. Muốn ra vị trí mới phải cộng thêm vận tốc đầu:

$$p_{j} = p_i + v_i\,T + R(\theta_i)\,\Delta p$$

$$v_{j} = v_i + R(\theta_i)\,\Delta v$$

$$\theta_{j} = \theta_i + \Delta\theta$$

$i$ là chấm đầu đoạn, $j$ là chấm cuối đoạn, $T$ là thời gian của cả đoạn.

### Tin phép đo gộp đến đâu

Mỗi mẫu có nhiễu, gộp lại thì độ không chắc lớn dần. Nó được ghi trong [hiệp phương sai](thuat-ngu:hiep-phuong-sai) $P$, một bảng 5×5 cho góc, hai vận tốc và hai quãng lệch. Sau mỗi bước:

$$P' = F P F^T + G Q G^T$$

- $F$: sai số cũ truyền sang bước mới thế nào (sai góc làm sai luôn hướng của gia tốc).
- $G$: nhiễu của mẫu mới đi vào thế nào.
- $Q$: [phương sai](thuat-ngu:phuong-sai) nhiễu của một mẫu, lấy theo mẫu **chưa lọc**.

<details>
<summary>Phần nâng cao</summary>

Phép đo gộp dùng $P^{-1}$ làm [trọng số](thuat-ngu:trong-so). Mã tính ma trận $W$ sao cho $W^T W = P^{-1}$, rồi nhân [độ lệch](thuat-ngu:do-lech) với $W$. Một số rất nhỏ được cộng vào $P$ để luôn nghịch đảo được. Cách tổng quát cho chuyển động 3D, có cả [độ lệch cố định](thuat-ngu:bias), được trình bày trong Forster 2017. Bản 2D ở đây đơn giản hơn nhiều.

</details>

## Thử ngay

```tuong-tac
imu-preintegration
```

- Chạy từng bước một đoạn thẳng rồi một đoạn cua, so mũi tên cộng dồn.
- Xem hình [elip](thuat-ngu:elip) độ không chắc lớn dần (được phóng to để nhìn thấy).

## Trong dự án này

Mỗi cặp chấm liền nhau có một phép đo gộp. Nó không đổi khi bộ giải sửa vị trí, nên chỉ tính một lần.

Mã giả ngắn hơn: mã MATLAB lấy trung bình của hai mẫu liền nhau.

```ma-gia
gop-imu
```

```ma-nguon
gop-imu
```

## Tham số cần lưu ý

```tham-so
imu_hz
gps_hz
sigma_accel
sigma_gyro
```

## Câu hỏi hay gặp

**Sao 26 mẫu mà nói 25 bước?** Mẫu đầu và mẫu cuối trùng với hai lần GPS. Giữa 26 mốc có 25 khoảng.

**Gộp có làm mất thông tin không?** Khi chỉ có [nhiễu trắng](thuat-ngu:nhieu-trang) thì gần như không, miễn là giữ đúng $P$.

**Nếu IMU có độ lệch cố định thì sao?** Phải đưa độ lệch vào ẩn số và sửa phép đo gộp theo nó. Baseline không làm việc này. Trang [Mô phỏng](/mo-phong) cho bật thử độ lệch và cách ước lượng nó.

**Vì sao quãng lệch nhỏ thế?** Trong nửa giây, gia tốc chỉ làm xe lệch đi một đoạn rất ngắn. Phần lớn quãng đường đến từ vận tốc đầu.

## Nguồn

- [Forster 2017, On-Manifold Preintegration](https://arxiv.org/pdf/1512.02363), công thức 27 đến 38.
