# Công cụ

| File | Việc làm |
|---|---|
| `scan_package.py` | quét một thư mục hoặc file zip trước khi nộp: đường dẫn bị cấm, đường dẫn thư mục cá nhân, địa chỉ e-mail, khóa hoặc token, tên file bản ghi KITTI, hàng số thực dài. Thoát với mã 0 nếu sạch, 1 nếu có phát hiện |
| `export_multi_seed.py` | đọc `web/sample/fault_study.json` và `web/sample/noise_sweep.json` (kết quả đã lưu, không chạy lại MATLAB) và ghi `artifacts/2d-multi-seed/fault_study.csv`, `noise_sweep.csv`. Chỉ dùng thư viện chuẩn; thiếu hoặc sai một trường thì dừng với thông báo rõ |

Chạy ở thư mục gốc của kho:

```text
python tools/scan_package.py .
python tools/export_multi_seed.py
```

Công cụ riêng của trang web nằm ở `web/tools/`.
