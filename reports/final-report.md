# Báo cáo kỹ thuật tổng hợp

Một tài liệu cho cả dự án. Mỗi mục chỉ tóm tắt và trỏ tới tài liệu chi tiết. Mọi bảng số liệu ghi rõ file nguồn; số được sao từ file đó (làm tròn 3 chữ số thập phân; riêng bảng 3D S1 đến S4 giữ nguyên các chữ số của file). Đơn vị: mét (m) cho sai số vị trí; RMSE "ngang" chỉ tính hai trục ngang, RMSE "3D" tính cả độ cao.

## 1. Bài toán

Một chiếc xe mang hai cảm biến có sai số. IMU đo gia tốc và tốc độ quay rất nhiều lần mỗi giây nhưng tích phân lại thì sai số tăng nhanh. GPS đo vị trí ít lần hơn và nhiễu nhưng không trôi. Cần đoán đường đi của xe bằng cách gộp hai nguồn, bằng một **factor graph** (đồ thị ràng buộc): mỗi nút là trạng thái của xe tại một thời điểm, mỗi số đo là một ràng buộc, và ta tìm trạng thái làm tổng bình phương độ lệch nhỏ nhất. Mô tả đầy đủ: [../docs/algorithm.md](../docs/algorithm.md).

## 2. Dữ liệu

| Loại | Là gì | Chi tiết |
|---|---|---|
| Baseline 2D | dữ liệu giả lập 2D (đường số 8, hạt giống 42 là bộ mẫu) | [../docs/data-generator.md](../docs/data-generator.md), [../docs/interface.md](../docs/interface.md) |
| Bốn kịch bản 3D | S1 lý tưởng, S2 IMU thường, S3 có hầm (mất GPS), S4 có số đo GPS sai; đường số 8 trong 120 s | [baseline-3d.md](baseline-3d.md), [../docs/data-generator.md](../docs/data-generator.md); lưu dạng `dataset.mat` trong `data/advanced/` |
| Dữ liệu thật KITTI | một đoạn dữ liệu xe thật (các file `KittiEquivBiasedImu*.txt`, `KittiGps_converted.txt`); GPS được thêm nhiễu theo hạt giống (theo ghi chú trong file kết quả) | [../web/README.md](../web/README.md); kết quả ở `web/sample/real_study.json`, `real_study_v2.json` |
| Bộ thử thách của nhóm | 5 bộ 2D khó (GPS sai liên tiếp, IMU rẻ, bắt đầu khi đang chạy, GPS trễ, tất cả cùng lúc) | [../data/challenge/README.md](../data/challenge/README.md) |
| Dữ liệu của nhóm khác | dùng để thử chéo, không lưu trong kho | [cross-team-testing.md](cross-team-testing.md) |

## 3. Phương pháp

- **2D:** trước hết lọc số đo IMU, đặt trạng thái đầu từ vài lần GPS đầu, gộp số đo IMU giữa hai nút (preintegration), dựng đồ thị rồi giải bình phương nhỏ nhất bằng Levenberg–Marquardt. Hai cải tiến tùy chọn: ước lượng độ lệch IMU và hàm chống số đo GPS sai (Huber). Chi tiết và công thức: [../docs/algorithm.md](../docs/algorithm.md).
- **3D:** mỗi nút có tư thế, vận tốc và độ lệch IMU; có trọng lực, vị trí ăng-ten lệch, Huber/Cauchy, hai cách giải (cả quỹ đạo hoặc cửa sổ trượt); giải bằng thư viện GTSAM 4.3. Mục 10 của [../docs/algorithm.md](../docs/algorithm.md); mã ở `src/algorithm/advanced/`.
- **Bộ sinh dữ liệu:** [../docs/data-generator.md](../docs/data-generator.md).
- **Kiểm tra dữ liệu và chấm điểm:** `src/evaluator/` (xem `src/evaluator/README.md`).

## 4. Kết quả

### 4.1. 2D, hạt giống 42 (60 s, IMU 50 Hz, GPS 2 Hz, đường số 8)

| Cách | RMSE (m) | Trung bình (m) | Lớn nhất (m) |
|---|---|---|---|
| Kết hợp IMU và GPS | 0.308 | 0.264 | 0.610 |
| Chỉ GPS | 3.096 | 2.777 | 6.959 |
| Chỉ IMU | 99.648 | 85.226 | 173.476 |

Nguồn: `web/sample/run.json`, trường `metrics` (`meta.seed` = 42, `converged` = có). Cấu hình mặc định; bộ lưu ở `artifacts/baseline_seed42/`. Chạy lại ra cùng kết quả.

### 4.2. 2D, nhiều hạt giống: nghiên cứu lỗi và quét mức nhiễu

**Nghiên cứu lỗi.** Với mỗi loại lỗi, so cấu hình `plain` với cấu hình có biện pháp chữa. Hai nhóm hạt giống: 1 đến 20 và 101 đến 120 (file ghi nhóm sau là `held_out`). Mỗi ô là RMSE trung bình trên 20 hạt giống (m); "tỉ số" = chữa / plain.

| Lỗi | Hạt giống 1–20: plain (m) | chữa (m) | tỉ số | Hạt giống 101–120: plain (m) | chữa (m) | tỉ số |
|---|---|---|---|---|---|---|
| IMU lệch (offset) | 10.412 | 0.550 | 0.053 | 10.415 | 0.529 | 0.051 |
| IMU lệch, tính riêng đoạn mất GPS | 17.722 | 0.684 | 0.039 | 17.630 | 0.738 | 0.042 |
| 10 % số đo GPS sai (chữa bằng Huber) | 1.250 | 0.512 | 0.409 | 1.294 | 0.518 | 0.400 |
| tất cả lỗi cùng lúc | 12.189 | 0.780 | 0.064 | 12.092 | 0.823 | 0.068 |
| không có lỗi nào | 0.464 | 0.555 | 1.198 | 0.425 | 0.529 | 1.244 |

Nguồn: `web/sample/fault_study.json`, `cases.<lỗi>.{first,held_out}.{plain,remedy,ratio}` (20 hạt giống mỗi nhóm, 60 s). Khi **không có lỗi nào**, cấu hình chữa hơi kém hơn `plain` (tỉ số 1.198 và 1.244): chữa không miễn phí.

**Quét mức nhiễu** (50 hạt giống mỗi mức, 60 s). RMSE kết hợp trung bình (m) so với RMSE chỉ GPS trung bình (m):

| Đổi | Hệ số | sigma GPS (m) | Kết hợp (m) | Chỉ GPS (m) | Số lần không hội tụ |
|---|---|---|---|---|---|
| nhiễu GPS | x0.25 | 0.531 | 0.127 | 0.751 | 0 |
| nhiễu GPS | x0.5 | 1.062 | 0.237 | 1.501 | 0 |
| nhiễu GPS | x1 | 2.123 | 0.445 | 3.002 | 0 |
| nhiễu GPS | x2 | 4.247 | 0.865 | 6.004 | 0 |
| nhiễu GPS | x4 | 8.493 | 1.713 | 12.008 | 0 |
| nhiễu GPS | x8 | 16.987 | 3.430 | 24.016 | 0 |
| nhiễu IMU | x1 | — | 0.445 | 3.002 | 0 |
| nhiễu IMU | x3 | — | 0.494 | 3.002 | 0 |
| nhiễu IMU | x10 | — | 0.581 | 3.002 | 0 |
| nhiễu IMU | x30 | — | 0.713 | 3.002 | 0 |
| nhiễu IMU | x100 | — | 0.933 | 3.002 | 0 |

Nguồn: `web/sample/noise_sweep.json`, `sweeps[].levels[].{factor,gps_sigma,fused.mean,gps_only.mean,not_converged}` (`seeds` = 50).
Ở mọi mức đã thử (nhiễu GPS đến x8, nhiễu IMU đến x100), RMSE kết hợp trung bình thấp hơn RMSE chỉ GPS trung bình (so sánh hai cột).

### 4.3. 3D, bốn kịch bản S1 đến S4

So thuật toán mốc (MATLAB, không có độ lệch IMU) với bộ giải 3D cuối cùng (tự khởi tạo, độ lệch IMU, bù ăng-ten, Huber). Dòng "chỉ IMU" **bắt đầu từ vị trí, vận tốc và tư thế đúng**, không phải kết quả của thuật toán.

| Kịch bản | Cách | RMSE ngang (m) | RMSE 3D (m) | Ngang lớn nhất (m) | RMSE ngang lúc mất GPS (m) | RMSE yaw (độ) | RMSE ngang chỉ GPS (m) | RMSE ngang chỉ IMU từ trạng thái đúng (m) |
|---|---|---|---|---|---|---|---|---|
| S1_figure8_ideal | Thuật toán mốc (MATLAB) | 0.003067 | 0.003146 | 0.007812 | không có | 5.8e-05 | 2.456134 | 0.00308 |
| S1_figure8_ideal | Bộ giải cuối (tự khởi tạo) | 0.64635 | 1.405076 | 1.051129 | không có | 0.139438 | 2.456134 | 0.00308 |
| S2_figure8_consumer | Thuật toán mốc (MATLAB) | 29.390231 | 85.822609 | 52.462085 | 34.595516 | 16.050457 | 6.630743 | 1674.32014 |
| S2_figure8_consumer | Bộ giải cuối (tự khởi tạo) | 0.911333 | 1.89246 | 1.896299 | 1.230501 | 0.590941 | 6.630743 | 1674.32014 |
| S3_figure8_tunnel | Thuật toán mốc (MATLAB) | 43.186039 | 99.221877 | 96.873708 | 74.366009 | 18.354489 | 7.107832 | 1674.32014 |
| S3_figure8_tunnel | Bộ giải cuối (tự khởi tạo) | 1.295608 | 2.322875 | 2.674623 | 1.968409 | 0.614963 | 7.107832 | 1674.32014 |
| S4_figure8_outliers | Thuật toán mốc (MATLAB) | 27.123513 | 77.443529 | 43.293832 | không có | 17.246143 | 9.034797 | 1674.32014 |
| S4_figure8_outliers | Bộ giải cuối (tự khởi tạo) | 0.792223 | 1.619761 | 1.881248 | không có | 0.767421 | 9.034797 | 1674.32014 |

Nguồn: `artifacts/3d-results/results.csv` (cột `rmse_h`, `rmse_3d`, `max_h`, `rmse_h_outage`, `rmse_yaw_deg`, `gps_only_h`, `imu_only_h`; dòng `matlab` và `tu_khoi_tao`). Các dòng trung gian (từng cải tiến một) và cửa sổ trượt cũng có trong file này. Chi tiết: [baseline-3d.md](baseline-3d.md).

### 4.4. Dữ liệu thật KITTI

Hai lần chạy đã lưu: `web/sample/real_study.json` (lần 1, lần quyết định) và `web/sample/real_study_v2.json` (lần 2). Hai file có cùng các giá trị: 280 dòng so sánh, chênh lệch RMSE lớn nhất 0.0, số cờ khác nhau 0 (trường `comparison_with_run_1` của file lần 2). Nên các bảng dưới đọc từ lần 1 và áp dụng cho cả hai.

Nghiên cứu chạy 4 cách (GPS một mình; `plain`; `offset` = ước lượng độ lệch IMU; `huber`) trên các khối của đoạn dữ liệu, 20 hạt giống mỗi khối (nhiễu GPS thêm vào theo hạt giống). Các khối được chia ba nhóm: **đã xem** (B1, B3, B5, B7: dùng để chọn hệ số), **sạch** (B4, B6: không dùng để chọn), **xem một phần** (B2). RMSE trung bình (m):

| Thiết lập | Nhóm khối | Số lần chạy | Chỉ GPS (m) | plain (m) | offset (m) | huber (m) | Số lần không hội tụ (cộng ba cách) |
|---|---|---|---|---|---|---|---|
| hệ số nhiễu IMU = 1 (theo datasheet) | đã xem (B1, B3, B5, B7) | 80 | 2.994 | 14.377 | 3.691 | 3.778 | 0 |
| hệ số nhiễu IMU = 1 (theo datasheet) | sạch (B4, B6) | 40 | 2.993 | 12.658 | 6.167 | 6.828 | 0 |
| hệ số nhiễu IMU = 1 (theo datasheet) | xem một phần (B2) | 20 | 2.994 | 8.318 | 5.550 | 5.917 | 0 |
| hệ số nhiễu IMU = 20 (đã chọn) | đã xem (B1, B3, B5, B7) | 80 | 2.994 | 1.385 | 1.224 | 1.227 | 0 |
| hệ số nhiễu IMU = 20 (đã chọn) | sạch (B4, B6) | 40 | 2.993 | 1.411 | 1.338 | 1.350 | 0 |
| hệ số nhiễu IMU = 20 (đã chọn) | xem một phần (B2) | 20 | 2.994 | 1.308 | 1.282 | 1.290 | 0 |

Nguồn: `web/sample/real_study.json`, `sets.k1|k20.looked|clean|partly_seen.summary` (`mean_rmse`, `runs`, `not_converged`). Lần 2 (`real_study_v2.json`) cho cùng giá trị.

Điều này cho thấy hai kết quả khác nhau, cả hai đều thật:
- Với mức nhiễu IMU **theo datasheet** (hệ số 1), kết hợp **tệ hơn** chỉ dùng GPS: ở các khối sạch `plain` 12.658 m, `offset` 6.167 m, `huber` 6.828 m, còn GPS một mình 2.993 m.
- Kết quả tốt hơn có được khi **nhân mức nhiễu IMU khai báo lên 20 lần** (hệ số này gọi là "hệ số nhiễu"; file ghi `chosen_k` = 20). Khi đó các khối sạch cho `plain` 1.411 m, `offset` 1.338 m, `huber` 1.350 m, đều tốt hơn GPS một mình (2.993 m).
- Hệ số này được chọn từ chính đoạn dữ liệu này (quy tắc ghi trong file: trung vị của chi phí cuối chia cho n/2 của cách `offset` không Huber, tính trên các khối "đã xem", chọn hệ số cho tỉ số gần 1 nhất theo thang log). Các khối "sạch" không được dùng để chọn, nhưng cùng một đoạn ghi, nên kết quả tốt hơn **không phải bằng chứng trên dữ liệu giữ lại độc lập**. Hệ số này là một cách điều chỉnh mô hình cho hợp với dữ liệu này, không phải mức nhiễu do nhà sản xuất khai báo.

### 4.5. Thử chéo với nhóm khác

Tóm tắt (chi tiết, số liệu và giới hạn ở [cross-team-testing.md](cross-team-testing.md)): chạy thuật toán 2D và 3D trên dữ liệu của hai nhóm khác. Trên dữ liệu 3D của 5A, số lần đo GPS dùng được tăng từ 0 trên 159 lên 159 trên 159 và RMSE ngang giảm từ 533.414 m xuống 2.279 m. Hai bộ của 5B có đường đi thật tự mâu thuẫn; chúng được báo hỏng và để ngoài mọi tổng hợp.

Kết quả trên 5 bộ thử thách của nhóm: bảng ở mục 8 của [cross-team-testing.md](cross-team-testing.md).

## 5. Giới hạn

- Dữ liệu của nhóm là giả lập; kết quả giả lập không chứng minh hiệu quả trên xe thật.
- Ở 2D, mỗi lần đo GPS được gắn vào mẫu IMU gần nhất (lệch nhiều nhất nửa chu kỳ, 10 ms ở 50 Hz); độ trễ GPS và vị trí ăng-ten lấy theo khai báo, không ước lượng.
- Mô hình 2D không mô hình hóa lỗi GPS đổi chậm hay độ trôi độ lệch IMU. Chi tiết, kèm số liệu: [cross-team-testing.md](cross-team-testing.md), mục 9.
- Ở 3D, yaw còn yếu trên bộ xoắn ốc `nominal_3d` của 5B trong khi vị trí vẫn tốt; nguyên nhân mới chỉ là giả thuyết (xem [cross-team-testing.md](cross-team-testing.md), mục 9).
- Trên dữ liệu KITTI, mức nhiễu IMU theo datasheet làm kết hợp tệ hơn GPS một mình; kết quả tốt hơn dùng hệ số nhiễu chọn từ cùng dữ liệu (mục 4.4).
- Các nhóm khác chưa chạy các bộ thử thách của chúng tôi (theo chúng tôi biết).
- Hai bộ của 5B có đường đi thật không nhất quán nên không cho điểm hợp lệ.

### Các việc còn mở

- **Phiên bản giao diện không giống nhau ở ba nơi:** `GROUP_INFO.md` ghi 0.1, `docs/interface.md` ghi 0.2, `configs/project.yaml` ghi 0.2.0 (đọc lúc viết báo cáo). `GROUP_INFO.md` được giữ nguyên theo quyết định của nhóm.
- **Bốn kịch bản 3D vẫn ở dạng MAT** (`dataset.mat`); chưa thêm bản CSV. Kích thước kho hiện khoảng 30 MB (ước chừng, không tính thư mục `.git`).

## 6. Cách chạy lại

Mọi lệnh gõ ở thư mục gốc của kho. Cài môi trường và chi tiết: [../docs/usage.md](../docs/usage.md).

| Việc | Lệnh |
|---|---|
| 2D, hạt giống 42 (MATLAB, trong thư mục `src/algorithm/baseline`) | `run_baseline_2d` |
| 2D, một bộ dữ liệu bất kỳ, hai cấu hình cố định (MATLAB) | `run_challenge_2d('<thư mục dữ liệu>', '<thư mục kết quả>')` sau `addpath('src/data_generator/baseline', 'src/algorithm/baseline', 'src/evaluator')` |
| 3D, một bộ dữ liệu bất kỳ (Python, môi trường `ins_gps`) | `python src/evaluator/run_challenge_3d.py <thư mục dữ liệu> --out <thư mục kết quả>` |
| Sinh lại 5 bộ thử thách 2D | xem [../src/data_generator/challenge/README.md](../src/data_generator/challenge/README.md) |
| Kiểm thử MATLAB (2D) | `assertSuccess(runtests('tests/matlab'))` |
| Kiểm thử Python (3D và web) | `pytest tests/python web/tests/python` |
| Kiểm thử dữ liệu của nhóm khác (cần hai bản sao ở ngoài kho) | đặt `FOREIGN_DATA_ROOT` rồi chạy `pytest tests/python` và `runtests('tests/matlab/foreign')`; xem [cross-team-testing.md](cross-team-testing.md) |
| Trang web | `run_web.bat` (xem [../README.md](../README.md)) |
| Dựng lại hai file PDF của tài liệu | `python docs/latex/build.py` |
