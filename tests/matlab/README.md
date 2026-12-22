# Kiểm thử MATLAB (bản 2D)

Kiểm thử đơn vị của mã 2D. Mỗi file tự thêm `src/data_generator/baseline`, `src/algorithm/baseline` và `src/evaluator` vào đường dẫn MATLAB, nên chạy được từ thư mục gốc của kho:

```matlab
assertSuccess(runtests('tests/matlab'))
```

| File | Kiểm tra |
|---|---|
| `test_data_2d.m` | bộ sinh dữ liệu, ghi và đọc file |
| `test_filter_2d.m` | các bộ lọc |
| `test_fusion_2d.m` | kết hợp IMU và GPS |
| `test_faults_2d.m` | lỗi cảm biến và các cách chữa |
| `test_fast_2d.m` | bản tính nhanh cho kết quả giống bản dễ đọc |
| `test_sweep_2d.m` | quét theo mức nhiễu (bản nhỏ: 2 mức, 3 hạt giống) |
| `measure_limits.m` | không phải kiểm thử: đo tác dụng của hai cách chữa trên nhiều hạt giống; dùng để chọn các ngưỡng trong kiểm thử |

Kiểm thử của trang web nằm ở `web/tests/`; xem [../../docs/usage.md](../../docs/usage.md).
