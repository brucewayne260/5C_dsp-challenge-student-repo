# Thao tác và quan sát trên tab Mô phỏng: hai ví dụ có lời thuyết trình

Tài liệu này dẫn bạn đi từng bước trên trang **Mô phỏng** với hai tình huống:

1. **Baseline** (tab Mặt phẳng 2D): xe chạy hình số 8, chỉ có nhiễu trắng.
2. **Nâng cao** (tab Không gian 3D, kịch bản S3 "hầm"): IMU phổ thông, mất GPS 30 giây.

Mỗi bước có ba phần: **Làm gì**, **Quan sát gì**, và **Nói gì** (một đến ba câu để thuyết trình). Các con số lấy từ file kết quả đã lưu trong kho. Trên trang của bạn, con số có thể lệch rất nhỏ nếu bạn đổi thông số.

## Chuẩn bị (2 phút)

1. Bấm đúp `run_web.bat` ở thư mục gốc của kho. Trình duyệt mở `http://127.0.0.1:8766`.
2. Lần đầu MATLAB khởi động ở nền mất khoảng 20 giây. Đợi tới khi trang không còn báo "MATLAB đang khởi động".
3. Mở trang **Mô phỏng** (địa chỉ `/mo-phong`).

> **Lưu ý khi bấm Phát:** nếu Windows đang tắt hiệu ứng động, các bản web cũ nhảy thẳng tới cuối khi bấm Phát. Bản mới phát từng bước: mỗi bước là 1 giây dữ liệu và hiện trong 1 giây chia cho tốc độ đã chọn. Nếu bản web của bạn còn nhảy tới cuối, bạn vẫn đọc được kết quả bằng cách kéo thanh thời gian bằng tay.

---

## Ví dụ 1: Baseline (tab Mặt phẳng 2D)

![Tổng quan tab Mặt phẳng 2D](img/simulation-demo/01-overview-2d.png)

### Đọc dữ liệu mặc định: từng file nói gì

Cấu hình mặc định của trang chạy trên dữ liệu `baseline_seed42` (cùng bộ trong `data/baseline/baseline_seed42/`). Các số dưới đây tôi đọc trực tiếp từ bốn file đó.

| File | Dòng dữ liệu | Cột | Vai trò |
|---|---:|---|---|
| `imu.csv` | `3001` (50 mẫu mỗi giây, từ `t = 0` đến `60 s`) | `t, ax, ay, gyro` | đầu vào |
| `gps.csv` | `121` (2 mẫu mỗi giây, cách nhau `0.5 s`) | `t, x, y` | đầu vào |
| `metadata.json` | một đối tượng | thông số cảm biến, mức nhiễu, hệ trục, đơn vị | đầu vào |
| `ground_truth.csv` | `3001` | `t, x, y, vx, vy, theta, omega` | chỉ dùng để chấm điểm |

**Xe đang chạy thế nào (đọc từ `ground_truth.csv`).**
- Đường số 8: `x` chạy từ `-50` đến `50 m`, `y` từ `-25` đến `25 m`. Một vòng trong 60 giây, dài khoảng `305 m`.
- Tốc độ thay đổi từ `3.46` đến `7.41 m/s`, trung bình `5.08 m/s` (khoảng 18 km/h).
- Lúc bắt đầu xe ở gốc `(0, 0)`, hướng `0.785 rad` (45 độ), vận tốc `(5.236; 5.236) m/s`.
- Tốc độ quay lớn nhất `0.333 rad/s` (khoảng 19 độ mỗi giây), lúc xe vào cua của vòng số 8.

**IMU đo gì (đọc từ `imu.csv`).** Mỗi dòng là một lần đo cách nhau `0.02 s`. Ví dụ hai dòng đầu: `t = 0` cho `ax = -0.015`, `ay = 0.020`, `gyro = 0.0005`; `t = 0.02` cho `ax = 0.020`, `ay = -0.034`, `gyro = -0.0002`.

| Cột | Ý nghĩa | Khoảng giá trị | Độ lệch chuẩn | Trung bình |
|---|---|---|---:|---:|
| `ax` (m/s²) | gia tốc theo hướng đầu xe: dương là đang tăng tốc, âm là đang giảm tốc | `-0.78` đến `0.79` | `0.435` | `0.000` |
| `ay` (m/s²) | gia tốc sang bên trái xe, chủ yếu do xe rẽ (lực hướng tâm) | `-1.20` đến `1.20` | `0.751` | `0.000` |
| `gyro` (rad/s) | tốc độ quay quanh trục thẳng đứng: dương là rẽ trái (ngược chiều kim đồng hồ) | `-0.333` đến `0.333` | `0.186` | `0.000` |

Trung bình đều bằng 0 vì xe đi hết một vòng số 8 đối xứng. Gia tốc thật theo hướng đầu xe chỉ nằm trong `-0.71` đến `0.71 m/s²`; biên độ `ax` đo được lớn hơn một chút (`0.79`) là do nhiễu trắng cộng thêm. IMU **không đo vị trí hay vận tốc**, chỉ đo hai thứ đó (gia tốc và tốc độ quay).

**GPS đo gì (đọc từ `gps.csv`).** Mỗi dòng là một vị trí `(x, y)` tính bằng mét trong hệ trục bản đồ (`x` hướng Đông, `y` hướng Bắc). Ba dòng đầu: `(-2.51; -2.53)` lúc `0 s`, `(2.97; -1.14)` lúc `0.5 s`, `(3.84; 4.13)` lúc `1 s`. Lúc `t = 0` xe thật nằm ở `(0, 0)`, nên điểm GPS đầu đã lệch khoảng `3.6 m`. So với đường thật tại các thời điểm đó:
- độ lệch chuẩn theo `x` là `2.16 m` và theo `y` là `2.21 m`, gần mức khai báo `2.123 m`;
- trung bình lệch rất nhỏ (`0.07 m` và `-0.04 m`), tức nhiễu ngẫu nhiên, không có độ lệch cố định;
- khoảng cách tới đường thật có RMSE `3.096 m` và lớn nhất `6.959 m` (ở giây `43`).

Con số `3.096 m` này chính là ô **Chỉ dùng GPS** trên trang. Nó cũng khớp với lý thuyết: nhiễu `2.123 m` mỗi trục cho khoảng cách trung bình khoảng `2.123 x 1.414 = 3.0 m`.

**`metadata.json` khai báo gì.** Đường `figure8`, nửa bề rộng `50 m`, chu kỳ `60 s`, hạt giống `42`. IMU `50 Hz`, GPS `2 Hz`. Chỉ có nhiễu trắng với ba mức:

| Khóa | Giá trị | Từ đâu ra |
|---|---:|---|
| `accel_sigma` | `0.02775 m/s²` | mật độ nhiễu `400 µg/√Hz` của MPU-6050, nhân căn tần số lấy mẫu |
| `gyro_sigma` | `0.000617 rad/s` | mật độ nhiễu `0.005 °/s/√Hz` của MPU-6050, nhân căn tần số lấy mẫu |
| `gps_sigma` | `2.123 m` mỗi trục | độ chính xác CEP `2.5 m` của u-blox NEO-M8 chia `1.1774` |

Tôi kiểm tra thêm: sai khác giữa `gyro` đo được và `omega` thật có độ lệch chuẩn `0.000616 rad/s`, trùng mức khai báo `0.000617`. Vậy dữ liệu đúng là "đường thật cộng nhiễu trắng theo datasheet".

**Thuật toán được biết gì.** Thuật toán chỉ đọc `imu.csv`, `gps.csv` và mức nhiễu trong `metadata.json`. Nó không đọc `ground_truth.csv`. Ngay cả vận tốc và hướng ban đầu cũng chỉ đoán từ 9 điểm GPS đầu.

### Bước 1. Nhìn bố cục trang

- **Làm gì:** mở tab **Mặt phẳng (2D)**. Giữ nguyên mọi thông số mặc định (nếu đã đổi, bấm **Về mặc định**).
- **Quan sát gì:** bên trái có 6 nhóm thông số (**Đường đi**, **IMU**, **GPS**, **Bộ lọc**, **Bộ giải**, **Tình huống khó**). Bên phải là **Bản đồ 2D**, hình 3D với trục đứng là thời gian, thanh phát lại, các ô kết quả và các biểu đồ.
- **Nói gì:** "Đây là bản baseline theo đề chung. Một xe chạy hình số 8 trên mặt phẳng trong 60 giây. Mọi thông số bên trái đều chỉnh được, mỗi lần chỉnh thì thuật toán chạy lại ngay."

### Bước 2. Đọc đầu vào của bài toán

- **Làm gì:** nhìn các nhóm **Đường đi**, **IMU**, **GPS**.
- **Quan sát gì:** đường số 8 rộng 100 m, chu kỳ 60 s. IMU lấy mẫu 50 lần mỗi giây, GPS 2 lần mỗi giây. Nhiễu theo datasheet: gia tốc kế 0,02775 m/s², con quay 0,000617 rad/s, GPS 2,123 m mỗi trục. Bấm dấu **?** cạnh từng tham số để đọc nguồn.
- **Nói gì:** "Hai cảm biến có điểm mạnh khác nhau. IMU nhanh, mượt nhưng chỉ đo sự thay đổi. GPS chậm, nhiễu vài mét nhưng cho vị trí thật. Dữ liệu ở đây là mô phỏng, nhiễu đặt theo datasheet MPU-6050 và u-blox NEO-M8."

### Bước 3. Bấm Phát và xem ba đường

![Thanh phát lại và các nút thao tác](img/simulation-demo/02-controls-and-playback.png)

- **Làm gì:** chọn tốc độ **1x**, bấm **Phát**. Thử thêm **4x**. Bấm **Dừng** hoặc kéo thanh thời gian để dừng ở một thời điểm bất kỳ.
- **Quan sát gì:** trên **Bản đồ 2D** có
  - các chấm GPS rải quanh đường thật;
  - đường **kết hợp IMU + GPS** (nét liền) bám sát đường thật;
  - đường **chỉ dùng IMU** (nét đứt) trôi dần ra xa, có thể ra ngoài khung hình.
- **Nói gì:** "GPS lệch quanh đường thật vài mét nhưng không trôi. IMU một mình thì ban đầu bám tốt, rồi trôi xa dần. Đường kết hợp nằm sát đường thật nhất."

### Bước 4. Đọc ba ô kết quả

- **Làm gì:** nhìn ba ô số **Kết hợp IMU + GPS**, **Chỉ dùng GPS**, **Chỉ dùng IMU**.
- **Quan sát gì:** mỗi ô có RMSE, sai số trung bình và sai số lớn nhất, đơn vị mét. Với bộ mặc định (hạt giống 42):

| | RMSE (m) | Trung bình (m) | Lớn nhất (m) |
|---|---:|---:|---:|
| Kết hợp IMU + GPS | `0.308` | `0.264` | `0.610` |
| Chỉ dùng GPS | `3.096` | `2.777` | `6.959` |
| Chỉ dùng IMU | `99.648` | `85.226` | `173.476` |

- **Nói gì:** "RMSE là sai số trung bình có phạt nặng các lần lệch lớn. Kết hợp cho 0,31 m, tốt hơn GPS khoảng 10 lần (3,096 chia 0,308) và tốt hơn IMU một mình khoảng 320 lần. Bộ giải báo đã hội tụ và không có cảnh báo."

*Nguồn: `web/sample/run.json` và `web/sample/sim/baseline.json`.*

### Bước 5. Xem sai số theo thời gian

![Các biểu đồ của tab 2D](img/simulation-demo/04-charts-2d.png)

- **Làm gì:** kéo xuống các biểu đồ phía dưới bản đồ.
- **Quan sát gì:**
  - **Biểu đồ 3** (sai số vị trí theo thời gian): đường IMU tăng đều, đường GPS nằm ngang quanh vài mét, đường kết hợp thấp nhất.
  - **Biểu đồ 4**: sai số kết hợp nằm trong vùng tô 3σ, tức bộ giải tự đánh giá đúng độ tin cậy của nó.
  - **Biểu đồ 5** (tổng độ lệch qua từng vòng lặp): đi xuống rồi phẳng, nghĩa là hội tụ.
- **Nói gì:** "Sai số IMU tăng theo thời gian vì phải cộng dồn hai lần. Sai số GPS không tích lũy. Kết hợp lấy cái hay của cả hai. Vùng 3σ cho biết thuật toán biết mình tin được đến đâu."

### Đọc kết quả mặc định: từng con số nghĩa là gì

Với cấu hình mặc định (bộ lọc Butterworth `5 Hz`, thuật toán tin đúng mức nhiễu thật `1x`, không lỗi cảm biến) trang cho kết quả sau.

**Sai số theo thời gian** (mét, đọc từ `web/sample/sim/baseline.json`):

| Thời điểm | Kết hợp | Chỉ GPS | Chỉ IMU |
|---:|---:|---:|---:|
| `0 s` | `0.61` | `3.56` | `3.33` |
| `10 s` | `0.32` | `2.60` | `25.85` |
| `20 s` | `0.19` | `1.77` | `54.61` |
| `30 s` | `0.15` | `3.19` | `85.16` |
| `40 s` | `0.10` | `3.75` | `115.70` |
| `50 s` | `0.37` | `3.18` | `144.40` |
| `60 s` | `0.44` | `4.73` | `173.48` |

**Ba ý rút ra:**
- Sai số **chỉ IMU tăng gần như đều**: từ `3.33 m` lên `173.48 m` sau 60 s, tức khoảng `(173.48 - 3.33) / 60 = 2.84 m` mỗi giây. Tăng đều như vậy phù hợp với việc vận tốc xuất phát đoán từ GPS bị lệch vài m/s (như ví dụ vận tốc ban đầu đã giải thích), và IMU không có cách tự sửa. Đây là suy luận từ hình dạng đường sai số, tôi chưa tách riêng từng nguyên nhân.
- Sai số **GPS** quanh `2` đến `5 m`, không tăng theo thời gian.
- Sai số **kết hợp** chỉ `0.10` đến `0.61 m`, nhỏ hơn GPS ở `119` trên `121` nút. Lớn nhất (`0.61 m`) nằm ở nút đầu tiên, sai số nhỏ hơn ở giữa (theo từng khoảng 10 giây: `0.50, 0.16, 0.21, 0.10, 0.24, 0.42 m`). Hai đầu kém hơn vì nút đầu và nút cuối chỉ có dây IMU ở một phía.

**Các thông số khác trên trang và ý nghĩa của chúng:**

| Thông số | Giá trị mặc định | Ý nghĩa |
|---|---:|---|
| RMSE kết hợp | `0.308 m` | sai số trung bình có phạt nặng các lần lệch lớn, số chính để so sánh |
| Sai số trung bình | `0.264 m` | trung bình thường, luôn nhỏ hơn hoặc bằng RMSE |
| Sai số lớn nhất | `0.610 m` | lần lệch tệ nhất; RMSE nhỏ nhưng số này lớn nghĩa là có điểm vọt |
| Dải bất định `3σ` | trung bình `1.32 m`, lớn nhất `2.03 m` | vùng thuật toán tự cho là chứa đường thật (`sigma_x` trung bình `0.303 m`, `sigma_y` `0.317 m`) |
| Sai số nằm trong dải `3σ` | `121/121` nút | thuật toán không tự tin quá mức; sai số thật lớn nhất `0.61 m` nhỏ hơn nhiều so với dải |
| Cờ hội tụ | đúng | bộ giải dừng vì bước sửa nhỏ hơn `10⁻⁶` |
| Số vòng lặp | `6` | số dòng trong biểu đồ tổng độ lệch |
| Cảnh báo, hướng thử lại | không có | tổng độ lệch cuối hợp lý nên không phải thử hướng khác |

**Biểu đồ 5 (tổng độ lệch F qua từng vòng lặp):**

| Vòng | Tổng độ lệch F | Phần IMU | Phần GPS |
|---:|---:|---:|---:|
| 1 | `7 830 034 489` | `7 830 034 489` | `0` |
| 2 | `6 321 484` | `6 321 357` | `127.1` |
| 3 | `127.31` | `0.329` | `126.98` |
| 4 | `127.221` | `0.242` | `126.979` |
| 5 và 6 | `127.2211` | `0.2424` | `126.9787` |

Vòng 1 là lời đoán ban đầu: các chấm đặt đúng điểm GPS nên phần GPS bằng 0, nhưng dây IMU bị kéo rất căng vì IMU được coi là rất chính xác. Hai vòng sau F giảm mạnh (từ `7.8 x 10⁹` xuống `127`), từ vòng 4 hầu như không đổi: đã hội tụ.

**Vì sao tổng `127.2` là hợp lý.** Có `121` điểm GPS nên số đo dư ra là `n = 2 x 121 - 4 = 238`. Nếu mức nhiễu khai báo đúng thì F kỳ vọng khoảng `n / 2 = 119`, độ lệch chuẩn khoảng `√119 = 10.9`. Kết quả `127.2` chỉ cách kỳ vọng chưa đến một độ lệch chuẩn nên trang không báo cảnh báo. Nếu F lớn hơn nhiều, trang sẽ báo mức nhiễu khai báo có thể chưa đúng.

**Vận tốc và hướng ước lượng** (tôi so `estimate.csv` với đường thật, trang không hiện trực tiếp): ở nút đầu, vận tốc ước lượng `(5.229; 5.280)` so với thật `(5.236; 5.236)`, lệch `0.045 m/s`; hướng `0.791 rad` so với thật `0.785 rad`, lệch khoảng `0.3` độ. Cả đường, sai số vận tốc RMSE là `0.033 m/s`. Nghĩa là sau khi kết hợp với GPS, vận tốc ban đầu được sửa rất chính xác.

### Bước 6. Thử đổi nhiễu GPS

- **Làm gì:** kéo thanh **GPS** (độ nhiễu) lên cao, hoặc dùng mục **Thử những điều này**, hoặc ở dưới biểu đồ 6 chọn **Đổi nhiễu GPS**, chọn 50 lần chạy rồi bấm **Tính đường sai số**.
- **Quan sát gì:** khi nhiễu GPS tăng thì GPS đơn thuần xấu đi nhanh, kết hợp xấu đi chậm hơn nhiều. Theo bảng 50 hạt giống:

| Nhiễu GPS | Chỉ GPS, trung bình (m) | Kết hợp, trung bình (m) |
|---:|---:|---:|
| `1×` (2,123 m) | `3.002` | `0.445` |
| `4×` (8,493 m) | `12.008` | `1.713` |
| `8×` (16,987 m) | `24.016` | `3.430` |

- **Nói gì:** "Nhiễu GPS tăng 8 lần thì GPS đơn thuần tệ đi 8 lần. Kết hợp vẫn nhỏ hơn GPS khoảng 7 lần, vì IMU làm mượt nhiễu. Chạy 50 hạt giống để thấy đây không phải do may rủi."

*Nguồn: `web/sample/noise_sweep.json`.*

### Bước 7. Kết luận ví dụ 1

- **Nói gì:** "Với dữ liệu baseline, kết hợp IMU và GPS bằng factor graph cho sai số khoảng 0,3 m. GPS một mình là 3 m, IMU một mình là gần 100 m. Thuật toán không dùng đường thật để khởi tạo, chỉ dùng chín điểm GPS đầu."

---

## Ví dụ 2: Nâng cao (tab Không gian 3D, kịch bản S3 "hầm")

![Tổng quan tab Không gian 3D](img/simulation-demo/06-tab-3d-overview.png)

### Bước 1. Chuyển sang tab 3D và chọn kịch bản

- **Làm gì:** bấm tab **Không gian (3D)**. Trong nhóm **Kịch bản tuần 2** bấm nút **S3**. Đợi trang tính xong (3D chỉ tính lại sau khi bạn **thả** thanh trượt, và mất vài giây).
- **Quan sát gì:** hình số 8 trong không gian, cao thấp theo độ cao thật.
- **Nói gì:** "Bản nâng cao là 3D: xe chuyển động trong không gian, IMU có trọng lực, GPS nằm lệch so với tâm xe. S3 mô phỏng xe đi qua một hầm."

### Bước 2. Đọc đề bài của kịch bản

- **Quan sát gì:** kịch bản dài 120 s, IMU 100 Hz, GPS 1 Hz. IMU loại phổ thông (có nhiễu, độ lệch, trôi, sai tỉ lệ, lệch trục). Khoảng 3 % số đọc GPS bị sai. **GPS mất hoàn toàn từ giây 40 đến giây 70** (30 giây trong hầm). Ăng-ten GPS đặt lệch tâm xe `[0,3; 0; 0,5] m`.
- **Nói gì:** "Đây là tình huống khó: IMU rẻ, có độ lệch riêng, và 30 giây không có GPS nào. Thuật toán phải tự đoán độ lệch cảm biến và vẫn giữ được đường đi."

*Nguồn: `data/advanced/README.md` và `docs/data-generator.md` mục 10.*

### Bước 3. Bấm Phát và xem đoạn hầm

- **Làm gì:** bấm **Phát** ở tốc độ **2x**. Xoay hình bằng chuột. Thử các nút giãn độ cao `1×`, `2×`, `5×`, `Tự động`.
- **Quan sát gì:** đường kết hợp đi liền qua đoạn hầm, các chấm GPS biến mất từ giây 40 đến 70, rồi quay lại.
- **Nói gì:** "Trong hầm không có GPS nên chỉ IMU dẫn đường. Nhờ ước lượng được độ lệch cảm biến từ trước, đường vẫn bám sát, và khi GPS trở lại thì không bị giật."

### Bước 4. Đọc các ô kết quả

![Các biểu đồ của tab 3D](img/simulation-demo/07-tab-3d-charts.png)

- **Quan sát gì:** các ô gồm **Sai số ngang (RMSE)**, **Sai số 3D (RMSE)**, **Trong đoạn mất GPS** và **Sai số hướng**, kèm hai ô đối chiếu **Chỉ dùng GPS** và **Chỉ dùng IMU, bắt đầu từ trạng thái đúng**. Số tham khảo từ bảng kết quả đã lưu của kịch bản S3 (RMSE ngang, mét):

| Phương pháp | Cả đường | Trong hầm | Hướng (độ) |
|---|---:|---:|---:|
| Dựng lại thuật toán mốc (không ước lượng độ lệch) | `43.188` | `74.369` | `18.346` |
| Bản đầy đủ (ước lượng độ lệch, bù ăng-ten, Huber, tự khởi tạo) | `1.296` | `1.968` | `0.615` |
| Cửa sổ trượt 10 s (tức thời, không dùng dữ liệu tương lai) | `14.567` | `28.257` | `1.978` |
| Chỉ GPS | `7.108` | không có | không có |

- **Nói gì:** "Bản mốc không biết về độ lệch cảm biến nên lệch 43 m. Bản đầy đủ chỉ lệch 1,3 m, tốt hơn GPS đơn thuần khoảng 5 lần, và trong hầm vẫn chỉ lệch 2 m. Bản cửa sổ trượt chạy tức thời nên không có dữ liệu sau hầm để sửa lại, vì vậy trôi mạnh hơn trong hầm. Đó là giới hạn của ước lượng trực tuyến."

*Nguồn: `artifacts/3d-results/results.csv`.*

### Bước 5. Đọc năm biểu đồ 3D

- **Quan sát gì:**
  1. Sai số ngang theo thời gian (tuyến tính hoặc log): có một đoạn nhô lên trong hầm rồi hạ xuống khi GPS trở lại.
  2. Độ cao `z`: ước lượng bám đường thật.
  3. Sai số hướng (`yaw`): nhỏ và ổn định.
  4. Độ lệch cảm biến theo thời gian: gia tốc kế (mg) và con quay (°/s) hội tụ về một giá trị.
  5. Tín hiệu IMU 3 trục có trọng lực.
- **Nói gì:** "Đoạn nhô lên trên biểu đồ sai số chính là hầm. Độ lệch cảm biến được ước lượng ra là lý do kết quả tốt, và nó không đổi nhiều sau vài chục giây."

### Bước 6. Lưu ý khi so sánh với ví dụ 1

- **Nói gì:** "Không so thẳng hai tab với nhau. Ở tab 3D, đường chỉ dùng IMU được cấp trạng thái đầu đúng (khác tab 2D), nên con số của nó chỉ để đối chiếu. Trang cũng ghi rõ điều này."

---

## Kết luận chung (30 giây)

- **Baseline 2D:** kết hợp 0,31 m, GPS 3,10 m, IMU 99,65 m. Kết hợp tốt hơn GPS khoảng 10 lần.
- **Nâng cao 3D, kịch bản hầm S3:** bản đầy đủ 1,30 m, GPS 7,11 m. Trong hầm 30 giây không GPS vẫn chỉ lệch khoảng 2 m.
- **Điều rút ra:** IMU cho chuyển động mượt nhưng trôi, GPS cho vị trí tuyệt đối nhưng nhiễu. Factor graph cân giữa hai thứ theo độ tin cậy của từng số đo, nên tốt hơn cả hai, và vẫn chịu được số đọc sai và đoạn mất GPS.

## Gặp sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Trang báo MATLAB đang khởi động | Đợi khoảng 20 giây lần đầu rồi thử lại |
| Tab 3D báo "Máy này không có GTSAM nên không kết hợp được." | Máy thiếu gói GTSAM; chọn **Bộ dữ liệu lưu sẵn** để xem kết quả đã lưu |
| Tab 3D không tính lại khi kéo thanh trượt | Thả thanh trượt, tab 3D chỉ tính lại sau khi thả |
| Con số khác nhẹ so với bảng ở đây | Bạn đã đổi thông số, hoặc bảng lấy từ lần chạy lưu sẵn với tùy chọn mặc định |
| Phát nhảy thẳng tới cuối | Xem lưu ý ở phần Chuẩn bị |

Đọc thêm: [user-guide.md](user-guide.md) (lưu đồ, cách đọc mọi số đo, các kịch bản khác) và [algorithm.md](algorithm.md) (công thức và mã giả).
