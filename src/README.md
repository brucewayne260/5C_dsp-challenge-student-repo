# Mã nguồn

Ba phần theo khung của giảng viên. Mỗi phần có hai bản: `baseline/` (2D, theo đề bài chung) và `advanced/` (3D, do nhóm mở rộng; riêng `evaluator/` để cả hai chung một thư mục).

| Thư mục | Việc làm | Ngôn ngữ |
|---|---|---|
| [data_generator/](data_generator/) | sinh dữ liệu mô phỏng IMU và GPS kèm đường đi thật | MATLAB |
| [algorithm/](algorithm/) | kết hợp IMU và GPS để tìm đường đi | MATLAB (2D), Python và GTSAM (3D) |
| [evaluator/](evaluator/) | chấm điểm: so đường ước lượng với đường thật | MATLAB (2D), Python (3D) |

Dòng chảy: bộ sinh dữ liệu ghi vào `data/`, thuật toán đọc `data/` và ghi kết quả (ví dụ vào `artifacts/`), bộ chấm điểm so kết quả với đường thật. Trang web (`../web/`) gọi chính các hàm MATLAB này, không có bản sao riêng.
