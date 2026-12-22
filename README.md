# Kết hợp IMU và GPS bằng factor graph

Đề tài của nhóm: ước lượng đường đi của xe từ hai cảm biến có sai số. IMU (gia tốc kế và con quay) đo nhanh nhưng sai số cộng dồn. GPS đo vị trí chậm hơn và nhiễu hơn, nhưng không trôi. Thuật toán ghép hai nguồn bằng factor graph (bài toán bình phương nhỏ nhất) và chấm điểm bằng đường đi thật của dữ liệu mô phỏng.

Kho mã gồm bốn phần:

- bộ sinh dữ liệu mô phỏng (`src/data_generator/`);
- thuật toán kết hợp (`src/algorithm/`);
- bộ chấm điểm (`src/evaluator/`);
- một trang web giải thích thuật toán và cho chạy thử (`web/`), chạy trên máy của bạn qua địa chỉ `http://127.0.0.1:8766`.

Hai bản của mỗi phần: `baseline/` là bản 2D theo đề bài chung (MATLAB), `advanced/` là bản 3D mở rộng (MATLAB sinh dữ liệu, Python và GTSAM giải).

## Đọc ở đâu

| Cần biết | Đọc |
|---|---|
| Mô hình dữ liệu, các nguồn tham số | [docs/data-model.md](docs/data-model.md) |
| Dữ liệu vào và ra, lệnh chạy | [docs/interface.md](docs/interface.md) |
| Cài đặt và cách chạy | [docs/usage.md](docs/usage.md) |
| Bộ sinh dữ liệu, từng công thức | [docs/data-generator.md](docs/data-generator.md) (bản PDF: [docs/data-generator.pdf](docs/data-generator.pdf)) |
| Thuật toán, từng công thức và mã giả | [docs/algorithm.md](docs/algorithm.md) (bản PDF: [docs/algorithm.pdf](docs/algorithm.pdf)) |
| Bản 3D và các kịch bản S1 đến S4 | [reports/baseline-3d.md](reports/baseline-3d.md) |
| Mở web cho bạn bè bằng mật khẩu | [docs/public-mode-guide.md](docs/public-mode-guide.md) |
| Giấy phép của phần mềm và dữ liệu bên ngoài | [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) |

## Cài đặt

1. Cài Miniforge hoặc Anaconda.
2. Ở thư mục gốc của kho, tạo môi trường Python từ `environment.yml`:

```text
conda env create -f environment.yml
```

Môi trường có tên `ins_gps`. `run_web.bat` tự tìm nó trong thư mục cá nhân của bạn.
3. Chỉ khi muốn tính toán thật: cài MATLAB R2025a, rồi trong môi trường `ins_gps` chạy `pip install matlabengine==25.1` (bộ MATLAB Engine cho Python). Kho không kèm MATLAB.

## Chạy web

Ở thư mục gốc của kho, bấm đúp `run_web.bat`, hoặc gõ trong cửa sổ lệnh:

| Lệnh | Việc làm |
|---|---|
| `run_web.bat` | Web trên máy bạn, có dùng MATLAB nếu có |
| `run_web.bat no-matlab` | Web trên máy bạn, không dùng MATLAB |
| `run_web.bat public` | Web có mật khẩu cho bạn bè, có dùng MATLAB (xem [docs/public-mode-guide.md](docs/public-mode-guide.md)) |
| `run_web.bat public no-matlab` | Như trên, không dùng MATLAB |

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
- Nghiệm 3D cần thư viện GTSAM (có trong môi trường `ins_gps`) và mã trong `src/algorithm/advanced/`, `src/data_generator/advanced/`.
- Tab "Dữ liệu thật" cần MATLAB và ba file KITTI nằm sẵn trong gói `gtsam` đã cài. Tab này không dùng bộ giải GTSAM. Kho không chép các file KITTI vào đây. Nếu máy không có chúng, tab báo rõ là chưa dùng được.

## Cấu trúc kho và cách các phần nối với nhau

```text
.
├── README.md, GROUP_INFO.md, AI_USAGE.md
├── run_web.bat, environment.yml, THIRD_PARTY_LICENSES.md
├── configs/project.yaml          # cấu hình chạy và phiên bản giao diện
├── docs/                         # mô hình, giao diện, cách dùng; hai tài liệu chi tiết (md + pdf) và khung LaTeX
├── src/
│   ├── data_generator/           # baseline/ (2D, MATLAB)   advanced/ (3D, MATLAB)
│   ├── algorithm/                # baseline/ (2D, MATLAB)   advanced/ (3D, Python + GTSAM, MATLAB cơ bản)
│   └── evaluator/                # evaluate_2d.m, sweep_noise_2d.m, metrics.py
├── tests/matlab/                 # kiểm thử MATLAB của bản 2D
├── data/                         # baseline/ (2D)   advanced/ (4 kịch bản 3D)   tests/
├── artifacts/                    # kết quả đã chạy, mỗi nơi có ghi cách tạo ra
├── reports/                      # báo cáo bản 3D
├── tools/scan_package.py         # quét kho trước khi nộp
├── web/                          # trang web: static/ content/ matlab/ sample/ tests/ tools/ và các file Python
├── slides/, logs/                # theo khung của giảng viên
```

Dòng chảy của dữ liệu:

```text
src/data_generator  ->  data/  ->  src/algorithm  ->  kết quả (artifacts/)  ->  src/evaluator  ->  sai số (RMSE)
```

1. Bộ sinh dữ liệu tạo `imu.csv`, `gps.csv`, `ground_truth.csv`, `metadata.json` vào `data/`.
2. Thuật toán đọc số đo trong `data/` (không đọc `ground_truth.csv`) và ghi đường đi ước lượng, ví dụ vào `artifacts/`.
3. Bộ chấm điểm so đường ước lượng với `ground_truth.csv` và tính RMSE.
4. Trang web `web/` gọi chính các hàm MATLAB của ba phần trên (qua `web/matlab/`) và vẽ kết quả; không có bản sao riêng của mã tính toán.

Mỗi thư mục có một README ngắn nói rõ nội dung và cách chạy.

## Kiểm thử

Bản 2D (MATLAB), gõ trong MATLAB ở thư mục gốc của kho:

```matlab
assertSuccess(runtests('tests/matlab'))
```

Web: các kiểm thử ở `web/tests/` (Python bằng pytest, JavaScript bằng Node, giao diện bằng trình duyệt). Hướng dẫn chạy nằm ở [docs/usage.md](docs/usage.md) và ở `web/README.md`.

## Nguồn và giấy phép

- Bộ dữ liệu KITTI theo giấy phép CC BY-NC-SA 3.0, chỉ dùng phi thương mại. Khi dùng, trích dẫn Geiger, Lenz, Stiller và Urtasun, 2013.
- KaTeX (cùng phông chữ), marked và Plotly được kèm theo mã, giấy phép ghi trong `THIRD_PARTY_LICENSES.md`.
- GTSAM và MATLAB không nằm trong kho này; bạn tự cài và tự chịu giấy phép của chúng.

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

Trong MATLAB, chuyển tới thư mục [src/algorithm/baseline](src/algorithm/baseline) rồi gõ:

```matlab
run_baseline_2d
```

Chương trình tạo dữ liệu trong `data/baseline/baseline_seed42/`, in bảng sai số, lưu `estimate.csv` và hình `trajectory.png` vào cùng thư mục. Bản đã lưu của hai file kết quả nằm ở `artifacts/baseline_seed42/`.
