# Web minh họa kết hợp IMU và GPS bằng factor graph

Đây là trang web của đề tài kết hợp cảm biến quán tính (IMU) và GPS để ước lượng đường đi của xe bằng factor graph. Trang giải thích thuật toán, cho chạy thử, và cho chỉnh thông số để xem sai số thay đổi ra sao. Toàn bộ chạy trên máy của bạn, qua địa chỉ `http://127.0.0.1:8766`.

## Cài đặt

1. Cài Miniforge hoặc Anaconda.
2. Trong thư mục này, tạo môi trường Python từ file `environment.yml`:

```
conda env create -f environment.yml
```

Môi trường có tên `ins_gps`. `CHAY_WEB.bat` tự tìm môi trường này trong thư mục cá nhân của bạn.
3. Chỉ khi muốn tính toán thật: cài MATLAB R2025a, rồi trong môi trường `ins_gps` chạy `pip install matlabengine==25.1` (bộ MATLAB Engine cho Python). Dự án không kèm MATLAB.

## Chạy

Bấm đúp `CHAY_WEB.bat`, hoặc gõ trong cửa sổ lệnh:

| Lệnh | Việc làm |
|---|---|
| `CHAY_WEB.bat` | Web trên máy bạn, có dùng MATLAB nếu có |
| `CHAY_WEB.bat khong-matlab` | Web trên máy bạn, không dùng MATLAB |
| `CHAY_WEB.bat cong-khai` | Web có mật khẩu cho bạn bè, có dùng MATLAB (xem `HUONG_DAN_CONG_KHAI.md`) |
| `CHAY_WEB.bat cong-khai khong-matlab` | Như trên, không dùng MATLAB |

Muốn tắt web, đóng cửa sổ lệnh.

## Cái gì chạy được, cái gì cần thêm

Không có MATLAB:
- đọc phần Documentation, tra thuật ngữ;
- xem lại các ví dụ đã lưu sẵn ở Quickstart và trang Mô phỏng;
- xem các hình 3D của dữ liệu đã lưu.

Có MATLAB:
- mọi phép tính 2D (kéo thanh trượt, chạy lại thuật toán, quét nhiễu);
- chạy Quickstart trên dữ liệu mới, kể cả file của bạn tải lên;
- sinh dữ liệu 3D.

Ngoài ra:
- Nghiệm 3D cần thư viện GTSAM (có trong môi trường `ins_gps`) và mã MATLAB cũ trong `legacy/`.
- Tab "Dữ liệu thật" cần MATLAB và ba file KITTI nằm sẵn trong gói `gtsam` đã cài. Tab này không dùng bộ giải GTSAM. Dự án không chép các file KITTI vào đây. Nếu máy không có chúng, tab báo rõ là chưa dùng được.

## Thư mục

| Thư mục hoặc file | Nội dung |
|---|---|
| `web/` | Máy chủ Python và các trang |
| `ins_gps_2d/` | Mã và dữ liệu mẫu của bản 2D |
| `legacy/` | Mã MATLAB và Python cũ mà tab 3D đọc, giữ nguyên bản (xem `legacy/README.md`) |
| `tools/` | Công cụ kiểm tra gói zip |
| `HUONG_DAN_CONG_KHAI.md` | Mở web cho bạn bè bằng mật khẩu |
| `THIRD_PARTY_LICENSES.md` | Giấy phép của phần mềm và dữ liệu bên ngoài |

## Kiểm thử

Các kiểm thử ở `web/tests/` (Python và JavaScript, chạy bằng Node). Hướng dẫn chạy nằm ở đầu từng thư mục kiểm thử.

Gói này không kèm các phần sau, vì chúng ghi nhật ký vào thư mục làm việc của nhóm hoặc so sánh với kho mã gốc: tám chương trình chạy kiểm thử có ghi nhật ký (`run_suite_log.py`, `run_stage2_log.py`, `run_stage2_retest.py`, `run_stage3_log.py`, `run_stage3b_log.py`, `run_stage3d_log.py`, `run_real_log.py`, `run_public_log.py`) và bảy kịch bản kiểm tra độc lập (`independent_checks.py`, `doc_independent_checks.py`, `sim_independent_checks.py`, `sim_b_independent_checks.py`, `sim3d_independent_checks.py`, `real_independent_checks.py`, `public_independent_checks.py`). Mọi kiểm thử JavaScript, Python và giao diện trình duyệt còn lại chạy được riêng trong gói.

## Nguồn và giấy phép

- Bộ dữ liệu KITTI theo giấy phép CC BY-NC-SA 3.0, chỉ dùng phi thương mại. Khi dùng, trích dẫn Geiger, Lenz, Stiller và Urtasun, 2013.
- KaTeX (cùng phông chữ), marked và Plotly được kèm theo mã, giấy phép ghi trong `THIRD_PARTY_LICENSES.md`.
- GTSAM và MATLAB không nằm trong gói này; bạn tự cài và tự chịu giấy phép của chúng.
