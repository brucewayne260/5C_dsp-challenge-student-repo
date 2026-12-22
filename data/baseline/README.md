# Baseline data

Dữ liệu 2D theo đề bài chung. Mô hình sinh dữ liệu: [../../docs/data-model.md](../../docs/data-model.md).

## Manifest

| Đường dẫn | Nội dung |
|---|---|
| `baseline-spec.txt` | đề bài chung của môn học: phạm vi bộ sinh dữ liệu, giao diện dữ liệu, cách đánh giá |
| `baseline_seed42/imu.csv` | số đo IMU, cột `t, ax, ay, gyro`, 3001 dòng (60 giây, 50 Hz), đơn vị s, m/s², m/s², rad/s |
| `baseline_seed42/gps.csv` | số đo GPS, cột `t, x, y`, 121 dòng (2 Hz), đơn vị s, m, m |
| `baseline_seed42/ground_truth.csv` | đường đi thật, cột `t, x, y, vx, vy, theta, omega`, 3001 dòng (cùng thời điểm với IMU); chỉ để chấm điểm |
| `baseline_seed42/metadata.json` | tên, hạt giống, quỹ đạo, tần số, mức nhiễu, quy ước hệ trục, đơn vị |

## Cấu hình và cách tạo lại

Cấu hình mặc định (`default_config_2d.m`): hình số 8 rộng 100 m, một vòng 60 giây, kéo dài 60 giây, IMU 50 Hz, GPS 2 Hz, nhiễu trắng, hạt giống 42, không có lỗi cảm biến. Tạo lại đúng bộ này:

```matlab
addpath('src/data_generator/baseline');
write_dataset_2d('data/baseline/baseline_seed42', make_dataset_2d(default_config_2d()));
```

Cùng hạt giống thì dữ liệu giống hệt. Nhiễu là nhiễu trắng; các giá trị mức nhiễu và nguồn của chúng ở [../../docs/data-generator.md](../../docs/data-generator.md), mục 8. Cách chọn là thực tế vì mức nhiễu lấy theo tờ thông số của cảm biến và mô-đun GPS thật (xem mục "Real-world justification" của [../../docs/data-model.md](../../docs/data-model.md)); bản baseline cố ý chưa có độ lệch cố định, mất GPS hay GPS báo sai.

Kết quả của thuật toán trên bộ này (`estimate.csv`, `trajectory.png`) nằm ở [../../artifacts/baseline_seed42/](../../artifacts/baseline_seed42/).
