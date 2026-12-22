# Bộ sinh dữ liệu, bản 3D (advanced)

Mã MATLAB sinh dữ liệu IMU và GPS cho một xe chạy trong không gian ba chiều: quỹ đạo, IMU có trọng lực và nhiều loại sai số, GPS có nhiễu trôi chậm, khoảng lệch ăng-ten và số đọc báo sai. Hệ tọa độ ENU (Đông, Bắc, Lên); hệ xe: `x` phía trước, `y` bên trái, `z` lên.

| File | Việc làm |
|---|---|
| `default_config.m` | cấu hình mặc định dùng chung |
| `traj_generate.m` | quỹ đạo thật |
| `imu_params.m`, `imu_generate.m` | thông số các loại IMU và số đo IMU |
| `gps_generate.m` | số đo GPS |
| `Frames.m` | đổi hệ tọa độ và hướng, dùng chung |
| `ins_integrate.m` | tích phân quán tính (dùng khi kiểm tra) |
| `check_dataset.m` | kiểm tra dữ liệu sinh ra có đúng không |
| `save_dataset.m` | ghi `imu.csv`, `gps.csv`, `ground_truth.csv`, `gps_truth.csv`, `config.json`, `dataset.mat` vào `datasets/<tên kịch bản>/` |
| `main_generate_dataset.m` | sinh một bộ dữ liệu |
| `generate_scenario_suite.m` | sinh bốn kịch bản S1 đến S4 |
| `run_all.m` | sinh bốn kịch bản rồi chạy thuật toán mốc `fg_simple` |
| `plot_dataset.m`, `compare_with_imuSensor.m` | vẽ hình và đối chiếu (cần các toolbox của MATLAB tương ứng) |

Bốn kịch bản đã sinh sẵn nằm ở [../../../data/advanced/](../../../data/advanced/). Công thức và bảng tham số: [../../../docs/data-generator.md](../../../docs/data-generator.md), mục 10.
