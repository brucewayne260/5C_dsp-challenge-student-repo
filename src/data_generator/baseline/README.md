# Bộ sinh dữ liệu, bản 2D (baseline)

Mã MATLAB cơ bản (không cần toolbox) tạo dữ liệu IMU và GPS cho một xe chạy trên mặt phẳng, kèm đường đi thật.

| File | Việc làm |
|---|---|
| `default_config_2d.m` | mọi tham số mặc định: hạt giống, đường đi, tần số, mức nhiễu, lỗi cảm biến (mặc định tắt) |
| `generate_trajectory_2d.m` | đường đi thật: hình số 8, hình tròn, đường thẳng |
| `generate_imu_2d.m` | số đo IMU = giá trị đúng + nhiễu trắng |
| `generate_gps_2d.m` | số đo GPS = vị trí đúng + nhiễu trắng |
| `make_dataset_2d.m` | ghép các phần và thêm lỗi nếu `cfg.faults` bật; trả về `imu`, `gps`, `truth`, `meta` |
| `write_dataset_2d.m`, `write_csv_2d.m` | ghi `imu.csv`, `gps.csv`, `ground_truth.csv`, `metadata.json` |

Chạy:

```matlab
cfg = default_config_2d();
write_dataset_2d('data/baseline/baseline_seed42', make_dataset_2d(cfg));
```

Cùng `cfg.seed` thì dữ liệu giống hệt. Công thức và nguồn của từng tham số: [../../../docs/data-generator.md](../../../docs/data-generator.md). Mô hình và giới hạn: [../../../docs/data-model.md](../../../docs/data-model.md).
