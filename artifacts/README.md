# Artifacts

Place run results, plots, demo images, experiment logs, and other evidence here.

Do not use this folder as a replacement for source code or work logs. Each artifact should include a short description of how it was generated.

| Thư mục | Nội dung | Cách tạo ra |
|---|---|---|
| [baseline_seed42/](baseline_seed42/) | kết quả của thuật toán 2D trên `data/baseline/baseline_seed42` | `run_baseline_2d` (xem README trong thư mục) |
| [3d-baseline/](3d-baseline/) | đường đi ước lượng của thuật toán mốc MATLAB `fg_simple` trên bốn kịch bản 3D | `run_fg_simple_all` (`src/algorithm/advanced/`) |
| [3d-results/](3d-results/) | bảng điểm các bước cải tiến của bộ ước lượng Python trên bốn kịch bản 3D, và đường đi của bước cuối | bộ ước lượng `src/algorithm/advanced/estimator.py` với các tùy chọn tăng dần; chấm điểm bằng `src/evaluator/metrics.py` |
| [challenge/team-5C/](challenge/team-5C/) | kết quả của thuật toán 2D trên năm bộ thử thách của nhóm (`result.json`, và trong `plain/`, `remedies/` có `estimate.csv`, `trajectory.png`) | `run_challenge_2d('data/challenge/team-5C/<bộ>', 'artifacts/challenge/team-5C/<bộ>')` (xem `src/evaluator/README.md`) |
| [2d-multi-seed/](2d-multi-seed/) | hai bảng CSV của nghiên cứu nhiều hạt giống của bản 2D: tác dụng của các cách chữa lỗi và quét theo mức nhiễu | `python tools/export_multi_seed.py` (đọc `web/sample/fault_study.json` và `noise_sweep.json`; xem README trong thư mục) |

Mô tả bảng điểm 3D: [../reports/baseline-3d.md](../reports/baseline-3d.md).
