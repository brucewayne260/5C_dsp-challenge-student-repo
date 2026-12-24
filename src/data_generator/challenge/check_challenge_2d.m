function report = check_challenge_2d(folder, cfg, realised)
%CHECK_CHALLENGE_2D  Tự kiểm tra một bộ dữ liệu thử thách 2D đã ghi ra đĩa.
%   report = check_challenge_2d(folder)
%   report = check_challenge_2d(folder, cfg)
%   report = check_challenge_2d(folder, cfg, realised)
%
%   Mọi kiểm tra đều chạy trên giá trị ĐỌC LẠI từ các file CSV và JSON đã ghi
%   (qua read_dataset_2d và read_csv_2d), không chỉ trên struct trong bộ nhớ.
%   Nếu bất kỳ ngưỡng cố định nào không đạt, hàm báo lỗi (error) kèm chi tiết.

if nargin < 2 || isempty(cfg)
    rawMetaTmp = read_json(fullfile(folder, 'metadata.json'));
    cfg = challenge_config_2d(rawMetaTmp.name);
end
if nargin < 3
    realised = [];
end

% ---- Ngưỡng cố định (không được nới lỏng) ----
LIM_CLOSED_POS_M   = 0.10;
LIM_CLOSED_HDG_DEG = 0.10;
LIM_VEL_RMS_MPS    = 0.02;
LIM_OMEGA_RMS      = 0.005;
LIM_IMU_NOISE_REL  = 0.05;
LIM_GPS_NOISE_REL  = 0.15;
REF_GPS_SIGMA_M    = 2.12;
LIM_LATERAL_MPS2   = 2.0;
LIM_ACCEL_MPS2     = 1.2;
LIM_BRAKE_MPS2     = 2.0;
LIM_OMEGA_ABS      = 0.7;
LIM_SPEED_MPS      = 12.0;
LIM_DROP_RANGE     = [0.05 0.15];
LIM_INIT_FIXES_5S  = 3;

% ---- Đọc lại dữ liệu đã ghi trên đĩa ----
d       = read_dataset_2d(folder);
gpsRaw  = read_csv_2d(fullfile(folder, 'gps.csv'), {'t', 'x', 'y'});
rawMeta = read_json(fullfile(folder, 'metadata.json'));
events  = read_json(fullfile(folder, 'events.json'));

if isempty(d.truth)
    error('check_challenge_2d:noTruth', 'Thiếu ground_truth.csv trong %s.', folder);
end

failures = {};
    function check_gate(cond, msg)
        if ~cond
            failures{end+1} = msg; %#ok<AGROW>
        end
    end

% ---- Kiểm tra quy ước thời gian và sự sạch sẽ của metadata.json ----
check_gate(isfield(events, 'time_convention') && strcmp(events.time_convention, 'physical'), ...
    'events.json phải ghi "time_convention": "physical".');
check_gate(isempty(d.warnings), ...
    sprintf('read_dataset_2d phát sinh %d cảnh báo.', numel(d.warnings)));

allowedMeta = {'name', 'seed', 'sampling_rate', 'noise', ...
    'accel_noise_std', 'gyro_noise_std', 'gps_noise_std', ...
    'frame', 'units', 'sensor_spec', 'challenge'};
if cfg.gps_errors.time_offset_s ~= 0
    allowedMeta{end+1} = 'gps_time_offset_s';
end
metaKeys = fieldnames(rawMeta);
extraKeys = setdiff(metaKeys, allowedMeta);
missingKeys = setdiff(allowedMeta, metaKeys);
check_gate(isempty(extraKeys), ...
    sprintf('metadata.json chứa khoá không được phép: %s.', strjoin(extraKeys, ', ')));
check_gate(isempty(missingKeys), ...
    sprintf('metadata.json thiếu khoá bắt buộc: %s.', strjoin(missingKeys, ', ')));

% ---- 1. Kiểm tra vòng kín 50 Hz bằng quy tắc hình thang ----
clean = route_2d(cfg.route, d.truth.t);
N = numel(d.truth.t);
th = zeros(N, 1);
vx = zeros(N, 1);
vy = zeros(N, 1);
px = zeros(N, 1);
py = zeros(N, 1);
th(1) = d.truth.theta(1);
vx(1) = d.truth.vx(1);
vy(1) = d.truth.vy(1);
px(1) = d.truth.x(1);
py(1) = d.truth.y(1);

for k = 1:N - 1
    dt = d.truth.t(k + 1) - d.truth.t(k);
    th(k + 1) = th(k) + 0.5 * dt * (clean.omega(k) + clean.omega(k + 1));

    axw0 = cos(th(k))     * clean.ax(k)     - sin(th(k))     * clean.ay(k);
    ayw0 = sin(th(k))     * clean.ax(k)     + cos(th(k))     * clean.ay(k);
    axw1 = cos(th(k + 1)) * clean.ax(k + 1) - sin(th(k + 1)) * clean.ay(k + 1);
    ayw1 = sin(th(k + 1)) * clean.ax(k + 1) + cos(th(k + 1)) * clean.ay(k + 1);

    vx(k + 1) = vx(k) + 0.5 * dt * (axw0 + axw1);
    vy(k + 1) = vy(k) + 0.5 * dt * (ayw0 + ayw1);
    px(k + 1) = px(k) + 0.5 * dt * (vx(k) + vx(k + 1));
    py(k + 1) = py(k) + 0.5 * dt * (vy(k) + vy(k + 1));
end

closedPosMax = max(hypot(px - d.truth.x, py - d.truth.y));
closedHdgMax = max(abs(rad2deg(th - d.truth.theta)));
check_gate(closedPosMax <= LIM_CLOSED_POS_M, ...
    sprintf('Vòng kín vị trí %.4f m > %.2f m.', closedPosMax, LIM_CLOSED_POS_M));
check_gate(closedHdgMax <= LIM_CLOSED_HDG_DEG, ...
    sprintf('Vòng kín góc hướng %.4f độ > %.2f độ.', closedHdgMax, LIM_CLOSED_HDG_DEG));

% ---- 2. Nhất quán đường thật (trên d.truth đọc từ ground_truth.csv) ----
dx = gradient(d.truth.x, d.truth.t);
dy = gradient(d.truth.y, d.truth.t);
velRms = sqrt(mean((dx - d.truth.vx).^2 + (dy - d.truth.vy).^2));
dth = gradient(unwrap(d.truth.theta), d.truth.t);
omegaRms = sqrt(mean((dth - d.truth.omega).^2));

check_gate(velRms <= LIM_VEL_RMS_MPS, ...
    sprintf('RMS sai phân vận tốc %.5f m/s > %.3f m/s.', velRms, LIM_VEL_RMS_MPS));
check_gate(omegaRms <= LIM_OMEGA_RMS, ...
    sprintf('RMS sai phân omega %.6f rad/s > %.4f rad/s.', omegaRms, LIM_OMEGA_RMS));

% ---- 3. Mức nhiễu trắng thực đo (độ lệch chuẩn mẫu N-1) ----
[biasAx, biasAy, biasGyro] = realised_imu_bias(events, realised, N, 1 / cfg.imu_hz);
resAx   = d.imu.ax   - clean.ax    - biasAx;
resAy   = d.imu.ay   - clean.ay    - biasAy;
resGyro = d.imu.gyro - clean.omega - biasGyro;

stdAx   = std(resAx, 0);
stdAy   = std(resAy, 0);
stdGyro = std(resGyro, 0);

declA = d.meta.noise.accel_sigma;
declG = d.meta.noise.gyro_sigma;
relAx   = abs(stdAx   - declA) / declA;
relAy   = abs(stdAy   - declA) / declA;
relGyro = abs(stdGyro - declG) / declG;

check_gate(relAx <= LIM_IMU_NOISE_REL, ...
    sprintf('Nhiễu ax lệch %.2f %% > 5 %% (đo %.5g, khai báo %.5g).', 100*relAx, stdAx, declA));
check_gate(relAy <= LIM_IMU_NOISE_REL, ...
    sprintf('Nhiễu ay lệch %.2f %% > 5 %% (đo %.5g, khai báo %.5g).', 100*relAy, stdAy, declA));
check_gate(relGyro <= LIM_IMU_NOISE_REL, ...
    sprintf('Nhiễu gyro lệch %.2f %% > 5 %% (đo %.5g, khai báo %.5g).', 100*relGyro, stdGyro, declG));

% Nhiễu trắng GPS trên các mẫu PHÁT THỰC TẾ (sau rớt mẫu, ngoài đoạn mất sóng)
declDelay = 0;
if isfield(rawMeta, 'gps_time_offset_s')
    declDelay = rawMeta.gps_time_offset_s;
end
tPhys = gpsRaw.t - declDelay;
check_gate(max(abs(tPhys - d.gps.t)) <= 1e-9, ...
    'Thời gian GPS sau khi trừ độ trễ không khớp kết quả read_dataset_2d.');

comp = events.gps.emitted_components;
compMatch = numel(comp.t_phys) == numel(tPhys) && max(abs(comp.t_phys(:) - tPhys)) <= 1e-6;
check_gate(compMatch, 'Thời gian vật lý trong events.json không khớp gps.csv.');

tx = interp1(d.truth.t, d.truth.x, tPhys);
ty = interp1(d.truth.t, d.truth.y, tPhys);
check_gate(all(isfinite(tx)) && all(isfinite(ty)), ...
    'Nội suy đường thật tại thời gian GPS vật lý sinh NaN.');

declGps = d.meta.noise.gps_sigma;
if compMatch
    resGpsX = d.gps.x - tx - comp.slow_x(:) - comp.burst_x(:);
    resGpsY = d.gps.y - ty - comp.slow_y(:) - comp.burst_y(:);
    stdGpsX = std(resGpsX, 0);
    stdGpsY = std(resGpsY, 0);

    relGpsXRef  = abs(stdGpsX - REF_GPS_SIGMA_M) / REF_GPS_SIGMA_M;
    relGpsYRef  = abs(stdGpsY - REF_GPS_SIGMA_M) / REF_GPS_SIGMA_M;
    relGpsXDecl = abs(stdGpsX - declGps) / declGps;
    relGpsYDecl = abs(stdGpsY - declGps) / declGps;

    check_gate(relGpsXRef <= LIM_GPS_NOISE_REL && relGpsXDecl <= LIM_GPS_NOISE_REL, ...
        sprintf('Nhiễu trắng GPS trục x = %.4f m lệch quá 15 %% so với 2.12 m (khai báo %.4f m).', stdGpsX, declGps));
    check_gate(relGpsYRef <= LIM_GPS_NOISE_REL && relGpsYDecl <= LIM_GPS_NOISE_REL, ...
        sprintf('Nhiễu trắng GPS trục y = %.4f m lệch quá 15 %% so với 2.12 m (khai báo %.4f m).', stdGpsY, declGps));
else
    stdGpsX = NaN; stdGpsY = NaN;
    relGpsXRef = NaN; relGpsYRef = NaN;
end

% ---- 4. Động học trong giới hạn tuyến phố ----
maxLateral = max(abs(clean.ay));
maxAccel   = max(clean.ax);
maxBrake   = max(-clean.ax);
maxOmega   = max(abs(d.truth.omega));
maxSpeed   = max(hypot(d.truth.vx, d.truth.vy));

check_gate(maxLateral <= LIM_LATERAL_MPS2 + 1e-9, ...
    sprintf('Gia tốc ngang %.4f m/s^2 > %.2f m/s^2.', maxLateral, LIM_LATERAL_MPS2));
check_gate(maxAccel <= LIM_ACCEL_MPS2 + 1e-9, ...
    sprintf('Gia tốc tăng tốc %.4f m/s^2 > %.2f m/s^2.', maxAccel, LIM_ACCEL_MPS2));
check_gate(maxBrake <= LIM_BRAKE_MPS2 + 1e-9, ...
    sprintf('Gia tốc phanh %.4f m/s^2 > %.2f m/s^2.', maxBrake, LIM_BRAKE_MPS2));
check_gate(maxOmega <= LIM_OMEGA_ABS + 1e-9, ...
    sprintf('Tốc độ quay %.4f rad/s > %.2f rad/s.', maxOmega, LIM_OMEGA_ABS));
check_gate(maxSpeed <= LIM_SPEED_MPS + 1e-9, ...
    sprintf('Tốc độ %.4f m/s > %.2f m/s.', maxSpeed, LIM_SPEED_MPS));

% ---- 5. Thời gian ----
imuDtErr = max(abs(diff(d.imu.t) - 1 / cfg.imu_hz));
check_gate(imuDtErr <= 1e-9, ...
    sprintf('Chu kỳ IMU không đều (lệch tối đa %.3g s).', imuDtErr));

gpsInside = all(tPhys >= d.imu.t(1) - 1e-9 & tPhys <= d.imu.t(end) + 1e-9);
check_gate(gpsInside, ...
    sprintf('Có dấu thời gian GPS (đã trừ trễ) nằm ngoài khoảng IMU [%.3f, %.3f] s.', d.imu.t(1), d.imu.t(end)));

outageViolations = 0;
if events.gps.outage.enabled
    w = events.gps.outage.window_phys_s;
    outageViolations = sum(tPhys >= w(1) - 1e-9 & tPhys <= w(2) + 1e-9);
    check_gate(outageViolations == 0, ...
        sprintf('Có %d mẫu GPS rơi vào cửa sổ mất sóng [%.2f, %.2f] s (thời gian vật lý).', ...
        outageViolations, w(1), w(2)));
end

initFixes5s = sum(tPhys <= 5.0 + 1e-9);
check_gate(initFixes5s >= LIM_INIT_FIXES_5S, ...
    sprintf('Chỉ có %d mẫu GPS trong 5 s đầu (< %d).', initFixes5s, LIM_INIT_FIXES_5S));

dropShare = 0;
if events.gps.dropped.enabled
    dropShare = events.gps.dropped.dropped_count / events.gps.scheduled_outside_outage_count;
    check_gate(dropShare >= LIM_DROP_RANGE(1) && dropShare <= LIM_DROP_RANGE(2), ...
        sprintf('Tỉ lệ rớt GPS = %.2f %% nằm ngoài [5, 15] %%.', 100 * dropShare));
end

% ---- 6. Báo cáo thống kê sai số GPS hẻm đô thị (không phải cổng chặn) ----
totalGpsErr = hypot(d.gps.x - tx, d.gps.y - ty);
canyonReport = struct( ...
    'applicable', ismember(cfg.name, {'urban_canyon', 'combined'}), ...
    'mean_m',     mean(totalGpsErr), ...
    'std_m',      std(totalGpsErr, 0), ...
    'max_m',      max(totalGpsErr), ...
    'bai_canyon1_ref', struct('mean_m', 6.23, 'std_m', 7.31, 'max_m', 38.53));

% ---- Tổng hợp kết quả ----
report = struct( ...
    'scenario', cfg.name, ...
    'ok', isempty(failures), ...
    'closed_loop', struct( ...
        'max_pos_err_m',     closedPosMax, ...
        'limit_pos_m',       LIM_CLOSED_POS_M, ...
        'max_heading_err_deg', closedHdgMax, ...
        'limit_heading_deg', LIM_CLOSED_HDG_DEG), ...
    'truth_consistency', struct( ...
        'vel_rms_mps',       velRms, ...
        'limit_vel_rms_mps', LIM_VEL_RMS_MPS, ...
        'omega_rms_radps',   omegaRms, ...
        'limit_omega_rms_radps', LIM_OMEGA_RMS), ...
    'noise', struct( ...
        'imu_ax_std',        stdAx, ...
        'imu_ay_std',        stdAy, ...
        'imu_accel_decl',    declA, ...
        'imu_ax_rel_err',    relAx, ...
        'imu_ay_rel_err',    relAy, ...
        'imu_gyro_std',      stdGyro, ...
        'imu_gyro_decl',     declG, ...
        'imu_gyro_rel_err',  relGyro, ...
        'imu_rel_limit',     LIM_IMU_NOISE_REL, ...
        'gps_x_std_m',       stdGpsX, ...
        'gps_y_std_m',       stdGpsY, ...
        'gps_decl_sigma_m',  declGps, ...
        'gps_ref_sigma_m',   REF_GPS_SIGMA_M, ...
        'gps_x_rel_err_ref', relGpsXRef, ...
        'gps_y_rel_err_ref', relGpsYRef, ...
        'gps_rel_limit',     LIM_GPS_NOISE_REL), ...
    'dynamics', struct( ...
        'max_lateral_mps2',  maxLateral, ...
        'limit_lateral_mps2', LIM_LATERAL_MPS2, ...
        'max_accel_mps2',    maxAccel, ...
        'limit_accel_mps2',  LIM_ACCEL_MPS2, ...
        'max_braking_mps2',  maxBrake, ...
        'limit_braking_mps2', LIM_BRAKE_MPS2, ...
        'max_abs_omega_radps', maxOmega, ...
        'limit_omega_radps', LIM_OMEGA_ABS, ...
        'max_speed_mps',     maxSpeed, ...
        'limit_speed_mps',   LIM_SPEED_MPS), ...
    'timing', struct( ...
        'read_warnings_count', numel(d.warnings), ...
        'imu_dt_max_err_s',    imuDtErr, ...
        'gps_phys_inside_imu', gpsInside, ...
        'gps_declared_delay_s', declDelay, ...
        'outage_violations',   outageViolations, ...
        'initial_fixes_5s',    initFixes5s, ...
        'dropped_share',       dropShare, ...
        'dropped_enabled',     logical(events.gps.dropped.enabled)), ...
    'canyon_error_stats', canyonReport);

if ~isempty(failures)
    error('check_challenge_2d:failed', ...
        'Tự kiểm tra thất bại cho "%s":\n  - %s', cfg.name, strjoin(failures, sprintf('\n  - ')));
end
end

function [biasAx, biasAy, biasGyro] = realised_imu_bias(events, realised, N, dt)
% Lấy độ lệch IMU thực tế (từ biến bộ nhớ nếu có, hoặc tái tạo đúng từ seed trong events.json).
if ~isempty(realised) && isfield(realised, 'imu')
    biasAx   = realised.imu.bias_ax(:);
    biasAy   = realised.imu.bias_ay(:);
    biasGyro = realised.imu.bias_gyro(:);
    return
end

cb = events.imu.constant_bias;
gd = events.imu.gyro_drift;
biasAx = cb.ax_mps2 * ones(N, 1);
biasAy = cb.ay_mps2 * ones(N, 1);

drift = zeros(N, 1);
if gd.enabled
    sDrift = RandStream('mt19937ar', 'Seed', gd.stream_seed);
    z = randn(sDrift, N, 1);
    phi = exp(-dt / gd.tau_s);
    scale = gd.sigma_radps * sqrt(1 - phi^2);
    drift(1) = gd.sigma_radps * z(1);
    for k = 2:N
        drift(k) = phi * drift(k - 1) + scale * z(k);
    end
end
biasGyro = cb.gyro_radps + drift;
end

function obj = read_json(path)
if ~isfile(path)
    error('check_challenge_2d:missingFile', 'Thiếu file %s.', path);
end
obj = jsondecode(erase(fileread(path, 'Encoding', 'UTF-8'), char(65279)));
end
