# Artifacts

Place run results, plots, demo images, experiment logs, and other evidence here.

Do not use this folder as a replacement for source code or work logs. Each artifact should include a short description of how it was generated.

| Thư mục | Nội dung | Cách tạo ra |
|---|---|---|
| [baseline_seed42/](baseline_seed42/) | kết quả của thuật toán 2D trên `data/baseline/baseline_seed42` | `run_baseline_2d` (xem README trong thư mục) |
| [3d-baseline/](3d-baseline/) | đường đi ước lượng của thuật toán mốc MATLAB `fg_simple` trên bốn kịch bản 3D | `run_fg_simple_all` (`src/algorithm/advanced/`) |
| [3d-results/](3d-results/) | bảng điểm các bước cải tiến của bộ ước lượng Python trên bốn kịch bản 3D, và đường đi của bước cuối | bộ ước lượng `src/algorithm/advanced/estimator.py` với các tùy chọn tăng dần; chấm điểm bằng `src/evaluator/metrics.py` |

Mô tả bảng điểm 3D: [../reports/baseline-3d.md](../reports/baseline-3d.md).
