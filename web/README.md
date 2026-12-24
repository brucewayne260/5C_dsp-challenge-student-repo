# Web minh họa kết hợp IMU và GPS

Trang web giải thích thuật toán, cho chạy thử và cho chỉnh thông số để xem sai số thay đổi ra sao. Có hai bản: bản tĩnh ở <https://haiphonguyen.github.io/ins-gps-5c/> (xem mục [Bản web tĩnh](#bản-web-tĩnh)) và bản đầy đủ. Bản đầy đủ chạy trên máy của bạn qua `http://127.0.0.1:8766` (chế độ công khai có mật khẩu: cổng 8767, xem [../docs/public-mode-guide.md](../docs/public-mode-guide.md)). Cách chạy và cài đặt: [../README.md](../README.md) và [GUIDE.md](GUIDE.md).

Cả trang nằm trong một thư mục `web/`. Máy chủ tìm `static/`, `content/`, `sample/` và `matlab/` theo đường dẫn tương đối từ thư mục này, nên các phần không tách ra.

| Phần | Việc làm |
|---|---|
| `static/` | phần giao diện chạy trong trình duyệt: `index.html`, `login.html`, `js/` (bộ định tuyến, trang Quickstart, trang Mô phỏng, hình bấm thử của Documentation, vẽ biểu đồ), `css/`, `vendor/` (KaTeX, marked, Plotly kèm sẵn) |
| `content/` | nội dung trang: `documentation/*.md` (15 bài và `parameters.json`, bảng tham số), `introduction.md`, `glossary.md`, `quickstart/steps.json`, `img/` (hình), và `nav.json` (mục lục: địa chỉ mỗi trang và tên file nội dung của nó trong trường `file`) |
| các file Python ở thư mục này | máy chủ và API: `server.py` (máy chủ HTTP, mọi địa chỉ `/api/...`), `public_mode.py` (chế độ công khai: mật khẩu, phiên, giới hạn; liệt kê địa chỉ ở `public_routes.md`), `sim3d.py` và `sim3d_worker.py` (tab 3D: kiểm tra tham số, chấm điểm, bộ giải GTSAM ở tiến trình riêng), `kitti.py` (đọc bản ghi xe thật của tab dữ liệu thật), `process_guard.py` (không để tiến trình MATLAB sót lại) |
| `matlab/` | cầu nối sang MATLAB: các hàm `web_*.m` bọc mã ở `../src/`, tham số của thanh trượt (`sim_parameters.json`, `sim3d_parameters.json`, `real_parameters.json`) và chương trình tạo dữ liệu mẫu (`make_*.m`, `make_*.py`) |
| `sample/` | kết quả đã lưu của trang: `run.json`, các kịch bản mẫu của trang Mô phỏng (`sim/`), bảng thử lỗi, đường sai số theo mức nhiễu, bảng của dữ liệu thật |
| `tests/` | `python/` (pytest), `js/` (Node), `ui/` (trình duyệt Edge qua giao thức DevTools) |
| `tools/` | `build_static.py` và `capture_still.mjs` (tạo bản web tĩnh và chụp ảnh cho nó), `check_public_mode.py` (tự kiểm tra chế độ công khai, chỉ kết nối 127.0.0.1) và `find_public_name.py` (tìm tên miền công khai, chỉ đọc) |

Địa chỉ trang giữ tên tiếng Việt vì người dùng đã quen (`/gioi-thieu`, `/mo-phong`, `/documentation/<tên>`); tên file nội dung là tiếng Anh và được nối với địa chỉ qua trường `file` của `content/nav.json`.

Trang gọi chính các hàm MATLAB ở `../src/` (bộ sinh dữ liệu, thuật toán, bộ chấm điểm), không có bản sao riêng của chúng.

## Bản web tĩnh

Bản này chỉ có file, đặt trên GitHub Pages. Nó không cần máy chủ Python, MATLAB, GTSAM hay máy của ai đang bật.

| Phần | Bản tĩnh | Bản đầy đủ |
|---|---|---|
| Giới thiệu, Documentation, Glossary | như bản đầy đủ; hình kết quả là ảnh, hình bấm thử vẫn bấm được vì tính trong trình duyệt | có |
| Quickstart | phát lại từng bước lần chạy mẫu, tải được các file | thêm: đổi seed, đổi bộ lọc, chạy file của bạn |
| Mô phỏng 2D và 3D | ảnh và số của 12 ví dụ 2D và 4 bộ 3D đã tính sẵn, kèm phần phát lại chuyển động | thêm: tự chỉnh mọi thông số |
| Dữ liệu thật (KITTI) | ảnh và sai số của hai lần chạy; không có số liệu của bản ghi | thêm: chọn đoạn và thông số |

Các file của trang nằm ở kho <https://github.com/haiphonguyen/ins-gps-5c>. Cập nhật trang (môi trường `ins_gps`, ở thư mục gốc của kho mã; không cần MATLAB):

```text
git clone https://github.com/haiphonguyen/ins-gps-5c ../ins-gps-5c
python web/tools/build_static.py ../ins-gps-5c --base ins-gps-5c
git -C ../ins-gps-5c add -A
git -C ../ins-gps-5c commit -m "Update site"
git -C ../ins-gps-5c push
```

Sau khi đẩy lên một hai phút, GitHub tự thay trang. `--base` là tên kho; bỏ đi nếu trang nằm ở gốc tên miền (`<tên>.github.io`).

Khi kết quả lưu sẵn hoặc cách vẽ hình thay đổi, chụp lại ảnh trước khi tạo (cần Edge và MATLAB, vài phút):

```text
node web/tools/capture_still.mjs
```

Kiểm tra: `pytest web/tests/python/test_build_static.py` và `node --test web/tests/ui/static_site.test.mjs`.
