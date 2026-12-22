function [data, opts, warnings, believed] = web_sim_data(p)
%WEB_SIM_DATA  Đổi tham số của trang Mô phỏng thành dữ liệu và tuỳ chọn.
%   Dữ liệu được sinh với mức nhiễu thật. Sau đó mức nhiễu mà thuật toán TIN
%   được đặt bằng max(nhiễu thật * hệ số, mức tối thiểu).
%   data.files giữ nguyên bộ dữ liệu thật, dùng khi ghi file tải về.

cfg = default_config_2d();
cfg.seed = p.seed;
cfg.trajectory = struct('type', p.path_type, 'half_width_m', p.half_width_m, ...
                        'lap_time_s', p.lap_time_s, 'duration_s', p.duration_s);
cfg.imu_hz = p.imu_hz;
cfg.gps_hz = p.gps_hz;
cfg.noise.accel_noise_density = p.accel_density * 1e-6 * 9.81;
cfg.noise.gyro_noise_density = deg2rad(p.gyro_density);
cfg.noise.gps_sigma = p.gps_sigma;
% tình huống khó: trang web nhập mg và độ/s
cfg.faults = struct('offset_ax', p.offset_ax*1e-3*9.81, 'offset_ay', p.offset_ay*1e-3*9.81, ...
                    'offset_gyro', deg2rad(p.offset_gyro), ...
                    'gap_start_s', p.gap_start_s, 'gap_length_s', p.gap_length_s, ...
                    'wrong_share', p.wrong_share, 'wrong_min_m', p.wrong_min_m, 'wrong_max_m', p.wrong_max_m);
data = make_dataset_2d(cfg);
data.files = data;
data.offset_true = struct('ax', cfg.faults.offset_ax, 'ay', cfg.faults.offset_ay, 'gyro', cfg.faults.offset_gyro);

names  = {'accel_sigma', 'gyro_sigma', 'gps_sigma'};
factor = [p.believed_imu_noise, p.believed_imu_noise, p.believed_gps_noise];
lowest = [1e-3, 2e-5, 0.01];       % không để bằng 0: thuật toán phải chia cho số này
warnings = {};
believed = struct();
for k = 1:3
    value = data.meta.noise.(names{k}) * factor(k);
    if value < lowest(k)
        warnings = {'Mức nhiễu quá nhỏ: thuật toán dùng một mức tối thiểu để tính được.'};
    end
    believed.(names{k}) = max(value, lowest(k));
    data.meta.noise.(names{k}) = believed.(names{k});
end

opts = struct('max_iterations', p.max_iterations, 'filter', struct('type', p.filter_type, ...
              'cutoff_hz', p.filter_cutoff_hz, 'window', p.filter_window));
% fill_gaps luôn bật: có hay không có cách chữa đều được chấm trên cùng các chấm
opts.estimate_offset = p.estimate_offset;
opts.huber = p.huber;
opts.huber_limit = p.huber_limit;
opts.fill_gaps = 'on';
opts.fast = 'on';                % cùng kết quả với bản dễ đọc, để thanh trượt chạy nhanh
end
