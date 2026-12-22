function imu = generate_imu_2d(truth, cfg)
%GENERATE_IMU_2D  Số đo IMU = giá trị đúng + nhiễu trắng.
%   IMU (bộ đo quán tính) gồm gia tốc kế (ax, ay) và con quay (gyro).
%   Độ lệch chuẩn của mỗi mẫu: sigma = mật độ nhiễu * sqrt(tần số lấy mẫu).

stream = RandStream('mt19937ar', 'Seed', cfg.seed);   % luồng ngẫu nhiên riêng cho IMU
sigmaA = cfg.noise.accel_noise_density * sqrt(cfg.imu_hz);
sigmaG = cfg.noise.gyro_noise_density  * sqrt(cfg.imu_hz);
noise = randn(stream, numel(truth.t), 3);

imu.t    = truth.t;
imu.ax   = truth.ax    + sigmaA*noise(:,1);
imu.ay   = truth.ay    + sigmaA*noise(:,2);
imu.gyro = truth.omega + sigmaG*noise(:,3);
end
