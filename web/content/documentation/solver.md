# Bộ giải

**Nói ngắn gọn:** Ta có một tổng độ lệch và muốn nó nhỏ nhất. Bộ giải bắt đầu từ một nghiệm đoán, tính xem nên sửa mỗi ẩn số bao nhiêu, sửa, rồi lặp lại đến khi không còn gì đáng sửa.

## Ví dụ đời thường

Chỉnh cần ăng-ten cho tivi rõ: xoay một chút, xem hình tốt lên hay xấu đi, rồi xoay tiếp. Bộ giải làm vậy, nhưng tính được trước nên xoay bao nhiêu.

## Lý thuyết

### Bình phương tối thiểu

Mỗi phép đo cho một [độ lệch](thuat-ngu:do-lech) $r_i$: số tính từ nghiệm đoán trừ số đo được, chia cho độ tin cậy. Ta tìm ẩn số $x$ làm nhỏ nhất:

$$C(x) = \frac{1}{2}\sum_i r_i(x)^2$$

Đây là bài toán [bình phương tối thiểu](thuat-ngu:binh-phuong-toi-thieu).

### Một bước với một ẩn số

Ví dụ $r(x) = x^2 - 4$, đoán $x = 3$. Khi đó $r = 5$. [Đạo hàm](thuat-ngu:dao-ham) $J = 2x = 6$: tăng $x$ một chút thì $r$ tăng gấp 6 lần. Gần điểm đoán, coi $r(x + \delta) \approx r + J\delta$. Cho vế này bằng 0:

$$\delta = -\frac{r}{J} = -\frac{5}{6}$$

Nghiệm mới là $x \approx 2.167$. Làm lại: $\delta \approx -0.160$, được $x \approx 2.006$. Chỉ vài bước là rất sát 2. Cách này là [Gauss–Newton](thuat-ngu:gauss-newton).

### Nhiều ẩn số

$J$ thành một bảng: hàng là độ lệch, cột là ẩn số. Mỗi bước giải:

$$(J^T J)\,\delta = -J^T r$$

Đặt $H = J^T J$ và $g = J^T r$, tức là giải $H\delta = -g$.

### Vì sao H gần như toàn số 0

Mỗi phép đo chỉ dính tới một hoặc hai [chấm](thuat-ngu:cham). Chấm 1 không có dây nào tới chấm 50, nên ô tương ứng trong $H$ bằng 0. Chỉ một dải hẹp quanh đường chéo khác 0. Máy tính giải hệ như vậy rất nhanh, dù có hàng trăm ẩn số.

### Giảm chấn

Nếu nghiệm đoán còn xa, một bước Gauss–Newton có thể nhảy quá và làm $C$ tăng. Khi đó ta bỏ bước ấy và giải lại với:

$$(H + \lambda \, \mathrm{diag}(H))\,\delta = -g$$

$\lambda$ càng lớn thì bước càng ngắn và càng thận trọng. Đây là [Levenberg–Marquardt](thuat-ngu:levenberg-marquardt). Trong mã, $\lambda$ bắt đầu bằng 0; khi bước bị bỏ thì $\lambda$ thành 0.001 hoặc gấp mười; khi bước được nhận thì $\lambda$ giảm mười lần, và về hẳn 0 khi đã nhỏ hơn 0.001 (mã giả bỏ qua chi tiết này).

### Khi nào dừng

Vòng lặp dừng khi gặp một trong ba điều:

- [Hội tụ](thuat-ngu:hoi-tu): thay đổi lớn nhất nhỏ hơn một phần triệu, trong lúc $\lambda$ không quá 0.001. Phải kèm điều kiện về $\lambda$, vì khi $\lambda$ lớn thì bước nào cũng ngắn dù còn xa đáy.
- Đã nhận đủ số bước cho phép.
- $\lambda$ vượt 100 triệu: không còn cách sửa nào tốt hơn.

Hai trường hợp sau là chưa hội tụ, chương trình báo cảnh báo.

### Khi bộ giải mắc kẹt

Hướng đầu được đoán từ 9 điểm GPS đầu tiên. Khi GPS rất nhiễu, hướng đoán có thể sai rất xa, chẳng hạn gần như ngược lại. Từ chỗ đó, bộ giải đi xuống một "đáy giả": mọi bước sửa nhỏ đều làm kết quả xấu đi, nhưng nghiệm vẫn sai hoàn toàn.

Ngoài đời không có đáp án để so. May là tổng độ lệch cuối tự tố cáo. Gọi $n$ là số phép đo trừ số ẩn số, và $F$ là tổng độ lệch cuối. Nếu mức nhiễu khai báo đúng thì $F$ thường gần $n/2$, dao động khoảng $\sqrt{n/2}$. Chương trình nghi ngờ khi bộ giải không hội tụ, hoặc khi:

$$F > \frac{n}{2} + 5 \sqrt{\frac{n}{2}}$$

Khi đó nó giải lại với hướng đầu quay thêm 90, âm 90 và 180 độ (vận tốc đầu quay theo), rồi giữ nghiệm có $F$ nhỏ nhất. Nếu $F$ vẫn quá lớn, chương trình cảnh báo: mức nhiễu khai báo có thể chưa đúng, hoặc dữ liệu có lỗi lớn.

<details>
<summary>Phần nâng cao</summary>

Vì sao là $n/2$: tổng bình phương của $n$ số ngẫu nhiên độc lập theo phân bố chuẩn tắc có trung bình $n$ và phương sai $2n$. $F$ là một nửa tổng đó, nên có trung bình $n/2$ và độ lệch chuẩn $\sqrt{n/2}$. Với bài toán không tuyến tính đây là xấp xỉ. Lập luận này chưa có nguồn đã mở.

Đường chéo của $H^{-1}$ cho [phương sai](thuat-ngu:phuong-sai) của từng ẩn số, từ đó có vùng tin cậy quanh mỗi vị trí. Mã không tính cả ma trận nghịch đảo mà dùng phân tích [Cholesky](thuat-ngu:cholesky) $H = R^T R$. [Góc hướng](thuat-ngu:goc-huong) được so bằng hiệu đã đưa về khoảng từ $-\pi$ đến $\pi$. Một ràng buộc rất nhẹ giữ hướng của chấm đầu quanh giá trị đoán, để xe đi thẳng đều vẫn giải được.

</details>

## Thử ngay

```tuong-tac
bo-giai
```

- Phần một: đổi điểm bắt đầu, đếm số bước để tới đáy.
- Phần hai: xem đường đi dịch dần qua từng vòng lặp. Trục tổng độ lệch chia theo lũy thừa của 10.

## Trong dự án này

Nghiệm đoán đầu tiên lấy vị trí đúng bằng [GPS](thuat-ngu:gps), nên lúc đầu chỉ các dây [IMU](thuat-ngu:imu) bị căng và tổng độ lệch rất lớn. Vài vòng lặp là giảm xuống. Thanh trượt trên trang [Mô phỏng](/mo-phong) dùng một bản tính độ lệch nhanh hơn, dựng mọi dây một lượt (`linearize_fast_2d.m`), cho kết quả giống hệt bản dễ đọc.

Giải tìm bước sửa:

```ma-gia
giai-he
```

```ma-nguon
giai-he
```

Nhận hoặc bỏ bước sửa:

```ma-gia
cap-nhat
```

```ma-nguon
cap-nhat
```

## Tham số cần lưu ý

```tham-so
max_iterations
prior_theta_sigma
```

## Câu hỏi hay gặp

**Có chắc tìm được nghiệm tốt nhất không?** Không chắc tuyệt đối. Bài toán không tuyến tính, nên nghiệm đoán đầu quá tệ có thể dẫn đến một đáy giả. Chương trình nhận ra trường hợp đó nhờ tổng độ lệch cuối quá lớn và thử các hướng khác.

**Sao không dùng bộ lọc [Kalman](thuat-ngu:kalman)?** Kalman xử lý từng mẫu khi nó đến. Ở đây có sẵn cả bản ghi nên giải một lượt, sửa được cả quá khứ.

**Sao chỉ cần vài vòng?** Nghiệm đoán đã gần đúng, và gần đáy thì Gauss–Newton tiến rất nhanh.

**Làm sao biết kết quả tin được?** Tổng độ lệch cuối nên gần một nửa số phép đo dư ra so với số ẩn. Lớn hơn nhiều nghĩa là đang tin số đo quá mức. Cách kiểm tra này được nói ở phần "Khi bộ giải mắc kẹt".

## Nguồn

- [Madsen 2004, Methods for Non-Linear Least Squares Problems](https://www2.imm.dtu.dk/pubdb/edoc/imm3215.pdf), mục 3.1 (Gauss–Newton) và 3.2 (Levenberg–Marquardt).
