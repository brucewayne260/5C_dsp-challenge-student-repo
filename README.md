# Kết hợp IMU và GPS bằng factor graph

Đề tài của nhóm: ước lượng đường đi của xe từ hai cảm biến có sai số. IMU (gia tốc kế và con quay) đo nhanh nhưng sai số cộng dồn. GPS đo vị trí chậm hơn và nhiễu hơn, nhưng không trôi. Thuật toán ghép hai nguồn bằng factor graph (bài toán bình phương nhỏ nhất) và chấm điểm bằng đường đi thật của dữ liệu mô phỏng.

Kho mã gồm bốn phần:

- bộ sinh dữ liệu mô phỏng (`src/data_generator/`);
- thuật toán kết hợp (`src/algorithm/`);
- bộ chấm điểm (`src/evaluator/`);
- một trang web giải thích thuật toán (`web/`), có hai bản: **bản tĩnh** mở được ngay tại <https://haiphonguyen.github.io/ins-gps-5c/>, không cần cài gì; và **bản đầy đủ** chạy trên máy của bạn qua địa chỉ `http://127.0.0.1:8766`, có MATLAB để tự chỉnh thông số.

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
| Bản web tĩnh: khác gì bản đầy đủ, cách cập nhật | [web/README.md](web/README.md#bản-web-tĩnh) |
| Mở web cho bạn bè bằng mật khẩu | [docs/public-mode-guide.md](docs/public-mode-guide.md) |
| Giấy phép của phần mềm và dữ liệu bên ngoài | [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) |

## Cài đặt

1. Cài Miniforge hoặc Anaconda.
2. Ở thư mục gốc của kho, tạo môi trường Python từ `environment.yml`:

```text
conda env create -f environment.yml
```

Môi trường có tên `ins_gps`. `run_web.bat` tự tìm nó trong thư mục cá nhân của bạn.
3. Cài MATLAB R2025a, rồi trong môi trường `ins_gps` chạy `pip install matlabengine==25.1` (bộ MATLAB Engine cho Python). Kho không kèm MATLAB.

## Chạy web (bản đầy đủ)

Ở thư mục gốc của kho, bấm đúp `run_web.bat`, hoặc gõ `run_web.bat` trong cửa sổ lệnh. Trình duyệt mở trang trên máy bạn. Muốn tắt web, đóng cửa sổ lệnh.

Ghi chú:
- Nghiệm 3D cần thư viện GTSAM (có trong môi trường `ins_gps`) và mã trong `src/algorithm/advanced/`, `src/data_generator/advanced/`.
- Tab "Dữ liệu thật" cần ba file KITTI nằm sẵn trong gói `gtsam` đã cài. Tab này không dùng bộ giải GTSAM. Kho không chép các file KITTI vào đây. Nếu máy không có chúng, tab báo rõ là chưa dùng được.

## Cấu trúc kho và cách các phần nối với nhau

```text
.
├── README.md, GROUP_INFO.md, AI_USAGE.md
├── run_web.bat, environment.yml, THIRD_PARTY_LICENSES.md
├── configs/project.yaml          # cấu hình chạy và phiên bản giao diện
├── docs/                         # mô hình, giao diện, cách dùng; hai tài liệu chi tiết (md + pdf) và khung LaTeX
├── src/
│   ├── data_generator/           # baseline/ (2D, MATLAB)   advanced/ (3D, MATLAB)   challenge/ (5 bộ thử thách 2D)
│   ├── algorithm/                # baseline/ (2D, MATLAB)   advanced/ (3D, Python + GTSAM, MATLAB cơ bản)
│   └── evaluator/                # evaluate_2d.m, sweep_noise_2d.m, metrics.py; kiểm tra dữ liệu và chạy thử thách:
│                                 #   validate_dataset_2d.m, run_challenge_2d.m, validate_dataset_3d.py, run_challenge_3d.py
├── tests/matlab/                 # kiểm thử MATLAB của bản 2D (thư mục foreign/ cần dữ liệu ngoài kho)
├── tests/python/                 # kiểm thử Python của bộ chạy thử thách 3D
├── data/                         # baseline/ (2D)   advanced/ (4 kịch bản 3D)   challenge/ (5 bộ thử thách 2D)   tests/
├── artifacts/                    # kết quả đã chạy, mỗi nơi có ghi cách tạo ra
│                                 #   challenge/ (kết quả trên bộ thử thách)   2d-multi-seed/ (bảng CSV nhiều hạt giống)
├── reports/                      # báo cáo bản 3D, thử chéo giữa các nhóm, báo cáo cuối
├── tools/                        # scan_package.py (quét kho trước khi nộp), export_multi_seed.py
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

## Dữ liệu thử thách và thử chéo

Nhóm tự sinh năm bộ dữ liệu thử thách 2D (`urban_canyon`, `city_stop_and_turn`, `cheap_imu_moving_start`, `gps_timing`, `combined`) theo định dạng chung 2D. Mô tả từng bộ, nguồn tham số và cách sinh: [data/challenge/README.md](data/challenge/README.md). Dữ liệu của các nhóm khác không được lưu trong kho này.

Chạy thuật toán 2D trên một thư mục bất kỳ có `imu.csv`, `gps.csv` (và tùy chọn `ground_truth.csv`, `metadata.json`). Trong MATLAB, ở thư mục gốc của kho:

```matlab
addpath('src/data_generator/baseline', 'src/algorithm/baseline', 'src/evaluator');
result = run_challenge_2d('data/challenge/team-5C/urban_canyon', 'artifacts/challenge/team-5C/urban_canyon');
```

Hàm kiểm tra dữ liệu (`validate_dataset_2d`), chạy hai cấu hình cố định (`plain`, `remedies`) và ghi `result.json`, `estimate.csv`, `trajectory.png`. Chi tiết các kiểm tra: [src/evaluator/README.md](src/evaluator/README.md).

Chạy bộ ước lượng 3D trên một thư mục dữ liệu 3D theo định dạng của nhóm 5A, 5C hoặc 5B (không phải bốn kịch bản `dataset.mat` trong `data/advanced/`), trong môi trường `ins_gps`, ở thư mục gốc của kho:

```text
python src/evaluator/run_challenge_3d.py <thư mục dữ liệu> --out <thư mục kết quả>
```

Kết quả của nhóm trên năm bộ thử thách nằm ở [artifacts/challenge/team-5C/](artifacts/challenge/team-5C/). Báo cáo thử chéo giữa các nhóm: [reports/cross-team-testing.md](reports/cross-team-testing.md). Báo cáo cuối: [reports/final-report.md](reports/final-report.md). Bảng CSV của các nghiên cứu nhiều hạt giống: [artifacts/2d-multi-seed/](artifacts/2d-multi-seed/README.md).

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
