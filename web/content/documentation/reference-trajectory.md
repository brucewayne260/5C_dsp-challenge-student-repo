# Quỹ đạo chuẩn

**Nói ngắn gọn:** trước khi thử thuật toán, máy tính tạo ra một đường đi mà ta biết chính xác từng điểm. Đường này vừa dùng để tạo số đo, vừa làm đáp án để chấm. Dự án chọn đường hình số 8.

## Ví dụ đời thường

Muốn biết một chiếc cân có chính xác không, bạn đặt lên đó quả cân đã biết trước khối lượng. [Đường thật](thuat-ngu:duong-that) là "quả cân" của dự án: ta đã biết đáp số, nên biết thuật toán sai bao nhiêu.

## Lý thuyết

### Vì sao chọn hình số 8

Đường số 8 có cả cua trái và cua phải, có đoạn nhanh, đoạn chậm. Đường thẳng thì quá dễ: xe không quay, nhiều lỗi về hướng không lộ ra.

![Hình minh họa: đường số 8 với mũi tên vận tốc và gia tốc tại vài điểm, vẽ từ công thức](/content/img/doc-trajectory-figure8.svg)

### Công thức

Đặt $s = 2\pi t / T$. Khi thời gian $t$ chạy từ 0 tới $T$ thì $s$ đi hết một vòng.

$$x = A \sin s, \quad y = \frac{A}{2} \sin 2s$$

- $A$: nửa bề rộng của đường, m.
- $T$: thời gian chạy một vòng, s.
- $x, y$: vị trí trên bản đồ, m.

Vận tốc là tốc độ thay đổi của vị trí, gia tốc là tốc độ thay đổi của vận tốc. Toán gọi đó là **đạo hàm**. Với $w = 2\pi / T$:

$$v_x = A w \cos s, \quad v_y = A w \cos 2s$$

$$a_x = -A w^2 \sin s, \quad a_y = -2 A w^2 \sin 2s$$

Ở đây $a_x, a_y$ theo trục bản đồ. Muốn ra số IMU sẽ đo, ta đổi sang [trục xe](thuat-ngu:truc-xe).

Hướng xe và tốc độ quay:

$$\theta = atan2(v_y, v_x), \quad \omega = \frac{v_x a_y - v_y a_x}{v_x^2 + v_y^2}$$

- $\theta$: xe chạy về đâu thì đầu quay về đó.
- $\omega$: tốc độ quay, rad/s. Đây là thứ con quay đo.

### Ví dụ tính bằng số

Lấy $A = 50$ m và $T = 60$ s, khi đó $w \approx 0.105$ và $A w \approx 5.24$ m/s.

- Lúc $t = 0$: xe ở gốc, $v_x = v_y = 5.24$ m/s, nên đầu xe chỉ về Đông Bắc ($45^{\circ}$). Gia tốc bằng 0.
- Lúc $t = 15$ s: xe ở điểm xa nhất bên phải, $x = 50$, $y = 0$. $v_x = 0$, $v_y = -5.24$: xe đi về Nam. $a_x \approx -0.55$ m/s², kéo xe quay về phía Tây.

<details>
<summary>Phần nâng cao</summary>

Vì sao tính bằng đạo hàm mà không lấy hiệu hai điểm liền nhau? Hiệu hai điểm chỉ cho giá trị trung bình trong một khoảng, lệch một chút so với giá trị tại đúng thời điểm đó. Lỗi nhỏ này cộng dồn qua hàng nghìn mẫu sẽ lẫn vào sai số mà ta muốn đo.

Hàm $atan2$ trả góc trong khoảng từ $-\pi$ tới $\pi$. Khi xe quay qua ranh giới, góc nhảy đột ngột. Lệnh `unwrap` cộng hoặc trừ $2\pi$ để góc liên tục.

</details>

## Thử ngay

```tuong-tac
trajectory
```

- Kéo thanh thời gian tới giữa một vòng cua: mũi tên gia tốc chỉ vào phía trong cua.
- Tìm chỗ xe chạy nhanh nhất. Gợi ý: xem điểm hai nhánh cắt nhau.
- Xem tốc độ quay đổi dấu khi xe chuyển từ cánh phải sang cánh trái.

## Trong dự án này

File `generate_trajectory_2d.m` tính đường thật ở đúng tần số của IMU. Ngoài hình số 8, nó còn có đường tròn và đường thẳng để thử. Kích thước và tốc độ là nhóm tự chọn, không lấy từ tài liệu nào. Đường này trơn và lý tưởng: xe thật còn phanh gấp, dừng đèn đỏ, xóc.

```ma-nguon
file:generate_trajectory_2d.m
```

## Tham số cần lưu ý

```tham-so
half_width_m
lap_time_s
duration_s
seed
```

[Seed](thuat-ngu:seed) không đổi hình đường đi, nó chỉ đổi nhiễu của cảm biến.

## Câu hỏi hay gặp

**Thuật toán có biết đường là số 8 không?** Không. Nó chỉ thấy số đo IMU và GPS.

**Đổi đường khác thì kết quả có đổi không?** Có. Cua gắt hơn thì gia tốc lớn hơn, sai góc hướng ảnh hưởng nhiều hơn. Con số trên trang [Chấm điểm](/documentation/cham-diem) chỉ đúng cho đường đang dùng.

**Vì sao không dùng dữ liệu thật?** Dữ liệu thật không cho đáp án chính xác tuyệt đối. Kiểm chứng bằng dữ liệu thật là việc làm sau.

**Đường thẳng thì sao?** Xe không quay, nên thuật toán khó biết hướng nhầm hay không chỉ từ IMU. Hướng phải suy từ chuỗi điểm GPS.

## Nguồn

- Công thức đường, kích thước và thời gian một vòng: nhóm tự chọn, chưa có nguồn.
- Đạo hàm và $atan2$: toán cơ bản.
