function gps = generate_gps_2d(truth, cfg)
%GENERATE_GPS_2D  Số đo GPS = vị trí đúng + nhiễu trắng.
%   truth được lấy ở tần số IMU; mỗi lần đo GPS rơi đúng vào một mẫu IMU.

ratio = cfg.imu_hz / cfg.gps_hz;     % số bước IMU giữa hai lần có GPS
if ratio < 1 || abs(ratio - round(ratio)) > 1e-9
    error('Tần số IMU (%g Hz) phải chia hết cho tần số GPS (%g Hz).', cfg.imu_hz, cfg.gps_hz);
end
idx = (1:round(ratio):numel(truth.t))';

% Luồng ngẫu nhiên riêng (seed + 1): đổi tần số IMU không làm đổi nhiễu GPS.
stream = RandStream('mt19937ar', 'Seed', cfg.seed + 1);
noise = randn(stream, numel(idx), 2);

gps.t = truth.t(idx);
gps.x = truth.x(idx) + cfg.noise.gps_sigma*noise(:,1);
gps.y = truth.y(idx) + cfg.noise.gps_sigma*noise(:,2);
end
