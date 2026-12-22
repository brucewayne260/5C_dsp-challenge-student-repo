# Hệ trục và trạng thái của xe

**Nói ngắn gọn:** muốn nói xe đang ở đâu thì phải chọn trước hai hướng để đo. Dự án dùng hai bộ hướng: một bộ gắn với bản đồ, một bộ gắn với xe. IMU đo theo xe, còn kết quả cần theo bản đồ, nên phải đổi qua lại.

## Ví dụ đời thường

Bạn chỉ đường cho bạn mình: "rẽ trái". Trái là trái của người đang đi, họ quay đầu thì "trái" cũng đổi theo. Còn khi nói "đi về phía Bắc" thì hướng đó không phụ thuộc ai đang quay mặt về đâu. "Trái, phải" là [trục xe](thuat-ngu:truc-xe). "Đông, Bắc" là [trục bản đồ](thuat-ngu:truc-ban-do).

## Lý thuyết

### Hai bộ trục

![Hình minh họa: trục bản đồ cố định và trục xe quay theo đầu xe một góc theta](/content/img/doc-frames-two-frames.svg)

- Trục bản đồ: $x$ chỉ về Đông, $y$ chỉ về Bắc.
- Trục xe: $x$ chỉ về phía trước xe, $y$ chỉ sang trái.
- [Góc hướng](thuat-ngu:goc-huong) $\theta$: góc từ trục $x$ bản đồ tới đầu xe, quay ngược chiều kim đồng hồ là dương.

### Trạng thái

**Trạng thái** là danh sách những con số đủ để mô tả xe tại một thời điểm. Ở đây có năm số:

$$s = [\theta, v_x, v_y, x, y]$$

- $\theta$: góc hướng, đơn vị radian.
- $v_x, v_y$: vận tốc theo hướng Đông và hướng Bắc, m/s.
- $x, y$: vị trí trên bản đồ, m.

Thuật toán đi tìm năm số này ở mỗi lần có GPS.

### Đổi từ trục xe sang trục bản đồ

IMU báo gia tốc $(a_x, a_y)$ theo trục xe. Để cộng vào vận tốc trên bản đồ, ta xoay mũi tên đó một góc $\theta$:

$$a_E = \cos\theta \cdot a_x - \sin\theta \cdot a_y$$

$$a_N = \sin\theta \cdot a_x + \cos\theta \cdot a_y$$

- $a_x$: gia tốc hướng trước xe. $a_y$: gia tốc sang trái.
- $a_E$: phần gia tốc theo hướng Đông (E là East). $a_N$: theo hướng Bắc (N là North).

Ví dụ: đầu xe đang chỉ về Bắc, tức $\theta = 90^{\circ}$, nên $\cos\theta = 0$ và $\sin\theta = 1$. Xe tăng tốc về phía trước 2 m/s²: $a_x = 2$, $a_y = 0$. Thay vào được $a_E = 0$, $a_N = 2$. Đúng như ta nghĩ: xe tăng tốc về phía Bắc.

Ví dụ thứ hai: cùng hướng đó, xe ôm cua sang trái với $a_x = 0$, $a_y = 3$. Ta được $a_E = -3$, $a_N = 0$: gia tốc hướng về Tây, đúng là bên trái của người đang đi lên Bắc.

<details>
<summary>Phần nâng cao</summary>

Viết gọn bằng ma trận quay:

$$R(\theta) = [\cos\theta, -\sin\theta ; \sin\theta, \cos\theta]$$

Đổi từ xe sang bản đồ là nhân với $R(\theta)$. Đổi ngược lại là nhân với $R(\theta)^{\top}$ (ma trận chuyển vị), vì xoay ngược một góc chính là phép ngược của xoay.

Góc có một chỗ dễ sai: $179^{\circ}$ và $-179^{\circ}$ chỉ cách nhau $2^{\circ}$, nhưng trừ thẳng lại ra $358^{\circ}$. Mỗi khi so hai góc, mã nguồn dùng $atan2(\sin d, \cos d)$ để đưa hiệu $d$ về trong khoảng nửa vòng. Trong dữ liệu, $\theta$ được giữ liên tục, nên có thể lớn hơn $\pi$.

</details>

## Thử ngay

```tuong-tac
rotate-frame
```

- Để đầu xe chỉ về Đông rồi xem: hai cách đọc mũi tên cho cùng số.
- Mũi tên gia tốc gắn với xe, nên nó quay theo xe. Quay xe từ $0^{\circ}$ tới $90^{\circ}$: số theo trục xe giữ nguyên, hai số theo trục bản đồ đổi chỗ cho nhau và một số đổi dấu.
- Quay xe tới $180^{\circ}$: số theo trục bản đồ đổi dấu.

## Trong dự án này

Phép xoay này xuất hiện ở ba chỗ: lúc tạo số đo IMU (đổi từ bản đồ sang xe), lúc cộng dồn IMU và lúc tính độ lệch của dây IMU. Đoạn dưới là đường "Chỉ dùng IMU", nơi phép xoay được viết rõ nhất.

```ma-nguon
file:imu_only_2d.m
```

Bản cơ bản chỉ làm trên mặt phẳng. Ra không gian ba chiều, một góc $\theta$ không còn đủ, xem trang [Mở rộng 3D](/documentation/mo-rong-3d).

## Tham số cần lưu ý

Trang này không có tham số chỉnh được. Điều cần nhớ là quy ước: nếu dữ liệu của nhóm khác đo $\theta$ theo chiều kim đồng hồ từ hướng Bắc, hay đặt trục $y$ sang phải, thì phải đổi trước khi đưa vào.

```tham-so
prior_theta_sigma
```

## Câu hỏi hay gặp

**Vì sao `ax`, `ay` đo theo trục xe?** Vì IMU gắn chặt vào thân xe, nó quay cùng xe.

**Sai góc hướng một chút thì sao?** Gia tốc bị xoay sai, vận tốc cộng dồn lệch dần sang ngang, rồi vị trí lệch nhanh hơn nữa.

**Vì sao trạng thái có vận tốc, GPS đâu có đo vận tốc?** IMU đo sự thay đổi vận tốc. Muốn dùng được nó phải biết vận tốc đang là bao nhiêu. Thuật toán suy ra vận tốc từ các điểm GPS liền nhau.

**Sao không dùng độ cho dễ đọc?** Công thức đạo hàm và hàm lượng giác trong MATLAB dùng radian. Khi hiện cho người đọc, ta mới đổi sang độ.

## Nguồn

- Quy ước hai hệ trục là do nhóm chọn, ghi trong `metadata.json`.
- Phép quay trên mặt phẳng là toán cơ bản, không cần nguồn riêng.
