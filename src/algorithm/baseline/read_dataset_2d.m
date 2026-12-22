function data = read_dataset_2d(folder)
%READ_DATASET_2D  Đọc một thư mục dữ liệu và kiểm tra xem có dùng được không.
%   Cần imu.csv và gps.csv. ground_truth.csv và metadata.json không bắt buộc:
%   thiếu đường thật thì vẫn chạy được, chỉ không chấm điểm được.

% >>> doc-du-lieu
% Đọc hai file đo. Cột được tìm theo tên, không theo vị trí.
data.imu = read_csv_2d(fullfile(folder, 'imu.csv'), {'t','ax','ay','gyro'});
data.gps = read_csv_2d(fullfile(folder, 'gps.csv'), {'t','x','y'});
% Đường thật chỉ dùng để chấm điểm ở bước cuối.
data.truth = [];
truthFile = fullfile(folder, 'ground_truth.csv');
if isfile(truthFile)
    data.truth = read_csv_2d(truthFile, {'t','x','y','vx','vy','theta','omega'});
    check_time(data.truth.t, 'ground_truth.csv');
end
check_time(data.imu.t, 'imu.csv');
check_time(data.gps.t, 'gps.csv');
check_match(data.imu.t, data.gps.t);
% <<< doc-du-lieu

[data.meta, data.warnings] = read_meta(fullfile(folder, 'metadata.json'), data);
end

function check_time(t, file)
% Thời gian phải tăng dần, không lặp.
bad = find(diff(t) <= 0, 1);
if ~isempty(bad)
    error('File %s: thời gian không tăng dần ở mẫu thứ %d.', file, bad + 1);
end
end

function check_match(ti, tg)
% Mỗi lần đo GPS phải trùng (gần đúng) với một mẫu IMU.
if numel(tg) < 3
    error('Cần ít nhất 3 điểm GPS, file gps.csv chỉ có %d.', numel(tg));
end
if numel(ti) < 2
    error('File imu.csv có quá ít mẫu.');
end
half = median(diff(ti)) / 2;
if tg(1) < ti(1) - half || tg(end) > ti(end) + half
    error('Số đo IMU không phủ hết thời gian có GPS (IMU từ %g đến %g s, GPS từ %g đến %g s).', ...
        ti(1), ti(end), tg(1), tg(end));
end
near = interp1(ti, ti, tg, 'nearest', 'extrap');
bad = find(abs(near - tg) > half + 1e-9, 1);
if ~isempty(bad)
    error('Lần đo GPS lúc %g s cách mọi mẫu IMU quá nửa chu kỳ IMU.', tg(bad));
end
if any(diff(near) == 0)
    error('Hai lần đo GPS rơi vào cùng một mẫu IMU.');
end
end

function [meta, warnings] = read_meta(path, data)
% Đọc metadata.json. Thiếu độ nhiễu nào thì dùng giá trị mặc định và ghi cảnh báo.
warnings = {};
meta = struct('name', 'du-lieu-tai-len');
if isfile(path)
    try
        meta = jsondecode(erase(fileread(path, 'Encoding', 'UTF-8'), char(65279)));
    catch
        error('File metadata.json không đúng định dạng JSON.');
    end
    if ~isstruct(meta) || ~isscalar(meta)
        error('File metadata.json phải là một đối tượng JSON.');
    end
else
    warnings{end+1} = 'Không có metadata.json: dùng độ nhiễu mặc định.';
end

cfg = default_config_2d();
imuHz = 1 / median(diff(data.imu.t));
if ~isfield(meta, 'sampling_rate')
    meta.sampling_rate = struct('imu_hz', imuHz, 'gps_hz', 1 / median(diff(data.gps.t)));
end
if ~isfield(meta, 'noise') || ~isstruct(meta.noise)
    meta.noise = struct();
end
defaults = struct( ...
    'accel_sigma', cfg.noise.accel_noise_density*sqrt(imuHz), ...
    'gyro_sigma',  cfg.noise.gyro_noise_density*sqrt(imuHz), ...
    'gps_sigma',   cfg.noise.gps_sigma);
names = fieldnames(defaults);
for k = 1:numel(names)
    name = names{k};
    density = strrep(name, 'sigma', 'noise_density');
    if ~isfield(meta.noise, name) && isfield(meta.noise, density)
        meta.noise.(name) = meta.noise.(density) * sqrt(imuHz);
    end
    if ~isfield(meta.noise, name)
        meta.noise.(name) = defaults.(name);
        warnings{end+1} = sprintf('metadata.json không có "%s": dùng giá trị mặc định %.4g.', ...
            name, defaults.(name)); %#ok<AGROW>
    end
    value = meta.noise.(name);
    if ~isnumeric(value) || ~isscalar(value) || ~isfinite(value) || value < 0
        error('metadata.json: "%s" phải là một số dương.', name);
    end
    if value == 0      % dữ liệu không nhiễu: thuật toán vẫn cần một số khác 0
        lowest = struct('accel_sigma', 1e-3, 'gyro_sigma', 2e-5, 'gps_sigma', 0.01);
        meta.noise.(name) = lowest.(name);
        warnings{end+1} = sprintf('metadata.json ghi "%s" bằng 0: dùng mức tối thiểu %g.', ...
            name, lowest.(name)); %#ok<AGROW>
    end
end
end
