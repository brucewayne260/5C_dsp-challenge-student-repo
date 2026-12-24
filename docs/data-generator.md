# Bộ sinh dữ liệu mô phỏng IMU và GPS

Tài liệu này mô tả cách mã trong dự án tạo ra dữ liệu giả cho bài toán kết hợp IMU và GPS: một đường đi thật mà ta biết từng điểm, rồi số đo IMU và GPS có nhiễu tính từ đường đó. Vì biết đáp án, ta chấm được thuật toán sai bao nhiêu.

## 1. Nguyên lý chung

### 1.1. Vì sao phải mô phỏng

Muốn biết một thuật toán dẫn đường đúng đến đâu, ta phải so kết quả của nó với vị trí thật của xe. Xe ngoài đời không cho vị trí thật chính xác. Vì vậy ta làm ngược lại: chọn trước đường đi, tính xem cảm biến lý tưởng sẽ đo gì, rồi cộng sai số giống cảm biến thật. Đường đi chọn trước là đáp án.

Bộ sinh còn cho ta chỉnh từng loại sai số riêng (nhiễu trắng, độ lệch cố định, mất GPS, GPS báo sai) để xem từng loại ảnh hưởng ra sao. Cách làm này giống cách mô phỏng IMU của Woodman: lấy tín hiệu lý tưởng rồi cộng các quá trình nhiễu, gồm một độ lệch cố định và nhiễu trắng Gauss (Woodman 2007, mục 7.1, trang 28).

### 1.2. Chuỗi tính

Với bản 2D (phần chính của tài liệu), thứ tự tính như sau:

1. Chọn dãy thời gian $t_k = k / f_{IMU}$, với $k = 0, 1, \dots, N$ và $N = \mathrm{round}(T_d \cdot f_{IMU})$.
2. Từ công thức của đường đi, tính tại mỗi $t_k$: vị trí, vận tốc, gia tốc, góc hướng, tốc độ quay. Đây là **đường thật**.
3. Đổi gia tốc từ trục bản đồ sang trục xe. Đó là số đo IMU lý tưởng.
4. Cộng nhiễu trắng vào số đo IMU. Cộng thêm độ lệch cố định nếu bật.
5. Chọn các thời điểm GPS: cứ $f_{IMU}/f_{GPS}$ mẫu IMU lấy một mẫu. Lấy vị trí thật tại đó và cộng nhiễu trắng.
6. Nếu bật lỗi: một số số đọc GPS bị đẩy đi xa, và các số đọc GPS trong đoạn mất tín hiệu bị bỏ.
7. Ghi bốn file: `imu.csv`, `gps.csv`, `ground_truth.csv`, `metadata.json`.

Mã giả:

```text
function make_dataset(cfg):
    t     <- (0 .. round(duration*imu_hz)) / imu_hz   # mốc thời gian IMU
    truth <- trajectory(cfg.trajectory, t)            # x, y, vx, vy, theta,
                                                      # omega, ax, ay
    # nhiễu trắng, luồng ngẫu nhiên 1 (seed)
    imu   <- truth.(ax, ay, omega) + sigma_imu * randn(seed)
    idx   <- every (imu_hz / gps_hz)-th sample of t   # GPS rơi vào mẫu IMU
    # nhiễu trắng, luồng 2 (seed + 1)
    gps   <- truth.(x, y)[idx] + sigma_gps * randn(seed + 1)
    if faults enabled:                                # mặc định tắt
        imu <- imu + constant offsets
        gps <- some fixes moved far away              # luồng 3 (seed + 2)
        gps <- remove fixes inside the outage interval
    write imu.csv, gps.csv, ground_truth.csv, metadata.json
```

### 1.3. Hạt giống ngẫu nhiên và khả năng chạy lại

Mọi số ngẫu nhiên lấy từ bộ sinh Mersenne Twister của MATLAB (`mt19937ar`). Mỗi nguồn ngẫu nhiên có luồng riêng, đặt theo cùng một số gốc $seed$:

| Luồng | Seed | Dùng cho |
|---|---|---|
| IMU | $seed$ | nhiễu của `ax`, `ay`, `gyro` |
| GPS | $seed + 1$ | nhiễu của `x`, `y` |
| Lỗi GPS | $seed + 2$ (lấy phần dư khi chia cho $2^{32}$) | chọn số đọc GPS bị sai |

Hai điều rút ra:

- Cùng $seed$ và cùng tham số thì ra đúng cùng số trên cùng phiên bản MATLAB.
- Luồng riêng nghĩa là đổi tần số IMU thì nhiễu GPS không đổi, và bật lỗi GPS thì nhiễu của IMU và GPS không đổi.

Mặc định $seed = 42$.

Trong mã: `src/data_generator/baseline/make_dataset_2d.m` (hàm `make_dataset_2d`, `add_faults`), `src/data_generator/baseline/generate_trajectory_2d.m`, `generate_imu_2d.m`, `generate_gps_2d.m`.

## 2. Hệ trục và trạng thái 2D

### 2.1. Hai hệ trục

- **Trục bản đồ** (navigation frame): $x$ chỉ về Đông, $y$ chỉ về Bắc. Vị trí và vận tốc của xe được ghi theo hệ này.
- **Trục xe** (body frame): $x$ chỉ về phía trước xe, $y$ chỉ sang trái. IMU gắn chặt vào xe nên gia tốc kế và con quay đo theo hệ này.
- **Góc hướng** $\theta$: góc từ trục $x$ bản đồ đến đầu xe, quay ngược chiều kim đồng hồ là dương, đơn vị radian.

Quy ước này được ghi trong `metadata.json` (mục 9).

### 2.2. Trạng thái

Mỗi thời điểm xe có năm số:

$$s = [\theta,\; v_x,\; v_y,\; x,\; y] \tag{1}$$

Đường thật còn có thêm tốc độ quay $\omega$ (rad/s) và hai gia tốc theo trục xe.

### 2.3. Ma trận quay

Đổi một vectơ từ trục xe sang trục bản đồ là nhân với ma trận quay:

$$R(\theta) = \begin{pmatrix} \cos\theta & -\sin\theta \\ \sin\theta & \cos\theta \end{pmatrix} \tag{2}$$

Đổi ngược lại (từ bản đồ sang xe) là nhân với $R(\theta)^{\top}$. Bộ sinh dùng chiều ngược này để biến gia tốc bản đồ thành số đo IMU lý tưởng (công thức 11).

Góc $\theta$ được giữ liên tục (hàm `unwrap`), nên có thể lớn hơn $\pi$ khi xe quay nhiều vòng.

Trong mã: `src/data_generator/baseline/generate_trajectory_2d.m` (các dòng tính `theta`, `truth.ax`, `truth.ay`).

## 3. Quỹ đạo chuẩn

Hàm `generate_trajectory_2d(traj, t)` nhận ba loại đường, chọn bằng `traj.type` (trên trang web: `path_type`): `figure8`, `circle`, `line`. Mọi đạo hàm viết sẵn bằng công thức, không lấy hiệu hai điểm liền nhau.

Ký hiệu:

- $A$: nửa bề rộng, mét (`half_width_m`).
- $T$: thời gian đi một vòng, giây (`lap_time_s`).
- $w = 2\pi / T$ và $s = w\,t$ (rad).

$$w = \frac{2\pi}{T}, \qquad s = w\,t \tag{3}$$

### 3.1. Hình số 8 (`figure8`)

Vị trí:

$$x = A \sin s, \qquad y = \frac{A}{2} \sin 2s \tag{4}$$

Vận tốc (đạo hàm một lần theo $t$):

$$v_x = A w \cos s, \qquad v_y = A w \cos 2s \tag{5}$$

Gia tốc theo trục bản đồ (đạo hàm hai lần):

$$a_{x}^{map} = -A w^{2} \sin s, \qquad a_{y}^{map} = -2 A w^{2} \sin 2s \tag{6}$$

Với $A = 50$ m và $T = 60$ s: $w \approx 0.1047$ rad/s và $A w \approx 5.236$ m/s. Tốc độ $\sqrt{v_x^2 + v_y^2}$ thay đổi trong một vòng, từ khoảng $0.66\,A w \approx 3.46$ m/s đến $\sqrt{2}\,A w \approx 7.40$ m/s. Hai số này suy ra từ công thức (5): $v^2/(A w)^2 = \cos^2 s + \cos^2 2s$.

### 3.2. Hình tròn (`circle`)

$$x = A \sin s, \qquad y = A\,(1 - \cos s) \tag{7}$$

$$v_x = A w \cos s, \quad v_y = A w \sin s, \quad a_x^{map} = -A w^2 \sin s, \quad a_y^{map} = A w^2 \cos s \tag{8}$$

Đường tròn bán kính $A$, tâm $(0, A)$, xe chạy đều với tốc độ $A w$ và tốc độ quay luôn bằng $w$.

### 3.3. Đường thẳng (`line`)

$$x = A s, \qquad y = \frac{A}{2} s, \qquad v_x = A w, \quad v_y = \frac{A}{2} w, \quad a_x^{map} = a_y^{map} = 0 \tag{9}$$

Xe đi thẳng đều, không quay, hướng không đổi ($\theta = \mathrm{atan2}(1/2, 1)$).

Tên đường khác với ba tên trên làm hàm báo lỗi.

### 3.4. Góc hướng, tốc độ quay, gia tốc theo trục xe

Cho cả ba loại đường, từ vận tốc và gia tốc bản đồ:

$$\theta = \mathrm{atan2}(v_y, v_x) \;\;(\text{rồi } \mathrm{unwrap}), \qquad \omega = \frac{v_x\,a_y^{map} - v_y\,a_x^{map}}{v_x^2 + v_y^2} \tag{10}$$

Gia tốc theo trục xe là gia tốc bản đồ xoay ngược một góc $\theta$:

$$\begin{pmatrix} a_x \\ a_y \end{pmatrix} = R(\theta)^{\top} \begin{pmatrix} a_x^{map} \\ a_y^{map} \end{pmatrix} = \begin{pmatrix} \cos\theta\, a_x^{map} + \sin\theta\, a_y^{map} \\ -\sin\theta\, a_x^{map} + \cos\theta\, a_y^{map} \end{pmatrix} \tag{11}$$

Hai số $a_x$ (gia tốc về phía trước) và $a_y$ (gia tốc sang trái) là thứ gia tốc kế sẽ đo được trong bản 2D.

### 3.5. Dãy thời gian

$$t_k = \frac{k}{f_{IMU}}, \qquad k = 0, 1, \dots, \mathrm{round}(T_d \cdot f_{IMU}) \tag{12}$$

Mặc định $T_d = 60$ s và $f_{IMU} = 50$ Hz cho 3001 mẫu, cách nhau 0.02 s. Thời gian chạy (`duration_s`) và thời gian một vòng (`lap_time_s`) là hai tham số riêng: chạy 60 s với một vòng 60 s thì xe đi đúng một vòng.

Trong mã: `src/data_generator/baseline/generate_trajectory_2d.m` (hàm `generate_trajectory_2d`), `src/data_generator/baseline/make_dataset_2d.m` (dãy `t`).

## 4. Tín hiệu IMU sạch

### 4.1. Gia tốc kế

Trong bản 2D, xe chạy trên mặt phẳng nằm ngang nên không có thành phần trọng lực trong số đo. Lực riêng (specific force) bằng đúng gia tốc theo trục xe ở công thức (11):

$$a_x^{\text{sạch}} = a_x, \qquad a_y^{\text{sạch}} = a_y \tag{13}$$

Ở bản 3D (mục 10) thì khác: gia tốc kế đo cả trọng lực.

### 4.2. Con quay

Con quay đo tốc độ quay của xe quanh trục thẳng đứng:

$$\omega^{\text{sạch}} = \omega \tag{14}$$

với $\omega$ ở công thức (10), đơn vị rad/s. Dấu dương là quay ngược chiều kim đồng hồ.

### 4.3. Lấy mẫu

IMU đọc cùng nhịp với dãy $t_k$ ở công thức (12). Số đo không bị làm tròn (lượng tử hoá) và không có trễ. Các hiệu ứng này không được mô phỏng.

Trong mã: `src/data_generator/baseline/generate_imu_2d.m` (các trường `truth.ax`, `truth.ay`, `truth.omega` được cộng nhiễu ở bước sau).

## 5. Nhiễu IMU

### 5.1. Nhiễu trắng

Nhiễu trắng (white noise) có ba đặc điểm: trung bình bằng 0, mẫu này không liên quan mẫu trước, độ lớn điển hình không đổi. Trong bộ sinh, mỗi mẫu cộng một số ngẫu nhiên theo phân bố Gauss, độc lập giữa các mẫu và giữa ba kênh:

$$m = g + n, \qquad n \sim \mathcal{N}(0, \sigma^2) \tag{15}$$

với $m$ là số đo, $g$ là giá trị sạch ở mục 4, $\sigma$ là độ lệch chuẩn của một mẫu.

### 5.2. Từ mật độ nhiễu đến độ lệch chuẩn mỗi mẫu

Tờ thông số của hãng ghi **mật độ nhiễu** $N$ (đơn vị trên căn Hz), không ghi $\sigma$, vì $\sigma$ còn tuỳ tốc độ đọc. Mã đổi bằng công thức:

$$\sigma = N \sqrt{f} \tag{16}$$

với $f$ là tần số lấy mẫu (Hz). Công thức này là dạng rời rạc của mô hình nhiễu trắng trong tài liệu Kalibr: $\sigma_d = \sigma_c / \sqrt{\Delta t}$, mà $1/\sqrt{\Delta t} = \sqrt{f}$ (Kalibr wiki, mục "Additive White Noise"). Tài liệu đó ghi rõ công thức này giả sử có một bộ lọc thông thấp lý tưởng ở tần số $1/(2\Delta t)$.

Bộ sinh dùng (16) cho cả hai loại:

- Gia tốc kế: $\sigma_a = N_a \sqrt{f_{IMU}}$.
- Con quay: $\sigma_g = N_g \sqrt{f_{IMU}}$.

Ba kênh `ax`, `ay`, `gyro` lấy ba cột của một ma trận số ngẫu nhiên $N \times 3$ cùng luồng (seed), nên độc lập với nhau.

### 5.3. Giá trị mặc định và trạng thái của chúng

| Đại lượng | Giá trị | Trạng thái |
|---|---|---|
| Mật độ nhiễu gia tốc kế $N_a$ | 400 µg/√Hz $= 400 \cdot 10^{-6} \cdot 9.81$ (m/s²)/√Hz $\approx 3.92 \cdot 10^{-3}$ | Nguồn: datasheet MPU-6000/6050 bản 3.2, trang 13, dòng "Power Spectral Density" |
| Mật độ nhiễu con quay $N_g$ | 0.005 °/s/√Hz $\approx 8.73 \cdot 10^{-5}$ rad/s/√Hz | Nguồn: cùng datasheet, trang 12, dòng "Rate Noise Spectral Density" |
| Tần số IMU $f_{IMU}$ | 50 Hz | Theo đề bài của môn học (file `baseline.txt`) |

Với 50 Hz: $\sigma_a \approx 0.0277$ m/s² và $\sigma_g \approx 6.17 \cdot 10^{-4}$ rad/s ($\approx 0.0354$ °/s). Hai số này in trong `metadata.json` (trường `accel_sigma`, `gyro_sigma`).

Datasheet ghi con số 0.005 °/s/√Hz "tại 10 Hz" và con số 400 µg/√Hz trong điều kiện "@10Hz, AFS_SEL=0 & ODR=1kHz". Mã dùng chúng như mật độ nhiễu phẳng cho mọi tần số.

### 5.4. Độ lệch cố định (bias)

Bản 2D mặc định không có độ lệch. Khi bật, độ lệch được thêm ở mục 7 (công thức 21). Đây là độ lệch **không đổi suốt lần chạy**. Độ lệch trôi chậm theo thời gian chỉ có ở bản 3D (mục 10).

Trong mã: `src/data_generator/baseline/generate_imu_2d.m` (hàm `generate_imu_2d`), `src/data_generator/baseline/default_config_2d.m` (các trường `cfg.noise.*`).

## 6. GPS

### 6.1. Tần số và thời điểm đo

Hai tần số phải chia hết cho nhau. Số mẫu IMU giữa hai lần có GPS là:

$$r = \frac{f_{IMU}}{f_{GPS}}, \qquad \text{chỉ số GPS} = 1,\, 1 + r,\, 1 + 2r,\, \dots \tag{17}$$

Mỗi lần đo GPS rơi **đúng vào một mẫu IMU**. Nếu $r$ không nguyên (ví dụ IMU 25 Hz, GPS 2 Hz) hàm báo lỗi. Mặc định $f_{GPS} = 2$ Hz nên $r = 25$, GPS có mặt ở giây 0, 0.5, 1, … và có 121 điểm trong 60 giây.

Tần số IMU 50 Hz và GPS 2 Hz là theo đề bài (file `baseline.txt`). Trong thực tế, bộ thu u-blox NEO-M8 ghi tần số cập nhật vị trí "đến 18 Hz" khi dùng một hệ vệ tinh và "đến 10 Hz" khi dùng đồng thời hai hệ (u-blox NEO-M8 product summary, trang 2). Con số 2 Hz là chọn cho bài toán, không phải giới hạn của thiết bị.

### 6.2. Mô hình nhiễu

Mỗi lần đo là hai số $(z_x, z_y)$. Nhiễu cộng độc lập trên từng trục:

$$z_x = x + \sigma_{gps}\, n_1, \qquad z_y = y + \sigma_{gps}\, n_2, \qquad n_1, n_2 \sim \mathcal{N}(0, 1) \tag{18}$$

với $(x, y)$ là vị trí thật tại mẫu đó. Nhiễu GPS không phụ thuộc thời gian và không dính với nhiễu IMU.

### 6.3. CEP và độ lệch chuẩn

Tờ thông số ghi độ chính xác bằng **CEP** (circular error probable): bán kính vòng tròn quanh vị trí thật chứa một nửa số lần đo (Wikipedia, "Circular error probable", phần định nghĩa: vòng tròn "expected to enclose ... 50%"). Khi hai trục có nhiễu như nhau và độc lập, tỉ lệ lần đo nằm trong bán kính $r$ là

$$P(r) = 1 - e^{-r^2 / (2\sigma^2)} \tag{19}$$

Đặt $P = 0.5$ và giải: $r = \sigma\sqrt{2\ln 2} \approx 1.1774\,\sigma$. Vậy

$$\sigma_{gps} = \frac{CEP}{1.1774}, \qquad 1.1774 = \sqrt{2 \ln 2} \tag{20}$$

Trang Wikipedia nêu hệ số đổi này ở dạng làm tròn 1.18 (bảng "Conversion", hàng RMS $\sigma$). Mã dùng 1.1774. Công thức (19) và phép giải là toán chuẩn, được suy ra ngay tại đây.

Với CEP $= 2.5$ m: $\sigma_{gps} = 2.5 / 1.1774 \approx 2.1233$ m mỗi trục. Con số CEP 2.5 m lấy từ dòng "Position accuracy 2.5 m CEP" của tờ tóm tắt u-blox NEO-M8 (trang 2). Với điện thoại, GPS.gov nêu độ chính xác thường trong bán kính 4.9 m khi trời thoáng và kém đi khi ở gần nhà cao, cầu và cây.

Bản 2D chỉ có nhiễu trắng này. Phần lệch trôi chậm và ăng-ten đặt lệch chỉ có ở bản 3D (mục 10).

Trong mã: `src/data_generator/baseline/generate_gps_2d.m` (hàm `generate_gps_2d`), `src/data_generator/baseline/default_config_2d.m` (`cfg.noise.gps_cep_m`, `cfg.noise.gps_sigma`).

## 7. Lỗi cảm biến

Mọi lỗi nằm trong một nhóm tham số `cfg.faults` và mặc định **tắt hết**. Khi tắt hết, hàm `add_faults` không đổi một số nào và dữ liệu giống hệt dữ liệu chỉ có nhiễu trắng.

### 7.1. Độ lệch cố định của IMU

Ba độ lệch $b_{ax}$, $b_{ay}$ (m/s²) và $b_\omega$ (rad/s) được cộng vào số đo **sau** khi đã cộng nhiễu trắng:

$$m = g + b + n \tag{21}$$

(`offset_ax`, `offset_ay`, `offset_gyro`). Độ lệch không đổi suốt lần chạy. Nhiễu trắng lúc dương lúc âm nên tự bù nhau một phần; độ lệch thì luôn cùng dấu. Cộng dồn hai lần, độ lệch gia tốc $b$ làm sai số vị trí tăng như

$$e(t) = \tfrac{1}{2}\, b\, t^2 \tag{22}$$

(Woodman 2007, mục 4.2.1, công thức 10, trang 15). Độ lệch con quay làm sai góc tăng tuyến tính theo thời gian (Woodman 2007, mục 3.2.1, trang 11).

Trên trang web, người dùng nhập độ lệch gia tốc bằng mg và độ lệch con quay bằng °/s; mã đổi sang đơn vị trong code:

$$b[\mathrm{m/s^2}] = b[\mathrm{mg}] \cdot 10^{-3} \cdot 9.81, \qquad b_\omega[\mathrm{rad/s}] = \mathrm{deg2rad}\,(b_\omega[^\circ/\mathrm{s}]) \tag{23}$$

### 7.2. Mất GPS

Đoạn mất là khoảng giây $[g_0,\; g_0 + L]$ với $g_0$ = `gap_start_s` và $L$ = `gap_length_s`. Mọi lần đo GPS có thời gian nằm trong đoạn đó (kể cả hai đầu) bị **bỏ khỏi `gps.csv`**: file không có dòng nào ở đó. $L = 0$ nghĩa là không mất. IMU vẫn chạy bình thường.

### 7.3. GPS báo sai

Một phần các lần đo GPS bị đẩy đi xa theo hướng ngẫu nhiên. Cho mỗi lần đo, mã lấy ba số đều $u_1, u_2, u_3 \in [0, 1)$ từ luồng `seed + 2`:

- Lần đo bị sai khi $u_1 < \text{wrong\_share} / 100$. Tham số `wrong_share` tính theo **phần trăm**.
- Hướng lệch $\varphi = 2\pi u_2$.
- Quãng lệch $d = d_{min} + (d_{max} - d_{min})\, u_3$ với $d_{min}$ = `wrong_min_m`, $d_{max}$ = `wrong_max_m`.

$$z_x \leftarrow z_x + d \cos\varphi, \qquad z_y \leftarrow z_y + d \sin\varphi \tag{24}$$

Bộ sinh còn giữ danh sách các lần đo bị sai (`data.wrong`) và thời gian của chúng (`wrong_t` trong `metadata.json`). Danh sách này chỉ dùng để chấm điểm và vẽ hình; thuật toán không được đọc nó. Mã sinh số ngẫu nhiên cho **mọi** lần đo trước, rồi mới bỏ đoạn mất; nên một lần đo còn lại sau khi bỏ đoạn mất vẫn nhận đúng số ngẫu nhiên mà nó sẽ có khi không bỏ.

### 7.4. Tóm tắt

| Lỗi | Khoá trong `cfg.faults` | Mặc định | Đơn vị trong mã |
|---|---|---|---|
| Độ lệch gia tốc trục $x$ (tới) | `offset_ax` | 0 | m/s² |
| Độ lệch gia tốc trục $y$ (trái) | `offset_ay` | 0 | m/s² |
| Độ lệch con quay | `offset_gyro` | 0 | rad/s |
| Bắt đầu mất GPS | `gap_start_s` | 20 | s |
| Thời gian mất GPS | `gap_length_s` | 0 (không mất) | s |
| Tỉ lệ số đọc sai | `wrong_share` | 0 | % |
| Lệch ít nhất | `wrong_min_m` | 15 | m |
| Lệch nhiều nhất | `wrong_max_m` | 40 | m |

Các giá trị 15 m và 40 m là giá trị chọn cho mô phỏng.

Trong mã: `src/data_generator/baseline/make_dataset_2d.m` (hàm `add_faults`); `web/matlab/web_sim_data.m` (đổi đơn vị của trang web, công thức 23).

## 8. Bảng tham số

Hai nguồn tham số: `src/data_generator/baseline/default_config_2d.m` (cấu hình mặc định) và `web/matlab/sim_parameters.json` (các thanh trượt của trang Mô phỏng; cột "Khoảng trên web" lấy từ file này). Giá trị mặc định của trang web bằng giá trị của `default_config_2d.m`.

"Giá trị chọn cho mô phỏng" nghĩa là giá trị này do dự án tự đặt, không lấy từ tài liệu nào.

### 8.1. Đường đi, lấy mẫu, seed

| Tham số | Ký hiệu | Mặc định | Đơn vị | Trạng thái |
|---|---|---|---|---|
| Loại đường | | `figure8` | | Chọn cho mô phỏng |
| Nửa bề rộng | $A$ | 50 | m | Chọn cho mô phỏng |
| Thời gian một vòng | $T$ | 60 | s | Chọn cho mô phỏng |
| Thời gian chạy | $T_d$ | 60 | s | Chọn cho mô phỏng |
| Hạt giống | $seed$ | 42 | | Chọn cho mô phỏng |
| Tần số IMU | $f_{IMU}$ | 50 | Hz | Theo đề bài (`baseline.txt`) |
| Tần số GPS | $f_{GPS}$ | 2 | Hz | Theo đề bài (`baseline.txt`) |

Ở đây $T_d$ là thời gian chạy (`duration_s`) đã dùng ở công thức (12).

| Khoá trong `cfg` | Khoá trên web | Khoảng trên web |
|---|---|---|
| `trajectory.type` | `path_type` | `figure8`, `circle`, `line` |
| `trajectory.half_width_m` | `half_width_m` | 10 đến 200 |
| `trajectory.lap_time_s` | `lap_time_s` | 20 đến 180 |
| `trajectory.duration_s` | `duration_s` | 20 đến 180 |
| `seed` | `seed` | 0 đến 4294967294 |
| `imu_hz` | `imu_hz` | 25, 50, 100, 200 |
| `gps_hz` | `gps_hz` | 1, 2, 5, 10 |

Ghi chú: tổ hợp mà $f_{IMU}/f_{GPS}$ không nguyên (ví dụ 25 và 2) bị mã từ chối (công thức 17).

### 8.2. Nhiễu

| Tham số | Ký hiệu | Mặc định | Đơn vị |
|---|---|---|---|
| Loại nhiễu | | `white` (chỉ nhiễu trắng) | |
| Mật độ nhiễu gia tốc kế | $N_a$ | $400 \cdot 10^{-6} \cdot 9.81$ | (m/s²)/√Hz |
| Mật độ nhiễu con quay | $N_g$ | $\mathrm{deg2rad}(0.005)$ | (rad/s)/√Hz |
| CEP của GPS | CEP | 2.5 | m |
| Độ lệch chuẩn GPS mỗi trục | $\sigma_{gps}$ | $\mathrm{CEP}/1.1774 \approx 2.1233$ | m |

| Tham số | Khoá trong `cfg.noise` | Khoá trên web | Khoảng trên web |
|---|---|---|---|
| Loại nhiễu | `type` | | |
| $N_a$ | `accel_noise_density` | `accel_density` | 0 đến 40000 µg/√Hz |
| $N_g$ | `gyro_noise_density` | `gyro_density` | 0 đến 0.5 °/s/√Hz |
| CEP | `gps_cep_m` | | |
| $\sigma_{gps}$ | `gps_sigma` | `gps_sigma` | 0.05 đến 30 m |

Trạng thái: $N_a$ lấy từ datasheet MPU-6000/6050 bản 3.2, trang 13; $N_g$ từ cùng datasheet, trang 12; CEP từ tờ tóm tắt u-blox NEO-M8, trang 2; $\sigma_{gps}$ suy ra từ CEP bằng công thức (20) (trên web nó là một tham số riêng, mặc định bằng giá trị đó). Trên web, $N_a$ nhập bằng µg/√Hz và $N_g$ bằng °/s/√Hz; `web_sim_data.m` đổi sang đơn vị của mã: $N_a$ nhân với $10^{-6} \cdot 9.81$, $N_g$ qua `deg2rad`.

Trang web còn có ba bộ giá trị mẫu cho hai mật độ nhiễu IMU:

| Bộ mẫu | Gia tốc kế (µg/√Hz) | Con quay (°/s/√Hz) |
|---|---|---|
| MPU-6050 | 400 | 0.005 |
| Bosch BMI088 | 175 | 0.014 |
| Bộ thứ ba (ADIS16448) | 203.9 | 0.00974 |

Trạng thái: bộ MPU-6050 theo datasheet MPU-6000/6050 rev 3.2, trang 13 và 12. Bộ Bosch BMI088 theo trang sản phẩm Bosch BMI088, mục "Technical data", dòng "Noise density (typ.)". Bộ thứ ba là giá trị chọn cho mô phỏng.

### 8.3. Lỗi

| Tham số | Ký hiệu | Mặc định | Đơn vị trong mã |
|---|---|---|---|
| Độ lệch gia tốc trục $x$ | $b_{ax}$ | 0 | m/s² |
| Độ lệch gia tốc trục $y$ | $b_{ay}$ | 0 | m/s² |
| Độ lệch con quay | $b_\omega$ | 0 | rad/s |
| Bắt đầu mất GPS | $g_0$ | 20 | s |
| Thời gian mất GPS | $L$ | 0 (không mất) | s |
| Tỉ lệ số đọc sai | | 0 | % |
| Lệch ít nhất | $d_{min}$ | 15 | m |
| Lệch nhiều nhất | $d_{max}$ | 40 | m |

| Khoá trong `cfg.faults` | Khoá trên web | Khoảng trên web |
|---|---|---|
| `offset_ax` | `offset_ax` | -50 đến 50 mg |
| `offset_ay` | `offset_ay` | -50 đến 50 mg |
| `offset_gyro` | `offset_gyro` | -5 đến 5 °/s |
| `gap_start_s` | `gap_start_s` | 0 đến 180 s |
| `gap_length_s` | `gap_length_s` | 0 đến 60 s |
| `wrong_share` | `wrong_share` | 0 đến 30 % |
| `wrong_min_m` | `wrong_min_m` | 5 đến 100 m |
| `wrong_max_m` | `wrong_max_m` | 5 đến 100 m |

Mọi giá trị ở bảng này là giá trị chọn cho mô phỏng.

Trang web có một bộ độ lệch mẫu cho IMU rẻ: 15 mg (trục $x$), -10 mg (trục $y$) và 0.25 °/s (con quay). Datasheet MPU-6000/6050 ghi dung sai ban đầu của mức không g là ±50 mg cho trục X và Y và dung sai ban đầu của mức không quay là ±20 °/s (trang 13 và 12). Ba giá trị mẫu nằm trong hai giới hạn đó, nhưng bản thân chúng là giá trị chọn cho mô phỏng.

### 8.4. Tham số thuộc phía thuật toán

Những tham số sau có trong cùng cấu hình nhưng **không ảnh hưởng dữ liệu sinh ra**; chúng điều khiển bộ lọc và bộ giải: `filter.type` (`butterworth`), `filter.cutoff_hz` (5 Hz), `filter.window` (5 mẫu), `max_iterations` (30), và trên web `believed_imu_noise`, `believed_gps_noise`, `estimate_offset`, `huber`, `huber_limit`. Tất cả là giá trị chọn cho mô phỏng. Chúng được mô tả trong tài liệu thuật toán.

Hai tham số `believed_imu_noise`, `believed_gps_noise` là hệ số nhân so với nhiễu thật, dùng để cho thuật toán "tin sai" mức nhiễu. Dữ liệu được sinh với **nhiễu thật**; chỉ giá trị ghi trong biến `meta.noise` mà thuật toán đọc mới bị nhân hệ số. Ba mức tin này không bao giờ nhỏ hơn mức tối thiểu: $10^{-3}$ m/s² (gia tốc), $2 \cdot 10^{-5}$ rad/s (con quay), 0.01 m (GPS), vì thuật toán phải chia cho các số này.

Trong mã: `src/data_generator/baseline/default_config_2d.m`, `web/matlab/sim_parameters.json`, `web/matlab/web_sim_data.m`.

## 9. File dữ liệu

Hàm `write_dataset_2d(folder, data)` ghi bốn file vào một thư mục. Tên file và tên cột theo đề bài (`baseline.txt`).

### 9.1. Định dạng chung

File CSV là file chữ: dòng đầu là tên cột, mỗi dòng sau là một mẫu, các ô cách nhau bằng dấu phẩy, số thập phân dùng **dấu chấm**. Mỗi số ghi với định dạng `%.12g` (12 chữ số có nghĩa). Thời gian tính bằng giây từ 0.

### 9.2. `imu.csv`

| Cột | Nghĩa | Đơn vị |
|---|---|---|
| `t` | thời gian | s |
| `ax` | gia tốc về phía trước xe | m/s² |
| `ay` | gia tốc sang trái | m/s² |
| `gyro` | tốc độ quay, ngược chiều kim đồng hồ là dương | rad/s |

Một dòng cho mỗi mẫu IMU (mặc định 50 dòng mỗi giây).

### 9.3. `gps.csv`

| Cột | Nghĩa | Đơn vị |
|---|---|---|
| `t` | thời gian | s |
| `x` | vị trí về hướng Đông | m |
| `y` | vị trí về hướng Bắc | m |

Mặc định 2 dòng mỗi giây. Nếu có đoạn mất GPS, file không có dòng nào trong đoạn đó.

### 9.4. `ground_truth.csv`

Đường thật, cùng nhịp với IMU:

| Cột | Nghĩa | Đơn vị |
|---|---|---|
| `t` | thời gian | s |
| `x`, `y` | vị trí | m |
| `vx`, `vy` | vận tốc theo trục bản đồ | m/s |
| `theta` | góc hướng | rad |
| `omega` | tốc độ quay | rad/s |

File này chỉ để chấm điểm. Thuật toán không đọc nó khi tính.

### 9.5. `metadata.json`

Một đối tượng JSON, ghi bằng UTF-8, gồm:

| Trường | Nội dung |
|---|---|
| `name`, `seed` | tên bộ dữ liệu, hạt giống |
| `trajectory` | `type`, `half_width_m`, `lap_time_s`, `duration_s` |
| `sampling_rate` | `imu_hz`, `gps_hz` |
| `noise` | `type`, `accel_sigma`, `gyro_sigma`, `gps_sigma` (độ lệch chuẩn mỗi mẫu) và `accel_noise_density`, `gyro_noise_density` |
| `frame` | quy ước trục: `accel` = `vehicle`, `x` = `forward`, `y` = `left`, `theta` = `counter-clockwise from x axis` |
| `units` | đơn vị của `t`, `position`, `velocity`, `accel`, `gyro`, `theta` |
| `faults` | chỉ có khi bật lỗi: `offset` (`ax`, `ay`, `gyro`), `gap` (đầu, cuối), `wrong_t` (thời gian các lần đo sai) |

### 9.6. Cách đọc lại

Hàm `read_csv_2d` lấy cột theo **tên**, thứ tự cột tuỳ ý. Nó bỏ ký hiệu đầu file (BOM) nếu có, và báo lỗi khi một dòng có số ô khác số cột, khi ô không phải số, hoặc khi thiếu hay lặp một cột.

Hàm `read_dataset_2d` đọc `imu.csv` và `gps.csv` (bắt buộc), `ground_truth.csv` và `metadata.json` (không bắt buộc), rồi kiểm:

- thời gian trong từng file tăng dần, không lặp;
- có ít nhất 3 điểm GPS và 2 mẫu IMU;
- IMU phủ hết khoảng thời gian có GPS;
- mỗi lần đo GPS cách một mẫu IMU không quá nửa chu kỳ IMU, và hai lần đo GPS không rơi vào cùng một mẫu.

Nếu `metadata.json` khai báo độ trễ GPS (`gps_time_offset_s`, ở ngoài cùng hoặc trong `timing`, tối đa 1 giây), mã trừ độ trễ đó khỏi thời gian GPS trước khi kiểm. Thời gian GPS không nằm đúng trên lưới IMU thì mỗi số đo được gắn vào mẫu IMU gần nhất; mã ghi khoảng lệch lớn nhất vào `data.notes`.

Thiếu `metadata.json` hoặc thiếu một mức nhiễu thì dùng mức mặc định kèm cảnh báo. Khi không có khóa của nhóm (`noise.accel_sigma`, `noise.gyro_sigma`, `noise.gps_sigma`) và không có mật độ nhiễu, mã nhận thêm các khóa ở ngoài cùng `accel_noise_std`, `gyro_noise_std`, `gps_noise_std` (độ lệch chuẩn mỗi mẫu); `gps_noise_std` có thể là một vectơ, khi đó lấy căn của trung bình bình phương hai giá trị đầu. Việc nhận khóa này không phải cảnh báo mà được ghi vào `data.notes`. Mức nhiễu ghi bằng 0 được thay bằng mức tối thiểu ($10^{-3}$, $2 \cdot 10^{-5}$, 0.01) kèm cảnh báo. Nếu file ghi mật độ nhiễu mà thiếu độ lệch chuẩn, mã tính độ lệch chuẩn bằng công thức (16) với tần số IMU đo được từ dữ liệu.

Trong mã: `src/data_generator/baseline/write_dataset_2d.m`, `write_csv_2d.m`, `read_dataset_2d.m`, `read_csv_2d.m`, `make_dataset_2d.m` (trường `data.meta`).

## 10. Bản 3D

Bản 3D nằm trong thư mục `src/data_generator/advanced/`. Dùng cùng ý tưởng (đường thật, IMU và GPS lý tưởng, rồi cộng sai số) nhưng có ba chiều và nhiều loại sai số hơn. Trang Mô phỏng, tab "Không gian (3D)", gọi cùng các hàm này qua `src/algorithm/advanced/ui/matlab/ui_build.m`.

### 10.1. Hệ trục và thời gian

- Hệ toạ độ: ENU (Đông, Bắc, Lên), gốc là điểm xuất phát.
- Hệ xe: $x$ về trước, $y$ sang trái, $z$ lên trên.
- Đơn vị: m, m/s, m/s², rad, rad/s. Thời gian bắt đầu từ 0.
- Góc Euler theo thứ tự ZYX: $R = R_z(\text{yaw})\, R_y(\text{pitch})\, R_x(\text{roll})$, đổi từ trục xe sang ENU.
- Trọng lực $g_N = [0, 0, -9.81]$ trong ENU.

### 10.2. Quỹ đạo

Với `scenario` = `figure8` (hoặc `drone`), đường đi theo tham số $s$ trên

$$P(s) = (A \sin s,\; \tfrac{A}{2} \sin 2s,\; 0) \tag{25}$$

còn `circle` thì $P(s) = (A \sin s,\; A(1 - \cos s),\; 0)$. Ở đây $A$ = `size` (mặc định 100 m, **là nửa bề rộng**, như $A$ ở bản 2D).

Khác bản 2D: xe **đứng yên, tăng tốc, chạy, giảm tốc, đứng yên**. Tham số $s$ không tăng đều mà tăng theo hệ số trơn:

$$\mathrm{smoother}(u) = u^3\,(6u^2 - 15u + 10), \quad u \in [0, 1] \;(\text{kẹp về } [0,1]) \tag{26}$$

$$\mathrm{gain}(t) = \mathrm{smoother}\!\left(\frac{t - t_0}{T_r}\right)\mathrm{smoother}\!\left(\frac{t_1 - t}{T_r}\right), \qquad s(t) = \int_0^t w\,\mathrm{gain}(\tau)\,d\tau \tag{27}$$

với $w = 2\pi / \text{lapTime}$, $T_r$ = `rampTime`, $t_0 = \text{tStill}$ (cộng `tTakeoff` nếu là drone), $t_1 = \text{duration} - \text{tStill}$ (trừ `tTakeoff` nếu là drone). Tích phân tính bằng `cumtrapz`.

Vận tốc và gia tốc ENU tính bằng sai phân trung tâm của dãy vị trí:

$$v_k = \frac{p_{k+1} - p_{k-1}}{2\,\Delta t}, \qquad a_k = \frac{v_{k+1} - v_{k-1}}{2\,\Delta t} \tag{28}$$

(ở hai đầu dùng sai phân một phía). Đây khác bản 2D, nơi dùng đạo hàm viết sẵn bằng công thức.

**Góc yaw** theo hướng vận tốc. Khi xe đứng yên, vận tốc bằng 0, nên mã cộng thêm $0.05$ lần vectơ tiếp tuyến $\hat{\tau}$ của đường đi để góc không bị xác định mơ hồ:

$$\text{yaw} = \mathrm{unwrap}\,\mathrm{atan2}\big(v_y + 0.05\,\hat\tau_y,\; v_x + 0.05\,\hat\tau_x\big) \tag{29}$$

Gia tốc tách theo hướng xe: về trước $a_F = a_x\cos(\text{yaw}) + a_y\sin(\text{yaw})$ và sang trái $a_L = -a_x\sin(\text{yaw}) + a_y\cos(\text{yaw})$.

**Roll và pitch**:

- Xe ô tô: thân nghiêng ra ngoài khi rẽ và chúi khi phanh, $k = \mathrm{deg2rad}(\text{carLeanDegPerMs2})$: $\text{roll} = k\,a_L$, $\text{pitch} = -0.7\,k\,a_F - \mathrm{atan2}\big(v_z,\, \max(\sqrt{v_x^2 + v_y^2},\, 0.5)\big)$. Số hạng cuối là mũi xe ngóc hay chúi theo dốc (độ cao dốc `hillHeight` mặc định 0, đường phẳng; có dốc thì $z = H(1 - \cos s)/2$).
- Drone (`scenario` = `drone`): $\text{roll} = -\mathrm{atan2}(a_L, g)$, $\text{pitch} = \mathrm{atan2}(a_F, g)$, và độ cao $z$ lên tới `altitude` rồi hạ xuống theo hệ số trơn (26) trong thời gian `tTakeoff`.

**Tốc độ quay trong hệ xe**, tính từ ba ma trận quay liên tiếp:

$$\omega^b_k = \frac{\mathrm{Log}\!\left(R_{k-1}^{\top} R_{k+1}\right)}{2\,\Delta t} \tag{30}$$

với $\mathrm{Log}$ là logarit của ma trận quay (ra vectơ quay), sai phân trung tâm.

### 10.3. IMU sạch có trọng lực

Gia tốc kế đo **lực riêng** (specific force):

$$f^b = R^{\top}\,(a - g_N) \tag{31}$$

Đứng yên thì $a = 0$ và $f^b = [0, 0, +9.81]$: gia tốc kế "cảm" trọng lực. Con quay đo $\omega^b$ ở công thức (30). Công thức này cùng dạng với mô hình đo IMU của Forster và cộng sự (2017, công thức 27 và 28): số đo bằng giá trị thật cộng độ lệch chậm đổi cộng nhiễu trắng.

### 10.4. Sai số IMU

Mỗi trục của gia tốc kế và con quay có bảy thông số, trong cấu trúc `prm.acc` và `prm.gyro` (hàm `imu_params`):

| Thông số | Khoá | Ý nghĩa | Đơn vị (gia tốc kế; con quay) |
|---|---|---|---|
| Độ lệch cố định | `bias` | luôn cộng thêm | m/s²; rad/s |
| Mật độ nhiễu trắng | `noiseDensity` | nhiễu trắng | (m/s²)/√Hz; (rad/s)/√Hz |
| Độ lệch trôi kiểu bước ngẫu nhiên | `randomWalk` | bias thay đổi dần | (m/s³)/√Hz; (rad/s²)/√Hz |
| Độ lệch dao động chậm | `biasInstability` | bias Gauss-Markov bậc 1 | m/s²; rad/s |
| Thời gian tương quan | `biasTau` | của bias dao động chậm | s |
| Sai hệ số tỉ lệ | `scaleFactor` | đo 1.00 thành 1.005 | tỉ lệ |
| Lệch trục | `misalign` | ba trục lắp không vuông góc | rad |

Số đo có sai số của mỗi kênh:

$$m = M\,\big((1 + S)\, g\big) + b_0 + b_{rw}(t) + b_{gm}(t) + n \tag{32}$$

với:

- $g$: giá trị sạch ở mục 10.3, $S$: sai hệ số tỉ lệ.
- $M = I + \epsilon \begin{pmatrix} 0 & 1 & -1 \\ -1 & 0 & 1 \\ 1 & -1 & 0 \end{pmatrix}$: ma trận lệch trục nhỏ, $\epsilon$ = `misalign`.
- $b_0$: độ lệch cố định.
- $b_{rw}$: bước ngẫu nhiên, cộng dồn các số ngẫu nhiên:

$$b_{rw}[k] = b_{rw}[k-1] + \sigma_{rw}\,\sqrt{\Delta t}\; w[k], \quad w \sim \mathcal{N}(0, 1) \tag{33}$$

(dạng rời rạc của độ lệch bước ngẫu nhiên: Kalibr wiki, mục "Bias": $\sigma_{bd} = \sigma_b \sqrt{\Delta t}$, $b_d[k] = b_d[k-1] + \sigma_{bd}\,w[k]$; cùng cách mô hình hoá độ lệch như một chuyển động Brown, Forster 2017, công thức 46 và 47).

- $b_{gm}$: dao động chậm Gauss-Markov bậc 1:

$$b_{gm}[k] = \phi\, b_{gm}[k-1] + \sigma_{bi}\sqrt{1 - \phi^2}\; w[k], \qquad \phi = e^{-\Delta t / \tau} \tag{34}$$

với giá trị đầu $b_{gm}[0] = \sigma_{bi}\, w[0]$, nên trung bình bằng 0 và độ lệch chuẩn luôn là $\sigma_{bi}$.

- $n$: nhiễu trắng với độ lệch chuẩn $N / \sqrt{\Delta t} = N\sqrt{f}$, cùng công thức (16):

$$n[k] = \frac{N}{\sqrt{\Delta t}}\, w[k] \tag{35}$$

Số ngẫu nhiên: `rng(seed)` đặt một lần, rồi gia tốc kế dùng trước và con quay dùng sau, cùng một luồng. Độ lệch thật $b_0 + b_{rw} + b_{gm}$ theo thời gian được lưu (`bias_acc`, `bias_gyro`) làm đáp án cho bài toán ước lượng độ lệch.

**Ba cấp IMU** (hàm `imu_params`). Ở cấp `ideal` mọi sai số bằng 0 (dùng để kiểm tra mã). Giá trị của hai cấp còn lại. Trong mã, `ug` là $10^{-6} \cdot 9.81$ m/s², `mg` là $10^{-3} \cdot 9.81$ m/s² và `dps` là $\pi/180$ rad/s; bảng viết các số như trong mã, kèm đơn vị đọc cho dễ:

| Thông số | `consumer`, gia tốc kế | `consumer`, con quay | `tactical`, gia tốc kế | `tactical`, con quay |
|---|---|---|---|---|
| `bias` | [15, -10, 20] mg | [0.3, -0.2, 0.25] dps | [1, -0.8, 1.2] mg | [5, -4, 6] dps/3600 (°/h) |
| `noiseDensity` | 400 ug | 0.005 dps | 30 ug | 0.0015 dps |
| `randomWalk` | 20 ug | 0.0005 dps | 1 ug | $10^{-5}$ dps |
| `biasInstability` | 0.1 mg | 0.003 dps | 0.01 mg | 0.5 dps/3600 (°/h) |
| `biasTau` | 100 s | 100 s | 300 s | 300 s |
| `scaleFactor` | 0.005 | 0.005 | $10^{-4}$ | $10^{-4}$ |
| `misalign` | 0.5° | 0.5° | 0.02° | 0.02° |

Trạng thái các giá trị: mật độ nhiễu gia tốc kế 400 µg/√Hz và con quay 0.005 °/s/√Hz của cấp `consumer` bằng giá trị của MPU-6000/6050 (datasheet rev 3.2, trang 13 và 12). Mọi giá trị còn lại của hai cấp (độ lệch, bước ngẫu nhiên, dao động chậm, thời gian tương quan, sai hệ số tỉ lệ, lệch trục) và toàn bộ cấp `tactical` là **giá trị chọn cho mô phỏng**.

### 10.5. GPS 3D

Hàm `gps_generate(traj, prm, lla0, seed)` tạo số đo GPS ở tần số `prm.fs` (mặc định 1 Hz, cứ `fsIMU/fs` mẫu IMU lấy một mẫu, nên mỗi lần đo GPS cũng rơi vào một mẫu IMU).

**Ăng-ten đặt lệch.** GPS đo vị trí của ăng-ten, không phải của IMU:

$$p_{ant} = p_{IMU} + R\; l \tag{36}$$

với $l$ = `leverArm` (hệ xe; mặc định $[0.3, 0, 0.5]$ m: 30 cm về trước, 50 cm lên trên).

**Số đo**:

$$z = p_{ant} + n_{\text{trắng}} + n_{\text{trôi}} + (\text{lỗi báo sai}) \tag{37}$$

- $n_{\text{trắng}}$: nhiễu trắng với độ lệch chuẩn `sigmaH` (1.5 m) cho hai trục ngang và `sigmaV` (3.0 m) cho trục đứng.
- $n_{\text{trôi}}$: nhiễu có tương quan (lệch từ từ) theo mô hình Gauss-Markov bậc 1, cùng dạng (34), với $\phi = e^{-(1/f_{GPS})/\tau}$, $\tau$ = `corrTau` (30 s), độ lệch chuẩn `corrSigmaH` (1.0 m) ngang và `corrSigmaV` (2.0 m) đứng.
- Lỗi báo sai: mỗi lần đo bị sai với xác suất `outlierProb` (0.03 ở kịch bản chính); khi sai, hai toạ độ ngang bị đẩy đi một quãng ngẫu nhiên đều trong $[\text{outlierMin}, \text{outlierMax}]$ = [15, 40] m theo hướng ngẫu nhiên, cùng dạng công thức (24). Cờ `isOutlier` chỉ để chấm điểm.
- Vận tốc GPS: vận tốc thật của IMU cộng nhiễu trắng `sigmaVel` (0.1 m/s). Mã không tính phần vận tốc do ăng-ten đặt lệch khi xe quay.
- Mất sóng: mọi lần đo có thời gian trong các khoảng `outages` (hàng $[\text{đầu}, \text{cuối}]$, kể cả hai đầu) bị bỏ.
- Vị trí đo (ENU) được đổi sang vĩ độ, kinh độ, độ cao WGS84 quanh gốc `lla0` (hàm `Frames.enu2lla`).

Trạng thái giá trị: mọi giá trị GPS ở trên (`sigmaH`, `sigmaV`, `corrSigmaH`, `corrSigmaV`, `corrTau`, `sigmaVel`, `outlierProb`, `outlierMin`, `outlierMax`, `leverArm`, `outages`) và gốc `lla0` là **giá trị chọn cho mô phỏng**.

### 10.6. Bốn kịch bản

Bốn kịch bản đều là đường số 8, 120 giây, IMU 100 Hz, GPS 1 Hz, `seed` 42, chỉ khác điều kiện. Bộ cấu hình đầy đủ nằm trong `config.json` của mỗi thư mục, trong `data/advanced/`:

| Thư mục | Cấp IMU | Tỉ lệ GPS báo sai | Mất GPS |
|---|---|---|---|
| `S1_figure8_ideal` | `ideal` | 0 | không |
| `S2_figure8_consumer` | `consumer` | 0.03 | giây 40 đến 55 |
| `S3_figure8_tunnel` | `consumer` | 0.03 | giây 40 đến 70 |
| `S4_figure8_outliers` | `consumer` | 0.10 | không |

Các thông số khác (đường đi, nhiễu GPS, ăng-ten) giống nhau ở cả bốn kịch bản và bằng giá trị trong `default_config.m`.

### 10.7. Bảng tham số 3D

Giá trị mặc định (`src/data_generator/advanced/default_config.m`) và khoảng trên trang Mô phỏng (`web/matlab/sim3d_parameters.json`). Mọi giá trị trong bảng là **giá trị chọn cho mô phỏng**, trừ các dòng đã ghi nguồn ở mục 10.4.

| Tham số | Khoá trong `cfg` | Mặc định | Đơn vị | Khoảng trên web |
|---|---|---|---|---|
| Dạng đường | `scenario` | `figure8` (trang web mặc định chọn `drone`) | | `figure8`, `circle`, `drone` |
| Tổng thời gian | `duration` | 120 | s | 30 đến 300 |
| Tần số IMU | `fsIMU` | 100 | Hz | |
| Kích thước ($A$) | `size` | 100 | m | 20 đến 300 |
| Thời gian một vòng | `lapTime` | 60 | s | 20 đến 180 |
| Đứng yên đầu và cuối | `tStill` | 5 | s | 0 đến 20 |
| Thời gian tăng và giảm tốc | `rampTime` | 5 | s | 1 đến 20 |
| Thời gian cất và hạ cánh (drone) | `tTakeoff` | 8 | s | 2 đến 30 |
| Độ cao bay (drone) | `altitude` | 30 | m | 5 đến 100 |
| Độ cao dốc (xe) | `hillHeight` | 0 | m | 0 đến 30 |
| Độ nghiêng thân xe | `carLeanDegPerMs2` | 1 | °/(m/s²) | 0 đến 3 |
| Cấp IMU | `imuGrade` | `consumer` | | `ideal`, `consumer`, `tactical` |
| Hạt giống | `seed` | 42 | | 1 đến 200 |
| Tần số GPS | `gps.fs` | 1 | Hz | |
| Nhiễu trắng GPS, ngang | `gps.sigmaH` | 1.5 | m | 0 đến 10 |
| Nhiễu trắng GPS, đứng | `gps.sigmaV` | 3.0 | m | 0 đến 15 |
| Nhiễu trôi GPS, ngang | `gps.corrSigmaH` | 1.0 | m | 0 đến 5 |
| Nhiễu trôi GPS, đứng | `gps.corrSigmaV` | 2.0 | m | 0 đến 10 |
| Thời gian trôi | `gps.corrTau` | 30 | s | 1 đến 120 |
| Nhiễu vận tốc GPS | `gps.sigmaVel` | 0.1 | m/s | 0 đến 2 |
| Xác suất báo sai | `gps.outlierProb` | 0.03 | | 0 đến 0.3 |
| Lệch báo sai nhỏ nhất | `gps.outlierMin` | 15 | m | 5 đến 60 |
| Lệch báo sai lớn nhất | `gps.outlierMax` | 40 | m | 5 đến 100 |
| Ăng-ten lệch | `gps.leverArm` | [0.3, 0, 0.5] | m | -1 đến 1 mỗi trục |
| Mất sóng | `gps.outages` | [40, 55] | s | `outageStart`, `outageEnd`: 0 đến 300 |
| Gốc ENU | `lla0` | [21.0049, 105.8433, 20] | độ, độ, m | |

Trang web còn bốn hệ số nhân cho cấp IMU đã chọn, dùng trong `ui_build.m`: `biasScale` (nhân độ lệch cố định), `noiseScale` (nhân mật độ nhiễu trắng), `driftScale` (nhân cả bước ngẫu nhiên lẫn độ lệch dao động chậm) và `sfScale` (nhân cả sai hệ số tỉ lệ lẫn lệch trục). Mặc định đều bằng 1.

### 10.8. File của bản 3D

Hàm `save_dataset` ghi sáu file vào `datasets/<tên kịch bản>/`:

| File | Cột hoặc nội dung |
|---|---|
| `imu.csv` | `t, acc_x, acc_y, acc_z, gyro_x, gyro_y, gyro_z` (m/s², rad/s) |
| `gps.csv` | `t, lat, lon, alt, E, N, U, vE, vN, vU` (độ, độ, m, m, m, m, m/s) |
| `ground_truth.csv` | `t, pE, pN, pU, vE, vN, vU, roll_deg, pitch_deg, yaw_deg, qw, qx, qy, qz` và độ lệch thật `bias_acc_x..z`, `bias_gyro_x..z` |
| `gps_truth.csv` | `t, E_true, N_true, U_true, is_outlier`: vị trí ăng-ten thật và cờ báo sai (thuật toán không được dùng) |
| `config.json` | toàn bộ thông số đã dùng |
| `dataset.mat` | các cấu trúc `traj`, `imu`, `gps`, `cfg` cho MATLAB |

### 10.9. Kiểm tra dữ liệu

Hàm `check_dataset` chạy năm kiểm tra sau mỗi lần sinh: (1) đổi toạ độ ENU sang vĩ độ-kinh độ rồi ngược lại phải ra đúng giá trị ban đầu; (2) IMU lý tưởng lúc đứng yên đo đúng $[0, 0, 9.81]$; (3) vòng kín: tích phân IMU lý tưởng phải ra lại đúng quỹ đạo thật; (4) nhiễu IMU sinh ra đúng mức đã đặt (đo lúc đứng yên); (5) nhiễu GPS sinh ra đúng mức đã đặt.

Trong mã: `src/data_generator/advanced/traj_generate.m`, `imu_params.m`, `imu_generate.m`, `gps_generate.m`, `Frames.m`, `save_dataset.m`, `check_dataset.m`, `default_config.m`, `generate_scenario_suite.m`; `src/algorithm/advanced/ui/matlab/ui_build.m`, `ui_generate.m`.

## 11. Dữ liệu thật

Ngoài dữ liệu mô phỏng, dự án chạy cùng thuật toán trên một bản ghi xe thật. Phần này nói bản ghi được đọc và chuẩn bị thế nào. Bản ghi nằm trong thư mục dữ liệu của gói GTSAM đã cài, ở dạng ba file chữ; chương trình **không chép, không ghi và không tải** gì, chỉ đọc vào bộ nhớ.

### 11.1. Nguồn

Bản ghi thuộc bộ dữ liệu KITTI (Geiger, Lenz, Stiller, Urtasun, 2013). Theo bài báo, xe được gắn một thiết bị OXTS RT3003 (hệ dẫn đường quán tính và GPS, 6 trục, 100 Hz; Geiger và cộng sự 2013, trang 1). Dự án không đọc file gốc của KITTI mà đọc ba file mà GTSAM cung cấp:

| File | Dùng làm gì |
|---|---|
| `KittiEquivBiasedImu.txt` | số đo IMU |
| `KittiEquivBiasedImu_metadata.txt` | hai mật độ nhiễu của IMU |
| `KittiGps_converted.txt` | vị trí GPS |

Mã kiểm tra mã băm SHA-256 của ba file. Nếu khớp với bản đã dùng để kiểm chứng (GTSAM 4.3.0) thì dùng bình thường. Nếu khác nhưng các file vẫn có dạng đã biết thì vẫn chạy được, kèm cảnh báo rằng bảng điểm đã tính sẵn không áp dụng. Nếu không có gói hay không đọc được thì tab dữ liệu thật báo không dùng được.

Ghi chú: giấy phép của bộ dữ liệu ghi trong đầu `web/kitti.py` là CC BY-NC-SA 3.0; tài liệu này không đưa bất kỳ số liệu nào của bản ghi.

### 11.2. Lấy gì từ bản ghi

Hàm `load` trong `web/kitti.py` làm các việc sau:

- Tìm một quãng trống thời gian ở đầu file IMU, và lấy mẫu IMU đầu tiên sau quãng trống làm mốc $t_0$. Từ đó thời gian mới là $t - t_0$.
- IMU: lấy bốn cột: thời gian, `ax`, `ay`, `gyro`. Cột bước thời gian (`dt`) của file có được đọc nhưng không đi vào dữ liệu đưa cho thuật toán.
- GPS: lấy ba cột: thời gian, `x`, `y`. Mã coi hai cột sau là toạ độ phẳng theo mét.
- Mật độ nhiễu gia tốc và con quay lấy từ file metadata, dùng như mật độ nhiễu $N$ ở công thức (16).

### 11.3. Cắt đoạn 60 giây

Hàm `block(start_s, length_s)` cắt một đoạn dài 60 giây (mặc định). Đoạn gồm mọi dòng IMU có $\text{start} \le t < \text{start} + 60$ và các dòng GPS nằm trong đoạn; thời gian được tính lại từ đầu đoạn. Điểm bắt đầu `start_s` nằm trong khoảng 0 đến 400 giây (trên web, bước 20 giây, nên hai đoạn có thể chồng nhau). Đoạn được **cắt trước khi lọc**.

Hai kiểm tra đi kèm:

- Dòng GPS cách mẫu IMU gần nhất quá nửa chu kỳ trung vị của IMU bị bỏ, kèm cảnh báo (đúng quy tắc mục 9.6).
- Mã đo độ lệch lớn nhất của bước IMU so với trung vị và trả lại để báo.

### 11.4. Số đọc GPS cho thuật toán

Điểm khác với dữ liệu mô phỏng: bản ghi thật không có đường thật tuyệt đối. Hàm `web_real_data` làm như sau (`web/matlab/web_real_data.m`):

- Số đo IMU dùng nguyên, **không cộng thêm nhiễu hay lỗi**.
- Đường tham chiếu là chính các điểm GPS của bản ghi. Số đọc GPS đưa cho thuật toán là đường tham chiếu **cộng nhiễu Gauss do ta thêm vào**:

$$z = p_{ref} + \sigma_{gps}\, n, \qquad n \sim \mathcal{N}(0, 1) \tag{38}$$

với $\sigma_{gps}$ = `gps_sigma` (mặc định 2.12 m mỗi trục, trong khoảng 0.5 đến 10 trên web). Giá trị 2.12 m là giá trị chọn cho mô phỏng, gần với 2.1233 m ở công thức (20).

- Luồng ngẫu nhiên của nhiễu này (`twister`) có seed $\bmod(\text{seed} + 2 + 10^6\,\mathrm{round}(\text{start\_s}),\, 2^{32})$. Vì seed phụ thuộc cả điểm bắt đầu của đoạn nên mỗi đoạn có nhiễu riêng.
- Đường tham chiếu đọc ở mẫu IMU gần nhất của mỗi dòng GPS. Nó chỉ dùng để chấm điểm; thuật toán không đọc.
- Mức nhiễu mà thuật toán tin: $\sigma_a = k\,N_a\sqrt{f_{IMU}}$, $\sigma_g = k\,N_g\sqrt{f_{IMU}}$ với $f_{IMU} = 1 / \mathrm{median}(\Delta t)$ đo từ dữ liệu, $k$ = `imu_noise_scale` (mặc định 1, trên web 1 đến 50), và $\sigma_{gps}$ như trên.
- Không có độ lệch thật, không có số đọc sai. Bộ giải vẫn bật tuỳ chọn như dữ liệu mô phỏng (`estimate_offset`, `huber`).

### 11.5. Kiểm tra hướng trục và đơn vị

Hàm `axis_checks` so IMU với chuyển động tính ngay từ GPS: giữa hai lần đo GPS liền nhau tính tốc độ và hướng đi; giữ các khoảng có tốc độ trên 3 m/s; gia tốc từ GPS bằng thay đổi tốc độ chia thời gian, tốc độ quay bằng thay đổi hướng chia thời gian. Sau đó tính hệ số tương quan và độ dốc giữa IMU và giá trị từ GPS cho ba cặp: `ax` với đổi tốc độ, `ay` với tốc độ nhân tốc độ quay, `gyro` với đổi hướng. Việc này để biết quy ước trục và đơn vị của bản ghi có khớp quy ước của dự án không.

Trong mã: `web/kitti.py` (hàm `status`, `load`, `block`, `noise_densities`, `axis_checks`), `web/matlab/web_real_data.m`, `web/matlab/real_parameters.json`.

## 12. Bản đồ mã nguồn

| Phần | File | Hàm | Việc làm |
|---|---|---|---|
| Cấu hình 2D | `src/data_generator/baseline/default_config_2d.m` | `default_config_2d` | mọi tham số mặc định |
| Đường thật 2D | `src/data_generator/baseline/generate_trajectory_2d.m` | `generate_trajectory_2d` | vị trí, vận tốc, gia tốc, góc hướng, tốc độ quay |
| IMU 2D | `src/data_generator/baseline/generate_imu_2d.m` | `generate_imu_2d` | cộng nhiễu trắng vào số đo lý tưởng |
| GPS 2D | `src/data_generator/baseline/generate_gps_2d.m` | `generate_gps_2d` | chọn mẫu GPS và cộng nhiễu |
| Bộ dữ liệu 2D | `src/data_generator/baseline/make_dataset_2d.m` | `make_dataset_2d`, `add_faults` | ghép các phần, thêm lỗi, tạo `meta` |
| Ghi file | `src/data_generator/baseline/write_dataset_2d.m`, `write_csv_2d.m` | | ghi bốn file |
| Đọc file | `src/algorithm/baseline/read_dataset_2d.m`, `read_csv_2d.m` | | đọc và kiểm tra |
| Tham số web | `web/matlab/sim_parameters.json` | | khoảng, mặc định, nguồn của từng thanh trượt |
| Đổi tham số web | `web/matlab/web_sim_data.m` | `web_sim_data` | đổi đơn vị, tạo dữ liệu, đặt mức nhiễu thuật toán tin |
| Quỹ đạo 3D | `src/data_generator/advanced/traj_generate.m` | `traj_generate` | đường thật 3D |
| Thông số IMU 3D | `src/data_generator/advanced/imu_params.m` | `imu_params` | ba cấp IMU |
| IMU 3D | `src/data_generator/advanced/imu_generate.m` | `imu_generate` | lực riêng, tốc độ quay, sai số |
| GPS 3D | `src/data_generator/advanced/gps_generate.m` | `gps_generate` | ăng-ten lệch, nhiễu, báo sai, mất sóng |
| Hệ toạ độ | `src/data_generator/advanced/Frames.m` | `Frames.*` | LLA, ECEF, ENU, góc Euler, quaternion |
| Xuất và kiểm 3D | `src/data_generator/advanced/save_dataset.m`, `check_dataset.m` | | ghi file, năm kiểm tra |
| Bốn kịch bản | `src/data_generator/advanced/generate_scenario_suite.m` | | sinh `S1` đến `S4` |
| 3D trên web | `src/algorithm/advanced/ui/matlab/ui_build.m`, `ui_generate.m` | `ui_build`, `ui_generate` | sinh dữ liệu theo thanh trượt |
| Dữ liệu thật | `web/kitti.py` | `status`, `load`, `block`, `axis_checks` | đọc bản ghi, cắt đoạn |
| Dữ liệu thật | `web/matlab/web_real_data.m` | `web_real_data` | số đọc GPS cộng nhiễu, mức tin |

## 13. Nguồn

Mỗi nguồn dưới đây đã được mở lại khi viết tài liệu và đối chiếu với đoạn được dẫn.

- **MPU-6000/MPU-6050 Product Specification, Revision 3.2** (InvenSense, 16/11/2011), <https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf>. Trang 12: "Rate Noise Spectral Density" 0.005 °/s/√Hz tại 10 Hz; "Initial ZRO Tolerance" ±20 °/s. Trang 13: "Power Spectral Density" 400 µg/√Hz ở điều kiện @10Hz, AFS_SEL=0 và ODR=1kHz; "Zero-G Output, Initial Calibration Tolerance" ±50 mg (trục X, Y) và ±80 mg (trục Z).
- **u-blox NEO-M8 product summary**, <https://cdn.shopify.com/s/files/1/1560/1473/files/NEO-M8_ProductSummary_UBX-16000345.pdf>. Trang 2: "Position accuracy 2.5 m CEP"; "Nav. update rate": một hệ vệ tinh đến 18 Hz, hai hệ đồng thời đến 10 Hz.
- **Kalibr wiki, IMU Noise Model**, <https://github.com/ethz-asl/kalibr/wiki/IMU-Noise-Model>. Mục "Additive White Noise": $\sigma_{g_d} = \sigma_g / \sqrt{\Delta t}$ và điều kiện bộ lọc thông thấp lý tưởng. Mục "Bias": $\sigma_{bgd} = \sigma_{b_g}\sqrt{\Delta t}$ và $b_d[k] = b_d[k-1] + \sigma_{bgd} w[k]$. Bảng 1 cho đơn vị của mật độ nhiễu và độ lệch bước ngẫu nhiên.
- **Wikipedia, Circular error probable**, <https://en.wikipedia.org/wiki/Circular_error_probable>. Phần mở đầu: định nghĩa CEP bằng 50 % số điểm. Mục "Conversion": hệ số 1.18 giữa CEP và độ lệch chuẩn RMS ($\sigma$) mỗi trục.
- **GPS.gov** (bản lưu trữ), <https://archive.gps.gov/systems/gps/performance/accuracy/>. Mục "How accurate is GPS?": điện thoại thường chính xác trong bán kính 4.9 m dưới trời thoáng, kém đi gần nhà cao, cầu và cây.
- **Woodman, O. J. (2007). An introduction to inertial navigation. UCAM-CL-TR-696**, <https://www.cl.cam.ac.uk/techreports/UCAM-CL-TR-696.pdf>. Mục 3.2.1, trang 11: độ lệch cố định của con quay làm sai góc tăng tuyến tính. Mục 4.2.1, trang 15, công thức 10: $s(t) = \epsilon t^2/2$. Mục 7.1, trang 28: IMU ảo gồm độ lệch cố định và nhiễu trắng Gauss.
- **Forster, C., Carlone, L., Dellaert, F., Scaramuzza, D. (2017). On-Manifold Preintegration for Real-Time Visual-Inertial Odometry**, arXiv:1512.02363, <https://arxiv.org/abs/1512.02363>. Công thức 27 và 28 (mô hình đo IMU: giá trị thật, độ lệch chậm đổi, nhiễu trắng); công thức 46 và 47 (độ lệch là chuyển động Brown).
- **Bosch Sensortec, BMI088**, <https://www.bosch-sensortec.com/products/motion-sensors/imus/bmi088/>. Mục "Technical data", dòng "Noise density (typ.)": gia tốc kế 175 µg/√Hz, con quay 0.014 °/s/√Hz.
- **Geiger, A., Lenz, P., Stiller, C., Urtasun, R. (2013). Vision meets Robotics: The KITTI Dataset. International Journal of Robotics Research**, <https://www.cvlibs.net/publications/Geiger2013IJRR.pdf>. Trang 1: danh sách cảm biến, "OXTS RT3003 inertial and GPS navigation system, 6 axis, 100 Hz, L1/L2 RTK".
