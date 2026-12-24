# Thuật toán kết hợp IMU và GPS bằng factor graph

Tài liệu này mô tả thuật toán của bản 2D (mã MATLAB ở `src/algorithm/baseline/`, `src/data_generator/baseline/` và `src/evaluator/`) từng bước, kèm công thức và mã giả. Mọi công thức đều đối chiếu với mã. Mục 1 đến 9 và 12 là bản 2D; mục 10 nói về bản 3D và mục 11 về lần chạy trên dữ liệu thật. Cuối mỗi mục có dòng "Trong mã" nói rõ file và hàm.

## 1. Bài toán và nguyên lý

### 1.1. Cần tìm gì, từ gì

Một xe chạy trên mặt phẳng. Ta có hai nguồn số đo, cả hai đều có nhiễu:

- IMU đo ở 50 lần mỗi giây: gia tốc `ax`, `ay` theo trục xe và tốc độ quay `gyro`.
- GPS đo ở 2 lần mỗi giây: vị trí `x`, `y` trên bản đồ.

Cần tìm đường đi của xe. Cụ thể, ở mỗi lần có GPS (gọi là nút $k$, $k = 1, \dots, K$) ta tìm trạng thái gồm năm số:

$$s_k = [\theta_k,\ v_{x,k},\ v_{y,k},\ x_k,\ y_k] \tag{1.1}$$

$\theta$ là góc hướng (radian, ngược chiều kim đồng hồ tính từ trục $x$ của bản đồ), $v_x, v_y$ là vận tốc trên bản đồ (m/s), $x, y$ là vị trí (m). Trong mã nguồn, mỗi nút này được gọi là "chấm". Gọi $p_k = [x_k, y_k]^\top$ và $v_k = [v_{x,k}, v_{y,k}]^\top$.

Thuật toán không được đọc đường thật. Nó chỉ nhận `imu`, `gps` và mức nhiễu khai báo. Đường thật chỉ được đọc ở bước chấm điểm (mục 9).

### 1.2. Bình phương nhỏ nhất

Mỗi số đo cho một độ lệch: số tính từ trạng thái đang thử trừ số đo được, rồi chia cho độ nhiễu của số đo đó. Gọi các độ lệch đã chia là $r_i(X)$, với $X$ là mọi nút gộp lại. Ta tìm

$$X^{*} = \arg\min_{X}\ F(X), \qquad F(X) = \frac{1}{2}\sum_i r_i(X)^2 \tag{1.2}$$

Lý do dùng tổng bình phương: nếu nhiễu của các số đo độc lập và có phân bố Gauss, khả năng gặp bộ số đo là tích các số dạng $e^{-r_i^2/2}$, tức $e^{-F}$. Làm $F$ nhỏ nhất cũng là làm khả năng lớn nhất. Vậy lời giải bình phương nhỏ nhất là đường đi có khả năng cao nhất (MAP) với giả thiết nhiễu Gauss.

Mô hình có ba loại số đo, mỗi loại là một ràng buộc (factor) của factor graph:

- factor IMU: nối hai nút liền nhau, lấy từ số đo IMU đã gộp (mục 5);
- factor GPS: kéo vị trí của một nút về điểm GPS;
- một factor yếu giữ hướng của nút đầu quanh hướng đoán.

Mục 6 viết từng độ lệch. Mục 7 giải bài toán.

### 1.3. Mức nhiễu mà thuật toán được biết

Thuật toán nhận độ lệch chuẩn nhiễu từ phần mô tả của bộ dữ liệu (`data.meta.noise`):

| Đại lượng | Tên trong mã | Công thức | Giá trị mặc định |
|---|---|---|---|
| Nhiễu gia tốc, mỗi mẫu | `accel_sigma` | mật độ nhiễu $\times \sqrt{f_s}$ | 0.02775 m/s² |
| Nhiễu con quay, mỗi mẫu | `gyro_sigma` | mật độ nhiễu $\times \sqrt{f_s}$ | 6.171e-4 rad/s |
| Nhiễu GPS, mỗi trục | `gps_sigma` | CEP / 1.1774 | 2.123 m |

Các giá trị này là giá trị chọn cho mô phỏng, tính từ `default_config_2d.m` với $f_s = 50$ Hz. Nguồn của từng con số được nêu trong tài liệu về bộ sinh dữ liệu. Thuật toán tin đúng các giá trị này, nên khi đổi mức nhiễu để thử (mục 9.4) bộ giải cũng được báo mức mới.

### 1.4. Chuỗi xử lý

`run_pipeline_2d.m` gọi `fuse_2d.m`, rồi tính đường chỉ dùng IMU, rồi chấm điểm. Bên trong `fuse_2d.m` các bước chạy theo thứ tự:

| Bước | Việc | Mục |
|---|---|---|
| 1 | Lọc thông thấp ba kênh IMU | 3 |
| 2 | Chọn các nút (mỗi lần có GPS một nút; thêm nút nếu mất GPS) | 8.1 |
| 3 | Đoán trạng thái đầu từ vài điểm GPS đầu | 4 |
| 4 | Gộp IMU giữa mỗi hai nút thành một số đo, kèm độ tin cậy | 5 |
| 5 | Đặt tạm các nút: hướng và vận tốc nối theo IMU, vị trí lấy từ GPS | 7.1 |
| 6 | Lặp Gauss-Newton có giảm chấn | 7.2 đến 7.4 |
| 7 | Kiểm tra tổng độ lệch cuối; nếu đáng ngờ thì giải lại từ ba hướng đầu khác | 7.5 |
| 8 | Tính độ không chắc chắn của từng ẩn số | 7.6 |
| 9 | Đường chỉ dùng IMU, rồi chấm điểm với đường thật | 2, 9 |

Trong mã: `run_pipeline_2d.m` (hàm `run_pipeline_2d`), `fuse_2d.m` (hàm `fuse_2d`).

## 2. Chỉ dùng IMU

### 2.1. Cộng dồn

Nếu chỉ có IMU thì phải cộng dồn: tốc độ quay thành góc, gia tốc thành vận tốc, vận tốc thành vị trí. IMU đo gia tốc theo trục xe nên phải quay sang trục bản đồ bằng ma trận quay

$$R(\theta) = \begin{bmatrix} \cos\theta & -\sin\theta \\ \sin\theta & \cos\theta \end{bmatrix} \tag{2.1}$$

Với các mẫu $t_m$, $m = 1, \dots, N$, hàm `imu_only_2d` tính:

$$\theta(t) = \theta_0 + \int_{t_1}^{t} \omega\, d\tau \tag{2.2}$$

$$a_{\text{map}}(t) = R(\theta(t))\begin{bmatrix} a_x \\ a_y \end{bmatrix} \tag{2.3}$$

$$v(t) = v_0 + \int_{t_1}^{t} a_{\text{map}}\, d\tau, \qquad p(t) = p_0 + \int_{t_1}^{t} v\, d\tau \tag{2.4}$$

Mỗi tích phân được tính bằng quy tắc hình thang (`cumtrapz`): giữa hai mẫu cách nhau $\Delta t$, phần thêm vào là $\frac{1}{2}(f_m + f_{m+1})\Delta t$. Trạng thái đầu $(\theta_0, v_0, p_0)$ là trạng thái đoán ở mục 4, không phải đường thật.

`run_pipeline_2d` chạy cộng dồn này trên số đo IMU đã lọc (mục 3), bắt đầu từ mẫu IMU của nút đầu tiên, rồi lấy giá trị tại mẫu IMU của từng nút để chấm điểm.

### 2.2. Vì sao sai số lớn dần

**Sai trạng thái đầu.** Nếu vận tốc đầu sai $\delta v$ thì vị trí lệch thêm

$$e(t) = \delta v \cdot t \tag{2.5}$$

Sai hướng đầu cũng làm vận tốc sai: đi 5 m/s mà hướng lệch 10 độ thì vận tốc lệch khoảng $2 \cdot 5 \sin(5^\circ) \approx 0.87$ m/s.

**Nhiễu gia tốc.** Cộng dồn hai lần các mẫu nhiễu độc lập độ lệch chuẩn $\sigma$, cách nhau $\Delta t$. Sau $n$ mẫu ($t = n\Delta t$), vị trí là $\Delta t^2 \sum_{i=1}^{n} (n - i + 1) N_i$, nên phương sai là $\Delta t^4 \sigma^2 \sum_{i=1}^{n}(n-i+1)^2 = \Delta t^4 \sigma^2 \frac{n(n+1)(2n+1)}{6}$. Với $n$ lớn, $\sum \approx n^3/3$:

$$\sigma_p(t) \approx \sigma \sqrt{\frac{\Delta t}{3}}\; t^{3/2} \tag{2.6}$$

Sai số vị trí tăng theo $t^{3/2}$. Đây là công thức 18 của Woodman (2007), trang 16.

**Nhiễu con quay.** Góc là tích phân của $\omega$, nên cộng $n$ mẫu nhiễu độc lập độ lệch chuẩn $\sigma_g$ cho độ lệch chuẩn góc $\sigma_\theta(t) = \sigma_g \sqrt{\Delta t \cdot t}$. Hướng lệch dần làm gia tốc bị quay sai, nên sai số vị trí tăng thêm. Woodman mục 3.2.2 gọi đây là angle random walk.

**Độ lệch cố định (bias).** Nếu số đo gia tốc có thêm $b$ không đổi thì sai số vị trí là

$$e(t) = \frac{1}{2}\, b\, t^2 \tag{2.7}$$

Bản mô phỏng cơ bản không có bias, nhưng các lỗi được bật thêm thì có (mục 8.2).

Vì vậy IMU dùng một mình sai nhiều dù đo dày. Vai trò của nó trong thuật toán là nối các điểm GPS: trong khoảng ngắn nó rất mượt.

Trong mã: `imu_only_2d.m` (hàm `imu_only_2d`); gọi từ `run_pipeline_2d.m`.

## 3. Lọc nhiễu

### 3.1. Dạng chung

Bộ lọc số có dạng

$$a_0\, y_n = b_0 x_n + b_1 x_{n-1} + \dots + b_{M} x_{n-M} - a_1 y_{n-1} - \dots - a_{M} y_{n-M}, \qquad a_0 = 1 \tag{3.1}$$

$x$ là đầu vào, $y$ là đầu ra. Đáp ứng tần số là

$$H(e^{j\omega}) = \frac{\sum_m b_m e^{-j\omega m}}{\sum_m a_m e^{-j\omega m}}, \qquad \omega = 2\pi f / f_s \tag{3.2}$$

Tần số lấy mẫu $f_s$ trong mã là `1/median(diff(imu.t))`, tức 50 Hz. Tần số Nyquist là $f_s/2 = 25$ Hz. Mã chỉ nhận tần số cắt $f_c$ với $0 < f_c < f_s/2$, nếu không thì báo lỗi.

Mã lọc ba kênh `ax`, `ay`, `gyro` bằng cùng một bộ lọc. Kiểu `none` cho $b = 1$, $a = 1$ và không đổi gì. Cấu hình mặc định là Butterworth, $f_c = 5$ Hz, cửa sổ 5 (cửa sổ chỉ dùng cho trung bình trượt).

### 3.2. Trung bình trượt

Cửa sổ $W$ lẻ (mã báo lỗi nếu không phải số nguyên lẻ):

$$b = \left[\tfrac{1}{W}, \dots, \tfrac{1}{W}\right], \qquad a = 1 \tag{3.3}$$

Đáp ứng biên độ của một lượt là $\left|\dfrac{\sin(W\omega/2)}{W\sin(\omega/2)}\right|$. Độ lợi bằng 1 ở tần số 0, và bằng 0 ở $f = f_s / W$ (10 Hz khi $W = 5$).

### 3.3. FIR theo phương pháp cửa sổ

Đặt $f_n = f_c / f_s$ (tần số cắt chuẩn hóa) và độ dài lẻ

$$L = 2\left\lceil \frac{1.65}{f_n} \right\rceil + 1 \tag{3.4}$$

Tần số cắt càng thấp thì bộ lọc càng dài (với $f_c = 5$ Hz và $f_s = 50$ Hz thì $f_n = 0.1$ và $L = 35$). Với $m = n - (L-1)/2$, $n = 0, \dots, L-1$, lấy bộ lọc thông thấp lý tưởng (hàm sinc), nhân với cửa sổ Hamming, rồi chia cho tổng:

$$h_n = \begin{cases} 2 f_n, & m = 0 \\[2pt] \dfrac{\sin(2\pi f_n m)}{\pi m}, & m \neq 0 \end{cases} \qquad \tilde h_n = h_n\left(0.54 - 0.46\cos\frac{2\pi n}{L-1}\right), \qquad b_n = \frac{\tilde h_n}{\sum_i \tilde h_i}, \quad a = 1 \tag{3.5}$$

Chia cho tổng làm độ lợi ở tần số 0 đúng bằng 1, nên giá trị không đổi đi qua nguyên vẹn.

### 3.4. Butterworth bậc 2

Butterworth là bộ lọc có đáp ứng biên độ phẳng nhất trong băng thông và độ lợi $1/\sqrt{2}$ (tức $-3$ dB) tại tần số cắt (bài giảng *Filters design* của môn học, trang 69). Mã đổi mạch tương tự bậc 2 sang số bằng phép biến đổi song tuyến tính. Tần số cắt được hiệu chỉnh trước (pre-warping) theo quan hệ $\omega_a T/2 = \tan(\omega_d T/2)$ của phép biến đổi song tuyến tính:

$$c = \tan\!\left(\frac{\pi f_c}{f_s}\right), \qquad n = \frac{1}{1 + \sqrt{2}\,c + c^2} \tag{3.6}$$

$$b = n\,[c^2,\ 2c^2,\ c^2], \qquad a = \left[1,\ 2n(c^2 - 1),\ n(1 - \sqrt{2}\,c + c^2)\right] \tag{3.7}$$

Trong mã, $c$ được đặt tên là `W`. Đừng nhầm với $W$ là độ dài cửa sổ ở mục 3.2. Với $f_c = 5$ Hz, $f_s = 50$ Hz thì $c \approx 0.3249$ và $n \approx 0.6389$.

### 3.5. Cách áp dụng: lọc xuôi rồi lọc ngược

Hàm `zero_phase` lọc hai lượt để không có độ trễ:

1. Nối thêm hai đầu bản ghi một đoạn lật gương qua điểm đầu và điểm cuối. Với Butterworth độ dài đoạn là $\lceil 3 f_s / f_c \rceil$ mẫu, với hai loại còn lại là số hệ số của $b$; đoạn này không dài quá $N - 1$ mẫu. Đoạn đầu là $2x_1 - x_{p+1}, \dots, 2x_1 - x_2$, đoạn cuối là $2x_N - x_{N-1}, \dots, 2x_N - x_{N-p}$.
2. Đặt trạng thái đầu của bộ lọc bằng trạng thái ổn định khi đầu vào là hằng số bằng mẫu đầu, để đầu bản ghi không bị giật.
3. Lọc xuôi, lật ngược dãy, lọc lần nữa (cùng bộ lọc, cùng cách đặt trạng thái đầu), lật lại.
4. Bỏ phần nối thêm.

Hai lượt triệt tiêu độ trễ pha, và đáp ứng biên độ thành $|H(e^{j\omega})|^2$. Ví dụ Butterworth tại tần số cắt: một lượt cho $1/\sqrt{2} \approx 0.71$, hai lượt cho $1/2$. Với trung bình trượt, hai lượt tương đương một bộ lọc dài $2W - 1$ mẫu có dạng tam giác. Cái giá là phải có sẵn cả bản ghi, nên cách này không chạy trực tiếp trên xe đang đi.

### 3.6. Lọc làm được gì, không làm được gì

Bộ lọc làm các kênh IMU mượt hơn. Nhưng:

- Nó không chạm tới sai số lớn nhất của đường chỉ dùng IMU là sai trạng thái đầu (công thức 2.5).
- Cộng dồn gia tốc vốn đã làm mượt mạnh, nên nhiễu nhanh vốn đã bị triệt phần lớn.
- Thuật toán vẫn tính độ tin cậy của IMU (mục 5) bằng độ lệch chuẩn của mẫu chưa lọc. Mẫu đã lọc có nhiễu nhỏ hơn và không còn độc lập với nhau, nên độ tin cậy này chỉ là gần đúng, và thiên về phía thận trọng.
- Không có lọc nào xóa được độ lệch cố định, vì độ lệch cố định là tín hiệu chậm.

Kiểm tra tác dụng của lọc bằng số trên các lần chạy cụ thể nằm ngoài phạm vi tài liệu này; có thể thử bằng cách đổi `opts.filter` của `fuse_2d`.

Trong mã: `filter_imu_2d.m` (hàm `filter_imu_2d`, các hàm con `design` và `zero_phase`); gọi từ `fuse_2d.m` với `filt = cfg.filter` lấy từ `default_config_2d.m`.

## 4. Trạng thái ban đầu

Bộ giải cần một điểm xuất phát. Mã không dùng đường thật mà đoán từ GPS.

### 4.1. Khớp parabol qua vài điểm GPS đầu

Lấy $n = \min(9, \text{số điểm GPS})$ điểm GPS đầu (9 điểm là 4 giây khi GPS 2 Hz). Đặt $\tau_i = t_i - t_1$. Mỗi trục được khớp bằng một đa thức bậc hai, theo bình phương nhỏ nhất:

$$\begin{bmatrix} 1 & \tau_1 & \tau_1^2 \\ \vdots & \vdots & \vdots \\ 1 & \tau_n & \tau_n^2 \end{bmatrix} C = \begin{bmatrix} x_1 & y_1 \\ \vdots & \vdots \\ x_n & y_n \end{bmatrix}, \qquad C = \begin{bmatrix} c_0^x & c_0^y \\ c_1^x & c_1^y \\ c_2^x & c_2^y \end{bmatrix} \tag{4.1}$$

Giải bằng phép chia trái của MATLAB, cho nghiệm bình phương nhỏ nhất. Đa thức là $p(\tau) = c_0 + c_1\tau + c_2\tau^2$, nên tại $\tau = 0$:

$$p_0 = c_0, \qquad v_0 = c_1, \qquad \theta_0 = \operatorname{atan2}(c_1^y,\ c_1^x) \tag{4.2}$$

Hệ số $c_2$ (gia tốc) được dùng để khớp cho đúng đường cong nhưng không đưa vào trạng thái đầu. Dùng bậc hai vì xe đang quay hoặc tăng tốc: nếu chỉ khớp đường thẳng thì vận tốc đầu bị lệch.

Hướng đầu $\theta_0$ là số đoán nhạy nhất, vì nó từ hướng của vận tốc đoán. Khi nhiễu GPS lớn nó có thể sai rất xa. Mục 7.5 xử lý trường hợp đó.

Trạng thái đầu này được dùng ở ba chỗ: đặt tạm các nút (mục 7.1), làm giá trị trung tâm của factor giữ hướng (mục 6, $\theta_0$ trong $r_0$) và làm điểm xuất phát của đường chỉ dùng IMU (mục 2).

### 4.2. Bản cho các tình huống khó

Khi bật ước lượng bias hoặc Huber (mục 8), `fuse_2d` dùng `initial_state_robust_2d.m`. Hàm này khác bản trên hai điểm.

**Giảm trọng số điểm xa.** Khi có Huber (ngưỡng $c$ khác rỗng), làm 10 lượt. Lượt đầu mọi trọng số bằng 1. Sau mỗi lượt, tính khoảng cách chuẩn hóa của từng điểm tới parabol vừa khớp và đặt trọng số mới:

$$u_i = \frac{\lVert z_i - p(\tau_i) \rVert}{\sigma_g}, \qquad w_i = \min\left(1, \frac{c}{\max(u_i, 10^{-9})}\right) \tag{4.3}$$

rồi khớp lại bằng cách nhân mỗi hàng của hệ (4.1) với $w_i$ (cả hai vế). Vì nhân hàng với $w_i$, trong tổng bình phương điểm $i$ có trọng số $w_i^2$. Không có Huber thì chỉ một lượt, như bản đơn giản.

**Lời đoán cho mọi nút.** Hàm trả thêm vị trí và vận tốc đoán cho mọi nút (kể cả nút trong đoạn mất GPS): vị trí nội suy tuyến tính từ GPS (ngoại suy nếu ngoài khoảng), vận tốc là độ dốc của đường vị trí đã làm mượt bằng bộ lọc Gauss cửa sổ 9. Cần điều này vì khi IMU bị lệch, vận tốc cộng dồn từ IMU trôi rất xa, không dùng làm điểm xuất phát được.

Trong mã: `initial_state_2d.m` (hàm `initial_state_2d`), `initial_state_robust_2d.m` (hàm `initial_state_robust_2d`).

## 5. Gộp số đo IMU (preintegration)

### 5.1. Vì sao gộp

Giữa hai nút liền nhau có 26 mẫu IMU (25 bước, vì IMU 50 Hz, GPS 2 Hz). Nếu mỗi mẫu là một ẩn số thì bài toán lớn gấp 25 lần mà không thêm thông tin. Preintegration gộp các mẫu đó thành một số đo duy nhất cho cặp nút. Phương pháp này được mô tả trong Forster và cộng sự (2017), công thức 33 đến 38: số đo gộp được tính trong hệ trục của nút đầu đoạn nên không phụ thuộc vào trạng thái của nút đó. Bài báo làm cho chuyển động 3D; bản 2D ở đây là dạng đơn giản của cùng ý.

Mẫu đầu và mẫu cuối của mỗi đoạn trùng với hai lần đo GPS. Với nút thứ $k$, chỉ số mẫu IMU là mẫu gần nhất về thời gian với thời điểm của nút (`idx`), và thời gian của đoạn là $T_k = t^{\text{IMU}}_{\text{idx}(k+1)} - t^{\text{IMU}}_{\text{idx}(k)}$.

### 5.2. Một bước

Trong mỗi đoạn, bắt đầu với $\Delta\theta = 0$, $\Delta v = [0, 0]^\top$, $\Delta p = [0, 0]^\top$, $P = 0_{5 \times 5}$. Gọi $\omega_m$, $a_m = [a_{x,m}, a_{y,m}]^\top$ là số đo (đã lọc, đã trừ bias nếu đang ước lượng) ở mẫu $m$, và $\Delta t = t_{m+1} - t_m$. Một bước từ mẫu $m$ sang $m + 1$:

$$\theta' = \Delta\theta + \tfrac{1}{2}(\omega_m + \omega_{m+1})\,\Delta t \tag{5.1}$$

$$\alpha_0 = R(\Delta\theta)\, a_m, \qquad \alpha_1 = R(\theta')\, a_{m+1}, \qquad \bar\alpha = \tfrac{1}{2}(\alpha_0 + \alpha_1) \tag{5.2}$$

$$\Delta p \leftarrow \Delta p + \Delta v\,\Delta t + \frac{2\alpha_0 + \alpha_1}{6}\,\Delta t^2 \tag{5.3}$$

$$\Delta v \leftarrow \Delta v + \bar\alpha\,\Delta t \tag{5.4}$$

$$\Delta\theta \leftarrow \theta' \tag{5.5}$$

Thứ tự quan trọng: (5.3) dùng $\Delta v$ cũ nên phải làm trước (5.4). Hệ số $\frac{2}{6}$ và $\frac{1}{6}$ đến từ giả thiết gia tốc (đã quay về trục đầu đoạn) đổi tuyến tính từ $\alpha_0$ đến $\alpha_1$ trong một bước: tích phân hai lần cho $\alpha_0 \frac{\Delta t^2}{2} + (\alpha_1 - \alpha_0)\frac{\Delta t^2}{6}$.

Sau 25 bước ta có số đo gộp $(\Delta\theta, \Delta v, \Delta p)$ và ma trận $P$.

### 5.3. Số đo gộp nối hai nút thế nào

Số đo gộp được đo theo trục xe tại nút đầu $k$. Mô hình nối hai nút $k$ và $k+1$ là:

$$\theta_{k+1} = \theta_k + \Delta\theta \tag{5.6}$$

$$v_{k+1} = v_k + R(\theta_k)\,\Delta v \tag{5.7}$$

$$p_{k+1} = p_k + v_k\,T_k + R(\theta_k)\,\Delta p \tag{5.8}$$

Chú ý: $\Delta p$ không phải quãng đường xe đi. Nó chỉ là phần lệch so với khi xe chạy thẳng đều với vận tốc đầu; phần chạy đều là $v_k T_k$. Công thức (5.7) và (5.8) cũng là cách mã đặt tạm các nút ở mục 7.1.

### 5.4. Độ tin cậy

Sai số của số đo gộp được theo dõi bằng ma trận hiệp phương sai $P$ cỡ $5 \times 5$ cho vector sai số $[\delta\theta, \delta v_x, \delta v_y, \delta p_x, \delta p_y]$ (cùng thứ tự $\theta, v_x, v_y, x, y$ như trạng thái). Mỗi mẫu IMU có nhiễu độc lập, phương sai

$$Q = \operatorname{diag}(\sigma_g^2,\ \sigma_a^2,\ \sigma_a^2) \tag{5.9}$$

($\sigma_g$ là `gyro_sigma`, $\sigma_a$ là `accel_sigma`, đều tính cho mẫu chưa lọc.) Sau mỗi bước (5.1) đến (5.5):

$$P \leftarrow F P F^\top + G Q G^\top \tag{5.10}$$

Hai ma trận được tính như sau, với $S = \begin{bmatrix} 0 & -1 \\ 1 & 0 \end{bmatrix}$ (đạo hàm của phép quay: $dR/d\theta = S R$), $R_0 = R(\Delta\theta)$ lấy trước bước, và $\bar\alpha$ ở (5.2):

$$F = \begin{bmatrix} 1 & 0 & 0 \\ S\bar\alpha\,\Delta t & I_2 & 0 \\ \tfrac{1}{2}S\bar\alpha\,\Delta t^2 & \Delta t\, I_2 & I_2 \end{bmatrix}, \qquad G = \begin{bmatrix} \Delta t & 0 \\ 0 & R_0\,\Delta t \\ 0 & \tfrac{1}{2}R_0\,\Delta t^2 \end{bmatrix} \tag{5.11}$$

Ở dạng khối: cột đầu của $F$ nói rằng sai góc $\delta\theta$ làm gia tốc bị quay sai nên sai vận tốc $S\bar\alpha\Delta t\,\delta\theta$ và sai vị trí $\frac{1}{2}S\bar\alpha\Delta t^2\,\delta\theta$; khối $\Delta t\, I_2$ là sai vận tốc làm sai vị trí. Cột đầu của $G$ là nhiễu con quay đi vào góc, hai cột sau là nhiễu gia tốc đi vào vận tốc và vị trí. Mã dùng $R_0$ (phép quay đầu bước) cho nhiễu, và $\bar\alpha$ cho $F$. Cách tính độ tin cậy kiểu này được mô tả trong Forster và cộng sự (2017), mục VI-B (công thức 39 đến 43) và phụ lục IX-A (lan truyền nhiễu theo từng bước).

### 5.5. Trọng số cho bộ giải

Ma trận trọng số $W_k$ (cỡ $5 \times 5$) thỏa $W_k^\top W_k = P_k^{-1}$, tính bằng phân tích Cholesky:

$$W_k = \operatorname{chol}\!\left((P_k + 10^{-14} I_5)^{-1}\right) \tag{5.12}$$

Số $10^{-14}$ chỉ để $P$ luôn nghịch đảo được. Độ lệch của factor IMU nhân với $W_k$ sẽ có phương sai đơn vị.

### 5.6. Đạo hàm theo bias

Khi ước lượng bias $b = [b_g, b_{ax}, b_{ay}]^\top$ (mục 8.2), mã cần biết số đo gộp đổi thế nào khi trừ thêm $b$ khỏi mọi số đo. Hàm tính luôn ma trận $B$ cỡ $5 \times 3$, là đạo hàm chính xác của các phép cộng dồn ở trên theo $b$. Gọi các hàng của $B$ lần lượt là $d\theta$ ($1 \times 3$), $dv$ ($2 \times 3$), $dp$ ($2 \times 3$), khởi đầu bằng 0 và $E = \begin{bmatrix} 0 & 1 & 0 \\ 0 & 0 & 1 \end{bmatrix}$ (chọn $b_{ax}$, $b_{ay}$). Mỗi bước, theo đúng thứ tự mã:

$$d\theta' = d\theta - [\Delta t,\ 0,\ 0], \quad d\alpha_0 = S\alpha_0\, d\theta - R_0 E, \quad d\alpha_1 = S\alpha_1\, d\theta' - R_1 E \tag{5.13}$$

$$dp \leftarrow dp + dv\,\Delta t + \frac{2\,d\alpha_0 + d\alpha_1}{6}\Delta t^2, \qquad dv \leftarrow dv + \frac{d\alpha_0 + d\alpha_1}{2}\Delta t, \qquad d\theta \leftarrow d\theta' \tag{5.14}$$

với $R_1 = R(\theta')$. Phép sửa bậc nhất theo $b$ rồi là $[\Delta\theta; \Delta v; \Delta p] + B\,(b - b_0)$ (công thức 8.2). Việc sửa bậc nhất theo bias thay vì gộp lại được mô tả trong Forster và cộng sự (2017), công thức 44 và phụ lục IX-B.

Trong mã: `preintegrate_2d.m` (hàm `preintegrate_2d`); `join_links` trong `fuse_2d.m` gọi hàm này cho từng đoạn, gán thêm `T` và `W`.

## 6. Factor graph

### 6.1. Biến

Biến là $X = (s_1, \dots, s_K)$, mỗi $s_k$ là năm số (1.1). Có $5K$ ẩn số (thêm 3 nếu ước lượng bias). Với 60 giây dữ liệu, GPS 2 Hz, $K = 121$ nút, 605 ẩn số.

### 6.2. Các factor và độ lệch

**Factor IMU** giữa nút $k$ và $k+1$ ($k = 1, \dots, K-1$). Độ lệch là hiệu giữa điều hai nút nói và số đo gộp, đưa về trục xe của nút $k$:

$$e_k = \begin{bmatrix} \operatorname{wrap}(\theta_{k+1} - \theta_k - \Delta\theta_k) \\ R(\theta_k)^\top (v_{k+1} - v_k) - \Delta v_k \\ R(\theta_k)^\top (p_{k+1} - p_k - v_k T_k) - \Delta p_k \end{bmatrix}, \qquad r^{\text{IMU}}_k = W_k\, e_k \tag{6.1}$$

Hàm $\operatorname{wrap}(\varphi) = \operatorname{atan2}(\sin\varphi, \cos\varphi)$ đưa hiệu góc về khoảng $(-\pi, \pi]$, để $179^\circ$ và $-179^\circ$ cách nhau $2^\circ$ chứ không phải $358^\circ$. Đây là (5.6) đến (5.8) viết dưới dạng "số tính được trừ số đo".

**Factor GPS** cho mỗi nút có số đọc $z_k$:

$$r^{\text{GPS}}_k = \frac{p_k - z_k}{\sigma_g^{\text{GPS}}} \tag{6.2}$$

($\sigma_g^{\text{GPS}}$ là `gps_sigma`, độ lệch chuẩn mỗi trục.)

**Factor giữ hướng** cho nút đầu:

$$r_0 = \frac{\operatorname{wrap}(\theta_1 - \theta_0)}{\sigma_0}, \qquad \sigma_0 = 30^\circ = \frac{\pi}{6}\ \text{rad} \tag{6.3}$$

$\theta_0$ là hướng đoán ở mục 4. Factor này rất lỏng. Nó có để bài toán vẫn giải được khi xe đi thẳng đều, vì lúc đó hướng không bị ràng buộc bởi gì khác. Giá trị đoán lấy từ GPS, không lấy từ đường thật.

### 6.3. Hàm cần làm nhỏ

$$F(X) = \underbrace{\frac{1}{2}\sum_{k=1}^{K-1} \lVert r^{\text{IMU}}_k \rVert^2 + \frac{1}{2}\, r_0^2}_{\text{cost\_imu trong mã}} + \underbrace{\frac{1}{2}\sum_{k=1}^{K} \lVert r^{\text{GPS}}_k \rVert^2}_{\text{cost\_gps trong mã}} \tag{6.4}$$

Vì $W_k^\top W_k = P_k^{-1}$, số hạng IMU bằng $\frac{1}{2}\sum e_k^\top P_k^{-1} e_k$, tức mỗi factor được tính theo độ tin cậy của nó. Mã gộp factor giữ hướng vào `cost_imu`.

Số liệu: có $5(K-1)$ độ lệch IMU, $2K$ độ lệch GPS và 1 độ lệch giữ hướng, tổng $7K - 4$ (với $K = 121$ là 843), so với $5K$ ẩn số. Số đo dư ra là $2K - 4$ (238). Số này dùng ở phép kiểm tra mục 7.5.

### 6.4. Đồ thị thưa

Mỗi factor IMU chỉ dính hai nút liền nhau, mỗi factor GPS và factor giữ hướng chỉ dính một nút. Nên ma trận $H$ ở mục 7 chỉ có các khối $5 \times 5$ ở đường chéo và hai bên (dạng ba đường chéo theo khối). Máy tính giải hệ thưa này rất nhanh dù có hàng trăm ẩn.

Trong mã: tính độ lệch ở `linearize_2d.m` (hàm `linearize_2d`, ba phần ghi chú 1, 2, 3 ứng với ba loại factor), tổng chi phí tính ở cuối hàm; `place_dots` và `join_links` trong `fuse_2d.m`.

## 7. Bộ giải

### 7.1. Nghiệm đoán đầu tiên

Nút đầu nhận $[\theta_0, v_0, p = z_1]$, với $\theta_0$, $v_0$ ở mục 4. Các nút sau được nối theo số đo gộp bằng cách dùng (5.6), (5.7) cho hướng và vận tốc, còn vị trí lấy bằng điểm GPS của nút:

$$\theta_{k+1} = \theta_k + \Delta\theta_k, \qquad v_{k+1} = v_k + R(\theta_k)\,\Delta v_k, \qquad p_{k+1} = z_{k+1} \tag{7.1}$$

Nghiệm đoán này khớp GPS hoàn toàn nên lúc đầu chỉ các factor IMU bị căng. Nếu mục 8 đã tính lời đoán cho mọi nút thì vận tốc và vị trí lấy từ lời đoán đó.

### 7.2. Gauss-Newton

Xấp xỉ $r(X + \delta) \approx r + J\delta$, với $J = \partial r / \partial X$ là ma trận đạo hàm. Cho bước $\delta$ làm nhỏ nhất $\frac{1}{2}\lVert r + J\delta\rVert^2$, ta có phương trình chuẩn

$$(J^\top J)\,\delta = -J^\top r \tag{7.2}$$

Đặt $H = J^\top J$ và $g = J^\top r$, tức giải $H\delta = -g$. Đây là phương pháp Gauss-Newton, mục 3.1 của Madsen, Nielsen và Tingleff (2004), công thức 3.9.

Các khối $J$ của một factor IMU (đã nhân $W_k$, nên mỗi khối là $W_k$ nhân khối dưới đây), với $\partial e_k / \partial s_k$ ở cột trái và $\partial e_k / \partial s_{k+1}$ ở cột phải. Các hàng theo thứ tự (góc, vận tốc, vị trí), các cột theo thứ tự (góc, vận tốc, vị trí). Đặt $ev = R_k^\top(v_{k+1} - v_k)$ và $ep = R_k^\top(p_{k+1} - p_k - v_k T_k)$:

$$\frac{\partial e_k}{\partial s_k} = \begin{bmatrix} -1 & 0 & 0 \\ -S\,ev & -R_k^\top & 0 \\ -S\,ep & -R_k^\top T_k & -R_k^\top \end{bmatrix}, \qquad \frac{\partial e_k}{\partial s_{k+1}} = \begin{bmatrix} 1 & 0 & 0 \\ 0 & R_k^\top & 0 \\ 0 & 0 & R_k^\top \end{bmatrix} \tag{7.3}$$

Cột góc của nút $k$ có $-S\,ev$ và $-S\,ep$ vì $\frac{d}{d\theta}\left(R(\theta)^\top w\right) = -S R(\theta)^\top w$ (hai phép quay trong mặt phẳng giao hoán nên $R^\top S = S R^\top$). Đạo hàm của factor GPS là $\frac{1}{\sigma_g^{\text{GPS}}} I_2$ theo $p_k$, của factor giữ hướng là $\frac{1}{\sigma_0}$ theo $\theta_1$.

### 7.3. Giảm chấn (Levenberg-Marquardt)

Khi nghiệm đoán còn xa, bước Gauss-Newton có thể nhảy quá và làm $F$ tăng. Mã giải bản có giảm chấn:

$$\left(H + \lambda\,\operatorname{diag}(H)\right)\delta = -g \tag{7.4}$$

$\lambda$ càng lớn thì bước càng ngắn và càng thận trọng. Madsen và cộng sự mục 3.2 (công thức 3.13) viết dạng $(J^\top J + \mu I)h = -g$; mã dùng $\operatorname{diag}(H)$ thay cho $I$ để mỗi ẩn số được giảm chấn theo độ cong của chính nó.

### 7.4. Vòng lặp: nhận bước, đổi hệ số giảm chấn, điều kiện dừng

Bắt đầu với $\lambda = 0$. Mỗi vòng:

1. Giải (7.4) để có $\delta$. Gọi $\text{step} = \max_i |\delta_i|$.
2. Thử $X_{\text{new}} = X + \delta$ (hướng $\theta$ cộng thẳng, không đưa về $(-\pi, \pi]$; chỉ khi so hiệu góc trong (6.1) và (6.3) mới dùng `wrap`) và tính lại $F$.
3. Nhận bước nếu $F_{\text{new}} \le F\,(1 + 10^{-12})$. Khi đó $\lambda \leftarrow \lambda / 10$, và nếu $\lambda < 10^{-3}$ thì $\lambda \leftarrow 0$. Khi bước bị bỏ thì $\lambda \leftarrow \max(10^{-3},\ 10\lambda)$.
4. Đánh dấu hội tụ khi $\text{step} < 10^{-6}$ và $\lambda \le 10^{-3}$. Điều kiện về $\lambda$ cần có vì khi $\lambda$ lớn thì bước nào cũng ngắn dù còn xa đáy.

Vòng lặp dừng khi hội tụ, hoặc $\lambda > 10^8$ (không còn cách sửa nào tốt hơn), hoặc đã nhận đủ số bước cho phép `max_iterations` (mặc định 30). Hai trường hợp sau là chưa hội tụ; `est.converged` là sai và `trace.warnings` ghi cảnh báo.

Khi bật Huber (mục 8.3), trọng số được đổi dần nên bước sửa nhỏ đi chậm. Vì vậy có thêm một điều kiện hội tụ: bước vừa nhận mà $F$ giảm ít hơn $10^{-9}F$ và $\lambda = 0$.

### 7.5. Khi bộ giải mắc kẹt: kiểm tra và thử hướng khác

Hàm $F$ không lồi vì có phép quay. Nếu hướng đầu đoán từ GPS sai rất xa thì bộ giải có thể dừng ở một đáy giả. Ngoài đời không có đáp án để so, nhưng tổng độ lệch cuối tự cho biết.

Nếu mức nhiễu khai báo đúng và mô hình đúng, mỗi độ lệch đã chuẩn hóa là một số chuẩn tắc. Gọi $n$ là số đo dư ra so với số ẩn. Tổng $2F$ của $n$ bình phương độc lập là $\chi^2_n$ có trung bình $n$ và phương sai $2n$. Nên $F$ có trung bình $n/2$ và độ lệch chuẩn $\sqrt{n/2}$. Bài toán là không tuyến tính nên đây là xấp xỉ. Mã coi là đáng ngờ khi:

$$F > \frac{n}{2} + 5\sqrt{\frac{n}{2}}, \qquad n = 2M - 4 \tag{7.5}$$

với $M$ là số lần đo GPS. Khi Huber bật, mã trừ khỏi $n$ hai đơn vị cho mỗi số đọc có $u > c$, trừ phần chi phí Huber của chúng khỏi $F$ (chúng được phép ở xa), và coi là đáng ngờ nếu có hơn $M/3$ số đọc như vậy.

Nếu bộ giải không hội tụ hoặc (7.5) đúng, mã giải lại ba lần. Mỗi lần quay hướng đầu và vận tốc đầu một góc $\varphi \in \{\pi/2, -\pi/2, \pi\}$:

$$v_0' = R(\varphi)\,v_0, \qquad \theta_0' = \theta_0 + \varphi \tag{7.6}$$

(giá trị $\theta_0'$ cũng là tâm mới của factor giữ hướng) rồi giữ nghiệm có $F$ nhỏ nhất trong bốn nghiệm (kể cả nghiệm ban đầu). Nếu cuối cùng vẫn đáng ngờ, kết quả có thêm cảnh báo: mức nhiễu khai báo có thể chưa đúng hoặc dữ liệu có lỗi lớn. `trace.restart` ghi hướng được chọn và số hướng đã thử.

### 7.6. Độ không chắc chắn của kết quả

Phương sai của từng ẩn số là đường chéo của $H^{-1}$ ở nghiệm cuối. Mã không nghịch đảo cả ma trận mà phân tích Cholesky $H = R^\top R$, rồi tính $\operatorname{diag}(H^{-1})_i = \sum_j (R^{-\top})_{ji}^2$ theo từng khối 500 cột để đỡ tốn bộ nhớ. Độ lệch chuẩn vị trí `sigma_x`, `sigma_y` của từng nút là căn của các phần tử tương ứng. Nếu $H$ không xác định dương, kết quả là `NaN`.

### 7.7. Hai bản tính độ lệch

`linearize_2d.m` tính từng factor trong một vòng lặp, dễ đọc. `linearize_fast_2d.m` dựng mọi factor một lượt bằng các phép nhân ma trận theo lô, cho kết quả giống hệt (có kiểm tra bằng thử nghiệm). Chọn bằng `opts.fast = 'on'`. Các bảng số nhiều lần chạy (mục 9.4) dùng bản nhanh.

Trong mã: `fuse_2d.m` (các hàm `solve`, `solve_all`, `suspicious`, `inverse_diagonal`, `fuse_2d`), `linearize_2d.m`, `linearize_fast_2d.m`.

## 8. Chống lỗi

Các cách chữa dưới đây mặc định tắt. Khi tắt hết thì kết quả giống hệt thuật toán ở các mục trên. Bật bằng các tùy chọn của `fuse_2d`.

### 8.1. Mất GPS

Khi GPS mất một đoạn, `gps.csv` không có dòng ở đó. Với `opts.fill_gaps = 'on'`, mã đặt thêm nút để IMU vẫn dẫn đường. Gọi $d$ là khoảng cách giữa hai lần có GPS liền nhau, và $d_0$ là trung vị các khoảng cách (khoảng GPS thường). Nếu $d > 1.5 d_0$ thì thêm

$$n = \operatorname{round}(d / d_0) - 1 \tag{8.1}$$

nút cách đều, mỗi nút dời vào mẫu IMU gần nhất. Nút thêm không có factor GPS: vị trí nội suy của nó chỉ dùng để đặt tạm, và hàng GPS tương ứng được nhân với 0. Nút này chỉ nối với các nút bên cạnh bằng factor IMU. Vì giải cả đường một lượt nên GPS sau đoạn mất cũng kéo đoạn đó về.

### 8.2. Ước lượng bias của IMU

Với `opts.estimate_offset = 'on'`, thêm ba ẩn số $b = [b_g, b_{ax}, b_{ay}]^\top$ (con quay, gia tốc `ax`, gia tốc `ay`), coi là không đổi suốt đường chạy. Mô hình số đo là $m = g + b + n$.

Số đo gộp được gộp một lần với $b_0$ (lúc đầu 0), rồi sửa bậc nhất:

$$\begin{bmatrix} \Delta\theta \\ \Delta v \\ \Delta p \end{bmatrix}(b) = \begin{bmatrix} \Delta\theta \\ \Delta v \\ \Delta p \end{bmatrix}(b_0) + B\,(b - b_0) \tag{8.2}$$

với $B$ ở (5.13), (5.14). Độ lệch (6.1) dùng số đo đã sửa, và đạo hàm theo $b$ của factor IMU thứ $k$ là $-W_k B_k$, ba cột thêm vào $J$. Để bài toán giải được khi dữ liệu không đủ nói về $b$, thêm một ràng buộc yếu giữ $b$ quanh 0:

$$r_b = \left[\frac{b_g}{\sigma_{b,g}},\ \frac{b_{ax}}{\sigma_{b,a}},\ \frac{b_{ay}}{\sigma_{b,a}}\right]^\top, \quad \sigma_{b,g} = 20^\circ/\text{s},\ \ \sigma_{b,a} = 0.4905\ \text{m/s}^2\ (= 50\ \text{mg}) \tag{8.3}$$

Hai giá trị này là giá trị chọn làm ràng buộc yếu. Chi phí của $r_b$ được cộng vào `cost_imu`.

Vì (8.2) chỉ đúng gần $b_0$, sau khi hội tụ, nếu $b$ đổi quá $10^{-6}$ và còn bước lặp, mã đặt $b_0 \leftarrow b$, gộp IMU lại, và giải tiếp. Làm tối đa hai lần như vậy.

Bias được thấy nhờ GPS: thuật toán chọn $b$ để đường tính từ IMU khớp các điểm GPS tốt nhất. Không có GPS thì không phân biệt được IMU lệch với xe đang thật sự tăng tốc. Kết quả có độ lệch chuẩn `sigma_gyro`, `sigma_ax`, `sigma_ay` lấy từ $H^{-1}$ như mục 7.6.

### 8.3. Huber cho GPS báo sai

Một số điểm GPS có thể lệch hàng chục mét. Với tổng bình phương, lực kéo của số đo tỉ lệ với khoảng cách, nên một điểm sai kéo rất mạnh. Gọi $u_k = \lVert r^{\text{GPS}}_k \rVert$ (khoảng cách đến số đo chia cho $\sigma$, tính chung cho hai trục). Hàm Huber với ngưỡng $c$ giữ bình phương khi $u \le c$ và chỉ tăng tuyến tính khi xa hơn:

$$\rho(u) = \begin{cases} \tfrac{1}{2}u^2, & u \le c \\ c\,u - \tfrac{1}{2}c^2, & u > c \end{cases} \tag{8.4}$$

Đây đúng là định nghĩa của Huber (1964) trên Wikipedia (mục Definition), với $\delta = c$. Ngưỡng mặc định của mã là $c = 2.5$ (`opts.huber = 'on'`), đổi bằng `opts.huber_limit`.

$F_{\text{GPS}}$ thành $\sum_k \rho(u_k)$ (chỉ tính nút có số đọc). Mã giải bằng cách đặt lại trọng số (iteratively reweighted least squares). Vì $\rho'(u)/u = \min(1, c/u)$, trọng số của số đọc $k$ ở vòng hiện tại là

$$w_k = \min\left(1, \frac{c}{u_k}\right) \tag{8.5}$$

và hai hàng của factor GPS (trong $r$ và $J$) được nhân với $\sqrt{w_k}$. Nút không có số đọc có $w = 0$. Khi đó $H = J^\top J$ và $g = J^\top r$ là gradient và xấp xỉ Gauss-Newton của $\sum \rho$ (bỏ số hạng đạo hàm bậc hai của $\rho$). Số đo sai không bị xóa mà bị làm yếu: lực kéo của nó đứng ở mức $c$.

Hai điều cần nhớ. Một, bước sửa có được nhận hay không là theo chi phí Huber thật (8.4), không theo tổng bình phương đã nhân trọng số. Hai, khi Huber bật thì điều kiện hội tụ thêm một nhánh (mục 7.4) và phép kiểm tra (7.5) được hiệu chỉnh (mục 7.5).

### 8.4. Khởi động bền vững

Khi bật ước lượng bias hoặc Huber, trạng thái đầu và lời đoán cho mọi nút lấy từ hàm khởi tạo bền vững ở mục 4.2. Sau khi đặt tạm các nút theo (7.1), vận tốc và vị trí của mọi nút được thay bằng lời đoán đó.

Trong mã: `linearize_extra_2d.m` (hàm `linearize_extra_2d`: phần 1 sửa số đo theo bias, phần 3 Huber, phần 4 ba cột bias và ràng buộc yếu), `fill_dots` và `solve_all` trong `fuse_2d.m`, `initial_state_robust_2d.m`.

## 9. Chấm điểm

### 9.1. Sai số vị trí

Chỉ bước này mới đọc đường thật $p^{*}$. Với mỗi nút (thời điểm $t_k$), đường thật được đọc ở mẫu thật gần nhất. Nếu đường thật không có hoặc không phủ đủ thời gian (cách quá một khoảng giữa hai mẫu IMU) thì hàm trả về rỗng và không có điểm. Sai số vị trí là khoảng cách:

$$e_k = \sqrt{(x_k - x_k^{*})^2 + (y_k - y_k^{*})^2} \tag{9.1}$$

Có ba chuỗi sai số: của cách kết hợp (`fused`: $x_k, y_k$ từ nghiệm), của đường chỉ dùng IMU (`imu_only`, mục 2) và của chỉ dùng GPS (`gps_only`: khoảng cách từ điểm GPS đến đường thật, chỉ ở các nút có số đọc, các nút thêm ở mục 8.1 là `NaN`).

### 9.2. Gộp thành con số

$$\mathrm{RMSE} = \sqrt{\frac{1}{K}\sum_{k=1}^{K} e_k^2}, \qquad \bar e = \frac{1}{K}\sum_{k=1}^{K} e_k, \qquad e_{\max} = \max_k e_k \tag{9.2}$$

RMSE phạt nặng các lần sai to nên không bao giờ nhỏ hơn $\bar e$. Đề bài hỏi RMSE nên đây là số chính; mã cũng trả `mean` và `max` cho ba cách (`metrics.fused`, `metrics.gps_only`, `metrics.imu_only`).

### 9.3. Một lần chạy phụ thuộc nhiễu

Nhiễu được sinh từ một hạt giống (seed) nên cùng seed cho cùng kết quả. Nhưng một lần chạy chỉ là một mẫu ngẫu nhiên. Muốn biết nhiễu tăng thì kém đi bao nhiêu phải chạy nhiều lần.

### 9.4. Nhiều lần chạy theo mức nhiễu

`sweep_noise_2d` làm hai việc, mỗi việc ở nhiều mức. Một, nhân độ lệch chuẩn GPS với hệ số trong `[0.25 0.5 1 2 4 8]` (giữ IMU). Hai, nhân mật độ nhiễu của cả gia tốc kế lẫn con quay với hệ số trong `[1 3 10 30 100]` (giữ GPS). Với mỗi mức:

1. Chạy `run_pipeline_2d` với các seed `1:50` (50 lần), cùng các seed cho mọi mức, dùng bản tính nhanh. Thuật toán được báo đúng mức nhiễu mới, vì mức này nằm trong `data.meta.noise`.
2. Lấy RMSE của cách kết hợp và của chỉ dùng GPS ở mỗi lần.
3. Tính trung bình, phân vị 10 % và phân vị 90 % của RMSE qua 50 lần. Công thức phân vị là (9.3) ngay dưới danh sách.
4. Ghi số lần chưa hội tụ (`not_converged`) và số lần phải thử lại hướng đầu (`restarted`, mục 7.5). Lần chưa hội tụ vẫn được tính vào thống kê, vì bỏ chúng sẽ làm kết quả đẹp hơn sự thật. Lần chạy nào báo lỗi thì dừng luôn.

Công thức phân vị: với dãy $x_{(1)} \le \dots \le x_{(n)}$ xếp tăng dần, $n = 50$ và $q \in \{0.10, 0.90\}$ (nội suy thẳng giữa hai số hai bên, giống `numpy.percentile`):

$$\text{vị trí} = 1 + q(n - 1), \qquad v = x_{(\lfloor \text{vị trí} \rfloor)} + (\text{vị trí} - \lfloor \text{vị trí} \rfloor)\left(x_{(\lceil \text{vị trí} \rceil)} - x_{(\lfloor \text{vị trí} \rfloor)}\right) \tag{9.3}$$

Phân vị 10 % và 90 % cho dải: dải rộng nghĩa là kết quả phụ thuộc nhiều vào may rủi.

### 9.5. Kiểm tra lời giải có hợp lý không

Ngoài việc so với đường thật, tổng độ lệch cuối cho phép kiểm tra không cần đáp án: nó nên gần $n/2$ (mục 7.5). Lớn hơn nhiều là dấu hiệu bộ giải mắc kẹt hoặc mức nhiễu khai báo không đúng.

Trong mã: `evaluate_2d.m` (hàm `evaluate_2d`), `sweep_noise_2d.m` (hàm `sweep_noise_2d`, các hàm con `one_level`, `summary`, `percentile`).

## 10. Mở rộng 3D

Mục này mô tả thuật toán của bản 3D: cùng ý tưởng factor graph như bản 2D, nhưng trạng thái có xoay và độ lệch cố định của IMU, và gia tốc kế đo cả trọng lực. Mã nằm trong `src/algorithm/advanced/estimator.py`, đường dẫn tính từ gốc của kho mã (lớp `FactorGraphINS`), phần Python của trang web nằm trong `web/sim3d.py` và `web/sim3d_worker.py`. Mục này chỉ mô tả cách làm; cách sinh dữ liệu 3D nằm trong tài liệu về bộ sinh dữ liệu (`data-generator.md`), mục 10.

Về công cụ: bộ giải 3D dùng thư viện GTSAM 4.3 (các lớp `PreintegratedImuMeasurements`, `ImuFactor`, `GPSFactor`, `GPSFactorArm`, `BetweenFactorConstantBias`, bộ tối ưu Levenberg-Marquardt). Các công thức của GTSAM tính bên trong thư viện; tài liệu này không đọc mã nguồn của GTSAM, nên các công thức dưới đây là công thức của bài báo mà thư viện dựa theo (Forster và cộng sự, 2017), không phải bản chép lại từng dòng của thư viện.

### 10.1. Trạng thái và ẩn số

Nút nằm trên lưới 1 giây (các mẫu IMU cách nhau `fs` mẫu) và thêm một nút ở mẫu IMU gần nhất của mỗi lần đo GPS. Với GPS 1 Hz đúng giây, hai tập này trùng nhau; với GPS 2 Hz hoặc GPS đóng dấu trễ thì có thêm nút, còn đoạn mất GPS vẫn có nút mỗi giây. Mỗi nút $k$ có ba ẩn số:

| Ẩn số | Kiểu | Số chiều | Ý nghĩa |
|---|---|---|---|
| $T_k = (R_k, p_k)$ | tư thế (`Pose3`) | 6 | $R_k$: xoay từ hệ xe sang ENU, $p_k$: vị trí ENU |
| $v_k$ | vectơ | 3 | vận tốc ENU |
| $b_k = (b^a_k, b^g_k)$ | độ lệch IMU | 6 | độ lệch gia tốc kế và con quay |

Mỗi nút có 15 chiều, so với 5 ở bản 2D ($\theta, v_x, v_y, x, y$). Một nút được coi là "có GPS" nếu một lần đo GPS rơi vào mẫu IMU của nút đó. Giờ GPS dùng để ghép là giờ đã sửa: $t_{\text{GPS}} - \delta$, với $\delta$ là độ trễ mà bộ dữ liệu tự khai báo (`timeOffset` của 5A, 5C; `gps_time_offset_s` của 5B; không khai báo thì 0). Lần đo nằm ngoài khoảng thời gian của IMU hoặc cách mẫu gần nhất hơn nửa chu kỳ IMU thì bị bỏ; hai lần đo cùng một mẫu thì giữ lần đầu. Kết quả đếm được ghi lại (tổng số, số gắn được, số bị bỏ).

Khi tuỳ chọn ước lượng độ lệch tắt, hoặc khi IMU là loại lý tưởng, mã dùng **một** biến độ lệch chung cho mọi nút. Khi bật, mỗi nút có biến độ lệch riêng.

### 10.2. Mô hình đo IMU có trọng lực

Số đo gia tốc kế và con quay gồm giá trị thật, độ lệch chậm đổi và nhiễu trắng (Forster và cộng sự 2017, công thức 27 và 28):

$$\tilde\omega = \omega + b^g + \eta^g, \qquad \tilde a = R^{\top}(a - g) + b^a + \eta^a \tag{10.1}$$

- $\omega$: tốc độ quay trong hệ xe. $a$: gia tốc của xe trong ENU. $R$: xoay từ hệ xe sang ENU.
- $g$: vectơ trọng lực trong ENU. Mã đặt $g = [0, 0, -9.81]$ m/s² (trục $z$ hướng lên).
- Đứng yên thì $a = 0$ nên gia tốc kế đo $R^{\top}(-g) + b^a$: nó "cảm" trọng lực, cộng độ lệch.

Đây là mô hình ngược với bộ sinh dữ liệu: bộ sinh tạo $\tilde a$ từ $a$, bộ giải suy $a$ (và $R$, $v$, $p$) ngược từ $\tilde a$.

Khác bản 2D: ở bản 2D không có trọng lực và chỉ có một góc $\theta$. Ở 3D, nếu sai $R$ một chút thì thành phần trọng lực bị chiếu sai vào các trục ngang, tạo ra gia tốc ngang không có thật.

### 10.3. Gộp số đo IMU giữa hai nút (preintegration)

Giữa hai nút $i$ và $j$ có nhiều mẫu IMU ($k = i, \dots, j-1$, bước $\Delta t$). Thay vì thêm một biến cho từng mẫu, mã gộp chúng thành ba "số gia" không phụ thuộc vào trạng thái của nút $i$, giả sử độ lệch $b_i$ không đổi trong khoảng đó (Forster và cộng sự 2017, công thức 33 đến 35):

$$\Delta\tilde R_{ij} = \prod_{k=i}^{j-1} \mathrm{Exp}\!\big((\tilde\omega_k - b^g_i)\,\Delta t\big) \tag{10.2}$$

$$\Delta\tilde v_{ij} = \sum_{k=i}^{j-1} \Delta\tilde R_{ik}\,(\tilde a_k - b^a_i)\,\Delta t \tag{10.3}$$

$$\Delta\tilde p_{ij} = \sum_{k=i}^{j-1}\Big[\Delta\tilde v_{ik}\,\Delta t + \tfrac{1}{2}\,\Delta\tilde R_{ik}\,(\tilde a_k - b^a_i)\,\Delta t^2\Big] \tag{10.4}$$

Ở đây $\mathrm{Exp}$ biến một vectơ quay thành ma trận quay (công thức Rodrigues). Mô hình đo của ba số gia này, theo trạng thái ở hai nút (Forster và cộng sự 2017, công thức 38):

$$\begin{aligned}
\Delta\tilde R_{ij} &= R_i^{\top} R_j\, \mathrm{Exp}(\delta\phi_{ij}) \\
\Delta\tilde v_{ij} &= R_i^{\top}\big(v_j - v_i - g\,\Delta t_{ij}\big) + \delta v_{ij} \\
\Delta\tilde p_{ij} &= R_i^{\top}\big(p_j - p_i - v_i\,\Delta t_{ij} - \tfrac{1}{2} g\,\Delta t_{ij}^2\big) + \delta p_{ij}
\end{aligned} \tag{10.5}$$

với $\Delta t_{ij} = (j - i)\,\Delta t$ và $[\delta\phi_{ij}, \delta v_{ij}, \delta p_{ij}]$ là nhiễu của phép gộp, có trung bình 0 và hiệp phương sai $\Sigma_{ij}$ được tính từ hiệp phương sai của nhiễu trắng của IMU bằng truyền tuyến tính (Forster và cộng sự 2017, mục VI-B, công thức 42 và 43). Một **ImuFactor** là hiệu hai vế của (10.5): ba hàng (xoay, vận tốc, vị trí), mỗi hàng chia cho độ lệch chuẩn tương ứng trong $\Sigma_{ij}$.

Khi bộ giải đổi độ lệch một chút, $b \leftarrow \bar b + \delta b$, ba số gia được sửa bằng khai triển bậc nhất, không gộp lại từ đầu (Forster và cộng sự 2017, công thức 44):

$$\Delta\tilde v_{ij}(b) \approx \Delta\tilde v_{ij}(\bar b) + \frac{\partial \Delta\bar v_{ij}}{\partial b^g}\,\delta b^g + \frac{\partial \Delta\bar v_{ij}}{\partial b^a}\,\delta b^a \tag{10.6}$$

(và công thức tương tự cho $\Delta\tilde R_{ij}$ và $\Delta\tilde p_{ij}$). Đây cùng ý với ma trận $B$ của bản 2D.

**Thông số đưa cho thư viện** (`FactorGraphINS.__init__`):

- Hiệp phương sai gia tốc kế: $\max(N_a,\, 10^{-4})^2\, I_3$ và con quay: $\max(N_g,\, 10^{-6})^2\, I_3$, với $N_a$, $N_g$ là mật độ nhiễu của IMU (liên tục). Ngưỡng dưới tránh hiệp phương sai bằng 0 với IMU lý tưởng.
- Hiệp phương sai tích phân: $10^{-10}\, I_3$.
- Trọng lực $[0, 0, -9.81]$.

**Cách đưa mẫu vào thư viện** (hàm `pim`, tuỳ chọn `integration`): mặc định `trapezoid`. Với mỗi bước, mã lấy tốc độ quay trung bình $\bar\omega = \tfrac{1}{2}(\tilde\omega_m + \tilde\omega_{m+1})$ và gia tốc $\bar a = \tfrac{1}{2}\big(\tilde a_m + \mathrm{Exp}(\bar\omega\,\Delta t)\,\tilde a_{m+1}\big)$ (xoay mẫu kế về hệ xe của mẫu hiện tại, rồi lấy trung bình), rồi đưa $(\bar a, \bar\omega, \Delta t)$ cho thư viện. Tuỳ chọn khác `zoh` đưa thẳng từng mẫu, coi nó không đổi trong cả bước. Chú thích trong mã nói `trapezoid` đúng hơn khi xe đang quay.

### 10.4. Dây IMU

Giữa nút $k-1$ và $k$ có hai loại dây:

1. **ImuFactor** nối $T_{k-1}, v_{k-1}, T_k, v_k, b_{k-1}$ (mục 10.3).
2. Khi mỗi nút có độ lệch riêng: **dây độ lệch chậm đổi**, một ràng buộc giữa $b_{k-1}$ và $b_k$ (`BetweenFactorConstantBias`) với giá trị đo bằng 0 và độ lệch chuẩn

$$b_k - b_{k-1} \sim \mathcal{N}\big(0,\; q^2\,\Delta t\, I\big), \qquad q_a = \sqrt{\sigma_{rw,a}^2 + \frac{2\,\sigma_{bi,a}^2}{\tau}}, \quad q_g = \sqrt{\sigma_{rw,g}^2 + \frac{2\,\sigma_{bi,g}^2}{\tau}} \tag{10.7}$$

($\Delta t$ là khoảng giữa hai nút, 1 giây). Bộ sinh dữ liệu 3D tạo độ lệch bằng một bước ngẫu nhiên (độ lệch chuẩn bước $\sigma_{rw}\sqrt{\Delta t}$) cộng một quá trình Gauss-Markov bậc 1 (độ lệch chuẩn $\sigma_{bi}$, thời gian tương quan $\tau$). Phương sai của hiệu hai giá trị liền nhau của quá trình Gauss-Markov là $2\sigma_{bi}^2 (1 - \phi)$ với $\phi = e^{-\Delta t/\tau}$, xấp xỉ $2\sigma_{bi}^2\,\Delta t/\tau$ khi $\Delta t \ll \tau$. Mã gộp hai thành phần thành **một** bước ngẫu nhiên tương đương có độ lệch chuẩn $q\sqrt{\Delta t}$ (công thức 10.7). Đây là xấp xỉ: mô hình của bộ giải đơn giản hơn mô hình của bộ sinh.

### 10.5. Dây GPS và khoảng lệch ăng-ten

Tại nút có GPS, một dây nối $T_k$ với số đọc GPS $z_k$ (ENU).

- Không bù ăng-ten (`GPSFactor`): $z_k = p_k + n$.
- Có bù ăng-ten (`GPSFactorArm`, tuỳ chọn `lever`): ăng-ten cách IMU một khoảng $l$ trong hệ xe nên

$$z_k = p_k + R_k\, l + n \tag{10.8}$$

với $l$ lấy từ thông số của bộ dữ liệu (mặc định $[0.3, 0, 0.5]$ m). Nếu không bù mà ăng-ten thật lệch thì mô hình có một độ lệch vị trí phụ thuộc hướng xe mà bộ giải coi là nhiễu.

Nhiễu $n$ có độ lệch chuẩn riêng cho ba trục ENU. Bộ giải được đưa

$$\sigma_E = \sigma_N = \sqrt{\sigma_H^2 + \sigma_{corrH}^2}, \qquad \sigma_U = \sqrt{\sigma_V^2 + \sigma_{corrV}^2} \tag{10.9}$$

tức căn của tổng hai phương sai (nhiễu trắng và nhiễu trôi chậm), với mức tối thiểu 0.05 m (thư viện không nhận độ lệch chuẩn bằng 0). Cách này coi nhiễu trôi chậm như nhiễu trắng thêm vào, vì vậy là xấp xỉ: các lần đo GPS liền nhau thật ra tương quan với nhau.

### 10.6. Trạng thái đầu và các dây khởi đầu

Ở nút 0 có ba dây ràng buộc ban đầu:

| Dây | Giá trị | Độ lệch chuẩn |
|---|---|---|
| Tư thế $T_0$ | giá trị khởi tạo (mục dưới) | xoay: 1°, 1°, 2° (roll, pitch, yaw) và vị trí 0.1 m khi lấy từ đáp án; 2°, 2°, 5° và độ lệch chuẩn GPS khi tự khởi tạo lúc đứng yên; 5°, 5°, 10° và độ lệch chuẩn GPS khi xe đang chạy từ đầu |
| Vận tốc $v_0$ | khởi tạo | 0.05 m/s mỗi trục (0.5 m/s khi xe đang chạy từ đầu) |
| Độ lệch $b_0$ | 0 và độ lệch con quay đo lúc đứng yên | gia tốc kế 0.3 m/s², con quay $1^\circ/s$ khi lấy từ đáp án và $2 \cdot 10^{-4}$ rad/s khi tự khởi tạo; $10^{-8}$ nếu không ước lượng độ lệch; $10^{-6}$ nếu IMU lý tưởng |

Có hai cách lấy trạng thái đầu (tuỳ chọn `init`):

- `truth`: lấy xoay, vị trí, vận tốc đầu từ đáp án. Chỉ để so sánh, vì thuật toán thật không có đáp án.
- `self` (tự khởi tạo): dùng khoảng đầu xe đứng yên (`static_s` giây tính từ mẫu IMU đầu tiên, mặc định 4.5 s; trên web nhỏ hơn thời gian đứng yên cấu hình trừ 0.5 s).
  - Roll và pitch từ gia tốc kế trung bình $f = (f_x, f_y, f_z)$ lúc đứng yên, vì khi đó gia tốc kế chỉ đo trọng lực:

$$\text{roll} = \mathrm{atan2}(f_y, f_z), \qquad \text{pitch} = \mathrm{atan2}\!\big(-f_x,\; \sqrt{f_y^2 + f_z^2}\big) \tag{10.10}$$

  - Độ lệch con quay ban đầu: trung bình số đo con quay lúc đứng yên (lúc đó con quay đo đúng độ lệch).
  - Yaw: lúc đứng yên không đo được. Xe chạy theo hướng đầu xe nên mã lấy hướng của vận tốc GPS ở 3 lần đo đầu tiên có tốc độ trên 3 m/s, lấy trung bình theo vòng tròn: $\text{yaw} = \mathrm{atan2}(\overline{\sin h}, \overline{\cos h})$. Nếu không có lần đo nào đủ nhanh, mã đoán 0.
  - Vị trí: trung vị các số đọc GPS lúc đứng yên (trung vị để một lần báo sai không kéo lệch), trừ $R_0\, l$ nếu có bù ăng-ten.
  - Vận tốc đầu bằng 0.
  - **Xe đang chạy ngay từ đầu** (dữ liệu 5B không có đoạn đứng yên). Mã xét `static_s` giây đầu: xe được coi là đứng yên nếu cả IMU (độ lệch chuẩn của $|f|$ nhỏ, con quay gần hằng số) lẫn GPS (độ dàn trải vị trí nhỏ hơn 3 lần độ lệch chuẩn GPS) đều yên. Nếu không thì dùng nhánh "đang chạy", chỉ dùng số đo, không dùng đáp án: vận tốc $v_0$ từ đường thẳng khớp qua các vị trí GPS 2 s đầu (có sửa bằng gia tốc từ đường parabol khớp qua 4 s đầu); yaw theo hướng của $v_0$; roll và pitch từ lực riêng trung bình 0.5 s đầu sau khi trừ gia tốc của xe ($f_g = f - R^\top a$, tính lặp 3 lần); vị trí là vị trí khớp tại giờ đầu trừ $R_0\, l$; độ lệch con quay đoán 0. Độ lệch chuẩn đặt cho các dây đầu: xoay 5°, 5°, 10°; vị trí bằng độ lệch chuẩn GPS; vận tốc 0.5 m/s.

### 10.7. Hàm chống số đọc GPS sai (Huber, Cauchy)

Mặc định các dây GPS là bình phương nhỏ nhất. Với tuỳ chọn `robust` mã bọc mô hình nhiễu của dây GPS bằng một hàm mất mát. Với $x$ là độ lệch đã chia cho độ lệch chuẩn, GTSAM ghi hai hàm như sau (GTSAM, `LossFunctions.h`):

**Huber** (tham số $k$):

$$\rho(x) = \begin{cases} \tfrac{1}{2} x^2 & |x| < k \\ \tfrac{1}{2} k^2 + k\,|x - k| & \text{còn lại} \end{cases}, \qquad w(x) = \begin{cases} 1 & |x| < k \\ k / |x| & \text{còn lại} \end{cases} \tag{10.11}$$

**Cauchy** (tham số $k$):

$$\rho(x) = \tfrac{1}{2} k^2 \log\!\Big(1 + \frac{x^2}{k^2}\Big), \qquad w(x) = \frac{k^2}{x^2 + k^2} \tag{10.12}$$

Trọng số $w$ là hệ số mà dây này được nhân khi tính bước sửa: số đọc ở xa bị giảm trọng số. Trang web đặt $k = 2.5$ (thanh trượt "Ngưỡng", khoảng 0.5 đến 5), giá trị chọn cho mô phỏng; giá trị mặc định của lớp `Huber` trong GTSAM là 1.345 và của lớp `Cauchy` là 0.1, mã không dùng hai giá trị đó.

Huber khác Cauchy ở chỗ: khi độ lệch lớn, trọng số của Huber giảm như $1/|x|$, còn của Cauchy giảm như $1/x^2$, tức Cauchy bỏ qua số đo rất xa mạnh hơn.

### 10.8. Hàm mục tiêu và cách giải

Cả graph là một bài toán bình phương nhỏ nhất phi tuyến:

$$\min_{\{T_k, v_k, b_k\}} \;\; \tfrac{1}{2}\Big[\;\sum_{\text{priors}} \|r_0\|^2_{\Sigma_0} + \sum_{k} \|r^{IMU}_k\|^2_{\Sigma_{k-1,k}} + \sum_{k} \|r^{bias}_k\|^2_{Q_k} + \sum_{k \in \text{GPS}} \rho_{k}\!\big(\|r^{GPS}_k\|_{\Sigma^{GPS}}\big)\Big] \tag{10.13}$$

với $\|r\|^2_{\Sigma} = r^{\top} \Sigma^{-1} r$. Ở dạng bình phương thuần thì $\rho(x) = x^2$ (tương ứng nhân $\tfrac12$ đứng ngoài).

Bộ giải: Levenberg-Marquardt của GTSAM, tối đa 100 vòng, dừng khi sai số tương đối và tuyệt đối đều dưới $10^{-9}$, giải hệ tuyến tính bằng phân tích QR đa mặt trận (`MULTIFRONTAL_QR`).

**Cách giải cả quãng đường** (`solver = batch`, hàm `_batch`):

1. Dựng graph dần: mỗi lần thêm một nút, tính preintegration quanh độ lệch hiện tại, thêm dây IMU, dây độ lệch và dây GPS, và đoán giá trị đầu của nút từ số gia (`predict`). Cứ `batch_nodes` = 10 nút thì giải một lần.
2. Nếu ước lượng độ lệch bật: lặp **hai lần** việc sau. Dựng lại toàn bộ dây IMU, tính preintegration quanh độ lệch đã ước lượng cho từng khoảng, rồi giải lại cả graph.
3. Ghi tổng độ lệch cuối (`final_error`) và số vòng lặp.

**Cách giải theo cửa sổ trượt** (`solver = fixedlag`, hàm `_fixed_lag`): mỗi giây thêm một nút, giải lại các nút nằm trong cửa sổ dài `lag` giây (bộ làm trơn `BatchFixedLagSmoother`), và **ghi lại ước lượng của nút mới nhất ngay lúc đó**. Kết quả thu được là kết quả tức thời, không dùng dữ liệu tương lai, nên phản ánh cách chạy trực tiếp trên xe. Cách này thường kém hơn giải cả quãng đường, vì mỗi nút chỉ có dữ liệu cho tới lúc đó. Trên web, độ dài cửa sổ mặc định là 10 giây, từ 2 đến 30; giá trị mặc định của lớp `Options` trong mã là 5 giây.

### 10.9. Tuỳ chọn trên trang web và chấm điểm

Tab 3D gửi một bộ tuỳ chọn cho `solver_arguments` (trong `web/sim3d.py`), chuyển thành `Options`:

| Tuỳ chọn trên web | Giá trị mặc định | `Options` | Tác dụng |
|---|---|---|---|
| Ước lượng độ lệch IMU | bật | `bias` = `rw` (bật) hoặc `none` | mỗi nút một độ lệch và dây độ lệch chậm đổi, hoặc một độ lệch chung gần 0 |
| Bù vị trí ăng-ten | bật | `lever` | dùng `GPSFactorArm` thay `GPSFactor` |
| Chống GPS báo sai | Huber | `robust` | không, `huber` hoặc `cauchy` |
| Ngưỡng | 2.5 | `robust_k` | tham số $k$ ở (10.11), (10.12) |
| Trạng thái ban đầu | tự khởi tạo | `init` | `self` hoặc `truth` |
| Cách giải | cả quãng đường | `solver` | `batch` hoặc `fixedlag` |
| Độ dài cửa sổ | 10 s | `lag` | chỉ dùng cho `fixedlag` |

Bộ giải chạy trong một tiến trình riêng (`web/sim3d_worker.py`), để máy chủ vẫn trả lời các yêu cầu khác.

Chấm điểm (`src/evaluator/metrics.py`, hàm `score`): tại các nút (1 Hz) lấy sai số vị trí $e = \hat p - p$ so với đường thật, rồi tính

$$\text{RMSE}_h = \sqrt{\frac{1}{n}\sum_k \big(e_{E,k}^2 + e_{N,k}^2\big)}, \qquad \text{RMSE}_{3D} = \sqrt{\frac{1}{n}\sum_k \|e_k\|^2} \tag{10.14}$$

cùng sai số lớn nhất theo phương ngang, RMSE ngang trong các đoạn mất GPS, RMSE vận tốc 3D và RMSE của roll, pitch, yaw (hiệu góc quy về $[-180^\circ, 180^\circ)$). Hai dòng tham chiếu của bảng kết quả là "chỉ dùng GPS" (sai số của chính các số đọc GPS) và "chỉ dùng IMU" (tích phân thẳng, bắt đầu từ trạng thái thật).

**So với bản 2D:**

| | Bản 2D | Bản 3D |
|---|---|---|
| Ẩn số mỗi nút | 5 ($\theta, v_x, v_y, x, y$) | 15 (xoay 3, vị trí 3, vận tốc 3, độ lệch 6) |
| Khoảng nút | mỗi lần có GPS (25 mẫu IMU ở mặc định) | lưới 1 giây, thêm nút ở mẫu có GPS |
| Trọng lực | không có | có, $g = [0, 0, -9.81]$ |
| Độ lệch IMU | không đổi, ba ẩn số cho cả đường (tuỳ chọn) | chậm đổi, mỗi nút một giá trị |
| Ăng-ten lệch | không có | có (tuỳ chọn) |
| Bộ giải | mã MATLAB của dự án (Gauss-Newton có giảm chấn) | GTSAM, Levenberg-Marquardt |
| Số giải ở tiến trình | cùng tiến trình MATLAB | tiến trình Python riêng |

Trong mã: `src/algorithm/advanced/estimator.py` (`Options`, `FactorGraphINS`: `pim`, `imu_factors`, `gps_factor`, `initial_state`, `_batch`, `_fixed_lag`), `src/evaluator/metrics.py` (`score`, `references`), `web/sim3d.py` (`solver_arguments`, `make_ds`, `check_options`), `web/sim3d_worker.py` (`Solver`).

## 11. Dữ liệu thật

Mục này nói lần chạy trên bản ghi xe thật khác lần chạy trên dữ liệu mô phỏng ở những điểm nào. Cách đọc và chuẩn bị bản ghi nằm trong tài liệu về bộ sinh dữ liệu (`data-generator.md`), mục 11.

### 11.1. Cùng thuật toán, khác dữ liệu đầu vào

Lần chạy trên dữ liệu thật dùng **đúng** hàm `run_pipeline_2d` của bản 2D (`web/matlab/web_run_real.m` gọi nó). Nghĩa là các bước lọc, đoán trạng thái đầu, gộp số đo IMU, dựng factor graph và giải (các mục 3 đến 8) không đổi. Chỉ khác ở dữ liệu và ở cách chấm điểm. Mã đặt bộ giải: `fill_gaps = on` và `fast = on` (cùng kết quả với bản dễ đọc nhưng nhanh hơn), cùng các tuỳ chọn lọc, `estimate_offset`, `huber` và `huber_limit` như dữ liệu mô phỏng.

### 11.2. Hai điểm khác lớn

**1. Số đo IMU là số đo thật.** Dữ liệu IMU lấy nguyên từ bản ghi, không cộng thêm gì. Thuật toán cần biết mức nhiễu IMU để đặt trọng số cho các dây IMU. Mã dùng mật độ nhiễu trong file metadata của bản ghi, nhân với hệ số $k$ (`imu_noise_scale`):

$$\sigma_a = k\,N_a\sqrt{f_{IMU}}, \qquad \sigma_g = k\,N_g\sqrt{f_{IMU}}, \qquad f_{IMU} = \frac{1}{\mathrm{median}(\Delta t)} \tag{11.1}$$

Hệ số $k = 1$ là tin đúng giá trị trong file. IMU thật có thêm các sai số mà mô hình nhiễu trắng không có (độ lệch, lệch trục, rung), nên mức nhiễu hiệu dụng thường lớn hơn mật độ ghi trong file; $k$ cho phép tin IMU ít đi. Trang web cho $k$ từ 1 đến 50. Công cụ `web/matlab/make_real_study.py` thử một lưới các giá trị $k$ và chọn một giá trị dựa trên **chẩn đoán tổng độ lệch** (xem 11.4), không dựa vào đường tham chiếu; kết quả chọn nằm trong `web/sample/real_study.json` (phần `grid`).

**2. Không có đường thật.** Bản ghi chỉ có GPS. Mã làm như sau (`web_real_data.m`):

- Lấy các điểm GPS của bản ghi làm **đường tham chiếu** $p_{ref}$.
- Số đọc GPS đưa cho thuật toán là đường tham chiếu cộng nhiễu Gauss do ta thêm vào: $z = p_{ref} + \sigma_{gps}\, n$ với $\sigma_{gps}$ = `gps_sigma` (mặc định 2.12 m mỗi trục), $n \sim \mathcal{N}(0, 1)$. Thuật toán tin đúng mức nhiễu $\sigma_{gps}$ này.
- Sai số vị trí được chấm so với đường tham chiếu, ở mẫu IMU gần nhất với mỗi lần đo GPS (đúng cách của `evaluate_2d.m`).

Hệ quả cần nói rõ:

- Đường tham chiếu là một số đo GPS, không phải vị trí đúng tuyệt đối; nó có sai số riêng mà ta không biết. Sai số tính ra là khoảng cách đến đường tham chiếu, không phải đến vị trí thật.
- Nhiễu GPS là nhiễu trắng do ta cộng, không phải nhiễu GPS thật. Nhiễu GPS thật có thể trôi chậm và tương quan theo thời gian, điều bản mô phỏng 2D không có.
- Không có độ lệch IMU thật và không có danh sách số đọc sai, nên trên tab dữ liệu thật mục "độ lệch thật" và "tín hiệu sạch" ghi là không biết (`true = NaN`, lý do `unknown`).

### 11.3. Một lần chạy, từ đầu đến cuối

1. Máy chủ đọc bản ghi vào bộ nhớ và cắt một đoạn 60 giây (`web/kitti.py`, hàm `block`).
2. `web_real_data` dựng `data` (số đo IMU thật, GPS tham chiếu cộng nhiễu, mức nhiễu tin theo 11.1) và các tuỳ chọn.
3. `run_pipeline_2d` lọc IMU, đoán trạng thái đầu, dựng và giải factor graph, tính đường "chỉ dùng IMU" và chấm điểm.
4. `web_run_real` đóng gói kết quả: đường ước lượng, đường tham chiếu, số đọc GPS có nhiễu, trọng số của từng số đọc, đường chỉ dùng IMU, phổ tần số của số đo thô và số đo đã lọc, sai số theo thời gian, ba bộ chỉ số (kết hợp, chỉ GPS, chỉ IMU), độ lệch ước lượng nếu có và nhật ký các vòng lặp.
5. Nếu yêu cầu có thư mục tải về, ghi `estimate.csv` với các cột `t,x,y,vx,vy,theta`.

### 11.4. Chẩn đoán tổng độ lệch

Không có đường thật nên không thể chỉ nhìn sai số để biết mức nhiễu đã đặt có hợp lý không. Mã tính một chẩn đoán không dùng đường tham chiếu: lấy tổng độ lệch cuối $F$ (mục tiêu của factor graph) so với $n/2$, với $n = 2M - 4$ là số đo dư ra so với số ẩn trong mã ($M$ là số lần đo GPS). Với mô hình nhiễu đúng, hai lần tổng bình phương đã chia cho phương sai, $2F$, có trung bình xấp xỉ $n$ (phân bố khi-bình-phương với $n$ bậc tự do), nên $F$ xấp xỉ $n/2$. Nếu $F$ lớn hơn nhiều thì mô hình nhiễu quá lạc quan hoặc có số đo bất thường. Chẩn đoán này nằm trong kết quả là `final_cost` và `half_n` $= (2M - 4)/2$; đây là chẩn đoán, không phải kiểm định chính xác. Cùng quy tắc, nhưng với ngưỡng $n/2 + 5\sqrt{n/2}$, được `fuse_2d.m` dùng để quyết định có thử lại từ hướng đầu khác hay không.

### 11.5. Bảng điểm có sẵn

Dự án có chạy sẵn bảng so bốn cách (chỉ GPS, cơ bản, có tìm độ lệch, có tìm độ lệch kèm Huber) trên các đoạn 60 giây của bản ghi, nhiều hạt giống nhiễu GPS. Kết quả nằm trong hai file: `web/sample/real_study.json` và `web/sample/real_study_v2.json` (lần chạy thứ hai, dùng để so với lần đầu). Cùng một số đọc GPS có nhiễu được dùng cho cả bốn cách của một hạt giống. Bảng chỉ đúng cho đúng bản gói và file dữ liệu đã dùng: trang web so mã băm SHA-256 của ba file dữ liệu và chỉ hiện bảng khi mã băm khớp.

Trong mã: `web/matlab/web_run_real.m`, `web/matlab/web_real_data.m` (hàm `web_real_data`), `web/matlab/web_real_study_block.m`, `web/matlab/make_real_study.py`, `web/kitti.py` (hàm `block`, `noise_densities`, `axis_checks`), `src/algorithm/baseline/run_pipeline_2d.m`, `src/algorithm/baseline/fuse_2d.m` (hàm `suspicious`).


## 12. Mã giả

Mã giả dưới đây là toàn bộ thuật toán 2D. Từ khóa tiếng Anh, chú thích tiếng Việt. Các chi tiết đã nói ở các mục trên được rút gọn nhưng không đổi nghĩa.

```text
Function RunPipeline(data, opts)
    // Không đọc đường thật ở bước kết hợp
    est, trace <- Fuse(data, opts)
    // Đường chỉ dùng IMU: số đo đã lọc, từ mẫu của nút đầu
    path <- ImuOnly(filtered IMU, trace.initial)
    // Chỉ ở bước này mới đọc đường thật
    errors, metrics <- Evaluate(est, data.gps, path, data.truth)
    Return est, errors, metrics
End Function

Function Fuse(data, opts)
    filt <- cfg.filter,  fs <- 1 / median(diff(imu.t))
    // Lọc xuôi rồi ngược, mục 3
    used <- FilterImu(data.imu, filt, fs)
    // Nút = lần có GPS. Nếu fill_gaps: thêm nút khi d > 1.5 * d0 (mục 8.1)
    nodes <- GPS epochs
    idx <- nearest IMU sample of every node

    If estimate_offset or huber Then
        // Mục 4.2
        init, guess <- InitialStateRobust(gps, nodes, huber)
    Else
        // Parabol qua 9 điểm GPS đầu, mục 4.1
        init <- InitialState(gps)
    End If
    prior <- (theta0 = init.theta, sigma0 = 30 degrees)

    // Gộp IMU từng đoạn, mục 5
    links <- JoinLinks(b = 0)
    best <- SolveAll(init, init.theta, links)

    // Kiểm tra và thử hướng khác, mục 7.5
    If not best.converged or Suspicious(best) Then
        For each turn in (pi/2, -pi/2, pi) Do
            start <- init with velocity rotated by turn
            prior.theta <- init.theta + turn
            other <- SolveAll(start, prior.theta, links)
            If other.cost < best.cost Then best <- other
        End For
    End If

    // diag(inverse(H)) qua Cholesky, mục 7.6
    variance <- diag(inverse(best.H))
    Return est from best.X, with sigma = sqrt(variance)
End Function

Function JoinLinks(b)
    // b = [gyro, ax, ay] bị trừ khỏi số đo trước khi gộp
    For k <- 1 To K - 1 Do
        link <- Preintegrate(IMU samples idx[k] .. idx[k+1] minus b)
        link.T <- t[idx[k+1]] - t[idx[k]]
        // W'W = P^-1, số 1e-14 để P luôn nghịch đảo được
        link.W <- chol(inverse(link.P + 1e-14 * I))
    End For
End Function

Function Preintegrate(t, ax, ay, gyro, sigmaA, sigmaG)
    dtheta <- 0,  dv <- 0,  dp <- 0,  P <- 0
    For m <- 1 To N - 1 Do
        dt <- t[m+1] - t[m]
        theta1 <- dtheta + 0.5 * (gyro[m] + gyro[m+1]) * dt
        // Đưa gia tốc về trục xe lúc đầu đoạn
        a0 <- R(dtheta) * a[m]
        a1 <- R(theta1) * a[m+1]
        am <- 0.5 * (a0 + a1)
        // Độ tin cậy, (5.10) và (5.11)
        P <- F * P * F' + G * Q * G'
        // Dùng dv cũ, nên làm dp trước dv
        dp <- dp + dv * dt + (2 * a0 + a1) / 6 * dt^2
        dv <- dv + am * dt
        dtheta <- theta1
        // Đạo hàm theo bias B, (5.13) và (5.14)
        update B
    End For
    Return dtheta, dv, dp, P, B
End Function

Function SolveAll(init, theta, links)
    // Đặt tạm các nút theo (7.1); nếu có guess thì thay v, p
    X <- place nodes from (theta, init.v) and links
    b <- 0,  b0 <- 0
    result <- Solve(X, b, b0, links)
    If estimate_offset Then
        Repeat at most 2 times
            If not result.converged Then Exit
            If no iterations left Then Exit
            If max|result.b - b0| < 1e-6 Then Exit
            // Gộp lại với bias vừa tìm được
            b0 <- result.b
            result <- Solve(result.X, result.b, b0, JoinLinks(b0))
        End Repeat
    End If
    Return result
End Function

Function Solve(X, b, b0, links)
    lin <- Linearize(X, b, b0, links)
    lambda <- 0,  done <- 0
    While done < max_iterations Do
        // (7.4)
        dx <- -(H + lambda * diag(H)) \ g
        step <- max |dx|
        new <- Linearize(X + dx, b + dx_b, b0, links)
        accepted <- cost(new) <= cost(lin) * (1 + 1e-12)
        converged <- step < 1e-6 and lambda <= 1e-3
        If accepted Then
            X, b, lin <- X + dx, b + dx_b, new
            done <- done + 1
            If huber and lambda = 0 Then
                // F gần như đứng yên thì dừng
                If cost decreased < 1e-9 * cost Then converged <- true
            End If
            lambda <- lambda / 10
            If lambda < 1e-3 Then lambda <- 0
        Else
            lambda <- max(1e-3, 10 * lambda)
        End If
        If converged or lambda > 1e8 Then Exit While
    End While
    Return X, b, lin, converged
End Function

Function Linearize(X, b, b0, links)
    // Factor IMU, (6.1)
    For k <- 1 To K - 1 Do
        correct link by B * (b - b0) if estimating b
        e <- [wrap(th[k+1] - th[k] - dtheta);
              R(th[k])' * (v[k+1] - v[k]) - dv;
              R(th[k])' * (p[k+1] - p[k] - v[k] * T) - dp]
        // Khối J theo (7.3), cũng nhân với W
        r <- W * e
    End For
    // Factor GPS, (6.2)
    For k <- 1 To K Do
        r <- (p[k] - z[k]) / sigmaGps
        If huber and u > c Then scale the two rows by sqrt(c / u)
        If node has no GPS reading Then scale the two rows by 0
    End For
    // Factor giữ hướng, (6.3)
    r0 <- wrap(th[1] - prior.theta) / prior.sigma
    If estimating b Then
        add columns -W * B and the weak constraint b / sigma_b
    End If
    Return r, J, H = J'J, g = J'r, cost_imu, cost_gps
End Function

Function Evaluate(est, gps, imuOnly, truth)
    For each node k Do
        // Đường thật đọc ở mẫu IMU gần nhất
        e_fused[k]    <- distance(est.p[k], truth)
        e_imu_only[k] <- distance(imuOnly.p[k], truth)
    End For
    // Chỉ ở các nút có số đọc GPS
    e_gps[k] <- distance(gps point, truth)
    For each of the three error series Do
        rmse <- sqrt(mean(e^2)),  mean <- mean(e),  max <- max(e)
    End For
End Function
```

## 13. Bản đồ mã nguồn

Đường dẫn tính từ gốc của kho mã.

| Phần của thuật toán | File | Hàm | Việc |
|----------|----------------------------|---------------------------|----------------|
| Chuỗi chạy trọn | `run_pipeline_2d.m` | `run_pipeline_2d` | gọi `fuse_2d`, tính đường chỉ dùng IMU, chấm điểm |
| Kết hợp | `fuse_2d.m` | `fuse_2d` | lọc, chọn nút, trạng thái đầu, gộp IMU, giải, kiểm tra, phương sai |
| | `fuse_2d.m` | `join_links` | gọi `preintegrate_2d` cho từng đoạn, thêm `T` và `W` |
| | `fuse_2d.m` | `place_dots` | nghiệm đoán đầu tiên (7.1) |
| | `fuse_2d.m` | `solve_all`, `solve` | giải một lần từ một hướng đầu; Gauss-Newton có giảm chấn |
| | `fuse_2d.m` | `suspicious` | phép kiểm tra (7.5) |
| | `fuse_2d.m` | `fill_dots` | thêm nút khi mất GPS (8.1) |
| | `fuse_2d.m` | `inverse_diagonal` | đường chéo của $H^{-1}$ qua Cholesky (7.6) |
| Chỉ dùng IMU | `imu_only_2d.m` | `imu_only_2d` | cộng dồn (2.2) đến (2.4) |
| Lọc | `filter_imu_2d.m` | `filter_imu_2d`, `design`, `zero_phase` | ba loại bộ lọc, lọc xuôi ngược |
| Trạng thái đầu | `initial_state_2d.m` | `initial_state_2d` | parabol qua vài điểm GPS đầu |
| | `initial_state_robust_2d.m` | `initial_state_robust_2d` | bản có trọng số và lời đoán mọi nút |
| Gộp IMU | `preintegrate_2d.m` | `preintegrate_2d` | số đo gộp, $P$, $B$ |
| Độ lệch và đạo hàm | `linearize_2d.m` | `linearize_2d` | $r$, $J$, $H$, $g$ cho ba loại factor |
| | `linearize_fast_2d.m` | `linearize_fast_2d` | cùng kết quả, dựng một lượt |
| | `linearize_extra_2d.m` | `linearize_extra_2d` | bias, Huber, nút thiếu số đọc |
| Chấm điểm | `evaluate_2d.m` | `evaluate_2d` | $e_k$, RMSE, trung bình, lớn nhất |
| Nhiều lần chạy | `sweep_noise_2d.m` | `sweep_noise_2d` | theo mức nhiễu, 50 seed |
| Tham số | `default_config_2d.m` | `default_config_2d` | mọi giá trị mặc định |
| Bản 3D (mục 10) | `src/algorithm/advanced/estimator.py` | `FactorGraphINS` | graph 3D bằng GTSAM |
| | `src/evaluator/metrics.py` | `score` | chấm điểm 3D |
| | `web/sim3d.py` | `solver_arguments` | tùy chọn của trang web |
| Dữ liệu thật (mục 11) | `web/matlab/web_run_real.m` | `web_run_real` | chạy `run_pipeline_2d` trên bản ghi |
| | `web/matlab/web_real_data.m` | `web_real_data` | dựng `data` từ bản ghi |

## 14. Nguồn

Mỗi nguồn dưới đây đã được mở và đối chiếu khi viết. Các công thức còn lại (quy tắc hình thang, bình phương nhỏ nhất, hàm quay, phân tích Cholesky, bộ lọc FIR cửa sổ Hamming, phép biến đổi song tuyến tính và hiệu chỉnh trước tần số cắt bằng $\tan$) là kiến thức cơ bản.

- Forster, Carlone, Dellaert, Scaramuzza (2017), *On-Manifold Preintegration for Real-Time Visual-Inertial Odometry*, IEEE Transactions on Robotics (arXiv 1512.02363). Công thức 33 đến 38: số đo gộp không phụ thuộc trạng thái đầu đoạn. Mục VI-B, công thức 39 đến 43, và phụ lục IX-A: lan truyền nhiễu. Công thức 44 và phụ lục IX-B: sửa theo bias bằng khai triển bậc nhất.
- Madsen, Nielsen, Tingleff (2004), *Methods for Non-Linear Least Squares Problems*, DTU. Mục 3.1 (công thức 3.9, phương trình chuẩn của Gauss-Newton) và mục 3.2 (công thức 3.13, bước Levenberg-Marquardt).
- Woodman (2007), *An introduction to inertial navigation*, UCAM-CL-TR-696. Công thức 18 (trang 16): sai số vị trí do nhiễu trắng gia tốc kế lớn theo $t^{3/2}$. Mục 3.2.2: angle random walk của con quay.
- Wikipedia, *Huber loss*. Mục Definition: định nghĩa từng đoạn của hàm Huber.
- Bài giảng *Filters design* của môn học (file `4 - Filters design.pdf`), trang 69: bộ lọc Butterworth có đáp ứng biên độ phẳng nhất trong băng thông, giảm đơn điệu, và độ lợi $1/\sqrt{2}$ ($-3$ dB) tại tần số cắt với mọi bậc.
- GTSAM, tệp `LossFunctions.h`: chú thích của lớp `Huber` và lớp `Cauchy` (hàm mất mát, trọng số, giá trị mặc định 1.345 và 0.1). Dùng ở mục 10.7.
- Forster và cộng sự (2017), thêm cho mục 10: công thức 27 và 28 (mô hình đo IMU), công thức 33 đến 35 (số gia gộp), công thức 38 (mô hình đo của số gia), công thức 42 và 43 (nhiễu của số gia), công thức 44 (sửa theo độ lệch).
- Dữ liệu thật của mục 11 thuộc bộ KITTI (Geiger, Lenz, Stiller, Urtasun, 2013); nguồn đầy đủ nằm trong tài liệu về bộ sinh dữ liệu.
