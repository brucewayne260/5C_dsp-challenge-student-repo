# Thử chéo với nhóm khác

Báo cáo này ghi lại việc chạy thuật toán 2D và 3D của nhóm 5C trên dữ liệu mà hai nhóm khác (5A và 5B) đã công bố. Số liệu lấy từ các file kết quả đã lưu, ghi rõ ở dưới mỗi bảng. Báo cáo chung của cả dự án: [final-report.md](final-report.md).

## 1. Mục đích

Hai nhóm khác cùng làm đề tài này, mỗi nhóm công bố dữ liệu của mình. Chúng tôi chạy thuật toán của nhóm trên dữ liệu đó để biết: thuật toán có đọc được dữ liệu của người khác không, và kết quả có tốt không khi dữ liệu không do chính nhóm sinh ra. Mục tiêu không phải xếp hạng các nhóm.

## 2. Dữ liệu đã dùng

Dữ liệu của nhóm khác **không nằm trong kho này** (kho chỉ ghi tên, nguồn và kết quả). Muốn có lại đúng dữ liệu: tải kho của họ rồi chuyển về đúng commit ở bảng, ví dụ:

```text
git clone https://github.com/gliderest/Group5B_FactorGraph
git -C Group5B_FactorGraph checkout c1c0d435cc1a1682e4b177e7a0531c0afc60fea2
git clone https://github.com/MDuke235/DSP_Team5A_FactorGraph
git -C DSP_Team5A_FactorGraph checkout d01ad6c38a362f72aa52a3500931bd0fe4a8dff0
```

| Nhóm | Kho | Commit | Bộ và đường dẫn trong kho đó | Loại | Nội dung |
|---|---|---|---|---|---|
| 5B | [Group5B_FactorGraph](https://github.com/gliderest/Group5B_FactorGraph) | `c1c0d435cc1a1682e4b177e7a0531c0afc60fea2` | `data/baseline/baseline_preset` | 2D | đường số 8 có sẵn; 30 s; IMU 50 Hz; GPS 2 Hz; sigma gia tốc 0.15, tốc độ quay 0.02, GPS 1.2 (khai báo trong `metadata.json`) |
| 5B | [Group5B_FactorGraph](https://github.com/gliderest/Group5B_FactorGraph) | `c1c0d435cc1a1682e4b177e7a0531c0afc60fea2` | `data/baseline/baseline_random_fourier` | 2D | đường ngẫu nhiên (tổng các sóng sin); 30 s; IMU 50 Hz; GPS 2 Hz; sigma gia tốc 0.15, tốc độ quay 0.02, GPS 1.2 (khai báo trong `metadata.json`) |
| 5B | [Group5B_FactorGraph](https://github.com/gliderest/Group5B_FactorGraph) | `c1c0d435cc1a1682e4b177e7a0531c0afc60fea2` | `data/baseline/baseline_custom_equation` | 2D | đường theo phương trình tự đặt; 30 s; IMU 50 Hz; GPS 2 Hz; sigma gia tốc 0.15, tốc độ quay 0.02, GPS 1.2 (khai báo trong `metadata.json`) |
| 5B | [Group5B_FactorGraph](https://github.com/gliderest/Group5B_FactorGraph) | `c1c0d435cc1a1682e4b177e7a0531c0afc60fea2` | `data/advanced/nominal_3d` | 3D | đường xoắn ốc, không mất GPS, không số đo sai; 40 s; IMU 100 Hz; GPS 2 Hz; trễ GPS khai báo 0.02 s |
| 5B | [Group5B_FactorGraph](https://github.com/gliderest/Group5B_FactorGraph) | `c1c0d435cc1a1682e4b177e7a0531c0afc60fea2` | `data/advanced/gps_outage` | 3D | đường số 8 trong không gian; mất GPS ở các đoạn [[10.0, 16.0], [26.0, 31.0]]; 40 s; IMU 100 Hz; GPS 2 Hz; trễ GPS khai báo 0.02 s |
| 5B | [Group5B_FactorGraph](https://github.com/gliderest/Group5B_FactorGraph) | `c1c0d435cc1a1682e4b177e7a0531c0afc60fea2` | `data/advanced/gps_outliers` | 3D | đường ngẫu nhiên; số đo GPS sai với xác suất 0.08 (độ lệch chuẩn 18 m); 40 s; IMU 100 Hz; GPS 2 Hz; trễ GPS khai báo 0.03 s |
| 5B | [Group5B_FactorGraph](https://github.com/gliderest/Group5B_FactorGraph) | `c1c0d435cc1a1682e4b177e7a0531c0afc60fea2` | `data/advanced/full_challenge` | 3D | đường theo phương trình tự đặt; mất GPS ở [[12.0, 20.0]]; số đo GPS sai với xác suất 0.06 (độ lệch chuẩn 20 m); 45 s; IMU 100 Hz; GPS 2 Hz; trễ GPS khai báo 0.03 s |
| 5A | [DSP_Team5A_FactorGraph](https://github.com/MDuke235/DSP_Team5A_FactorGraph) | `d01ad6c38a362f72aa52a3500931bd0fe4a8dff0` | `data/challenge/C1_hill_tunnel_sync` | 3D | xe chạy đường số 8 có đồi cao 20 m; 120 s; IMU 100 Hz (cấp `consumer`); GPS 2 Hz, trễ khai báo 0.03 s; hai đoạn mất GPS [[30, 50], [75, 95]]; có số đo sai |

Nguồn: các file `metadata.json` (5B) và `config.json` (5A) của chính các bộ trên, ở đúng commit trong bảng. Mã băm của từng file đầu vào ghi ở cuối báo cáo (mục 10); lượt chạy thứ hai ghi sha256 của mọi file đầu vào vào `result.json`.

Cách chạy thuật toán của nhóm trên một bộ (đường dẫn dữ liệu và thư mục kết quả đều là đối số; thay `<dữ liệu>` bằng thư mục chứa hai bản sao ở trên, `<kết quả>` bằng một thư mục bất kỳ ngoài kho):

```matlab
% 2D (MATLAB), từ thư mục gốc của kho
addpath('src/data_generator/baseline', 'src/algorithm/baseline', 'src/evaluator');
run_challenge_2d('<dữ liệu>/Group5B_FactorGraph/data/baseline/baseline_preset', '<kết quả>/5B/baseline_preset');
```

```text
# 3D (Python, môi trường ins_gps), từ thư mục gốc của kho
python src/evaluator/run_challenge_3d.py <dữ liệu>/Group5B_FactorGraph/data/advanced/nominal_3d --out <kết quả>/5B/nominal_3d
python src/evaluator/run_challenge_3d.py <dữ liệu>/DSP_Team5A_FactorGraph/data/challenge/C1_hill_tunnel_sync --out <kết quả>/5A/C1_hill_tunnel_sync
```

Thư mục kết quả của bản 2D có `result.json` và hai thư mục con `plain`, `remedies`, mỗi thư mục có `estimate.csv` và `trajectory.png`. Thư mục kết quả của bản 3D có `result.json`, `estimate.csv` và `map.png`.

Các bài kiểm thử dùng dữ liệu này tự bỏ qua (kèm lý do) khi không có dữ liệu. Muốn chạy chúng, đặt biến môi trường `FOREIGN_DATA_ROOT` là thư mục chứa hai bản sao `DSP_Team5A_FactorGraph` và `Group5B_FactorGraph`:

```text
# Python
FOREIGN_DATA_ROOT=<dữ liệu> pytest tests/python
```

```matlab
% MATLAB
setenv('FOREIGN_DATA_ROOT', '<dữ liệu>');
assertSuccess(runtests('tests/matlab/foreign'))
```

## 3. Cách thử, cho công bằng

- Thuật toán chỉ đọc IMU, GPS và các thông số cảm biến mà nhóm kia đã khai báo trong chính bộ dữ liệu. Thuật toán không đọc đường đi thật. Kiểm tra: xóa các file đường đi thật rồi chạy lại thì kết quả vẫn y hệt (mục 4.3).
- Các thiết lập cố định (hai cấu hình 2D, các tùy chọn 3D) được ghi ở mục 4.1; thiết lập của lượt 2 được cố định trước khi chạy lượt 2 và không đổi sau khi xem điểm của lượt 2.
- Độ trễ GPS và vị trí ăng-ten (khoảng lệch giữa ăng-ten GPS và IMU) lấy đúng như nhóm kia khai báo, không ước lượng thêm.
- Ở bảng 3D có một dòng "chỉ IMU". Dòng này bắt đầu từ vị trí, vận tốc và tư thế ĐÚNG của đường đi thật, nên nó không phải kết quả của thuật toán và được tách riêng khỏi kết quả của chúng tôi.
- Bộ kiểm tra dữ liệu chạy trước mỗi lần. Các bộ bị báo hỏng được để riêng và không đưa vào bất kỳ con số chung nào (mục 7).

### 3.1. Thứ tự làm việc, nói đúng như đã xảy ra

1. **Lượt 1** chạy bằng mã cũ của kho (trước mọi sửa đổi). Chúng tôi đã xem điểm của lượt này.
2. Các sửa đổi ở mục 5 xuất phát từ lỗi tìm được khi đọc mã, không phải từ việc chỉnh cho điểm tốt lên.
3. Thiết lập của **lượt 2** được cố định trước khi chạy lượt 2, rồi chạy trên mã đã sửa.

## 4. Lượt 1: mã như cũ

Mã cũ của kho, ở commit `35f0c79aa5ae6370fa114e4b49c947662c2468b3`. Hai nhóm kia tại đúng hai commit ở mục 2; kho của họ không bị sửa gì. File đầu vào của lượt 1 không có mã băm trong ghi chép của lượt đó; vì cả hai kho ở đúng cùng commit ở cả hai lượt (và thư mục dữ liệu của họ không đổi giữa hai lượt), các file đầu vào là cùng một bộ file, và mã băm của lượt 2 (mục 10) áp dụng cho cả hai lượt.

### 4.1. Thiết lập cố định

- 2D, hai cấu hình: `plain` (mặc định) và `remedies` (bật ước lượng độ lệch IMU, hàm chống số đo sai Huber và thêm nút khi mất GPS).
- 3D: `bias="rw"` (độ lệch IMU chậm đổi), `lever=True` (bù vị trí ăng-ten), `robust="huber"`, `init="self"` (tự khởi tạo), giải cả quỹ đạo một lượt (`solver="batch"`).

Nguồn: `result.json` của lượt 2 (`options`, `configs.*.options`).

### 4.2. Kết quả lượt 1

**2D trên dữ liệu 5B.** Bộ đọc cũ bỏ qua các khóa nhiễu của 5B (`accel_noise_std`, `gyro_noise_std`, `gps_noise_std`) nên dùng mức nhiễu mặc định của chúng tôi: gia tốc 0.0277, tốc độ quay 0.00062, GPS 2.123 (m). Mỗi lần chạy kèm 3 cảnh báo "không có khóa ... dùng giá trị mặc định". Mức nhiễu 5B thực sự khai báo là gia tốc 0.15, tốc độ quay 0.02, GPS 1.2.

| Bộ | Cấu hình | Hội tụ | RMSE kết hợp (m) | Trung bình (m) | Lớn nhất (m) | RMSE chỉ GPS (m) | RMSE chỉ IMU (m) |
|---|---|---|---|---|---|---|---|
| `baseline_preset` | plain | có | 0.454 | 0.314 | 1.201 | 1.759 | 33.103 |
| `baseline_preset` | remedies | có | 0.403 | 0.326 | 1.004 | 1.759 | 33.103 |
| `baseline_random_fourier` | plain | có | 0.439 | 0.413 | 0.584 | 1.849 | 4.669 |
| `baseline_random_fourier` | remedies | có | 0.494 | 0.439 | 0.912 | 1.849 | 4.669 |
| `baseline_custom_equation` | plain | KHÔNG | 11.809 | 10.945 | 25.306 | 1.759 | 104.631 |
| `baseline_custom_equation` | remedies | KHÔNG | 4.356 | 3.788 | 11.926 | 1.759 | 104.631 |

Nguồn: `as_is_2d.json` của lượt 1 (trường `metrics`, `converged`, `noise_used`, `warnings`). Dòng `baseline_custom_equation` là bộ bị báo hỏng (mục 7), chỉ hiện để đầy đủ.

**3D trên dữ liệu 5A.** Trên `C1_hill_tunnel_sync`, trong 159 lần đo GPS có **0** lần được gắn vào đồ thị (121 nút, mỗi giây một nút). Thuật toán chạy gần như không có GPS: RMSE ngang 533.414 m, RMSE 3D 957.526 m, RMSE ngang lúc mất GPS 418.572 m, RMSE yaw 1.733 độ. Sau khi giải xong, bước tính hai dòng tham chiếu báo lỗi `IndexError: index 12003 is out of bounds for axis 0 with size 12001` nên không có số tham chiếu.

**3D trên dữ liệu 5B.** Cả bốn bộ đều **không đọc được**: bộ đọc cũ chỉ biết định dạng 5A/5C (cần `config.json`), còn 5B dùng `metadata.json` (lỗi `FileNotFoundError` ở `config.json`). Không có số liệu.

Nguồn: `as_is_3d.json` của lượt 1 (`gps_fixes_total`, `gps_fixes_attached`, `nodes`, `metrics`, `error`).

### 4.3. Thuật toán không đọc đường đi thật

Chúng tôi xóa các file đường đi thật khỏi bản sao dữ liệu rồi chạy lại. Kết quả trong bộ nhớ (đầy đủ chữ số) và thời gian của nút đều bằng nhau tuyệt đối (sai khác lớn nhất `0.000e+00`); ở 2D còn giống nhau cả việc hội tụ và số vòng lặp, ở 3D giống nhau số vòng lặp và sai số cuối (bộ giải 3D không có cờ hội tụ). Các file bị xóa:

| Bộ | File đã xóa | Kết quả |
|---|---|---|
| 2D, bộ của nhóm 5C | `ground_truth.csv`, `events.json` | giống hệt, cả hai cấu hình |
| 2D, 5B (3 bộ) | `ground_truth.csv` | giống hệt, cả hai cấu hình |
| 3D, 5A `C1_hill_tunnel_sync` | `ground_truth.csv`, `gps_truth.csv` | giống hệt |
| 3D, 5B (4 bộ) | `ground_truth.csv` | giống hệt |

Khi không có đường đi thật, các điểm số để trống (không có RMSE). Với hai bộ bị báo hỏng (mục 7), trường `valid` đổi từ `false` sang `true` khi đường đi thật bị xóa, vì các kiểm tra đường đi thật không còn gì để kiểm; ước lượng vẫn giống hệt.

## 5. Chúng tôi sửa gì và vì sao

Lý do của từng sửa đổi đến từ việc đọc mã và đối chiếu với tài liệu định dạng của chính chúng tôi, không từ điểm số.

**Bộ đọc 2D**
- Nhận thêm các khóa nhiễu `accel_noise_std`, `gyro_noise_std`, `gps_noise_std` khi bộ dữ liệu không có khóa của chúng tôi. Lý do: bộ đọc cũ bỏ qua chúng và lặng lẽ dùng giá trị mặc định, nghĩa là thuật toán không biết mức nhiễu mà nhóm kia đã khai báo. Mỗi lần dùng khóa này, bộ đọc ghi một dòng ghi chú.
- Trừ độ trễ GPS mà bộ dữ liệu khai báo (`gps_time_offset_s`) khỏi thời gian GPS trước khi ghép với IMU.
- Ghi rõ quy tắc: mỗi lần đo GPS được gắn vào mẫu IMU gần nhất (cách nhiều nhất nửa chu kỳ IMU, tức 10 ms ở 50 Hz); nếu có lệch thì có thông báo.

**Bộ giải 3D**
- Sau khi trừ độ trễ khai báo, mỗi lần đo GPS được gắn vào mẫu IMU gần nhất và một nút được đặt ở đó. Các nút mỗi giây vẫn có, kể cả trong lúc mất GPS. Lần đo nằm ngoài khoảng thời gian của IMU, hoặc lần đo thứ hai rơi vào cùng một mẫu, bị bỏ và được đếm. Lý do (đọc mã): mã cũ chỉ có nút mỗi giây và chỉ nhận lần đo GPS cách một nút dưới nửa chu kỳ IMU, nên lần đo ở nửa giây bị bỏ, và nếu dấu thời gian GPS bị trễ 0.03 s ở IMU 100 Hz thì không lần đo nào được nhận (lượt 1 trên 5A: 0 trên 159 lần).
- Trừ độ trễ GPS khai báo (5A: `timeOffset`; 5B: `gps_time_offset_s`).
- Tự khởi tạo khi xe đang chạy ngay từ đầu (dữ liệu 5B không có đoạn đứng yên): vận tốc, hướng, roll, pitch và vị trí lấy từ GPS và IMU của vài giây đầu, không dùng đường đi thật. Khi xe đứng yên ở đầu thì dùng cách cũ.
- Bộ đọc cho định dạng 5B (`metadata.json`, `imu.csv` có tiêu đề `t,ax,ay,az,gx,gy,gz`, `gps.csv` có `t,x,y,z`); đổi góc Euler của 5B sang quy ước của chúng tôi.
- Hai dòng tham chiếu của bảng dùng đúng giờ GPS đã sửa; dòng "chỉ GPS" dùng vị trí ENU có sẵn khi không có kinh độ, vĩ độ.

**Bộ kiểm tra dữ liệu** (2D và 3D)
- Chạy trước thuật toán. Kiểm tra: tên cột đúng và đúng thứ tự (không chỉ số cột), số hữu hạn, thời gian tăng, thông số cảm biến (sigma GPS ba số hữu hạn không âm; mật độ nhiễu và random walk hữu hạn không âm; vị trí ăng-ten ba số hữu hạn, có thể âm; độ trễ GPS hữu hạn và không quá 1 giây; tần số khai báo dương), chu kỳ đều, tần số, giới hạn gia tốc và tốc độ quay, GPS nằm trong khoảng thời gian IMU (dùng giờ đã sửa), và nếu có đường đi thật thì đường đi thật phải khớp với chính nó (vận tốc so với đạo hàm vị trí) và với số đo IMU. Kiểm tra thông số cảm biến không phụ thuộc việc có đường đi thật hay không. File hỏng cho ra một kiểm tra thất bại có tên, không phải lỗi chỉ số.
- Khi đường đi thật hỏng về CẤU TRÚC (thiếu cột, sai độ dài, có số không hữu hạn, thời gian đi lùi, lệch lưới thời gian với IMU), bộ chạy vẫn ước lượng từ cảm biến và ghi `result.json`, `estimate.csv`, `map.png`; kết quả ghi `valid: false`, tên kiểm tra thất bại và lý do không chấm điểm (điểm số để trống). Đường đi thật đúng cấu trúc nhưng mâu thuẫn vật lý (như hai bộ ở mục 7) vẫn được chấm và ghi kèm `valid: false`.
- Gốc thời gian của dữ liệu là mẫu IMU đầu tiên: dữ liệu không bắt đầu từ 0 vẫn được khởi tạo đúng.
- Không có nhánh nào theo tên bộ dữ liệu: một bộ chỉ bị báo hỏng vì dữ liệu của nó mâu thuẫn về mặt vật lý.

## 6. Lượt 2: sau khi sửa

Các bộ **hợp lệ**. Mỗi dòng là một bộ và một cấu hình; hai cấu hình 2D được tách riêng. Đơn vị: mét (m) cho RMSE, độ cho yaw. "RMSE ngang" chỉ tính hai trục ngang; "RMSE 3D" tính cả độ cao.

### 6.1. 2D, dữ liệu 5B

| Bộ | Kiểm tra dữ liệu | Cấu hình | Hội tụ | RMSE kết hợp (m) | Trung bình (m) | Lớn nhất (m) | RMSE chỉ GPS (m) | RMSE chỉ IMU (m) |
|---|---|---|---|---|---|---|---|---|
| `baseline_preset` | hợp lệ | plain | có | 0.400 | 0.295 | 0.909 | 1.759 | 33.103 |
| `baseline_preset` | hợp lệ | remedies | có | 0.408 | 0.324 | 0.951 | 1.759 | 33.103 |
| `baseline_random_fourier` | hợp lệ | plain | có | 0.450 | 0.424 | 0.668 | 1.849 | 4.669 |
| `baseline_random_fourier` | hợp lệ | remedies | có | 0.499 | 0.439 | 0.961 | 1.849 | 4.669 |

Cả hai bộ: mọi lần đo GPS rơi đúng vào một mẫu IMU (khoảng cách lớn nhất tới mẫu IMU gần nhất làm tròn bằng 0 ms), và không có độ trễ GPS khai báo. Mỗi lần chạy có 3 ghi chú "đọc khóa nhiễu của 5B" (mục 5). Nguồn: `results_12c.json` của lượt 2 (mục 2D) và `result.json` của từng bộ (kiểm tra `gps_snap_ms`).

### 6.2. 3D, dữ liệu 5A và 5B

| Bộ | Kiểm tra dữ liệu | Số lần đo GPS dùng / tổng | Khởi đầu | RMSE ngang (m) | RMSE 3D (m) | Ngang lớn nhất (m) | RMSE ngang lúc mất GPS (m) | RMSE yaw (độ) | RMSE ngang chỉ GPS (m) |
|---|---|---|---|---|---|---|---|---|---|
| `C1_hill_tunnel_sync` | hợp lệ; cảnh báo: `gps_steps` (có bước nhảy GPS liên tiếp vượt 70 m/s) | 159 / 159 (trễ khai báo 0.03 s) | đứng yên | 2.279 | 2.903 | 3.342 | 2.412 | 0.835 | 7.006 |
| `nominal_3d` | hợp lệ | 81 / 81 (trễ khai báo 0.02 s) | đang chạy | 0.356 | 0.685 | 1.267 | không có | 25.125 | 1.429 |
| `gps_outage` | hợp lệ | 57 / 57 (trễ khai báo 0.02 s) | đang chạy | 0.716 | 0.903 | 1.998 | 0.584 | 3.210 | 1.545 |
| `gps_outliers` | hợp lệ; cảnh báo: `gps_steps` (có bước nhảy GPS liên tiếp vượt 70 m/s) | 81 / 81 (trễ khai báo 0.03 s) | đang chạy | 0.684 | 0.864 | 2.034 | không có | 9.657 | 9.391 |

Cột "RMSE ngang lúc mất GPS" để trống ở bộ không có đoạn mất GPS. Nguồn: `results_12c.json` của lượt 2 (mục 3D). Cấu hình 3D như mục 4.1. Mọi lần đo GPS của các bộ này đều được gắn vào đồ thị (dùng / tổng bằng nhau); số lần bị bỏ bằng 0.

Dòng tham chiếu "chỉ IMU" (tích phân IMU, **bắt đầu từ vị trí, vận tốc và tư thế ĐÚNG ban đầu**; RMSE ngang, m). Đây không phải kết quả của thuật toán:

| Bộ | RMSE ngang, chỉ IMU từ trạng thái đầu đúng (m) |
|---|---|
| `C1_hill_tunnel_sync` | 1613.5 |
| `nominal_3d` | 212.0 |
| `gps_outage` | 48.7 |
| `gps_outliers` | 646.4 |
| `full_challenge` | 1023.3 |

Nguồn: `results_12c.json`, trường `imu_only_from_true_start_h`. Dòng `full_challenge` thuộc bộ bị báo hỏng (mục 7).

### 6.3. So sánh với lượt 1

**2D** (sai số vị trí trên mặt phẳng, đơn vị m).

| Bộ | Cấu hình | Lượt 1: RMSE kết hợp (m) | Lượt 1: hội tụ | Lượt 2: RMSE kết hợp (m) | Lượt 2: hội tụ |
|---|---|---|---|---|---|
| `baseline_preset` | plain | 0.454 | có | 0.400 | có |
| `baseline_preset` | remedies | 0.403 | có | 0.408 | có |
| `baseline_random_fourier` | plain | 0.439 | có | 0.450 | có |
| `baseline_random_fourier` | remedies | 0.494 | có | 0.499 | có |
| `baseline_custom_equation` | plain | 11.809 | KHÔNG | 7.084 | KHÔNG |
| `baseline_custom_equation` | remedies | 4.356 | KHÔNG | 4.036 | KHÔNG |

Hai bộ hợp lệ: ở `baseline_preset`, cấu hình `plain` tốt hơn (0.454 xuống 0.400) còn `remedies` hơi kém đi (0.403 lên 0.408); ở `baseline_random_fourier` cả hai cấu hình hơi kém đi (`plain` 0.439 lên 0.450, `remedies` 0.494 lên 0.499). Không có sự thay đổi một chiều; các chênh lệch nhỏ so với RMSE chỉ GPS (1.759 và 1.849 m). Nguồn: hai file ở mục 4.2 và 6.1.

**3D** (RMSE ngang và RMSE 3D, đơn vị m):

| Bộ | Lượt 1 | Lượt 2 |
|---|---|---|
| 5A `C1_hill_tunnel_sync` | GPS dùng 0 / 159; RMSE ngang 533.414; RMSE 3D 957.526 | GPS dùng 159 / 159; RMSE ngang 2.279; RMSE 3D 2.903 |
| 5B `nominal_3d`, `gps_outage`, `gps_outliers` | không đọc được | đọc được; kết quả ở mục 6.2 |

Nguồn: `as_is_3d.json` (lượt 1) và `results_12c.json` (lượt 2).

## 7. Bộ dữ liệu hỏng

Hai bộ của 5B bị bộ kiểm tra báo hỏng vì đường đi thật tự mâu thuẫn. Chúng tôi chạy thuật toán trên hai bộ này để xem, nhưng **không tính vào** bất kỳ tổng hợp nào.

| Bộ | Kiểm tra thất bại | Đo được | Giới hạn | Điều gì sai |
|---|---|---|---|---|
| 5B `baseline_custom_equation` (2D) | `truth_velocity_vs_position` | 3.595 m/s | 0.05 m/s | vị trí trong `ground_truth.csv` chạy một quãng dài nhưng các cột vận tốc và góc đều bằng 0 |
| 5B `full_challenge` (3D) | `truth_position_velocity` | 5.453 m/s | 0.05 m/s | như trên: vị trí thay đổi, còn các cột vận tốc và góc đều bằng 0 |

Ghi chú: "đo được" là RMS chênh lệch giữa đạo hàm của vị trí và vận tốc ghi trong chính file đường đi thật; ở 2D là 3.595 m/s, ở 3D là 5.453 m/s. Chúng tôi kiểm tra trực tiếp hai file `ground_truth.csv` (mã băm ở mục 10): trong cả hai, giá trị tuyệt đối lớn nhất của các cột vận tốc và của các cột góc đều bằng 0, trong khi vị trí thay đổi hàng chục mét. Nguồn: `result.json` của hai bộ (mục `validator.checks`).

Kết quả của thuật toán trên hai bộ này (chỉ để xem, không tính):

| Bộ và cấu hình | Lượt | Trạng thái | RMSE kết hợp (m) |
|---|---|---|---|
| `baseline_custom_equation` (2D), `plain` | lượt 1 | KHÔNG hội tụ | 11.809 |
| `baseline_custom_equation` (2D), `plain` | lượt 2 | KHÔNG hội tụ | 7.084 |
| `baseline_custom_equation` (2D), `remedies` | lượt 1 | KHÔNG hội tụ | 4.356 |
| `baseline_custom_equation` (2D), `remedies` | lượt 2 | KHÔNG hội tụ | 4.036 |
| `full_challenge` (3D) | lượt 2 | đã giải; tổng số vòng lặp của các lần giải lại cuối là 200 (theo mã, mỗi lần tối đa 100 vòng: hai lần đều dùng hết) | ngang 35.332; 3D 43.580 |

Nguồn: `as_is_2d.json`, `results_12c.json`. Vì đường đi thật của hai bộ này không nhất quán, mọi điểm số tính từ chúng đều không có giá trị đánh giá, cả của chúng tôi lẫn của bất kỳ ai. Cụ thể, các số mà nhóm 5B đã công bố cho `full_challenge` và được tính từ đường đi thật này (ví dụ bảng sai số IMU ở `docs/v2_realtime.md` của họ) không thể coi là điểm hợp lệ. Đây là nhận xét về file dữ liệu được cung cấp, không phải đánh giá về cách làm việc của nhóm đó; chúng tôi không biết nguyên nhân tạo ra file.

## 8. Bộ thử thách của nhóm mình

Nhóm 5C có 5 bộ thử thách 2D, mô tả ở [../data/challenge/README.md](../data/challenge/README.md): `urban_canyon`, `city_stop_and_turn`, `cheap_imu_moving_start`, `gps_timing`, `combined`. Kết quả chạy lưu ở `artifacts/challenge/team-5C/<bộ>/result.json` (cùng `plain/` và `remedies/`, mỗi thư mục có `estimate.csv` và `trajectory.png`). Đơn vị m; hai cấu hình tách riêng.

| Bộ | Kiểm tra dữ liệu | Ghi chú của bộ đọc | Cấu hình | Hội tụ | RMSE kết hợp (m) | Trung bình (m) | Lớn nhất (m) | RMSE chỉ GPS (m) | RMSE chỉ IMU (m) |
|---|---|---|---|---|---|---|---|---|---|
| `urban_canyon` | hợp lệ; cảnh báo: `gps_jumps` (có bước nhảy GPS liên tiếp vượt 70 m/s) | không | plain | có | 4.382 | 4.017 | 6.689 | 9.954 | 279.041 |
| `urban_canyon` | hợp lệ; cảnh báo: `gps_jumps` (có bước nhảy GPS liên tiếp vượt 70 m/s) | không | remedies | có | 2.978 | 2.788 | 5.598 | 9.954 | 276.961 |
| `city_stop_and_turn` | hợp lệ | không | plain | có | 0.246 | 0.214 | 0.621 | 3.066 | 391.171 |
| `city_stop_and_turn` | hợp lệ | không | remedies | có | 0.299 | 0.255 | 0.653 | 3.066 | 391.171 |
| `cheap_imu_moving_start` | hợp lệ | không | plain | có | 50.707 | 45.226 | 118.938 | 3.066 | 950.901 |
| `cheap_imu_moving_start` | hợp lệ | không | remedies | có | 0.229 | 0.203 | 0.387 | 3.066 | 950.901 |
| `gps_timing` | hợp lệ | trừ độ trễ GPS khai báo 0.33 s | plain | có | 0.278 | 0.255 | 0.643 | 3.037 | 175.614 |
| `gps_timing` | hợp lệ | trừ độ trễ GPS khai báo 0.33 s | remedies | có | 0.360 | 0.326 | 0.781 | 3.037 | 174.330 |
| `combined` | hợp lệ | trừ độ trễ GPS khai báo 0.33 s | plain | KHÔNG | 48.484 | 43.178 | 90.624 | 10.213 | 892.412 |
| `combined` | hợp lệ | trừ độ trễ GPS khai báo 0.33 s | remedies | có | 2.499 | 2.183 | 5.610 | 10.213 | 939.080 |

Nguồn: `artifacts/challenge/team-5C/<bộ>/result.json` (`configs.*.metrics`, `configs.*.converged`, `validator`, `notes`); các số đã được đối chiếu với kết quả của lần chạy kiểm tra thứ hai và bằng nhau.

Quan sát (chỉ mô tả bảng): `plain` không hội tụ ở `combined` (RMSE 48.484 m, không hội tụ sau 30 vòng), còn `remedies` hội tụ (RMSE 2.499 m). Ở `cheap_imu_moving_start`, `plain` cho RMSE 50.707 m trong khi `remedies` cho 0.229 m. Ở `city_stop_and_turn` và `gps_timing`, `plain` tốt hơn hoặc bằng `remedies` một chút (0.246 so với 0.299 m; 0.278 so với 0.360 m). Chưa có nhóm nào khác chạy các bộ này (theo chúng tôi biết).

## 9. Giới hạn

- **GPS 2D gắn vào mẫu IMU gần nhất.** Ở 50 Hz, mỗi lần đo GPS có thể lệch tới nửa chu kỳ IMU, tức 10 ms, so với mẫu được dùng. Với các bộ đã chạy, độ lệch đo được làm tròn bằng 0 ms.
- **Độ trễ GPS và vị trí ăng-ten được lấy theo khai báo**, không được ước lượng. Nếu khai báo sai thì thuật toán sai theo.
- **Yaw ở 3D còn yếu trên bộ xoắn ốc `nominal_3d` của 5B** trong khi vị trí vẫn tốt: RMSE yaw 25.125 độ, RMSE ngang 0.356 m (ở `gps_outage` và `gps_outliers` RMSE yaw là 3.210 và 9.657 độ). Giải thích có thể (chưa được chứng minh): xe chạy gần như đều trên đường xoắn ốc và không có cảm biến hướng, nên hướng chỉ được biết qua gia tốc hướng tâm (khoảng 1 m/s² với bán kính 25 m và tốc độ góc 0.2 rad/s ghi trong `metadata.json` của bộ này) và dễ bị nhiễu GPS lấn át. Một lần thử phụ khởi tạo từ trạng thái đầu đúng cho RMSE yaw khoảng 14.8 độ trên cùng bộ (đo một lần khi phát triển, chưa lưu thành file kết quả trong kho), nên chúng tôi nghi nguyên nhân nằm ở dữ liệu và mô hình chứ không ở cách khởi tạo; đây là giả thuyết, chưa được kiểm chứng đầy đủ.
- **Mô hình 2D không mô hình hóa lỗi GPS đổi chậm và độ trôi độ lệch IMU.** Trên các bộ của chính chúng tôi (mục 8) điều này hiện ra thế này: `urban_canyon` (GPS có sai số đổi chậm) cho RMSE kết hợp 4.382 m (`plain`) và 2.978 m (`remedies`), tức cao hơn nhiều so với các bộ chỉ có nhiễu trắng (0.246 m ở `city_stop_and_turn`); trong khi RMSE chỉ GPS là 9.954 m. Đây là quan sát từ bảng, không phải thí nghiệm tách riêng từng nguyên nhân.
- **Số đo GPS sai ở 3D:** ở `gps_outliers` RMSE ngang chỉ GPS là 9.391 m (so với 1.429 m ở `nominal_3d`); kết hợp (có Huber) cho RMSE ngang 0.684 m.
- Các nhóm khác chưa chạy các bộ của chúng tôi (theo chúng tôi biết). Chúng tôi cũng không biết thuật toán của họ sẽ cho điểm bao nhiêu trên dữ liệu của chính họ; báo cáo này không so sánh thuật toán giữa các nhóm.

## 10. Mã băm sha256 của file đầu vào

Lấy từ lượt 2 (`result.json` ghi sha256 của từng file đầu vào). Với bộ 3D, `config.json` hoặc `metadata.json` là file thông số cảm biến. Trong mỗi bộ có thêm các file khác (ví dụ `est.csv`, `fg_simple_estimate.csv` của 5A) không được dùng.

**5B, 2D, `data/baseline/baseline_preset`**

| File | sha256 |
|---|---|
| `imu.csv` | `89e921df3cbe9bf9cfaeb3a78c5517037ed87b2ecccdf08f39c73c58c2c16063` |
| `gps.csv` | `b49113a0fdf3b4b7a0b265eae0bf11d4b7ee33e5785052af740ac28bc5a7af3d` |
| `ground_truth.csv` | `591a24945178355c66417b03785583597cb6665b0be32d4ad4923fc71c3059b5` |
| `metadata.json` | `0c491b661a68ed4422dd21b0057183ca63b13acd1d2728ce7cc0372fdbca0595` |

**5B, 2D, `data/baseline/baseline_random_fourier`**

| File | sha256 |
|---|---|
| `imu.csv` | `735468aed0fc8d9d746a5c6c3731fdec87f1f9a2798b557aae53abc699fe13a4` |
| `gps.csv` | `3539dc33c953da385dd108624f55ce8ad6763e72698df8c568bd2e46a59175f6` |
| `ground_truth.csv` | `625e65012f3c57224d27318fc925f33f7818282d8a6333391bba654a0173b6a4` |
| `metadata.json` | `7f6718e8685c2bda320a4b4e1f10c8449474c0754b7f15dd35b06e05c5c3d1eb` |

**5B, 2D, `data/baseline/baseline_custom_equation`**

| File | sha256 |
|---|---|
| `imu.csv` | `cefefd94894898f756098379569a30ec31008e90f1db451f8e19c7f70060a658` |
| `gps.csv` | `8b891eb295245c991bff11a51bcb06e1325241d42b5f78b532d369e4524d90d6` |
| `ground_truth.csv` | `64dcb0dde6d8fb5a9b5bd10b33ced5689b4b644d296b3cbf59669f86e5ab0203` |
| `metadata.json` | `4f15215facb783c71300a7a97bf0f3308158ac7df3b39e80d65388611e60ff1e` |

**5A, 3D, `data/challenge/C1_hill_tunnel_sync`**

| File | sha256 |
|---|---|
| `config.json` | `718278898fa8d72705db24a59fdc2143dd8e70a634a0c2324ce404f03fc4aa91` |
| `imu.csv` | `c849638492928c9d500b5cb32f334b5518b41daec2c672412985282ca90df5d3` |
| `gps.csv` | `43daad46995eac65c053f40b000520cb9566ec8bb49eb9950ebaab7436d4c5d2` |
| `ground_truth.csv` | `ae8e201542d129b5e3ac99abfee358b2de3c8a824497a57b3fe145732ca0dd03` |
| `gps_truth.csv` | `aab53c8ea37b001471ee43b89e3e162a9bdc0929e238258ed36b8f7e566f91dc` |

**5B, 3D, `data/advanced/nominal_3d`**

| File | sha256 |
|---|---|
| `metadata.json` | `0f6664364db3db47b412a309ac03e3fe73866a5047d076233406826faec2b88b` |
| `imu.csv` | `3f4643dc4ef12f1f4f5eb43e491211103c2fb4b6d4da264f7a1a64cc7aacb3ce` |
| `gps.csv` | `e2ca5347a43548380e8cfea059e590f77a666260c39b3441cde75a1c834c9e86` |
| `ground_truth.csv` | `d8b0c709546f511d6e6755ebff0013c2e9f5ac89f95b71b45a9823ca4f020b42` |

**5B, 3D, `data/advanced/gps_outage`**

| File | sha256 |
|---|---|
| `metadata.json` | `24921986c98d5db69bae1aa37f80203dfe157b758f67b94414eab832ff4c9952` |
| `imu.csv` | `092fcb7ba350595d38813b66d1d7124208800fa19dda0c115584e155be81054f` |
| `gps.csv` | `4a3d7815576b9de7c63e6fbaf825e7201948ed04e88b38b28724cc3d2f39a03e` |
| `ground_truth.csv` | `a85b21e32815b5933201ef7a1b38242938661fcc88dc7820a376a0ea0d175188` |

**5B, 3D, `data/advanced/gps_outliers`**

| File | sha256 |
|---|---|
| `metadata.json` | `464d9132d04a3fe66ec5d0bf8bdb1fe8d90f211c2b801d2775478e05014076cc` |
| `imu.csv` | `47f73e94c35a087bb6f2bb93fb39cde995f78aad4788472fc02b80ced899a6f9` |
| `gps.csv` | `138ebb892893ddd0a767d2abdd503c3d6b0afb56f5ac4de8461dd1a45059b536` |
| `ground_truth.csv` | `4050b26ab4548bd3057c14f9ad41ddf5382d5af8438f991deec9da5a0d05d31e` |

**5B, 3D, `data/advanced/full_challenge`**

| File | sha256 |
|---|---|
| `metadata.json` | `2e51de18476f590a7c19326609f1c4e6d5904be83cf46a3dc22ce0cc5c1edfa3` |
| `imu.csv` | `7de80e8a30ac11e580cc4c713dac5955fea1d2c647702f3741a244033d394c22` |
| `gps.csv` | `21562f0e82bb778c52c26181faa41164a2873cb5ad8963bb083253c4ee1e47d2` |
| `ground_truth.csv` | `136c57456c383c9b5cb9477b5e14e16c798f800cd9103bc07c4e47326a5b4553` |
