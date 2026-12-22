# Algorithms

Thuật toán kết hợp IMU và GPS. Đọc dữ liệu theo giao diện chung ([../../docs/interface.md](../../docs/interface.md)), cho ra đường đi ước lượng, và chạy lại được bằng một lệnh có ghi rõ.

| Thư mục | Nội dung | Lệnh chạy |
|---|---|---|
| [baseline/](baseline/) | bản 2D: factor graph bằng MATLAB | `run_baseline_2d` |
| [advanced/](advanced/) | bản 3D: factor graph bằng Python và GTSAM, kèm bản MATLAB cơ bản | xem README trong thư mục |

Mô tả thuật toán, từng công thức và mã giả: [../../docs/algorithm.md](../../docs/algorithm.md).
