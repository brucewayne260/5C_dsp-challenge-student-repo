# Tài liệu

| File | Nội dung |
|---|---|
| `data-model.md` | mô hình dữ liệu: baseline, mở rộng, căn cứ thực tế, giới hạn |
| `interface.md` | dữ liệu vào và ra, lệnh chạy, phiên bản giao diện |
| `usage.md` | cài đặt, sinh dữ liệu, chạy thuật toán, chấm điểm, kiểm thử |
| `data-generator.md`, `data-generator.pdf` | tài liệu chi tiết về bộ sinh dữ liệu: công thức, tham số, nguồn, file dữ liệu |
| `algorithm.md`, `algorithm.pdf` | tài liệu chi tiết về thuật toán: công thức, mã giả, bản đồ mã nguồn |
| `user-guide.md` | hướng dẫn tổng hợp: dữ liệu baseline, kiến trúc, lưu đồ, kịch bản, cách dùng web, cách đọc số đo, hiệu quả |
| `simulation-demo.md` | thao tác và quan sát trên tab Mô phỏng: ví dụ baseline 2D và ví dụ nâng cao 3D, có lời thuyết trình từng bước |
| `public-mode-guide.md` | mở web cho bạn bè bằng mật khẩu |
| `latex/` | khung LaTeX (`template.tex`), lệnh dựng PDF (`build.py`) và hai file `.tex` được sinh ra |

File Markdown là nguồn duy nhất của hai tài liệu chi tiết. Không sửa tay file `.tex` hay `.pdf`; sửa Markdown rồi dựng lại (cần `pandoc` và `tectonic`, chạy offline):

```text
python docs/latex/build.py
```
