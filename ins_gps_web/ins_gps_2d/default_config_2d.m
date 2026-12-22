function cfg = default_config_2d()
%DEFAULT_CONFIG_2D  Bộ tham số mặc định của baseline 2D.
%   cfg = default_config_2d() trả về một cấu trúc (struct). Muốn thử giá trị
%   khác thì sửa trên cfg rồi chạy, không cần sửa các hàm tính toán.

cfg.name = 'baseline';
% Hạt giống (seed): cùng seed thì nhiễu sinh ra giống hệt nhau. Nhóm tự chọn.
cfg.seed = 42;

% Quỹ đạo: hình số 8 rộng 100 m, một vòng 60 giây. Nhóm tự chọn.
cfg.trajectory = struct('type', 'figure8', 'half_width_m', 50, ...
                        'lap_time_s', 60, 'duration_s', 60);

% Số lần đo trong một giây. Đề bài (baseline.txt): IMU 50 Hz, GPS 2 Hz.
cfg.imu_hz = 50;
cfg.gps_hz = 2;

% Nhiễu trắng (white noise): sai số ngẫu nhiên, lần đo sau không phụ thuộc lần trước.
cfg.noise.type = 'white';
% Mật độ nhiễu gia tốc kế: 400 ug/sqrt(Hz), đổi ra m/s^2/sqrt(Hz).
% Nguồn: datasheet MPU-6000/6050 bản 3.2, trang 13.
% https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf
cfg.noise.accel_noise_density = 400e-6 * 9.81;
% Mật độ nhiễu con quay: 0.005 độ/s/sqrt(Hz), đổi ra rad/s/sqrt(Hz).
% Nguồn: cùng datasheet MPU-6000/6050, trang 12.
cfg.noise.gyro_noise_density = deg2rad(0.005);
% GPS: CEP 2.5 m, nghĩa là một nửa số lần đo nằm trong vòng tròn bán kính 2.5 m.
% Nguồn: u-blox NEO-M8 product summary, trang 2.
% https://cdn.shopify.com/s/files/1/1560/1473/files/NEO-M8_ProductSummary_UBX-16000345.pdf
cfg.noise.gps_cep_m = 2.5;
% Đổi CEP ra độ lệch chuẩn mỗi trục: sigma = CEP / 1.1774, với 1.1774 = căn(2 ln 2).
% Wikipedia ghi làm tròn 1.18: https://en.wikipedia.org/wiki/Circular_error_probable
cfg.noise.gps_sigma = cfg.noise.gps_cep_m / 1.1774;

% Bộ lọc thông thấp cho số đo IMU. Nhóm tự chọn (Butterworth, cắt ở 5 Hz).
% window chỉ dùng cho trung bình trượt. Lọc hai chiều nên không bị trễ.
cfg.filter = struct('type', 'butterworth', 'cutoff_hz', 5, 'window', 5);

% Số vòng lặp tối đa của bộ giải. Nhóm tự chọn.
cfg.max_iterations = 30;

% Tình huống khó: mặc định tắt hết (baseline chỉ có nhiễu trắng).
% offset_*: độ lệch không đổi của IMU (m/s^2, rad/s). GPS mất từ giây gap_start_s,
% kéo dài gap_length_s. wrong_share: phần số đọc GPS bị sai, lệch đi một quãng
% từ wrong_min_m đến wrong_max_m (15 và 40 m là giá trị của tuần 2).
cfg.faults = struct('offset_ax', 0, 'offset_ay', 0, 'offset_gyro', 0, ...
                    'gap_start_s', 20, 'gap_length_s', 0, ...
                    'wrong_share', 0, 'wrong_min_m', 15, 'wrong_max_m', 40);
end
