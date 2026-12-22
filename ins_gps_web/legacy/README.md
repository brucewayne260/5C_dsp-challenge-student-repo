# Mã cũ mà tab 3D đọc

Thư mục này giữ nguyên bản (không sửa một byte) các file của dự án gốc mà trang 3D gọi tới. Web không tự sinh lại chúng.

| Thư mục | Nội dung | Dùng để |
|---|---|---|
| `ins_gps_project/` | Các hàm MATLAB của bộ công cụ baseline (sinh quỹ đạo, IMU, GPS, kiểm tra dữ liệu, tích phân quán tính) và bốn bộ dữ liệu giả lập S1 đến S4 (`datasets/`) | tạo và kiểm tra dữ liệu 3D |
| `w2_phong/` | Phần Python của tuần 2 (bộ ước lượng, bộ chấm điểm, đọc ghi dữ liệu), hai hàm MATLAB sinh dữ liệu của giao diện cũ (`ui/matlab/`), bốn file kết quả đã lưu (`results/estimates/`) và bảng kết quả tuần 2 (`results/ket_qua.csv`) | giải bài toán 3D và đối chiếu với kết quả đã lưu |

## Tác giả, theo đúng những gì nguồn của nhóm ghi

- `w2_phong/`: công việc tuần 2 của Phong. Tên ghi ở tên thư mục `W2/Phong` và ở tiêu đề báo cáo tuần 2 của Phong. Các hàm MATLAB sinh dữ liệu của giao diện cũ (`ui_generate.m`, `ui_build.m`) nằm trong thư mục đó.
- `ins_gps_project/`: tài liệu của nó gọi đây là "bộ công cụ MATLAB có sẵn" và không nêu tên tác giả. Gói này không đoán tác giả: nguồn không nói thì không ghi.

Chỉ có đúng những file mà trang 3D đọc (tìm bằng cách lần theo các lời gọi hàm và các lần đọc dữ liệu), không phải toàn bộ thư mục gốc.
