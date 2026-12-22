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

Vào thư mục [ins_gps_web](ins_gps_web), bấm đúp `CHAY_WEB.bat`, hoặc gõ trong cửa sổ lệnh:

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

Danh sách các thư mục trong [ins_gps_web](ins_gps_web):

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

## Repository structure

```text
.
├── GROUP_INFO.md                 # Team and topic information
├── AI_USAGE.md                   # AI usage declaration
├── README.md
├── configs/                      # Run configuration and interface version
├── docs/                         # Model, interface, and usage documentation
├── src/
│   ├── data_generator/           # Baseline and advanced data generators
│   ├── algorithm/                # Baseline and advanced algorithms
│   └── evaluator/                # Metrics, evaluator, and validator
├── data/
│   ├── baseline/                 # Public baseline data
│   ├── advanced/                 # Team-generated advanced data
│   └── tests/                    # Test data and test cases
├── reports/                      # Technical report and appendices
├── slides/                       # Presentation slides
├── logs/
│   ├── meetings/                 # Meeting minutes
│   └── work/                     # Work logs
└── artifacts/                    # Run results, plots, demos, and evidence
```

## Challenge data for other teams

Challenge datasets must be uploaded to the shared [Google Drive folder](https://drive.google.com/drive/folders/1ITuDtuFODzus5bAaQVihR5sXhCHIapS5?usp=sharing).

Inside that shared folder, use the following structure:

```text
Projects/
└── Project-1/
    ├── Team-01/
    ├── Team-02/
    ├── Team-03/
    └── ...
```

Each team must:

1. Create one folder named `Team-xx` inside `Projects/Project-1/`.
2. Upload its challenge datasets into that team folder.
3. Keep the folder name consistent with the team ID in `GROUP_INFO.md`.
4. Include a short `README.md` or `manifest` describing each dataset, its configuration, its expected format, and the reason why the simulated cases are realistic.
5. Do not upload passwords, tokens, personal data, or unrelated files.

The repository should contain the generator and documentation for the challenge data; the shared Drive folder stores the data files used to challenge the other teams.

## Important rules

- Do not commit passwords, tokens, personal data, or local environment files.
- Every important simulated dataset must have a description and justification in the documentation.
- Commits do not replace work logs. Logs should record what was tried, what happened, and what decisions were made.
- Every component must include instructions for reproducing its results.
- Ask the instructor before using Git LFS or external storage for large files.

## Minimum run commands

Trong MATLAB, chuyển tới thư mục [ins_gps_web/ins_gps_2d](ins_gps_web/ins_gps_2d) rồi gõ:

```matlab
run_baseline_2d
```

Chương trình tạo dữ liệu trong `datasets/baseline_seed42/`, in bảng sai số, lưu `estimate.csv` và hình `trajectory.png`.

Kiểm thử, gõ ở thư mục dự án:

```matlab
addpath('ins_gps_2d'); assertSuccess(runtests('ins_gps_2d/tests'))
```
