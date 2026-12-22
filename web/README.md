# Web minh họa kết hợp IMU và GPS

Trang web giải thích thuật toán, cho chạy thử và cho chỉnh thông số để xem sai số thay đổi ra sao. Chạy trên máy của bạn qua `http://127.0.0.1:8766` (chế độ công khai có mật khẩu: cổng 8767, xem [../docs/public-mode-guide.md](../docs/public-mode-guide.md)). Cách chạy và cài đặt: [../README.md](../README.md) và [GUIDE.md](GUIDE.md).

Cả trang nằm trong một thư mục `web/`. Máy chủ tìm `static/`, `content/`, `sample/` và `matlab/` theo đường dẫn tương đối từ thư mục này, nên các phần không tách ra.

| Phần | Việc làm |
|---|---|
| `static/` | phần giao diện chạy trong trình duyệt: `index.html`, `login.html`, `js/` (bộ định tuyến, trang Quickstart, trang Mô phỏng, hình bấm thử của Documentation, vẽ biểu đồ), `css/`, `vendor/` (KaTeX, marked, Plotly kèm sẵn) |
| `content/` | nội dung trang: `documentation/*.md` (15 bài và `parameters.json`, bảng tham số), `introduction.md`, `glossary.md`, `quickstart/steps.json`, `img/` (hình), và `nav.json` (mục lục: địa chỉ mỗi trang và tên file nội dung của nó trong trường `file`) |
| các file Python ở thư mục này | máy chủ và API: `server.py` (máy chủ HTTP, mọi địa chỉ `/api/...`), `public_mode.py` (chế độ công khai: mật khẩu, phiên, giới hạn; liệt kê địa chỉ ở `public_routes.md`), `sim3d.py` và `sim3d_worker.py` (tab 3D: kiểm tra tham số, chấm điểm, bộ giải GTSAM ở tiến trình riêng), `kitti.py` (đọc bản ghi xe thật của tab dữ liệu thật), `process_guard.py` (không để tiến trình MATLAB sót lại) |
| `matlab/` | cầu nối sang MATLAB: các hàm `web_*.m` bọc mã ở `../src/`, tham số của thanh trượt (`sim_parameters.json`, `sim3d_parameters.json`, `real_parameters.json`) và chương trình tạo dữ liệu mẫu (`make_*.m`, `make_*.py`) |
| `sample/` | kết quả đã lưu mà trang hiện khi không có MATLAB: `run.json`, các kịch bản mẫu của trang Mô phỏng (`sim/`), bảng thử lỗi, đường sai số theo mức nhiễu, bảng của dữ liệu thật |
| `tests/` | `python/` (pytest), `js/` (Node), `ui/` (trình duyệt Edge qua giao thức DevTools) |
| `tools/` | `check_public_mode.py` (tự kiểm tra chế độ công khai, chỉ kết nối 127.0.0.1) và `find_public_name.py` (tìm tên miền công khai, chỉ đọc) |

Địa chỉ trang giữ tên tiếng Việt vì người dùng đã quen (`/gioi-thieu`, `/mo-phong`, `/documentation/<tên>`); tên file nội dung là tiếng Anh và được nối với địa chỉ qua trường `file` của `content/nav.json`.

Trang gọi chính các hàm MATLAB ở `../src/` (bộ sinh dữ liệu, thuật toán, bộ chấm điểm), không có bản sao riêng của chúng. Không có MATLAB thì trang chỉ cho xem kết quả đã lưu ở `sample/`.
