function data = read_dataset_2d(folder)
%READ_DATASET_2D  Đọc một thư mục dữ liệu và kiểm tra xem có dùng được không.
%   Cần imu.csv và gps.csv. ground_truth.csv và metadata.json không bắt buộc:
%   thiếu đường thật thì vẫn chạy được, chỉ không chấm điểm được.

% metadata.json được đọc trước vì có thể khai báo độ trễ của GPS.
[rawMeta, hasMeta] = load_meta(fullfile(folder, 'metadata.json'));
notes = {};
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
[data.gps.t, notes] = remove_gps_delay(data.gps.t, rawMeta, notes);
check_match(data.imu.t, data.gps.t);
% <<< doc-du-lieu

notes = note_snap(data.imu.t, data.gps.t, notes);
[data.meta, data.warnings, notes] = read_meta(rawMeta, hasMeta, data, notes);
data.notes = notes;
end

function [t, notes] = remove_gps_delay(t, meta, notes)
% Độ trễ GPS đã khai báo (gps_time_offset_s): số đo GPS đến muộn chừng đó, nên trừ đi.
key = 'gps_time_offset_s';
if isfield(meta, key)
    value = meta.(key);
elseif isfield(meta, 'timing') && isstruct(meta.timing) && isscalar(meta.timing) && isfield(meta.timing, key)
    value = meta.timing.(key);
else
    return
end
if ~isnumeric(value) || ~isscalar(value) || ~isfinite(value) || abs(value) > 1
    error('metadata.json: "%s" phải là một số giây, không quá 1 giây.', key);
end
if value ~= 0
    t = t - value;
    notes{end+1} = sprintf('Trừ độ trễ GPS đã khai báo "%s" = %g s khỏi thời gian GPS.', key, value);
end
end

function notes = note_snap(ti, tg, notes)
% Số đo GPS không nằm đúng trên lưới IMU thì được gắn vào mẫu IMU gần nhất.
near = interp1(ti, ti, tg, 'nearest', 'extrap');
far = max(abs(near - tg));
if far > 1e-9
    notes{end+1} = sprintf(['Thời gian GPS lệch khỏi lưới IMU tối đa %.3g ms: ' ...
        'mỗi số đo GPS được gắn vào mẫu IMU gần nhất.'], far*1000);
end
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

function [meta, found] = load_meta(path)
% Đọc metadata.json thành struct. Không có file thì trả về struct tên mặc định.
found = isfile(path);
meta = struct('name', 'du-lieu-tai-len');
if found
    try
        meta = jsondecode(erase(fileread(path, 'Encoding', 'UTF-8'), char(65279)));
    catch
        error('File metadata.json không đúng định dạng JSON.');
    end
    if ~isstruct(meta) || ~isscalar(meta)
        error('File metadata.json phải là một đối tượng JSON.');
    end
end
end

function [meta, warnings, notes] = read_meta(meta, found, data, notes)
% Thiếu độ nhiễu nào thì dùng giá trị mặc định và ghi cảnh báo.
% Thứ tự tìm: khóa của nhóm, mật độ nhiễu, khóa của các nhóm khác (ghi vào notes), mặc định.
warnings = {};
if ~found
    warnings{end+1} = 'Không có metadata.json: dùng độ nhiễu mặc định.';
end

cfg = default_config_2d();
imuHz = 1 / median(diff(data.imu.t));
if ~isfield(meta, 'sampling_rate')
    meta.sampling_rate = struct('imu_hz', imuHz, 'gps_hz', 1 / median(diff(data.gps.t)));
end
if ~isfield(meta, 'noise')
    meta.noise = struct();
elseif ~isstruct(meta.noise) || ~isscalar(meta.noise)
    error('metadata.json: "noise" phải là một đối tượng JSON (không phải danh sách hay số).');
end
defaults = struct( ...
    'accel_sigma', cfg.noise.accel_noise_density*sqrt(imuHz), ...
    'gyro_sigma',  cfg.noise.gyro_noise_density*sqrt(imuHz), ...
    'gps_sigma',   cfg.noise.gps_sigma);
other = struct('accel_sigma', 'accel_noise_std', 'gyro_sigma', 'gyro_noise_std', ...
               'gps_sigma', 'gps_noise_std');
meaning = struct('accel_sigma', 'độ lệch chuẩn gia tốc mỗi mẫu', ...
                 'gyro_sigma', 'độ lệch chuẩn tốc độ quay mỗi mẫu', ...
                 'gps_sigma', 'độ lệch chuẩn GPS mỗi trục');
names = fieldnames(defaults);
for k = 1:numel(names)
    name = names{k};
    density = strrep(name, 'sigma', 'noise_density');
    if ~isfield(meta.noise, name) && isfield(meta.noise, density)
        meta.noise.(name) = meta.noise.(density) * sqrt(imuHz);
    end
    key = other.(name);
    if ~isfield(meta.noise, name) && isfield(meta, key)
        [value, warn] = other_key_value(meta.(key), key, strcmp(name, 'gps_sigma'));
        meta.noise.(name) = value;
        if ~isempty(warn), warnings{end+1} = warn; end %#ok<AGROW>
        notes{end+1} = sprintf('Đọc "%s" làm %s: %g', key, meaning.(name), value); %#ok<AGROW>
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

function [value, warn] = other_key_value(raw, key, allowVector)
% Giá trị của khóa nhóm khác: một số; riêng GPS được là vectơ sai số theo các trục.
% Kiểm tra dạng, hữu hạn, không âm trên giá trị gốc, trước khi lấy căn trung bình bình phương.
warn = '';
if ~isnumeric(raw) || isempty(raw) || any(~isfinite(raw(:))) || any(raw(:) < 0) || ...
        ~(isscalar(raw) || (allowVector && isvector(raw)))
    error('metadata.json: "%s" phải là một số dương.', key);
end
if isscalar(raw)
    value = raw;
else
    % vectơ: lấy căn của trung bình bình phương hai giá trị đầu (trục x và y)
    if numel(raw) < 2
        value = raw(1);
        return
    end
    a = raw(1); b = raw(2);
    value = sqrt(mean([a b].^2));
    if abs(a - b) > 0.1*max(a, b)
        warn = sprintf('metadata.json: "%s" có hai trục x, y chênh nhau quá 10 %%: dùng căn trung bình bình phương.', key);
    end
end
end
