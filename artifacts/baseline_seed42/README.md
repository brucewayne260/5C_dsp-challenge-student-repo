# Kết quả baseline 2D, hạt giống 42

| File | Nội dung |
|---|---|
| `estimate.csv` | đường đi ước lượng của thuật toán 2D, cột `t, x, y, vx, vy, theta` (đơn vị s, m, m, m/s, m/s, rad), một dòng mỗi lần có GPS |
| `trajectory.png` | hình so sánh quỹ đạo thật, số đo GPS, kết quả chỉ dùng IMU và kết quả kết hợp |

Cách tạo ra: chạy `run_baseline_2d` (MATLAB, thư mục `src/algorithm/baseline`) với cấu hình mặc định. Lệnh này sinh dữ liệu vào `data/baseline/baseline_seed42/`, chạy `run_pipeline_2d` và ghi hai file này; hai file ở đây là bản đã lưu. Chạy lại cho cùng kết quả vì hạt giống cố định.
