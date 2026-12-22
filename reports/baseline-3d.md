# Baseline: dữ liệu → toán → thuật toán

## Tóm tắt 30 giây

- **Bài toán:** đoán đường đi của một chiếc xe từ hai cảm biến có sai số: **IMU** (đo gia tốc và tốc độ quay, 100 lần/giây) và **GPS** (đo vị trí, 1 lần/giây).
- **Dữ liệu baseline:** giả lập, nên biết trước đường đi thật để chấm điểm. Xe chạy hình số 8 trong 120 giây. IMU có 5 loại sai số, GPS có 4 loại lỗi, chia thành 4 kịch bản từ dễ đến khó.
- **Toán:** mỗi giây là một ẩn số (hướng, vị trí, vận tốc). Mỗi số đo là một ràng buộc. Tìm ẩn số làm **tổng bình phương độ lệch** nhỏ nhất, gọi là factor graph hay bình phương tối thiểu phi tuyến.
- **Thuật toán baseline:** factor graph **đơn giản nhất**: coi IMU không có bias, không chống GPS báo sai, giải bằng Levenberg–Marquardt.
- **Kết quả:** IMU lý tưởng thì gần như hoàn hảo. IMU thật (giá rẻ) thì sai 27–43 m, **còn tệ hơn dùng GPS một mình** (6.6–9 m). Đây là mốc mà thuật toán mới phải vượt.

---

## 1. Dữ liệu

### 1.1 Dữ liệu mô tả gì

| | |
|---|---|
| Chuyển động | Xe chạy đường hình số 8, rộng 200 m × cao 100 m, đường phẳng |
| Thời gian | 120 s: đứng yên 5 s → tăng tốc 5 s → chạy ~1.75 vòng → giảm tốc 5 s → đứng yên 5 s |
| Quãng đường, tốc độ | ~1 067 m, 25–53 km/h khi chạy, ôm cua tới 19 °/s |
| Đáp án | Vị trí, vận tốc, hướng thật tại mọi thời điểm (100 lần/giây), chỉ dùng để chấm điểm |

### 1.2 Dữ liệu được sinh ra thế nào (3 bước)

```
Đường đi thật  ──►  IMU đo được (thật + 5 loại sai số)     100 lần/giây
               └─►  GPS đo được (thật + 4 loại lỗi)         1 lần/giây
```

1. **Đường đi thật:** vị trí theo công thức số 8, `p(s) = [A·sin s, (A/2)·sin 2s, 0]` với A = 100 m.
   Vận tốc, gia tốc là đạo hàm. Hướng xe (yaw) theo hướng chạy; roll/pitch theo độ nghiêng thân xe khi vào cua, phanh.
2. **IMU:** tính số đo lý tưởng từ chuyển động thật, rồi cộng 5 loại sai số (mục 1.3).
3. **GPS:** lấy vị trí ăng-ten thật, cộng nhiễu, thỉnh thoảng cộng lỗi lớn, bỏ các giây mất sóng.

### 1.3 Các loại tham số

**IMU: 5 loại sai số** (giá trị của IMU giá rẻ):

| Loại sai số | Ý nghĩa | Gia tốc kế | Con quay |
|---|---|---|---|
| Bias cố định | Luôn đo lệch một lượng | 0.10–0.20 m/s² | 0.20–0.30 °/s |
| Nhiễu trắng | Rung ngẫu nhiên từng mẫu | σ ≈ 0.04 m/s² | σ ≈ 0.05 °/s |
| Bias trôi (random walk) | Bias lang thang dần | rất nhỏ | rất nhỏ |
| Bias dao động chậm (Gauss–Markov) | Bias lên xuống quanh 0, chu kỳ ~100 s | 0.001 m/s² | 0.003 °/s |
| Sai tỉ lệ + lệch trục | Đo 1.000 thành 1.005; trục lệch 0.5° | 0.5 % / 0.5° | 0.5 % / 0.5° |

**GPS: 4 loại lỗi, cộng lệch ăng-ten:**

| Loại | Giá trị | Ý nghĩa |
|---|---|---|
| Nhiễu trắng | 1.5 m ngang, 3.0 m cao | Nhảy ngẫu nhiên mỗi lần đo |
| Nhiễu trôi chậm | 1.0 m ngang, 2.0 m cao, kéo dài ~30 s | Lệch từ từ; lấy trung bình không khử được |
| Báo sai (outlier) | 3 % số lần, lệch 15–40 m | Như tín hiệu dội từ nhà cao tầng |
| Mất sóng | Giây 40–55 | Như xe vào hầm |
| Lệch ăng-ten | 30 cm phía trước, 50 cm phía trên IMU | GPS đo vị trí ăng-ten, không phải IMU |

Tổng nhiễu GPS mỗi trục ngang ≈ √(1.5² + 1.0²) ≈ **1.8 m**.

**Tham số chung:** IMU 100 Hz, GPS 1 Hz, hai cảm biến chung đồng hồ. Seed ngẫu nhiên cố định, nên ai chạy lại cũng ra đúng một bộ dữ liệu.

### 1.4 Bốn kịch bản

| Kịch bản | IMU | GPS báo sai | Mất GPS | Kiểm tra điều gì |
|---|---|---|---|---|
| Lý tưởng | Không sai số | 0 % | Không | Code có đúng không |
| **Chính** | Giá rẻ | 3 % | 15 s | Trường hợp thực tế |
| Đường hầm | Giá rẻ | 3 % | 30 s | Chịu được mất sóng lâu không |
| Nhiều lỗi GPS | Giá rẻ | 10 % | Không | Chống được GPS báo sai không |

### 1.5 Thuật toán nhận gì, trả gì

| | Nội dung |
|---|---|
| **Đầu vào** | IMU: 12 001 mẫu × (3 gia tốc [m/s²] + 3 tốc độ quay [rad/s]) |
| | GPS: 90–121 lần đo (tùy kịch bản) × (vị trí [m] + vận tốc [m/s]) |
| | Thông số cảm biến: độ nhiễu, vị trí ăng-ten |
| **Đầu ra** | Mỗi giây: vị trí, vận tốc, hướng (roll, pitch, yaw) |
| **Chấm điểm** | So với đáp án. Chỉ số chính: **RMSE vị trí ngang** (mặt đất, Đông–Bắc) |

**Dữ liệu kịch bản chính.** Đường xanh lá là đường thật, chấm xanh là GPS, vòng cam là GPS báo sai, đoạn đen là lúc mất sóng.
Đường đỏ đứt là vị trí tính chỉ bằng IMU: lệch 3.9 km sau 2 phút.

![Dữ liệu kịch bản chính](BASELINE_img/S2_du_lieu_ban_do.png)

**6 kênh IMU:** xanh nhạt là số đo, đen là giá trị thật. Khoảng lệch cố định giữa hai đường (rõ nhất ở gia tốc z, con quay x) chính là bias.

![Tín hiệu IMU](BASELINE_img/S2_du_lieu_imu.png)

---

## 2. Nền tảng toán học

### 2.1 Hệ tọa độ và hướng

- **Hệ thế giới ENU:** x = Đông, y = Bắc, z = Lên, đơn vị mét, gốc tại điểm xuất phát.
- **Hệ thân xe:** x = phía trước, y = bên trái, z = lên trên. IMU đo trong hệ này.
- **Ma trận quay R** đổi vector từ hệ thân sang hệ thế giới: `v_ENU = R · v_thân`, với `R = Rz(yaw) · Ry(pitch) · Rx(roll)`.

### 2.2 Cảm biến đo gì (mô hình đo)

```
Gia tốc kế:   f = Rᵀ (a − g) + b_a + n_a        g = [0, 0, −9.81] m/s²
Con quay:     ω̃ = ω + b_g + n_g
GPS:          z = p + R·ℓ + n_GPS  (+ outlier)    ℓ = vị trí ăng-ten trong hệ thân
```

- a: gia tốc thật, p: vị trí, b: bias, n: nhiễu.
- Gia tốc kế đo **lực riêng** (gia tốc trừ trọng lực), nên xe đứng yên vẫn đo +9.81 ở trục z.

Hai mô hình bias thay đổi theo thời gian:

```
Random walk:      b(k) = b(k−1) + w                       → lệch chuẩn tăng theo √t
Gauss–Markov:     b(k) = φ·b(k−1) + w,   φ = e^(−Δt/τ)     → dao động quanh 0, "nhớ" khoảng τ giây
Nhiễu mỗi mẫu:    σ_mẫu = mật độ nhiễu × √(tần số)
```

### 2.3 Tích phân IMU (dẫn đường quán tính)

Từ hướng, vận tốc, vị trí ở bước k, tính bước k+1 (Δt = 0.01 s):

```
R(k+1) = R(k) · Exp(ω̃ Δt)                         quay thêm một góc nhỏ
a      = R(k) · f + g                              đổi gia tốc về ENU, cộng lại trọng lực
v(k+1) = v(k) + a Δt
p(k+1) = p(k) + v(k) Δt + ½ a Δt²
```

**Vì sao IMU trôi:** bias b bị tích phân hai lần, nên `sai số vị trí ≈ ½·b·t²`.
Với b = 0.2 m/s² và t = 120 s thì sai ~1.4 km. Bias con quay còn làm hướng lệch dần, khiến trọng lực bị "chiếu nhầm" sang phương ngang.

### 2.4 Preintegration: gộp 100 mẫu IMU giữa hai mốc thành một

Giữa mốc i và mốc j (cách nhau T = 1 s), cộng dồn 100 mẫu IMU trong **hệ thân tại mốc i**, ra ba đại lượng ΔR, Δv, Δp.
Chúng chỉ phụ thuộc số đo, không phụ thuộc trạng thái. Từ đó dự đoán mốc j:

```
R_j = R_i · ΔR
v_j = v_i + g·T + R_i · Δv
p_j = p_i + v_i·T + ½·g·T² + R_i · Δp
```

Kèm theo là **covariance Σ_IMU** (9×9), tính bằng cách lan truyền nhiễu từng mẫu: `P ← A·P·Aᵀ + B·Q·Bᵀ`. Nó cho biết nên tin bản tóm tắt này đến đâu.

### 2.5 Factor graph = bình phương tối thiểu phi tuyến

**Ẩn số:** trạng thái tại mỗi mốc `x_k = (R_k, p_k, v_k)`, k = 0…120.

**Ràng buộc (factor) và độ lệch (residual):**

| Factor | Residual: "số đo nói" trừ "trạng thái đang đoán" | Độ tin cậy |
|---|---|---|
| Ban đầu (prior) | `x_0 − x_0,biết trước` | σ: 1–2°, 0.1 m, 0.05 m/s |
| IMU (mốc i → j) | `[ Log(ΔRᵀ R_iᵀ R_j) ;  R_iᵀ(v_j − v_i − gT) − Δv ;  R_iᵀ(p_j − p_i − v_iT − ½gT²) − Δp ]` | Σ_IMU |
| GPS (mốc k) | `p_k − z_k` | σ = 1.8 m ngang, 3.6 m cao |

**Hàm mục tiêu:** tổng bình phương mọi residual, mỗi cái chia cho độ tin cậy của nó:

```
J(X) = ½ Σ rᵀ Σ⁻¹ r            X* = argmin J(X)
```

Nếu nhiễu là Gauss thì X* chính là đường đi **có xác suất cao nhất** khi đã biết mọi số đo (ước lượng MAP).
Ví dụ một chiều: IMU nói xe đi 1 m, GPS nói 1.2 m, hai nguồn tin ngang nhau thì đáp án là 1.1 m.

**Cách giải (Levenberg–Marquardt):** tuyến tính hóa quanh nghiệm hiện tại, giải hệ tuyến tính, cập nhật, rồi lặp:

```
(Jᵀ J + λ·diag(Jᵀ J)) · Δx = −Jᵀ r          J: ma trận đạo hàm (Jacobian), λ: "phanh"
p ← p + δp,   v ← v + δv,   R ← R · Exp(δθ)  hướng cập nhật bằng phép quay, không cộng thẳng
```

Bước tốt thì giảm λ (đi nhanh như Gauss–Newton); bước tệ thì tăng λ (bước nhỏ, an toàn).

### 2.6 Chấm điểm

```
RMSE ngang = √( trung bình của (lệch Đông² + lệch Bắc²) )      tính tại 121 mốc, mỗi giây một mốc
```

Ngoài ra còn tính: RMSE 3D, sai số lớn nhất, RMSE trong đoạn mất GPS, RMSE vận tốc, RMSE roll/pitch/yaw.
Hai mốc so sánh: **chỉ dùng GPS** và **chỉ dùng IMU**.

---

## 3. Thuật toán baseline

### 3.1 Là gì

Factor graph **tối giản**, đúng như mục 2.5:

| | |
|---|---|
| Ẩn số | 121 mốc × 9 số (hướng 3, vị trí 3, vận tốc 3) = 1 089 ẩn |
| Factor | 1 ban đầu + 120 IMU + ~105 GPS |
| Bộ giải | Levenberg–Marquardt, Jacobian tính bằng sai phân số |

**Bỏ qua những gì** (mỗi điểm là một hướng cải tiến):

1. **Bias IMU:** coi IMU không lệch. Đây là chỗ yếu nhất.
2. **GPS báo sai:** tin mọi lần đo như nhau.
3. **Lệch ăng-ten:** coi GPS đo đúng vị trí IMU.
4. **Nhiễu GPS trôi chậm:** coi nhiễu GPS độc lập từng giây.
5. **Vận tốc GPS:** không dùng.
6. **Trạng thái ban đầu:** lấy từ đáp án, không tự ước lượng.

### 3.2 Xử lý dữ liệu từng bước

```
Đọc IMU, GPS → đổi vĩ/kinh độ sang mét (ENU)
   → Chọn 121 mốc, mỗi giây một mốc, trùng thời điểm có GPS
   → Preintegration: gộp 100 mẫu IMU mỗi khoảng (quay: trung điểm; gia tốc: hình thang) + covariance
   → Dựng graph dần: thêm 10 mốc (đoán vị trí bằng IMU), giải 8 vòng, lặp lại
   → Giải toàn bộ lần cuối (tối đa 30 vòng)
   → So với đáp án → RMSE
```

### 3.3 Kết quả

Sai số vị trí ngang (RMSE, mét):

| Kịch bản | Chỉ dùng GPS | Chỉ dùng IMU | **Thuật toán baseline** | Lúc mất GPS |
|---|---|---|---|---|
| Lý tưởng | 2.46 | 0.003 | **0.003** | – |
| Chính | 6.63 | 1 674 | **29.39** | 34.60 |
| Đường hầm | 7.11 | 1 674 | **43.19** | 74.37 |
| Nhiều lỗi GPS | 9.03 | 1 674 | **27.12** | – |

Với IMU giá rẻ, hướng xe sai 16–18° và RMSE 3D tới 77–99 m (phần lớn là sai theo chiều cao).

![Kết quả thuật toán baseline trên kịch bản chính](BASELINE_img/S2_fg_simple_ban_do.png)

*Kịch bản chính: đường đỏ (baseline) lệch xa đường thật (xanh lá), xa hơn cả các chấm GPS.*

### 3.4 Ba điều cần nói khi thuyết trình

1. **IMU giá rẻ → baseline còn tệ hơn GPS 3–6 lần.** Nguyên nhân: coi IMU không có bias, nên tin tuyệt đối vào số đo đang lệch.
   Factor IMU tự tin tới mức bias tương đương ~50–60 lần độ lệch chuẩn mỗi giây, nên GPS không kéo lại được.
2. **IMU lý tưởng → 3 mm, nhưng không phải nhờ thuật toán giỏi.** Kết quả trùng đúng với "chỉ dùng IMU": bộ giải dừng sau 1 vòng.
   Quỹ đạo tích phân IMU vốn đã đúng sẵn khi IMU không sai và trạng thái đầu lấy từ đáp án.
3. **Mất GPS càng lâu càng tệ:** mất 15 s sai 35 m, mất 30 s sai 74 m trong đoạn mất sóng.

**Muốn vượt baseline**, theo thứ tự hiệu quả:
- ước lượng bias IMU (thêm vào ẩn số);
- chống GPS báo sai (kernel bền vững như Huber);
- bù lệch ăng-ten;
- mô hình hóa phần nhiễu GPS trôi chậm.
