function data = make_dataset_2d(cfg)
%MAKE_DATASET_2D  Tạo trọn một bộ dữ liệu mô phỏng từ bộ tham số cfg.
%   data gồm imu, gps, truth (đường thật) và meta (nội dung metadata.json).
%   Nếu cfg.faults bật lỗi nào thì số đo có thêm lỗi đó. data.wrong đánh dấu số
%   đọc GPS bị sai; chỉ để chấm điểm và vẽ, thuật toán không đọc nó.

t = (0:round(cfg.trajectory.duration_s*cfg.imu_hz))' / cfg.imu_hz;
truth = generate_trajectory_2d(cfg.trajectory, t);
data.imu = generate_imu_2d(truth, cfg);
data.gps = generate_gps_2d(truth, cfg);
data.truth = truth;
data.wrong = false(numel(data.gps.t), 1);
fault = [];
if isfield(cfg, 'faults'), [data, fault] = add_faults(data, cfg); end

data.meta = struct( ...
    'name', cfg.name, 'seed', cfg.seed, 'trajectory', cfg.trajectory, ...
    'sampling_rate', struct('imu_hz', cfg.imu_hz, 'gps_hz', cfg.gps_hz), ...
    'noise', struct('type', cfg.noise.type, ...
        'accel_sigma', cfg.noise.accel_noise_density*sqrt(cfg.imu_hz), ...
        'gyro_sigma',  cfg.noise.gyro_noise_density*sqrt(cfg.imu_hz), ...
        'gps_sigma',   cfg.noise.gps_sigma, ...
        'accel_noise_density', cfg.noise.accel_noise_density, ...
        'gyro_noise_density',  cfg.noise.gyro_noise_density), ...
    'frame', struct('accel', 'vehicle', 'x', 'forward', 'y', 'left', ...
        'theta', 'counter-clockwise from x axis'), ...
    'units', struct('t', 's', 'position', 'm', 'velocity', 'm/s', ...
        'accel', 'm/s^2', 'gyro', 'rad/s', 'theta', 'rad'));
data.warnings = {};
if ~isempty(fault), data.meta.faults = fault; end
end

function [data, fault] = add_faults(data, cfg)
% Thêm lỗi của cảm biến thật. Tắt hết thì không đổi một số nào, fault = [].
f = cfg.faults;
offset = [f.offset_ax, f.offset_ay, f.offset_gyro];
if any(offset)
    data.imu.ax = data.imu.ax + offset(1);
    data.imu.ay = data.imu.ay + offset(2);
    data.imu.gyro = data.imu.gyro + offset(3);
end
M = numel(data.gps.t);
if f.wrong_share > 0
    % Luồng ngẫu nhiên riêng (seed + 2): không làm đổi nhiễu của IMU và GPS.
    stream = RandStream('mt19937ar', 'Seed', mod(cfg.seed + 2, 2^32));
    draw = rand(stream, M, 3);
    data.wrong = draw(:,1) < f.wrong_share/100;
    angle = 2*pi*draw(data.wrong, 2);
    far = f.wrong_min_m + (f.wrong_max_m - f.wrong_min_m)*draw(data.wrong, 3);
    data.gps.x(data.wrong) = data.gps.x(data.wrong) + far.*cos(angle);
    data.gps.y(data.wrong) = data.gps.y(data.wrong) + far.*sin(angle);
end
gap = [];
if f.gap_length_s > 0
    % Trong đoạn mất GPS không có số đọc nào: gps.csv không có dòng ở đó.
    gap = [f.gap_start_s, f.gap_start_s + f.gap_length_s];
    keep = data.gps.t < gap(1) - 1e-9 | data.gps.t > gap(2) + 1e-9;
    data.gps = struct('t', data.gps.t(keep), 'x', data.gps.x(keep), 'y', data.gps.y(keep));
    data.wrong = data.wrong(keep);
end
fault = [];
if any(offset) || ~isempty(gap) || any(data.wrong)
    fault = struct('offset', struct('ax', offset(1), 'ay', offset(2), 'gyro', offset(3)), ...
                   'gap', gap, 'wrong_t', data.gps.t(data.wrong));
end
end
