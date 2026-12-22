# Usage instructions

Mọi lệnh gõ ở thư mục gốc của kho, trừ khi ghi khác. Chi tiết dữ liệu vào và ra: [interface.md](interface.md).

## Installation

1. Cài Miniforge hoặc Anaconda, rồi tạo môi trường Python (tên `ins_gps`, có GTSAM cho bản 3D):

```text
conda env create -f environment.yml
```

2. Bản 2D (MATLAB) cần MATLAB R2025a, chỉ phần cơ bản, không cần toolbox. Muốn web gọi được MATLAB, cài thêm trong môi trường `ins_gps`:

```text
pip install matlabengine==25.1
```

3. Kiểm thử giao diện trình duyệt cần Microsoft Edge và Node.js. Dựng file PDF của tài liệu cần `pandoc` và `tectonic` (chạy offline).

Không có MATLAB thì web vẫn chạy ở chế độ chỉ xem kết quả đã lưu (`run_web.bat no-matlab`).

## Data generation

**Bản 2D (baseline).** Trong MATLAB:

```matlab
addpath('src/data_generator/baseline');
cfg  = default_config_2d();            % sửa cfg để đổi tham số, ví dụ cfg.seed = 7
data = make_dataset_2d(cfg);
write_dataset_2d('data/baseline/baseline_seed42', data);   % imu.csv, gps.csv, ground_truth.csv, metadata.json
```

`run_baseline_2d` (mục sau) làm các bước này với cấu hình mặc định. Các lỗi cảm biến (`cfg.faults`) mặc định tắt; xem [data-model.md](data-model.md).

**Bản 3D (advanced).** Trong MATLAB, chuyển tới `src/data_generator/advanced` rồi gõ `run_all` (sinh bốn kịch bản S1 đến S4 rồi chạy thuật toán mốc), hoặc `generate_scenario_suite` (chỉ sinh dữ liệu). Dữ liệu ra thư mục `datasets/<kịch bản>/`. Để `run_all` chạy cả thuật toán mốc, thêm `src/algorithm/advanced` và `src/evaluator` vào đường dẫn MATLAB. Bốn kịch bản đã lưu của kho nằm ở `data/advanced/`.

## Running the algorithm

**Bản 2D.** Trong MATLAB, chuyển tới `src/algorithm/baseline` rồi gõ:

```matlab
run_baseline_2d
```

Hoặc, trên một thư mục dữ liệu có sẵn:

```matlab
addpath('src/data_generator/baseline', 'src/algorithm/baseline', 'src/evaluator');
data = read_dataset_2d('data/baseline/baseline_seed42');
out  = run_pipeline_2d(data);                  % hoặc run_pipeline_2d(data, opts)
```

**Bản 3D.** Bộ giải là `src/algorithm/advanced/estimator.py` (lớp `FactorGraphINS`, thư viện GTSAM) và thuật toán MATLAB `fg_simple.m` (`run_fg_simple_all.m` chạy cả bốn kịch bản). Trang web gọi bộ giải Python trong một tiến trình riêng (`web/sim3d_worker.py`).

**Trang web.** Gõ `run_web.bat` (xem [../README.md](../README.md) để biết các chế độ). Trang gọi chính các hàm MATLAB ở `src/`.

## Evaluation

2D: `run_pipeline_2d` đã gọi `evaluate_2d`; kết quả ở `out.metrics` (RMSE, trung bình, lớn nhất của ba cách: kết hợp, chỉ GPS, chỉ IMU). Quét theo mức nhiễu: `sweep_noise_2d` (mặc định 50 hạt giống mỗi mức, lâu). 3D: `metrics.py` (hàm `score`). Công thức và ví dụ: [../src/evaluator/README.md](../src/evaluator/README.md).

Kiểm thử:

| Phần | Lệnh |
|---|---|
| MATLAB (bản 2D) | trong MATLAB: `assertSuccess(runtests('tests/matlab'))` |
| Python của web | `pytest web/tests/python` |
| JavaScript của web | `cd web` rồi `node --test tests/js/site/*.test.js tests/js/sim-page/*.test.js tests/js/sim-draw/*.test.js tests/js/docs/*.test.js tests/js/quickstart/*.test.js` |
| Giao diện trình duyệt | `node --test web/tests/ui/<tên>.test.mjs` (cần Edge; vài bài cần MATLAB) |

Dựng lại hai file PDF của tài liệu (offline, không tải gói nào):

```text
python docs/latex/build.py
```
