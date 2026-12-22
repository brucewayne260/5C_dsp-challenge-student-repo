function result = sweep_noise_2d(gpsFactors, imuFactors, seeds)
%SWEEP_NOISE_2D  Sai số thay đổi thế nào khi nhiễu lớn hơn hay nhỏ đi.
%   result = sweep_noise_2d() chạy các mức nhiễu mặc định, mỗi mức 50 lần.
%   Lần lượt nhân nhiễu GPS (giữ IMU), rồi nhân nhiễu IMU (giữ GPS).
%   Thuật toán được biết đúng mức nhiễu. Mọi mức dùng cùng các seed.
%   Lần chạy chưa hội tụ vẫn được tính, số lần được ghi ở not_converged.
%   Lần chạy nào báo lỗi thì dừng luôn, không bỏ qua.

if nargin < 1, gpsFactors = [0.25 0.5 1 2 4 8]; end
if nargin < 2, imuFactors = [1 3 10 30 100]; end
if nargin < 3, seeds = 1:50; end
cfg = default_config_2d();

result = struct('version', 1, 'seeds', numel(seeds), 'imu_hz', cfg.imu_hz, ...
                'gps_hz', cfg.gps_hz, 'duration_s', cfg.trajectory.duration_s);
sweeps = cell(1, 2);
kinds = {'gps', gpsFactors; 'imu', imuFactors};
for s = 1:2
    factors = kinds{s,2};
    levels = cell(1, numel(factors));
    for k = 1:numel(factors)
        levels{k} = one_level(cfg, kinds{s,1}, factors(k), seeds);
    end
    sweeps{s} = struct('vary', kinds{s,1});
    sweeps{s}.levels = levels;
end
result.sweeps = sweeps;
end

function level = one_level(cfg, vary, factor, seeds)
if strcmp(vary, 'gps')
    cfg.noise.gps_sigma = factor*cfg.noise.gps_sigma;
else
    cfg.noise.accel_noise_density = factor*cfg.noise.accel_noise_density;
    cfg.noise.gyro_noise_density = factor*cfg.noise.gyro_noise_density;
end
fused = zeros(numel(seeds), 1);
gps = fused;
failed = 0;
restarted = 0;
for n = 1:numel(seeds)
    cfg.seed = seeds(n);
    out = run_pipeline_2d(make_dataset_2d(cfg), struct('fast', 'on'));   % cùng kết quả, nhanh hơn
    fused(n) = out.metrics.fused.rmse;
    gps(n) = out.metrics.gps_only.rmse;
    failed = failed + ~out.est.converged;
    restarted = restarted + ~isempty(out.trace.restart);
end
level = struct('factor', factor, 'gps_sigma', cfg.noise.gps_sigma, ...
    'accel_sigma', cfg.noise.accel_noise_density*sqrt(cfg.imu_hz), ...
    'gyro_sigma', cfg.noise.gyro_noise_density*sqrt(cfg.imu_hz), ...
    'runs', numel(seeds), 'not_converged', failed, ...
    'restarted', restarted, ...
    'fused', summary(fused), 'gps_only', summary(gps));
end

function s = summary(values)
s = struct('mean', mean(values), 'p10', percentile(values, 0.10), 'p90', percentile(values, 0.90));
end

function v = percentile(values, q)
% Xếp tăng dần, lấy vị trí 1 + q*(n-1), nội suy thẳng giữa hai số hai bên
% (giống numpy.percentile). Không cần toolbox.
x = sort(values(:));
at = 1 + q*(numel(x) - 1);
low = floor(at);
high = ceil(at);
v = x(low) + (at - low)*(x(high) - x(low));
end
