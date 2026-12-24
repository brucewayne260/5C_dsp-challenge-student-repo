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
| `test_challenge_2d.m` | bộ đọc nhận khóa nhiễu của nhóm khác và độ trễ GPS, bộ kiểm tra dữ liệu (kể cả file hỏng), bộ chạy `run_challenge_2d`, thuật toán không đọc đường thật; không cần dữ liệu ngoài |
| `foreign/test_foreign_sets_2d.m` | cùng bộ đọc, kiểm tra và chạy trên dữ liệu 2D của nhóm 5B; cần dữ liệu ngoài kho |
| `test_challenge_gen_2d.m` | bộ sinh 5 bộ dữ liệu thử thách 2D của Nhóm 5C: đủ 6 file, tái tạo CSV giống từng byte, tự kiểm tra `check_challenge_2d`, đọc không cảnh báo, quy ước thời gian vật lý và biên mất sóng trên bộ `combined` |
| `measure_limits.m` | không phải kiểm thử: đo tác dụng của hai cách chữa trên nhiều hạt giống; dùng để chọn các ngưỡng trong kiểm thử |

Thư mục `foreign/` dùng dữ liệu của nhóm khác, không nằm trong kho. `runtests('tests/matlab')` không chạy thư mục con nên không gồm nó và vẫn xanh trên máy không có dữ liệu. Muốn chạy: đặt biến môi trường `FOREIGN_DATA_ROOT` là thư mục chứa hai bản sao `DSP_Team5A_FactorGraph` và `Group5B_FactorGraph`, rồi:

```matlab
setenv('FOREIGN_DATA_ROOT', 'D:/other_groups');
assertSuccess(runtests('tests/matlab/foreign'))
```

Thiếu biến hoặc thiếu bộ dữ liệu thì bài kiểm tra tương ứng được bỏ qua (kèm lý do), không báo lỗi.

Kiểm thử của trang web nằm ở `web/tests/`; xem [../../docs/usage.md](../../docs/usage.md).
