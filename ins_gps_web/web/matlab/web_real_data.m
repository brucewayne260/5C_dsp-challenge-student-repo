function [data, opts, warnings, believed] = web_real_data(imu, gps, densities, p)
%WEB_REAL_DATA  Đổi một khối bản ghi xe thật thành dữ liệu và tuỳ chọn cho run_pipeline_2d.
%   imu: N x 4 [t ax ay gyro], gps: M x 3 [t x y] (đường tham chiếu, từ web/kitti.py, thời gian từ 0),
%   densities: [mật độ nhiễu gia tốc, mật độ nhiễu tốc độ quay] của file metadata (xem plan-real-data.md 6.4).
%   p: seed, gps_sigma, estimate_offset, huber, huber_limit, filter_type, filter_cutoff_hz, filter_window,
%   imu_noise_scale (k, bỏ trống thì 1), max_iterations, start_s (điểm bắt đầu của khối, để mỗi khối có nhiễu riêng).
%   Số đọc GPS của thuật toán = đường tham chiếu + nhiễu Gauss do ta cộng (độ lệch chuẩn gps_sigma mỗi trục).
%   Đường tham chiếu chỉ vào data.truth để chấm điểm; thuật toán không đọc nó.

M = size(gps, 1);
data.imu = struct('t', imu(:,1), 'ax', imu(:,2), 'ay', imu(:,3), 'gyro', imu(:,4));
stream = RandStream('twister', 'Seed', mod(p.seed + 2 + 1e6*round(p.start_s), 2^32));
noise = p.gps_sigma * randn(stream, M, 2);       % chỉ phụ thuộc hạt giống, điểm bắt đầu khối và số dòng GPS: khối khác nhau, nhiễu khác nhau
data.gps = struct('t', gps(:,1), 'x', gps(:,2) + noise(:,1), 'y', gps(:,3) + noise(:,2));
% đường tham chiếu đọc ở mẫu IMU gần nhất của mỗi dòng GPS, như evaluate_2d đã làm
snapped = interp1(imu(:,1), imu(:,1), gps(:,1), 'nearest', 'extrap');
data.truth = struct('t', snapped, 'x', gps(:,2), 'y', gps(:,3));
data.wrong = false(M, 1);

imuHz = 1 / median(diff(imu(:,1)));
scale = 1;                                       % k: hệ số nhân cho cả hai mức nhiễu IMU mà thuật toán tin
if isfield(p, 'imu_noise_scale'), scale = p.imu_noise_scale; end
believed = struct('accel_sigma', scale * densities(1) * sqrt(imuHz), 'gyro_sigma', scale * densities(2) * sqrt(imuHz), ...
                  'gps_sigma', p.gps_sigma);
data.meta = struct('name', 'xe-that-kitti', 'noise', believed);
warnings = {};
data.warnings = {};

opts = struct('max_iterations', p.max_iterations, 'filter', struct('type', p.filter_type, ...
              'cutoff_hz', p.filter_cutoff_hz, 'window', p.filter_window));
opts.estimate_offset = p.estimate_offset;
opts.huber = p.huber;
opts.huber_limit = p.huber_limit;
opts.fill_gaps = 'on';
opts.fast = 'on';
end
