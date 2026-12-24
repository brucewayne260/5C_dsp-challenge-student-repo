# Hướng dẫn tổng hợp: dữ liệu, thuật toán, trang web và kết quả

> **Nguồn số liệu (24/12/2026):** mọi con số lấy từ file kết quả đã lưu trong kho. Riêng bảng dữ liệu của nhóm 5A và 5B ở mục 7.6 lấy từ báo cáo `reports/cross-team-testing.md`, vì dữ liệu của hai nhóm đó không được lưu trong kho này.

Tài liệu này gom các phần chính của dự án kết hợp IMU và GPS bằng factor graph vào một chỗ: cấu trúc dữ liệu baseline 2D, kiến trúc xử lý, lưu đồ thuật toán 2D và 3D, các kịch bản chạy thử, cách dùng trang web (kể cả nạp file dữ liệu riêng), cách đọc mọi thông số đo ở trang Mô phỏng và tóm tắt hiệu quả đã kiểm chứng.

---

## 1. Dữ liệu baseline

Bộ dữ liệu baseline mô phỏng một xe chạy trên mặt phẳng 2D theo đề bài chung (`data/baseline/baseline-spec.txt`). Một bộ dữ liệu là một thư mục gồm 4 file (ví dụ `data/baseline/baseline_seed42/`). Mọi file CSV đều có dòng tiêu đề, ngăn cột bằng dấu phẩy và dùng dấu chấm cho phần thập phân.

### 1.1. Đầu vào của thuật toán và file chấm điểm

| File | Vai trò | Cột / Trường chính | Đơn vị | Số dòng dữ liệu (seed 42, 60 s) | Tần số |
|---|---|---|---|---:|---|
| `imu.csv` | **Đầu vào thuật toán** | `t, ax, ay, gyro` | s, m/s², m/s², rad/s | `3001` | `50 Hz` |
| `gps.csv` | **Đầu vào thuật toán** | `t, x, y` | s, m, m | `121` | `2 Hz` |
| `metadata.json` | **Đầu vào thuật toán** | `name`, `seed`, `trajectory`, `sampling_rate`, `noise`, `frame`, `units` (và `faults` nếu bật lỗi) | theo trường `units` | 1 đối tượng JSON | — |
| `ground_truth.csv` | **Chỉ dùng chấm điểm** | `t, x, y, vx, vy, theta, omega` | s, m, m, m/s, m/s, rad, rad/s | `3001` | `50 Hz` |

*Nguồn: `data/baseline/baseline-spec.txt`, `data/baseline/README.md`, `data/baseline/baseline_seed42/metadata.json`, `docs/data-generator.md` mục 9, `docs/interface.md` mục 2.*

Quy ước trục của dữ liệu 2D:

- **Hệ trục bản đồ:** `x` chỉ về Đông, `y` chỉ về Bắc. Vị trí (`x, y`) và vận tốc (`vx, vy`) ghi theo hệ này.
- **Hệ trục xe (body frame):** `ax` là gia tốc hướng về phía trước xe, `ay` hướng sang trái xe.
- **Góc hướng `theta` và tốc độ quay `gyro`, `omega`:** dương khi quay ngược chiều kim đồng hồ tính từ trục `x` bản đồ.

Bộ mặc định `baseline_seed42` chạy quỹ đạo hình số 8 (`figure8`), nửa bề rộng `50 m` (rộng `100 m`), chu kỳ `60 s`, kéo dài `60 s`, `seed = 42`, chỉ có nhiễu trắng: gia tốc kế `accel_sigma = 0.02775 m/s²` (`400 µg/√Hz`), con quay `gyro_sigma = 0.000617 rad/s` (`0.005 °/s/√Hz`), GPS `gps_sigma = 2.123 m` mỗi trục (từ CEP `2.5 m`). Thuật toán **không đọc** `ground_truth.csv`; file này chỉ đi vào bước chấm điểm. Khi thiếu `ground_truth.csv`, thuật toán vẫn chạy bình thường nhưng không có điểm chấm (đó là trạng thái chưa chấm được, không phải sai số bằng 0).

*Nguồn: `data/baseline/baseline_seed42/metadata.json`, `docs/data-generator.md` mục 5.3, 6.3 và 9, `docs/interface.md` mục 1–2.*

### 1.2. Đầu ra của thuật toán và bộ chấm điểm

Khi chạy `run_baseline_2d` (hoặc `run_pipeline_2d`), hệ thống tạo ra:

- **Bảng ước lượng `estimate.csv`** (ví dụ bản lưu tại `artifacts/baseline_seed42/estimate.csv`): 6 cột `t, x, y, vx, vy, theta` (s, m, m, m/s, m/s, rad), mỗi dòng ứng với một nút ước lượng (mỗi lần có GPS; có thêm nút nếu bật bù đoạn mất GPS). Trong bộ nhớ MATLAB (`est`), kết quả còn có độ lệch chuẩn hậu nghiệm `sigma_x`, `sigma_y` (m) và cờ hội tụ `converged`.
- **Chỉ số đánh giá (`metrics`)**: ba nhóm `fused` (kết hợp), `gps_only` (chỉ GPS) và `imu_only` (chỉ IMU), mỗi nhóm gồm `rmse`, `mean` và `max` (đơn vị mét).
- **Hình vẽ quỹ đạo `trajectory.png`**: so sánh đường thật, điểm GPS, đường chỉ dùng IMU và đường kết hợp (`artifacts/baseline_seed42/trajectory.png`).

*Nguồn: `docs/interface.md` mục 3, `artifacts/baseline_seed42/README.md`, `src/evaluator/README.md`.*

---

## 2. Kiến trúc xử lý

Dự án tách rõ phần sinh dữ liệu, phần thuật toán, phần chấm điểm và lớp trang web. Trang web gọi trực tiếp các hàm tính toán của kho qua cầu nối MATLAB Engine và tiến trình 3D riêng, không giữ bản sao thuật toán riêng. Đường thật (file `ground_truth.csv` ở bản 2D, nằm trong `dataset.mat` ở bản 3D) chỉ đi tới bộ chấm điểm.

```mermaid
flowchart LR
    subgraph GEN["1. Sinh dữ liệu (src/data_generator)"]
        G2D["Bộ sinh 2D baseline<br/>(MATLAB)"]
        G3D["Bộ sinh 3D mở rộng<br/>(MATLAB)"]
    end

    subgraph DATA["2. Kho dữ liệu (data)"]
        INP2["Đầu vào 2D (baseline, challenge):<br/>imu.csv, gps.csv, metadata.json"]
        TRUTH2["Đường thật 2D (chỉ chấm điểm):<br/>ground_truth.csv"]
        INP3["Đầu vào 3D (data/advanced):<br/>config.json, dataset.mat"]
        TRUTH3["Đường thật 3D (chỉ chấm điểm):<br/>nằm trong dataset.mat"]
    end

    subgraph ALG["3. Thuật toán (src/algorithm)"]
        A2D["Thuật toán 2D baseline<br/>(MATLAB, factor graph)"]
        A3D["Thuật toán 3D mở rộng<br/>(Python + GTSAM 4.3)"]
    end

    subgraph EVAL["4. Chấm điểm và kết quả"]
        EV["Bộ chấm điểm & kiểm tra<br/>(src/evaluator)"]
        ART["Kết quả lưu trữ<br/>(artifacts: estimate.csv,<br/>hình vẽ, bảng số liệu)"]
    end

    subgraph WEB["5. Lớp trang web (web)"]
        BR["Trình duyệt<br/>(web/static: Quickstart,<br/>Mô phỏng, Tài liệu)"]
        SRV["Máy chủ Python cục bộ<br/>(web/server.py,<br/>127.0.0.1:8766)"]
        MENG["MATLAB Engine<br/>(cầu nối web/matlab)"]
        W3D["Tiến trình giải 3D riêng<br/>(web/sim3d_worker.py)"]
        KIT["Bộ đọc bản ghi thật KITTI<br/>(web/kitti.py, đọc từ gói gtsam)"]
    end

    G2D --> INP2
    G2D --> TRUTH2
    G3D --> INP3
    G3D --> TRUTH3

    INP2 --> A2D
    INP3 --> A3D
    A2D --> EV
    A3D --> EV
    TRUTH2 -->|"Chỉ dùng để chấm điểm"| EV
    TRUTH3 -->|"Chỉ dùng để chấm điểm"| EV
    EV --> ART

    BR <-->|"HTTP / API /api/..."| SRV
    SRV <--> MENG
    SRV <--> W3D
    SRV --> KIT
    MENG -->|"Gọi trực tiếp"| G2D
    MENG -->|"Gọi trực tiếp"| G3D
    MENG -->|"Gọi trực tiếp"| A2D
    MENG -->|"Gọi trực tiếp"| EV
    W3D -->|"Gọi trực tiếp"| A3D
    SRV -->|"Chấm điểm 3D (qua sim3d.py)"| EV
```

*Nguồn đối chiếu: `README.md`, `web/README.md`, `docs/algorithm.md` mục 13.*

---

## 3. Lưu đồ thuật toán

### 3.1. Thuật toán baseline (2D)

Lưu đồ dưới đây bám sát 9 bước trong bảng mục 1.4 và mã giả mục 12 của [algorithm.md](algorithm.md) (cùng mã chạy thực tế trong `src/algorithm/baseline/run_pipeline_2d.m` và `fuse_2d.m`).

```mermaid
flowchart TD
    S0["Đầu vào cảm biến:<br/>imu.csv, gps.csv, metadata.json<br/>(không đọc đường thật)"]
    S1["Bước 1: Lọc thông thấp 3 kênh IMU<br/>(lọc xuôi rồi ngược không trễ;<br/>hoặc giữ nguyên nếu tắt bộ lọc)"]
    S2A["Bước 2: Đặt nút tại mỗi lần có GPS"]
    D_GAP{"Bật bù đoạn mất GPS và có<br/>khoảng trống > 1,5 chu kỳ GPS?"}
    S2B["Chèn thêm nút cách đều vào mẫu IMU gần nhất<br/>(nút thêm không có factor GPS)"]
    S2C["Gắn mọi nút vào mẫu IMU gần nhất"]

    D_INIT{"Bật ước lượng độ lệch IMU<br/>hoặc bật Huber?"}
    S3R["Bước 3 (bền vững): Khớp parabol có giảm trọng số<br/>(10 lượt nếu bật Huber) và tạo lời đoán<br/>vị trí, vận tốc cho mọi nút"]
    S3P["Bước 3 (cơ bản): Khớp parabol qua tối đa<br/>9 điểm GPS đầu để đoán trạng thái đầu"]
    S3F["Đặt ràng buộc yếu giữ hướng nút đầu<br/>(độ lệch chuẩn 30 độ quanh hướng đoán)"]

    S4["Bước 4: Gộp số đo IMU giữa từng cặp nút liền nhau<br/>(preintegration với độ lệch 0), tính hiệp phương sai,<br/>ma trận trọng số và đạo hàm theo độ lệch"]
    S5["Bước 5: Đặt tạm trạng thái mọi nút<br/>(hướng, vận tốc nối theo IMU, vị trí từ GPS;<br/>nếu có lời đoán bền vững thì thay vị trí và vận tốc)"]

    S6A["Bước 6: Tuyến tính hóa các factor<br/>(IMU, GPS có Huber nếu bật, giữ hướng đầu;<br/>thêm 3 ẩn độ lệch IMU nếu bật) và đặt λ = 0"]
    S6B["Giải hệ Gauss-Newton có giảm chấn λ<br/>tìm bước sửa, thử cập nhật và tính lại tổng độ lệch F"]
    D_ACC{"Tổng độ lệch mới không tăng<br/>(F mới <= F cũ x (1 + 10^-12))?"}
    S6YES["Nhận bước, tăng số vòng đã nhận,<br/>giảm λ chia 10 (dưới 10^-3 thì đặt 0);<br/>kiểm tra điều kiện hội tụ"]
    S6NO["Bỏ bước thử, tăng giảm chấn:<br/>λ = max(10^-3, 10 x λ)"]
    D_STOP{"Đã hội tụ, hoặc λ > 10^8,<br/>hoặc đạt số vòng lặp tối đa?"}

    D_REINT{"Bật ước lượng độ lệch IMU, đã hội tụ,<br/>còn lượt lặp, độ lệch đổi >= 10^-6<br/>(tối đa 2 lần gộp lại)?"}
    S6REINT["Cập nhật mốc độ lệch mới và gộp lại IMU<br/>cho từng đoạn giữa các nút"]

    D_SUSP{"Bước 7: Chưa hội tụ hoặc tổng độ lệch F<br/>đáng ngờ (> n/2 + 5 căn(n/2), hoặc<br/>quá 1/3 điểm GPS bị Huber kéo yếu)?"}
    S7["Thử giải lại trọn vẹn từ 3 hướng đầu khác<br/>(quay hướng và vận tốc đầu +90, -90, 180 độ),<br/>giữ nghiệm có tổng độ lệch F nhỏ nhất"]
    S7W["Ghi cảnh báo nếu nghiệm cuối vẫn chưa hội tụ<br/>hoặc tổng độ lệch vẫn đáng ngờ"]

    S8["Bước 8: Tính phương sai hậu nghiệm từ đường chéo<br/>nghịch đảo ma trận thông tin (Cholesky)<br/>và xuất đường ước lượng + độ lệch chuẩn vị trí"]

    S9IMU["Bước 9a: Tính đường chỉ dùng IMU<br/>(cộng dồn hình thang trên IMU đã lọc,<br/>bắt đầu từ trạng thái đầu đoán được)"]
    D_TRUTH{"Bước 9b: Có ground_truth.csv<br/>và phủ đủ thời gian?"}
    S9SCORE["Chỉ ở đây mới đọc đường thật:<br/>tính sai số vị trí, RMSE, trung bình, lớn nhất<br/>cho 3 đường (kết hợp, chỉ GPS, chỉ IMU)"]
    S9NONE["Không có điểm chấm<br/>(giữ nguyên ước lượng, không phải sai số 0)"]

    S0 --> S1 --> S2A --> D_GAP
    D_GAP -->|"Có"| S2B --> S2C
    D_GAP -->|"Không"| S2C
    S2C --> D_INIT
    D_INIT -->|"Có"| S3R --> S3F
    D_INIT -->|"Không"| S3P --> S3F
    S3F --> S4 --> S5 --> S6A --> S6B --> D_ACC
    D_ACC -->|"Có"| S6YES --> D_STOP
    D_ACC -->|"Không"| S6NO --> D_STOP
    D_STOP -->|"Chưa"| S6B
    D_STOP -->|"Rồi"| D_REINT
    D_REINT -->|"Có"| S6REINT --> S6A
    D_REINT -->|"Không"| D_SUSP
    D_SUSP -->|"Có"| S7 --> S7W
    D_SUSP -->|"Không"| S7W
    S7W --> S8
    S8 --> S9IMU --> D_TRUTH
    D_TRUTH -->|"Có"| S9SCORE
    D_TRUTH -->|"Không"| S9NONE
```

*Lưu đồ bám theo [algorithm.md](algorithm.md) mục 1.4 và mã giả mục 12; tên file và tên hàm MATLAB tương ứng từng bước được liệt kê ở [algorithm.md](algorithm.md) mục 13.*

### 3.2. Thuật toán mở rộng (3D)

Lưu đồ dưới đây bám theo [algorithm.md](algorithm.md) mục 10 và mã nguồn thực tế trong `src/algorithm/advanced/estimator.py`. Nhánh tự khởi tạo là nhánh dùng khi chạy thật và cho mọi kết quả đã báo (không đọc đường thật); tùy chọn lấy trạng thái đầu từ đường thật chỉ dùng để so sánh chẩn đoán.

```mermaid
flowchart TD
    T0["Đầu vào cảm biến 3D:<br/>IMU 3 trục có trọng lực, GPS ENU,<br/>thông số nhiễu, độ trễ GPS khai báo và lệch ăng-ten"]
    T1["Ghép thời gian và dựng nút:<br/>trừ độ trễ GPS khai báo, gắn mỗi GPS hợp lệ<br/>vào mẫu IMU gần nhất (trong nửa chu kỳ IMU);<br/>nút = lưới 1 giây hợp với các mẫu có GPS (15 chiều/nút)"]

    D_MODE{"Chọn cách khởi tạo<br/>trạng thái đầu ở nút 0?"}
    D_STILL{"Nhánh tự khởi tạo:<br/>IMU và GPS trong cửa sổ đầu<br/>(4,5 s) đều đứng yên?"}
    T_STILL["Khởi tạo lúc đứng yên:<br/>roll, pitch từ lực riêng trung bình; độ lệch con quay<br/>từ trung bình con quay; yaw từ 3 GPS đầu có tốc độ > 3 m/s;<br/>vị trí từ trung vị GPS (trừ lệch ăng-ten); vận tốc 0"]
    T_MOVE["Khởi tạo khi đang chạy:<br/>khớp đường thẳng GPS 2 s và parabol 4 s (loại ngoại lai > 4σ)<br/>lấy vận tốc, vị trí đầu; yaw theo hướng vận tốc ngang;<br/>lặp 3 lần trừ gia tốc khỏi lực riêng 0,5 s lấy roll, pitch"]
    T_TRUTH["Nhánh chẩn đoán (chỉ để so sánh khi có đáp án):<br/>lấy tư thế, vị trí, vận tốc đầu từ ground_truth"]

    T2["Dựng ràng buộc khởi đầu ở nút 0 và mô hình nhiễu:<br/>prior tư thế, vận tốc, độ lệch IMU;<br/>bọc Huber hoặc Cauchy lên factor GPS nếu bật;<br/>bù lệch ăng-ten nếu bật; tách độ lệch theo từng nút nếu bật"]

    D_SOLVER{"Chọn chế độ bộ giải?"}

    subgraph BATCH["Chế độ cả quãng đường (mặc định)"]
        TB1["Lấy nút tiếp theo: gộp IMU (hình thang xoay mẫu<br/>hoặc giữ hằng), thêm factor IMU, độ lệch chậm đổi<br/>và GPS (nếu có); dự đoán trạng thái nút mới"]
        D_BOPT{"Đủ mỗi 10 nút hoặc<br/>đã tới nút cuối?"}
        TB2["Tối ưu Levenberg-Marquardt<br/>(tối đa 100 vòng, ngưỡng dừng 10^-9)"]
        D_BNEXT{"Còn nút tiếp theo?"}
        D_BBIAS{"Có bật ước lượng<br/>độ lệch IMU?"}
        TB3["Lặp 2 lần: gộp lại toàn bộ factor IMU<br/>quanh độ lệch vừa ước lượng và<br/>tối ưu Levenberg-Marquardt toàn đồ thị"]
        TB1 --> D_BOPT
        D_BOPT -->|"Có"| TB2 --> D_BNEXT
        D_BOPT -->|"Chưa"| D_BNEXT
        D_BNEXT -->|"Có"| TB1
        D_BNEXT -->|"Không"| D_BBIAS
        D_BBIAS -->|"Có"| TB3
    end

    subgraph LAG["Chế độ cửa sổ trượt (tức thời)"]
        TL1["Lấy nút tiếp theo: gộp IMU, thêm factor IMU,<br/>độ lệch (nếu bật), GPS (nếu có) và mốc thời gian<br/>vào bộ làm trơn cửa sổ trượt"]
        TL2["Tối ưu Levenberg-Marquardt trong cửa sổ<br/>và ghi ngay ước lượng tức thời của nút mới nhất<br/>(không dùng dữ liệu tương lai)"]
        D_LNEXT{"Còn nút tiếp theo?"}
        TL1 --> TL2 --> D_LNEXT
        D_LNEXT -->|"Có"| TL1
    end

    T_OUT["Xuất ước lượng 10 cột (t, ENU, vận tốc ENU,<br/>roll/pitch/yaw theo độ) và chuỗi độ lệch IMU"]
    D_EVAL3D{"Có đường thật để chấm điểm?"}
    T_SCORE["Đọc đường thật tại các nút:<br/>tính RMSE ngang, 3D, cực đại ngang, đoạn mất GPS,<br/>vận tốc 3D, góc; kèm 2 đường tham chiếu<br/>(chỉ GPS và chỉ IMU bắt đầu từ trạng thái thật)"]
    T_NOSCORE["Chỉ xuất quỹ đạo ước lượng,<br/>không có điểm chấm"]

    T0 --> T1 --> D_MODE
    D_MODE -->|"Tự khởi tạo (không dùng đáp án)"| D_STILL
    D_MODE -->|"Chẩn đoán lấy từ đáp án"| T_TRUTH
    D_STILL -->|"Có (đứng yên)"| T_STILL --> T2
    D_STILL -->|"Không (đang chạy)"| T_MOVE --> T2
    T_TRUTH --> T2
    T2 --> D_SOLVER
    D_SOLVER -->|"Cả quãng đường"| TB1
    D_SOLVER -->|"Cửa sổ trượt"| TL1
    D_BBIAS -->|"Không"| T_OUT
    TB3 --> T_OUT
    D_LNEXT -->|"Không"| T_OUT
    T_OUT --> D_EVAL3D
    D_EVAL3D -->|"Có"| T_SCORE
    D_EVAL3D -->|"Không"| T_NOSCORE
```

*Lưu đồ bám theo [algorithm.md](algorithm.md) mục 10 và `src/algorithm/advanced/estimator.py`; bản đồ tên lớp và hàm tương ứng nằm ở [algorithm.md](algorithm.md) mục 13.*

---

## 4. Các kịch bản

### 4.1. Bộ dữ liệu baseline 2D (`baseline_seed42`)

- **Thư mục:** `data/baseline/baseline_seed42/` (tạo bởi `make_dataset_2d(default_config_2d())`).
- **Thông số chính:** đường số 8 (`figure8`), `half_width_m = 50 m`, `lap_time_s = 60 s`, `duration_s = 60 s`, `seed = 42`, IMU `50 Hz`, GPS `2 Hz`, chỉ có nhiễu trắng MPU-6050 và u-blox NEO-M8, không có lỗi cảm biến.

*Nguồn: `data/baseline/README.md`, `data/baseline/baseline_seed42/metadata.json`.*

### 4.2. Mười hai kịch bản mẫu 2D trên trang Mô phỏng

Các ví dụ lưu sẵn trong `web/sample/sim/samples.json` đều dùng cùng nền hình số 8 (`half_width_m = 50 m`, `duration_s = 60 s`, `seed = 42`, IMU `50 Hz`, GPS `2 Hz`) và thay đổi từng yếu tố để minh họa:

| Tên mã (`name`) | Tiêu đề trên trang web | Điểm thay đổi so với mặc định |
|---|---|---|
| `baseline` | Mặc định của baseline | Giữ nguyên cấu hình mặc định (Butterworth `5 Hz`, `gps_sigma = 2.123 m`) |
| `gps-nhieu-manh` | GPS nhiễu mạnh | `gps_sigma = 8 m` |
| `imu-nhieu-manh` | IMU nhiễu mạnh | `accel_density = 8000 µg/√Hz`, `gyro_density = 0.1 °/s/√Hz` (gấp 20 lần mật độ mặc định) |
| `khong-loc` | Không lọc số đo IMU | `filter_type = none` |
| `xe-chay-nhanh` | Xe chạy nhanh | `lap_time_s = 20 s` (3 vòng trong 60 s) |
| `tin-gps-qua` | Thuật toán tin GPS quá mức | `believed_gps_noise = 0.2` (tin GPS chính xác gấp 5 lần thực tế) |
| `imu-lech` | IMU bị lệch, chưa chữa | Độ lệch IMU `offset_ax = 15 mg`, `offset_ay = -10 mg`, `offset_gyro = 0.25 °/s`, tắt ước lượng độ lệch |
| `imu-lech-chua` | IMU bị lệch, thuật toán tự tìm | Cùng độ lệch IMU trên, bật `estimate_offset = on` |
| `mat-gps` | Mất GPS 15 giây | `gap_length_s = 15 s` (từ giây `20` đến `35`) |
| `gps-sai` | GPS báo sai 10 %, chưa chữa | `wrong_share = 10 %` (lệch `15–40 m`), `huber = off` |
| `gps-sai-huber` | GPS báo sai 10 %, bật Huber | `wrong_share = 10 %` (lệch `15–40 m`), bật `huber = on` (`huber_limit = 2.5`) |
| `tat-ca` | Tất cả cùng lúc, chữa cả hai | Cùng độ lệch IMU trên + mất GPS `15 s` (`20–35 s`) + GPS báo sai `10 %` + bật cả `estimate_offset` và `huber` |

*Nguồn: `web/sample/sim/samples.json`.*

### 4.3. Bốn kịch bản mở rộng 3D

Bốn kịch bản trong `data/advanced/` đều chạy hình số 8 3D, kích thước `size = 100 m`, `lapTime = 60 s`, `duration = 120 s` (đứng yên `5 s` đầu và `5 s` cuối), IMU `100 Hz`, GPS `1 Hz`, `seed = 42`, ăng-ten đặt lệch `[0.3, 0, 0.5] m`:

| Thư mục kịch bản | Cấp IMU | Tỉ lệ GPS báo sai (`outlierProb`) | Đoạn mất GPS (`outages`) | Ý nghĩa |
|---|---|---:|---|---|
| `S1_figure8_ideal` | `ideal` (không sai số IMU) | `0` | không | Kiểm tra chuẩn khi IMU lý tưởng |
| `S2_figure8_consumer` | `consumer` (nhiễu, bias, trôi, sai tỉ lệ, lệch trục) | `0.03` | `40` đến `55 s` | Xe với IMU phổ thông, có mất sóng ngắn và ít ngoại lai |
| `S3_figure8_tunnel` | `consumer` | `0.03` | `40` đến `70 s` | Đoạn hầm mất GPS dài `30 s` |
| `S4_figure8_outliers` | `consumer` | `0.10` | không | Nhiều điểm GPS báo sai (`10 %`, lệch `15–40 m`) |

*Nguồn: `docs/data-generator.md` mục 10.6–10.7, `artifacts/3d-results/results.csv`.*

### 4.4. Bản ghi xe thật (KITTI)

Tab **Dữ liệu thật (KITTI)** đọc trực tiếp 3 file dữ liệu KITTI (xe trang bị OXTS RT3003, 100 Hz; giấy phép CC BY-NC-SA 3.0) nằm sẵn trong gói `gtsam` đã cài trên máy, không đóng gói lại trong kho. Chương trình cắt các đoạn dài `60 s` (trên web chọn mốc bắt đầu từ `0` đến `400 s`, bước `20 s`; bộ kiểm chứng `web/sample/real_study.json` dùng 7 đoạn `B1`–`B7`). Chuyển động và tín hiệu IMU là thật; GPS của bản ghi làm **Đường tham chiếu (GPS chính xác)**, còn số đọc GPS đưa cho thuật toán là đường tham chiếu cộng nhiễu trắng Gauss do nhóm thêm (`σ = 2.12 m` mỗi trục).

*Nguồn: `docs/data-generator.md` mục 11, `docs/algorithm.md` mục 11, `web/sample/real_study.json`.*

### 4.5. Bộ dữ liệu thử thách của Nhóm 5C

Nhóm 5C tự xây dựng 5 bộ dữ liệu thử thách 2D để thử thuật toán ở những tình huống khó. Mỗi bộ theo đúng định dạng chung 2D (`imu.csv`, `gps.csv`, `ground_truth.csv`, `metadata.json`), kèm `events.json` (chỉ để chấm điểm và giải thích) và một `README.md` ghi nguồn từng tham số. Mọi bộ dài 120 s, IMU 50 Hz, GPS danh định 2 Hz, hạt giống cố định từ 5001 đến 5005. Dữ liệu nằm ở `data/challenge/team-5C/`, mô tả đầy đủ ở [../data/challenge/README.md](../data/challenge/README.md).

| Bộ | Tình huống | Kiểm tra điều gì |
|---|---|---|
| `urban_canyon` | Phố nhà cao tầng: GPS trôi chậm, bốn đợt số đọc sai liên tiếp (4 đến 10 mẫu, lệch 10 đến 40 m), mất sóng 20 s | Giảm trọng số GPS sai theo từng đợt, và IMU dẫn đường khi mất sóng |
| `city_stop_and_turn` | Lưới phố: rẽ 90 độ, quay đầu chữ U, hai lần dừng 8 s | Giữ góc hướng khi xe đứng yên, khi quay nhanh và đổi tốc độ liên tục |
| `cheap_imu_moving_start` | IMU rẻ có độ lệch cố định và trôi con quay; xe đã chạy sẵn 11 m/s lúc bắt đầu | Ước lượng độ lệch IMU và khởi tạo khi không có đoạn đứng yên |
| `gps_timing` | Dấu thời gian GPS trễ 0,33 s (có khai báo), rớt ngẫu nhiên 10 % mẫu | Đọc đúng độ trễ GPS và xử lý khoảng cách GPS không đều |
| `combined` | Tất cả các hiệu ứng trên cùng lúc | Bộ khó nhất |

Kết quả chạy năm bộ này ở mục 7.6.

---

## 5. Dùng trang web để chạy thử

### 5.1. Cài đặt lần đầu và mở trang web

1. Cài Miniforge hoặc Anaconda và tạo môi trường `ins_gps` từ `environment.yml` (hoặc tạo `python=3.12 numpy scipy matplotlib` rồi cài MATLAB Engine từ bản MATLAB R2025a trên máy: `pip install matlabengine==25.1` hoặc `pip install "C:\Program Files\MATLAB\R2025a\extern\engines\python"`).
2. Ở thư mục gốc của kho, bấm đúp `run_web.bat` (hoặc chạy `run_web.bat` trong cửa sổ dòng lệnh). Trình duyệt sẽ mở `http://127.0.0.1:8766` (chỉ chạy cục bộ trên máy bạn). Lần khởi động MATLAB đầu tiên ở nền mất khoảng 20 giây.
3. Khi muốn tắt web, đóng cửa sổ dòng lệnh đang chạy máy chủ.

*Nguồn: `README.md`, `web/GUIDE.md`.*

### 5.2. Nạp file dữ liệu 2D của bạn trên trang Quickstart

> **Phân biệt hai trang:** Việc tải file CSV của riêng bạn nằm ở trang **Quickstart** (`/quickstart`, tab **"Dữ liệu của bạn"**) và dùng cho định dạng CSV 2D. Trang **Mô phỏng** (`/mo-phong`) dùng dữ liệu mô phỏng sinh trực tiếp (hoặc ví dụ lưu sẵn) ở tab 2D và tab 3D, và bản ghi KITTI ở tab Dữ liệu thật — không phải nơi tải file CSV 2D hay file 3D `.mat`/CSV từ máy.

Các bước tải và chạy file của bạn trên trang **Quickstart**:

1. Ở mục **Đầu vào**, bấm chuyển từ tab **Dữ liệu mẫu** sang tab **Dữ liệu của bạn**. (Cần MATLAB đang ở trạng thái sẵn sàng; nếu MATLAB tắt thì phần tải file bị khóa.)
2. Chọn các file trong bốn ô:
   - **`imu.csv (bắt buộc)`** — cột `t, ax, ay, gyro`.
   - **`gps.csv (bắt buộc)`** — cột `t, x, y`.
   - **`ground_truth.csv (tùy chọn)`** — cột `t, x, y, vx, vy, theta, omega`. Nếu không nạp file này, thuật toán vẫn chạy và vẽ đường ước lượng bình thường, nhưng bảng đầu ra sẽ hiện thông báo không thể chấm điểm RMSE hay sai số trung bình (không phải sai số bằng 0).
   - **`metadata.json (tùy chọn)`** — thông số `sampling_rate`, `noise`, `trajectory`. Nếu thiếu file này (hoặc thiếu khóa nhiễu), bộ đọc dùng mức nhiễu mặc định kèm cảnh báo ở hộp cảnh báo đầu trình phát.
   - Dưới mỗi ô đều có nút **Tải mẫu** (`imu.csv`, `gps.csv`, `ground_truth.csv`, `metadata.json`) để tải file mẫu đúng định dạng.
3. **Giới hạn dung lượng:** **Tổng dung lượng của tất cả các file bạn chọn tối đa là `20 MB`** (`20 × 1024 × 1024` byte, không phải 20 MB cho từng file). Nếu tổng vượt quá 20 MB, trang báo lỗi ngay trước khi gửi lên máy chủ.
4. Nếu muốn đổi bộ lọc IMU (Butterworth, FIR, Trung bình trượt, Không lọc), chỉnh ở tab **Dữ liệu mẫu** trước khi bấm chạy. Sau đó bấm **`Chạy dữ liệu của bạn`**.
5. Xem diễn biến 9 bước ở **Trình phát từng bước**, đối chiếu thẻ kết quả ở mục **Đầu ra**, tải **`estimate.csv`** (cùng các file của lượt chạy) và đối chiếu các lượt chạy trong **Bảng các lượt chạy trong phiên này**.

*Nguồn: `web/GUIDE.md` và trang Quickstart của web.*

### 5.3. Các bước thao tác trên trang Mô phỏng

Các hình dưới đây tái sử dụng ảnh hướng dẫn sẵn có của trang web; các con số hiện trong ảnh chỉ là minh họa của lần chụp ảnh hướng dẫn, không phải bảng số liệu chuẩn ở mục 6 và 7.

1. **Làm quen tab Mặt phẳng (2D):** Mở `/mo-phong`. Phía trên có 3 tab (**Mặt phẳng (2D)**, **Không gian (3D)**, **Dữ liệu thật (KITTI)**); bên trái là 6 nhóm thông số (**Đường đi**, **IMU**, **GPS**, **Bộ lọc**, **Bộ giải**, **Tình huống khó**); bên phải là **Bản đồ 2D**, **Hình 3D (trục đứng là thời gian)**, thanh phát lại, các ô kết quả, hàng nút thao tác và mục **Thử những điều này**.
   ![Tổng quan tab Mặt phẳng 2D (ảnh minh họa hướng dẫn)](img/user-guide/01-overview-2d.png)
2. **Chỉnh thông số, phát lại và ghim so sánh:** Kéo thanh trượt hoặc gõ số trực tiếp (bấm **?** để đọc giải thích và nguồn của từng tham số; bấm **Về mặc định** để đặt lại). Dùng **Phát / Dừng**, thanh thời gian và tốc độ (`0.5x` đến `8x`) để xem xe chạy. Mỗi bước phát là 1 giây dữ liệu và hiện trong 1 giây chia cho tốc độ đã chọn (ví dụ chạy 2D 60 giây mất 60 giây ở `1x` và 7,5 giây ở `8x`). Hai nút **Lùi 1 bước** và **Tiến 1 bước** cạnh nút Phát nhảy đúng 1 giây dữ liệu. Cách phát này như nhau cho mọi người, kể cả khi Windows tắt hiệu ứng động.
   ![Thanh trượt, thanh phát lại và hàng nút thao tác (ảnh minh họa hướng dẫn)](img/user-guide/02-controls-and-playback.png)
3. **Thử lỗi cảm biến và cách chữa:** Mở nhóm **Tình huống khó** gồm 3 khối **IMU bị lệch**, **Mất GPS** và **GPS báo sai**. Bật lỗi rồi bật **Chữa: ước lượng độ lệch IMU** hoặc **Chữa: Huber** ngay bên cạnh để so sánh trực tiếp trên bản đồ, ô kết quả và bảng độ lệch IMU.
   ![Nhóm Tình huống khó và cách chữa (ảnh minh họa hướng dẫn)](img/user-guide/03-faults-and-fixes-2d.png)
4. **Đọc 6 biểu đồ (và biểu đồ 7 khi bật tìm độ lệch)** ở phía dưới bản đồ — ý nghĩa từng biểu đồ trình bày chi tiết ở mục 6.
   ![Sáu biểu đồ của tab 2D (ảnh minh họa hướng dẫn)](img/user-guide/04-charts-2d.png)
5. **Tính đường sai số theo mức nhiễu:** Ngay dưới biểu đồ 6, chọn **Đổi nhiễu GPS** hoặc **Đổi nhiễu IMU**, chọn số lần chạy mỗi mức (`10`, `20` hoặc `50`), rồi bấm **Tính đường sai số** (có thể bấm **Dừng** giữa chừng).
   ![Điều khiển và kết quả quét đường sai số theo mức nhiễu (ảnh minh họa hướng dẫn)](img/user-guide/05-noise-sweep-2d.png)
6. **Chuyển sang tab Không gian (3D):** Chọn một trong 4 nút **Kịch bản tuần 2** (`S1`–`S4`) hoặc chỉnh thanh trượt (tab 3D chỉ tính lại sau khi bạn **thả** thanh trượt). Kéo chuột xoay **Hình 3D (độ cao thật)**, dùng các nút giãn độ cao `1×`, `2×`, `5×`, `Tự động` và xem 5 biểu đồ phía dưới.
   ![Tổng quan tab Không gian 3D (ảnh minh họa hướng dẫn)](img/user-guide/06-tab-3d-overview.png)
   ![Năm biểu đồ của tab Không gian 3D (ảnh minh họa hướng dẫn)](img/user-guide/07-tab-3d-charts.png)
7. **Chuyển sang tab Dữ liệu thật (KITTI):** Đọc hộp nguồn và giới hạn ở đầu trang, chọn mốc bắt đầu đoạn 60 giây (`0`–`400 s`), chỉnh mức nhiễu GPS cộng thêm hoặc bấm nút **Đặt hệ số nhiễu IMU là 20**, rồi tải `estimate.csv` bằng nút **Tải ước lượng của nhóm (CSV)**.
   ![Tab Dữ liệu thật KITTI (ảnh minh họa hướng dẫn)](img/user-guide/08-tab-real-data.png)

*Nguồn: `web/content/documentation/simulation-guide.md`.*

### 5.4. Lỗi thường gặp và trạng thái hệ thống

| Hiện tượng / Thông báo | Nguyên nhân và cách xử lý |
|---|---|
| `Khong tim thay moi truong Python` | Chưa tạo môi trường conda `ins_gps`; làm lại phần Cài đặt lần đầu |
| `Cong 8766 dang ban` | Trang web đã chạy sẵn (cứ dùng trang đó), hoặc đặt biến môi trường `INSGPS_WEB_PORT` sang cổng khác rồi mở lại |
| `Không khởi động được MATLAB` | Kiểm tra bản cài đặt MATLAB R2025a, bản quyền và gói MATLAB Engine trong môi trường `ins_gps` |
| `MATLAB khởi động quá lâu` / `MATLAB đang khởi động` | Lần đầu mất khoảng 20 giây; chờ hoàn tất rồi thử lại |
| `Lần chạy này không còn nữa` | Máy chủ chỉ giữ 6 lần chạy gần nhất; bấm chạy lại |
| `MATLAB báo lỗi: File ...` | File CSV/JSON tải lên sai định dạng; đọc rõ tên file, cột hoặc dòng trong câu lỗi |
| Máy không có MATLAB (ở trang Mô phỏng) | Bảng điều chỉnh, quét nhiễu, hình MATLAB và tải dữ liệu tự khóa; trang hiện hộp chọn **Ví dụ lưu sẵn** (2D) hoặc **Bộ dữ liệu lưu sẵn** (3D) |
| Máy không có GTSAM (ở tab 3D) | Trang báo `"Máy này không có GTSAM nên không kết hợp được."` |
| Thiếu file KITTI (ở tab Dữ liệu thật) | Cần MATLAB và 3 file KITTI trong gói `gtsam`; dự án không đóng gói sẵn dữ liệu KITTI thay thế |

*Nguồn: `web/GUIDE.md`, `web/content/documentation/simulation-guide.md`.*

---

## 6. Đọc các thông số đo ở trang Mô phỏng

Mọi công thức chấm điểm chi tiết nằm ở [../src/evaluator/README.md](../src/evaluator/README.md) và [algorithm.md](algorithm.md) mục 9. Phần dưới đây liệt kê đầy đủ các số đo, hình vẽ, nhãn điều kiện và cảnh báo xuất hiện trên giao diện (trích trực tiếp từ mã trang Mô phỏng).

### 6.1. Các thẻ số liệu và đại lượng chính ở tab Mặt phẳng (2D)

| Thông số hiển thị | Đơn vị | Cách tính và ý nghĩa | Phân biệt tốt / xấu (ví dụ từ file lưu sẵn) |
|---|---|---|---|
| **Kết hợp IMU + GPS — RMSE** (`metrics.fused.rmse`) | m | Căn trung bình bình phương khoảng cách từ vị trí ước lượng tới đường thật tại mọi nút: $\sqrt{\frac{1}{K}\sum e_k^2}$. Phạt nặng các điểm lệch lớn nên luôn $\ge$ trung bình | Nhỏ hơn nhiều so với `Chỉ dùng GPS` là tốt. Tốt: `0.31 m` (`web/sample/sim/baseline.json`, `metrics.fused.rmse = 0.308 m`). Xấu: `10.44 m` khi IMU bị lệch mà chưa bật ước lượng độ lệch (`web/sample/sim/imu-offset.json`, `metrics.fused.rmse = 10.436 m`) |
| **Chỉ dùng GPS — RMSE** (`metrics.gps_only.rmse`) | m | RMSE khoảng cách từ các điểm đo GPS tới đường thật (bỏ qua các nút nằm trong đoạn mất GPS nơi sai số GPS là `NaN`) | Mốc so sánh đầu vào. Ở mặc định: `3.10 m` (`web/sample/sim/baseline.json`, `3.096 m`); khi GPS báo sai 10 % tăng lên `9.66 m` (`web/sample/sim/gps-wrong-huber.json`, `9.659 m`) |
| **Chỉ dùng IMU — RMSE** (`metrics.imu_only.rmse`) | m | RMSE của đường cộng dồn hình thang chỉ từ IMU đã lọc, xuất phát từ trạng thái đầu đoán từ GPS (không dùng đường thật) | Thường rất lớn do sai số tích lũy theo thời gian (`99.65 m` ở `web/sample/sim/baseline.json`, `99.648 m`) |
| **Sai số trung bình** (`metrics.*.mean`) | m | Trung bình cộng $\frac{1}{K}\sum e_k$, hiển thị ngay dưới RMSE trên mỗi thẻ | Luôn $\le$ RMSE. Ở `baseline.json`: kết hợp `0.26 m` (`0.264 m`), GPS `2.78 m` (`2.777 m`), IMU `85.23 m` (`85.226 m`) |
| **Sai số lớn nhất (`max`)** (`metrics.*.max`) | m | $\max_k e_k$. Có mặt trong JSON kết quả và nhìn thấy trực tiếp ở đỉnh cao nhất của Biểu đồ 3 (thẻ tóm tắt 2D chỉ in `RMSE` và `mean`) | Giúp phát hiện vọt lố cục bộ dù RMSE nhỏ. Ở `baseline.json`: kết hợp `0.610 m`, GPS `6.959 m`; ở `imu-offset.json`: kết hợp vọt tới `17.845 m` |
| **Dòng so sánh lần trước** | m và % | So RMSE hiện tại với kết quả ở lần đứng yên gần nhất: chênh $\le 1\%$ ghi `"gần như lần trước"`, giảm ghi `"tốt hơn lần trước ..."`, tăng ghi `"kém hơn lần trước ..."` | Cho biết thao tác vừa đổi thông số làm kết quả cải thiện hay xấu đi |
| **Trong đoạn mất GPS** (`metrics.gap[key].rmse`) | m | Chỉ hiện trên thẻ `Kết hợp` và `Chỉ dùng IMU` khi `gap_length_s > 0`; tính RMSE riêng trên các nút trong `[gap_start_s, gap_start_s + gap_length_s]` | Ví dụ `web/sample/sim/all-faults.json` (mất GPS `20–35 s`, đã bật cả hai cách chữa): kết hợp trong đoạn mất GPS là `1.32 m` (`1.316 m`) so với chỉ dùng IMU `82.92 m` (`82.923 m`) |
| **Bảng độ lệch IMU** | mg (`ax, ay`), °/s (`gyro`) | Chỉ hiện khi bật **Chữa: ước lượng độ lệch IMU**. Hiện cột `Thật` và `Ước lượng` dưới dạng `est ± 3σ` (đổi bằng `1000/9.81` sang mg và `180/π` sang °/s) | Giá trị thật nằm trong hoặc rất sát khoảng `est ± 3σ` là ước lượng tốt. Ví dụ `web/sample/sim/imu-offset-fixed.json`: thật `ax = 15.0 mg`, `ay = -10.0 mg`, `gyro = 0.250 °/s`; ước lượng `15.4 ± 1.8 mg`, `-9.9 ± 2.1 mg`, `0.290 ± 0.153 °/s` |
| **Dải bất định `3σ` của kết quả sau khi giải** (elip trên Bản đồ 2D và vùng tô Biểu đồ 4) | m | Tính từ đường chéo ma trận nghịch đảo thông tin $H^{-1}$ ở nghiệm cuối (`sigma_x`, `sigma_y`). **Khác hoàn toàn với nhiễu cảm biến đầu vào** (`gps_sigma`, `accel_sigma`, `gyro_sigma`): trên Bản đồ 2D vẽ elip bán trục `(3·sigma_x, 3·sigma_y)` và dòng đọc `3σ = (...) m`; trên Biểu đồ 4 vẽ đường bao bán kính `3·√(sigma_x² + sigma_y²)` | Đường sai số kết hợp nằm gọn trong vùng tô `3σ` là bộ giải tự đánh giá đúng độ tin cậy (`baseline.json`: sai số lớn nhất `0.61 m` nằm trong dải `3σ` trung bình `1.32 m`). Nếu sai số vượt ra ngoài dải `3σ` nghĩa là bộ giải **quá tự tin** — ví dụ `web/sample/sim/overtrust-gps.json` (`believed_gps_noise = 0.2`): dải `3σ` trung bình chỉ `0.31 m` (lớn nhất `0.53 m`) trong khi sai số thật lên tới `1.02 m` |
| **Cờ hội tụ (`converged`)** | đúng / sai | Bộ giải đạt bước sửa $< 10^{-6}$ với $\lambda \le 10^{-3}$ (hoặc mức giảm $F < 10^{-9} F$ với $\lambda = 0$ khi bật Huber). Khi `false`, trang hiện cảnh báo ở hộp thông báo và câu kết luận thí nghiệm | **Hội tụ (`converged = true`) KHÔNG chứng minh kết quả chính xác.** Ví dụ `web/sample/sim/imu-offset.json` có `converged = true` sau 11 vòng nhưng `fused.rmse = 10.44 m` (kém GPS gấp 3 lần) do chưa ước lượng bias |
| **Khi thiếu đường thật** | — | Thẻ số liệu hiện `"không chấm được"`, câu kết luận thí nghiệm ghi `"Lần chạy này không có đường thật nên không chấm được."` | Không có đường thật nghĩa là **không có điểm chấm**, tuyệt đối không hiểu là sai số bằng `0` |

*Nguồn: `web/matlab/web_run_sim.m`, `web/sample/sim/*.json`, `src/evaluator/README.md`.*

### 6.2. Các hình vẽ, điều khiển phát lại và 7 biểu đồ của tab 2D

- **Bản đồ 2D (nhìn từ trên, tỉ lệ 1:1):** Vẽ đường thật (nét dày nhạt), kết hợp (nét liền có chấm), điểm GPS, chỉ dùng IMU (nét đứt, có thể đi ra ngoài khung hình vì khung căn theo đường thật/GPS/kết hợp), tối đa 3 đường đã ghim, thanh thước tỉ lệ (m), mũi tên hướng xe và elip bất định `3σ`. Khi có lỗi, hiện thêm chú giải điều kiện: `Đoạn mất GPS (nét đứt đỏ)`, `GPS báo sai (vòng đỏ)` và `GPS giảm trọng số (nhạt)`. Rê chuột qua một điểm GPS hiện dòng đọc `GPS t=... s • (x, y) m • báo sai / trọng số w=...`.
- **Hình 3D (trục đứng là thời gian):** Cùng quỹ đạo `(x, y)` nâng theo trục đứng thời gian `t` (s), kèm bóng chiếu xuống đáy `t = 0`, 3 nút góc nhìn **Từ trên**, **Từ bên**, **Nghiêng** và xoay bằng chuột hoặc phím mũi tên.
- **Thanh phát lại:** Nút **Phát / Dừng**, thanh kéo thời gian, bộ đếm thời gian (`0.0 s` tới hết quãng chạy) và hộp tốc độ (`0.5x`, `1x`, `2x`, `4x`, `8x`).
- **7 biểu đồ ở phía dưới:**
  1. **1. Gia tốc và tốc độ quay (IMU):** Chuyển kênh `ax`, `ay` (m/s²), `gyro` (rad/s) và cửa sổ `5 giây` / `Cả đường chạy`. Hiện dải `min–max` của tín hiệu thô, đường sau lọc và đường thật (nét đứt).
  2. **2. Phổ mật độ công suất IMU (trục log₁₀):** Kênh `ax` (`(m/s²)²/Hz`) hoặc `gyro` (`(rad/s)²/Hz`), trước lọc vs sau lọc, đường dọc tần số cắt (khi dùng Butterworth/FIR), kèm ghi chú mức nhiễu trắng phẳng một phía `2·N²`.
  3. **3. Sai số vị trí theo thời gian:** Ba đường `Kết hợp`, `Chỉ GPS`, `Chỉ IMU` (m), có giới hạn trần trục tung để đường chỉ IMU trôi lớn không ép bẹp hai đường kia; đoạn mất GPS tô nền và dòng đọc báo `GPS=mất`.
  4. **4. Sai số kết hợp và dải 3σ dự đoán:** Sai số vị trí kết hợp (m) chồng trên vùng tô `3·√(sigma_x² + sigma_y²)`.
  5. **5. Tổng độ lệch qua từng vòng lặp (trục log₁₀):** Vẽ `Tổng độ lệch`, `Phần IMU`, `Phần GPS` qua từng vòng lặp đã nhận (đường đi xuống rồi phẳng là hội tụ ổn định).
  6. **6. Sai số theo mức nhiễu (trục log–log):** Trung bình cùng dải phân vị `10–90%` của `Kết hợp` và `Chỉ GPS` theo hệ số nhân nhiễu; ban đầu hiện chữ hướng dẫn cho đến khi bấm **Tính đường sai số** (kèm thanh tiến độ `Đã chạy N trên M lần.`).
  7. **7. Độ lệch IMU ước lượng (dải 3σ so với giá trị thật):** Ẩn mặc định; chỉ hiện khi bật ước lượng độ lệch IMU. Vẽ 3 làn ngang cho `ax` (mg), `ay` (mg), `gyro` (°/s) với chấm ước lượng, thanh `±3σ` và vạch đứng giá trị thật.


### 6.3. Phân loại đầy đủ các cảnh báo và thông báo lỗi trên giao diện

Cần phân biệt rõ ba nhóm thông báo (đặc biệt không nhầm ghi chú/cảnh báo cấu hình đầu vào với trạng thái hội tụ của bộ giải):

Hai nhóm cảnh báo đầu tiên dưới đây cùng hiện chung trong một hộp thông báo phía trên bản đồ.

1. **Cảnh báo của bộ giải (hiện ở hộp thông báo phía trên bản đồ khi có):**
   - `"Bộ giải chưa hội tụ sau <N> vòng lặp: kết quả có thể chưa tốt."` — xuất hiện khi `converged = false` (chạm giới hạn vòng lặp hoặc $\lambda > 10^8$).
   - `"Tổng độ lệch cuối vẫn lớn hơn mức mong đợi: mức nhiễu khai báo có thể chưa đúng, hoặc dữ liệu có lỗi lớn."` — xuất hiện khi phép kiểm tra tổng độ lệch vẫn báo sau khi đã thử lại hướng đầu (ví dụ trong `web/sample/sim/imu-offset.json` và `web/sample/sim/overtrust-gps.json` dù cả hai đều có `converged = true`).
2. **Cảnh báo đầu vào / mức nhiễu (không phải lỗi hội tụ của bộ giải):**
   - Trên trang Mô phỏng 2D: `"Mức nhiễu quá nhỏ: thuật toán dùng một mức tối thiểu để tính được."` khi mức nhiễu thuật toán tin nhỏ hơn sàn tối thiểu (`10⁻³ m/s²`, `2×10⁻⁵ rad/s`, `0.01 m`).
   - Khi đọc file người dùng tải lên trên Quickstart: cảnh báo thiếu `metadata.json` (`"Không có metadata.json: dùng độ nhiễu mặc định."`), thiếu một khóa nhiễu (`"metadata.json không có ...: dùng giá trị mặc định ..."`), hoặc mức nhiễu ghi bằng `0` phải dùng sàn tối thiểu (`"metadata.json ghi ... bằng 0: dùng mức tối thiểu ..."`). Đây là ghi chú/cảnh báo cấu hình đầu vào, tách biệt hoàn toàn với cờ hội tụ của bộ giải.
3. **Thông báo lỗi kiểm tra tham số / máy chủ và trạng thái điều kiện:**
   - Nhập ngoài khoảng trên thanh trượt/ô số hoặc lỗi máy chủ: hiện khung đỏ và giữ lại đường của lần chạy hợp lệ trước đó kèm tên các tham số đã khác.
   - Đường dẫn có tham số không hợp lệ: hiện thông báo nhỏ `"Một vài giá trị trong đường dẫn không hợp lệ nên được thay bằng mặc định."`.
   - Khi đang chờ MATLAB tính kết quả mới, các khung bản đồ/thẻ/biểu đồ mờ nhẹ; khi đang vẽ hình MATLAB hiện dòng trạng thái chờ vẽ hình.
   - Khi bấm một nút thí nghiệm mà kết hợp không hơn GPS, dòng kết luận nói thẳng: `"Lần này cách kết hợp không tốt hơn dùng GPS một mình."`.

### 6.4. Tóm tắt số đo ở tab Không gian (3D) và tab Dữ liệu thật (KITTI)

- **Tab Không gian (3D)**:
  - **Các thẻ kết hợp:** `Sai số ngang (RMSE)` (`rmse_h`, m), `Sai số 3D (RMSE)` (`rmse_3d`, m), `Trong đoạn mất GPS` (`rmse_gap`, m — chỉ hiện khi có mất GPS), `Sai số hướng` (`yaw_deg`, °). (Các chỉ số đầy đủ `rmse_vel`, `rmse_roll_deg`, `rmse_pitch_deg` được ghi trong bảng `artifacts/3d-results/results.csv`.)
  - **Hai thẻ đối chiếu:** `Chỉ dùng GPS (gồm cả khoảng lệch ăng-ten)` và **`Chỉ dùng IMU, bắt đầu từ trạng thái đúng`** (mỗi thẻ hiện `rmse_h` và `Sai số 3D: rmse_3d`). Vì đường chỉ dùng IMU ở tab 3D được cấp trạng thái đầu đúng (khác tab 2D), trang ghi rõ không so trực tiếp hai tab với nhau.
  - **Hình và 5 biểu đồ:** `Hình 3D (độ cao thật)` có nút giãn độ cao `1× / 2× / 5× / Tự động`, `Bản đồ 2D`, và 5 biểu đồ (1. Sai số ngang tuyến tính/log, 2. Độ cao `z`, 3. Sai số hướng `yaw`, 4. Độ lệch cảm biến gia tốc mg / con quay °/s theo thời gian, 5. Tín hiệu IMU 3 trục có trọng lực).
  - **Cảnh báo và trạng thái riêng của tab 3D:** `"Nhiễu GPS bằng 0: bộ giải dùng mức tối thiểu 0.05 m."`, `"Không lần đo GPS nào nhanh hơn 3 m/s: hướng ban đầu 0 chỉ là đoán."`, nhãn `"giá trị cũ"` khi đang tính lại, đồng hồ `"Đang tạo dữ liệu"` / `"Đang kết hợp"`, và giải thích khi trường độ lệch/hướng xuất phát để trống .
- **Tab Dữ liệu thật (KITTI)**:
  - Mọi thẻ đều ghi **`RMSE so với đường tham chiếu`** (đường tham chiếu là GPS chính xác của bản ghi KITTI, không phải chân lý độc lập); thẻ GPS đổi nhãn thành `Chỉ dùng GPS (có nhiễu do nhóm cộng)`.
  - Thêm dòng khoảng thời gian của đoạn (`giây start_s đến end_s`), **câu chẩn đoán tổng độ lệch** (so tổng độ lệch cuối với mức mong đợi theo số số đo dư ra), và bảng độ lệch đổi tên thành `Phần lệch không đổi mà thuật toán tìm ra (không phải độ lệch đo được của cảm biến)` (không có cột `Thật`).
  - Biểu đồ 1 bỏ đường thật, Biểu đồ 6 ẩn, Biểu đồ 7 không có vạch thật. Nếu bộ file KITTI trên máy khác mã băm đã kiểm, trang hiện cảnh báo về mã băm.

---

## 7. Hiệu quả của thuật toán

Các con số trong mục này được trích trực tiếp từ các file kết quả đã lưu trong kho; nguồn được ghi dưới từng bảng.

### 7.1. Kết quả baseline 2D (hạt giống 42)

| Phương pháp | RMSE (m) | Sai số trung bình (m) | Sai số lớn nhất (m) |
|---|---:|---:|---:|
| Kết hợp IMU và GPS (`fused`) | `0.308` | `0.264` | `0.610` |
| Chỉ dùng GPS (`gps_only`) | `3.096` | `2.777` | `6.959` |
| Chỉ dùng IMU (`imu_only`) | `99.648` | `85.226` | `173.476` |

Trên bộ mặc định, kết hợp giảm RMSE khoảng 10 lần so với chỉ dùng GPS (tính từ bảng: 3,096 / 0,308 ≈ 10,1) và khoảng 324 lần so với chỉ dùng IMU (99,648 / 0,308 ≈ 323,5); bộ giải hội tụ (`converged = true`) và không có cảnh báo.

*Nguồn: `web/sample/run.json` (trường `metrics`, `converged`, `warnings`; khớp với `web/sample/sim/baseline.json`).*

### 7.2. Nghiên cứu lỗi cảm biến 2D (20 + 20 hạt giống)

Thí nghiệm kiểm tra từng lỗi cảm biến (độ lệch IMU `15 mg, -10 mg, 0.25 °/s`; mất GPS `15 s` từ `20` đến `35 s`; GPS báo sai `10 %` lệch `15–40 m`; ngưỡng Huber `2.5`) trên hai tập tách biệt: tập đầu `first` gồm `20` hạt giống (`1–20`) và tập giữ lại `held_out` gồm `20` hạt giống (`101–120`). Giá trị trong bảng là **trung bình của RMSE qua 20 lần chạy** (không có lần nào chưa hội tụ: `not_converged = 0` ở mọi trường hợp).

| Trường hợp (vùng đo) | Tập | Chưa chữa (`plain`, m) | Đã chữa (`remedy`, m) | Tỉ số chữa / chưa chữa | Lớn nhất khi đã chữa (`worst`, m) |
|---|---|---:|---:|---:|---:|
| `offset` — IMU bị lệch (toàn tuyến) | `first` (20) | `10.412` | `0.550` | `0.053` | `0.880` |
| | `held_out` (20) | `10.415` | `0.529` | `0.051` | `0.878` |
| `offset_gap` — IMU bị lệch + mất GPS (trong đoạn mất `20–35 s`) | `first` (20) | `17.722` | `0.684` | `0.039` | `1.546` |
| | `held_out` (20) | `17.630` | `0.738` | `0.042` | `1.632` |
| `wrong` — GPS báo sai 10 % (toàn tuyến) | `first` (20) | `1.250` | `0.512` | `0.409` | `0.913` |
| | `held_out` (20) | `1.294` | `0.518` | `0.400` | `1.024` |
| `all` — Cả ba lỗi cùng lúc (toàn tuyến) | `first` (20) | `12.189` | `0.780` | `0.064` | `1.274` |
| | `held_out` (20) | `12.092` | `0.823` | `0.068` | `1.194` |
| `none` — Không lỗi nhưng bật cả hai cách chữa (toàn tuyến) | `first` (20) | `0.464` | `0.555` | `1.198` | `0.887` |
| | `held_out` (20) | `0.425` | `0.529` | `1.244` | `0.877` |

Cách đọc bảng: tỉ số là trung bình đã chữa chia cho trung bình chưa chữa (dưới 1 là chữa có tác dụng); `worst` là RMSE của lần chạy tệ nhất trong 20 lần có chữa (theo `web/matlab/make_fault_study.m`).

Kiểm tra độ tin cậy ước lượng độ lệch trên cả `40` hạt giống (`sigma_check`, tỉ số RMS sai số ước lượng chia cho `sigma` dự đoán): `ax = 1.054`, `ay = 1.106`, `gyro = 1.189` (gần `1`, cho thấy khoảng bất định `sigma` phản ánh sát sai số thực). Khi không có lỗi (`none`), bật sẵn cả hai cách chữa làm RMSE tăng nhẹ (tính từ bảng: 0,555 / 0,464 ≈ 1,20 ở tập `first` và 0,529 / 0,425 ≈ 1,24 ở tập `held_out`, tức tăng khoảng 20 đến 24 %, vẫn quanh `0.53–0.56 m`) vì thêm 3 ẩn độ lệch vào bài toán.

*Nguồn: `web/sample/fault_study.json` (các trường `sets`, `cases`, `sigma_check`).*

### 7.3. Quét theo mức nhiễu 2D (50 hạt giống mỗi mức)

Mỗi mức nhiễu chạy đúng `50` hạt giống (`runs = 50`), không có lần nào chưa hội tụ (`not_converged = 0` ở mọi mức).

**a) Tăng nhiễu GPS (giữ nguyên IMU):**

| Hệ số GPS | `gps_sigma` (m) | Kết hợp — trung bình (m) | Kết hợp — dải p10–p90 (m) | Chỉ GPS — trung bình (m) | Chỉ GPS — dải p10–p90 (m) | Số lần thử lại hướng (`restarted`) |
|---:|---:|---:|---|---:|---|---:|
| `0.25×` | `0.531` | `0.127` | `0.087 – 0.169` | `0.751` | `0.712 – 0.796` | `0` |
| `0.5×` | `1.062` | `0.237` | `0.157 – 0.328` | `1.501` | `1.424 – 1.592` | `0` |
| `1×` | `2.123` | `0.445` | `0.281 – 0.628` | `3.002` | `2.848 – 3.184` | `0` |
| `2×` | `4.247` | `0.865` | `0.515 – 1.235` | `6.004` | `5.696 – 6.369` | `2` |
| `4×` | `8.493` | `1.713` | `1.002 – 2.459` | `12.008` | `11.392 – 12.738` | `3` |
| `8×` | `16.987` | `3.430` | `2.080 – 4.945` | `24.016` | `22.783 – 25.475` | `12` |

**b) Tăng nhiễu IMU (giữ nguyên GPS `2.123 m`, trung bình Chỉ GPS luôn là `3.002 m`, p10–p90 `2.848 – 3.184 m`, `restarted = 0` ở mọi mức):**

| Hệ số IMU | `accel_sigma` (m/s²) | `gyro_sigma` (rad/s) | Kết hợp — trung bình (m) | Kết hợp — dải p10–p90 (m) |
|---:|---:|---:|---:|---|
| `1×` | `0.0277` | `0.000617` | `0.445` | `0.281 – 0.628` |
| `3×` | `0.0832` | `0.001851` | `0.494` | `0.320 – 0.666` |
| `10×` | `0.2775` | `0.006171` | `0.581` | `0.423 – 0.759` |
| `30×` | `0.8324` | `0.018512` | `0.713` | `0.551 – 0.885` |
| `100×` | `2.7747` | `0.061707` | `0.933` | `0.755 – 1.081` |

Ngay cả khi nhiễu GPS tăng 8 lần (trung bình GPS `24.02 m`) hay nhiễu IMU tăng 100 lần, thuật toán kết hợp vẫn giữ RMSE trung bình nhỏ hơn chỉ dùng GPS: 24,016 / 3,430 ≈ 7,0 lần khi nhiễu GPS tăng 8 lần, và 3,002 / 0,933 ≈ 3,2 lần khi nhiễu IMU tăng 100 lần (tính từ hai bảng trên).

*Nguồn: `web/sample/noise_sweep.json` (trường `sweeps`).*

### 7.4. Dữ liệu thật KITTI (2D)

Thử nghiệm chạy trên 7 đoạn 60 giây của bản ghi KITTI, mỗi đoạn `20` hạt giống nhiễu GPS cộng thêm (`σ = 2.12 m`): nhóm `looked` (`B1, B3, B5, B7` — `80` lượt, dùng để chọn hệ số `k = 20` theo tiêu chí trung vị `final_cost / (n/2)` gần 1 nhất mà không nhìn đường tham chiếu), nhóm `clean` (`B4, B6` — `40` lượt chưa từng xem khi chọn `k`) và nhóm `partly_seen` (`B2` — `20` lượt). Số liệu dưới đây là **trung bình của RMSE so với đường tham chiếu (GPS chính xác của bản ghi)** và không có lần nào chưa hội tụ (`not_converged = 0`):

| Hệ số nhiễu IMU | Nhóm đoạn (số lượt) | Chỉ GPS cộng nhiễu (m) | Kết hợp cơ bản `plain` (m) | + Tìm độ lệch `offset` (m) | + Tìm độ lệch & Huber (m) | Số lượt `offset` tốt hơn GPS |
|---|---|---:|---:|---:|---:|---:|
| `k = 1` (mặc định giả định) | `looked` (80) | `2.994` | `14.377` | `3.691` | `3.778` | `20 / 80` |
| | `clean` (40) | `2.993` | `12.658` | `6.167` | `6.828` | `0 / 40` |
| | `partly_seen` (20) | `2.994` | `8.318` | `5.550` | `5.917` | `0 / 20` |
| `k = 20` (chọn không nhìn tham chiếu) | `looked` (80) | `2.994` | `1.385` | `1.224` | `1.227` | `80 / 80` |
| | `clean` (40) | `2.993` | `1.411` | `1.338` | `1.350` | `40 / 40` |
| | `partly_seen` (20) | `2.994` | `1.308` | `1.282` | `1.290` | `20 / 20` |

Lần chạy đối chiếu thứ hai (`web/sample/real_study_v2.json`, trường `comparison_with_run_1`) xác nhận tái lập khớp hoàn toàn trên cả `280` dòng (`max_abs_rmse_difference = 0.0`). Kết quả cho thấy trên IMU thật (có rung, độ nghiêng dốc và sai số mô hình), tin quá sát mật độ lý thuyết (`k = 1`) khiến kết hợp kém GPS, còn điều chỉnh hệ số tin cậy hợp lý (`k = 20`) giúp kết hợp tốt hơn GPS: ở nhóm `clean`, RMSE trung bình khi tìm độ lệch là 1,338 m so với 2,993 m của GPS (nhỏ hơn một nửa, tính theo trung bình), và cả 40/40 lượt đều tốt hơn GPS (cột "Số lượt `offset` tốt hơn GPS").

*Nguồn: `web/sample/real_study.json` (trường `sets.k1`, `sets.k20`, `grid`) và `web/sample/real_study_v2.json` (`comparison_with_run_1`).*

### 7.5. Bản mở rộng 3D (S1 đến S4)

Bảng dưới đây trích trực tiếp các cột từ `artifacts/3d-results/results.csv`, so sánh bản dựng lại thuật toán mốc (`dung_lai_moc`), bản đầy đủ cải tiến cả quãng đường (`tu_khoi_tao`: ước lượng bias + bù ăng-ten + Huber + tự khởi tạo), bản cửa sổ trượt 10 giây tức thời (`cua_so_10s`, ở S2 và S3), cùng hai đường tham chiếu (`gps_only_h` và `imu_only_h` — lưu ý `imu_only_h` ở bản 3D bắt đầu từ trạng thái thật):

| Kịch bản | Phương pháp | RMSE ngang `rmse_h` (m) | RMSE 3D `rmse_3d` (m) | Cực đại ngang `max_h` (m) | Trong mất GPS `rmse_h_outage` (m) | Vận tốc `rmse_vel` (m/s) | Hướng `rmse_yaw_deg` (°) | Chỉ GPS `gps_only_h` (m) | Chỉ IMU từ trạng thái thật `imu_only_h` (m) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `S1_figure8_ideal` | Dựng lại mốc | `0.599` | `1.780` | `1.457` | — | `0.041` | `0.141` | `2.456` | `0.003` |
| | + tự khởi tạo (đầy đủ) | `0.646` | `1.405` | `1.051` | — | `0.038` | `0.139` | `2.456` | `0.003` |
| `S2_figure8_consumer` | Dựng lại mốc | `29.392` | `85.823` | `52.463` | `34.600` | `5.443` | `16.048` | `6.631` | `1674.320` |
| | + tự khởi tạo (đầy đủ) | `0.911` | `1.892` | `1.896` | `1.231` | `0.132` | `0.591` | `6.631` | `1674.320` |
| | Cửa sổ trượt 10 s (tức thời) | `4.727` | `5.398` | `21.343` | `11.973` | `0.722` | `1.782` | `6.631` | `1674.320` |
| `S3_figure8_tunnel` | Dựng lại mốc | `43.188` | `99.222` | `96.869` | `74.369` | `5.918` | `18.346` | `7.108` | `1674.320` |
| | + tự khởi tạo (đầy đủ) | `1.296` | `2.323` | `2.675` | `1.968` | `0.150` | `0.615` | `7.108` | `1674.320` |
| | Cửa sổ trượt 10 s (tức thời) | `14.567` | `15.047` | `52.262` | `28.257` | `1.047` | `1.978` | `7.108` | `1674.320` |
| `S4_figure8_outliers` | Dựng lại mốc | `27.125` | `77.443` | `43.293` | — | `5.195` | `17.244` | `9.035` | `1674.320` |
| | + tự khởi tạo (đầy đủ) | `0.792` | `1.620` | `1.881` | — | `0.122` | `0.767` | `9.035` | `1674.320` |

Trên các kịch bản có IMU phổ thông (`S2`–`S4`), bản mốc không ước lượng bias bị lệch `27–43 m` theo phương ngang; khi bật đủ các cải tiến (`tu_khoi_tao`), RMSE ngang giảm xuống `0.79–1.30 m` (kể cả trong đoạn hầm mất GPS `30 s` của `S3` chỉ còn `1.97 m`). Bản cửa sổ trượt 10 s chạy tức thời không có dữ liệu sau đoạn hầm nên trôi mạnh hơn trong hầm (`11.97 m` ở `S2`, `28.26 m` ở `S3`), đúng với giới hạn vật lý của bài toán ước lượng trực tuyến.

*Nguồn: `artifacts/3d-results/results.csv`.*

### 7.6. Thử chéo và bộ thử thách

> Số của phần a lấy từ các file `result.json` trong `artifacts/challenge/team-5C/`. Số của phần b lấy từ báo cáo `reports/cross-team-testing.md`. Các kết quả này do nhóm tự chạy và tự kiểm tra, chưa có người ngoài nhóm chạy lại.

**a) Thuật toán của nhóm trên 5 bộ thử thách của chính nhóm** (RMSE vị trí, mét). Cột "Có sửa lỗi cảm biến" bật cả ba cách chữa: ước lượng độ lệch IMU, Huber và bù đoạn mất GPS.

| Bộ | Cơ bản (`plain`) | Có sửa lỗi cảm biến | Chỉ GPS |
|---|---:|---:|---:|
| `urban_canyon` | `4.382` | `2.978` | `9.954` |
| `city_stop_and_turn` | `0.246` | `0.299` | `3.066` |
| `cheap_imu_moving_start` | `50.707` | `0.229` | `3.066` |
| `gps_timing` | `0.278` | `0.360` | `3.037` |
| `combined` | `48.484` (không hội tụ) | `2.499` | `10.213` |

Nhận xét từ bảng:
- Bản cơ bản **thất bại ở hai bộ khó** (`cheap_imu_moving_start` và `combined`): xe chạy sẵn cộng với IMU lệch làm đoán xuất phát sai. Bản có sửa lỗi cảm biến xử lý được cả hai.
- Ở hai bộ không có lỗi cần chữa (`city_stop_and_turn`, `gps_timing`), bật cả ba cách chữa làm RMSE nhỉnh hơn một chút (0,299 so với 0,246 và 0,360 so với 0,278), giống như đã thấy ở mục 7.2.
- Ở `urban_canyon` sai số còn `2.978 m`: tốt hơn GPS (`9.954 m`) nhưng chưa về 0. Cách giảm trọng số Huber chỉ làm yếu số đọc sai lẻ tẻ, không xóa hẳn ảnh hưởng của cả một đợt sai liên tiếp.
- Cả 5 bộ đều qua bộ kiểm tra dữ liệu đầu vào (`valid = true`); riêng `urban_canyon` có 1 cảnh báo là bước nhảy GPS, đúng với số đọc sai đã cố ý thêm vào.
- Bộ dữ liệu do chính nhóm tạo và chạy bằng thuật toán của nhóm, nên chưa phải phép thử độc lập. Phép thử độc lập là dữ liệu của hai nhóm khác ở phần b.

**b) Thuật toán của nhóm trên dữ liệu của nhóm 5A và 5B** (RMSE ngang, mét; dữ liệu của hai nhóm chỉ để trong thư mục cục bộ của máy, không đưa vào kho). Lần 1 là mã trước khi sửa đọc dữ liệu, lần 2 là sau khi sửa:

| Bộ | Lần 1 | Lần 2 | Chỉ GPS |
|---|---|---|---|
| 5A `C1_hill_tunnel_sync` (3D) | `533` (dùng 0 trên 159 số đo GPS) | `2.28` (dùng 159 trên 159) | `7.01` |
| 5B `nominal_3d` | không đọc được | `0.36` | `1.43` |
| 5B `gps_outage` | không đọc được | `0.72` | `1.54` |
| 5B `gps_outliers` | không đọc được | `0.68` | `9.39` |

- Lần 1 thất bại vì bộ 3D chỉ gắn số đo GPS nằm trong 5 ms quanh mốc giây tròn, trong khi dấu thời gian GPS của 5A trễ 0,03 s; còn dữ liệu 3D của 5B dùng định dạng khác nên chưa đọc được.
- Ở bộ `nominal_3d` của 5B (đường xoắn ốc), sai số hướng lên tới khoảng 25 độ dù vị trí vẫn tốt. Đây là một giới hạn đã biết của thuật toán.
- Hai bộ `custom_equation` và `full_challenge` của 5B bị hỏng (vận tốc thật bằng 0 ở mọi dòng); bộ kiểm tra dữ liệu đầu vào mới phát hiện được chúng, nên không đưa vào bảng.
