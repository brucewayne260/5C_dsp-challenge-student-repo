# Kiểm thử

| Nơi | Kiểm thử gì | Cách chạy |
|---|---|---|
| [matlab/](matlab/) | mã MATLAB của bản 2D | trong MATLAB: `assertSuccess(runtests('tests/matlab'))` |
| [python/](python/) | bộ ước lượng 3D trên dữ liệu 5A, 5B, 5C: định dạng, giờ GPS, khởi tạo khi đang chạy, bộ kiểm tra, chạy thử, hồi quy S1 đến S4 | `pytest tests/python` (đặt `FOREIGN_DATA_ROOT` = thư mục chứa hai bản sao của nhóm khác để chạy cả phần dữ liệu ngoài, nếu không thì phần đó bị bỏ qua) |
| [../web/tests/python/](../web/tests/python/) | máy chủ, chế độ công khai, bản 3D, dữ liệu thật | `pytest web/tests/python` |
| [../web/tests/js/](../web/tests/js/) | JavaScript của trang web | `node --test` (xem [../docs/usage.md](../docs/usage.md)) |
| [../web/tests/ui/](../web/tests/ui/) | giao diện trình duyệt (Edge), vài bài cần MATLAB | `node --test web/tests/ui/<tên>.test.mjs` |

Dữ liệu dùng riêng cho kiểm thử nằm ở [../data/tests/](../data/tests/).
