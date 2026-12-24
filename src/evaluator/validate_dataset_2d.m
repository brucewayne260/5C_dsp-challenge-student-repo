function report = validate_dataset_2d(folder)
%VALIDATE_DATASET_2D  Kiểm tra một thư mục dữ liệu 2D có hợp lý về vật lý không.
%   report = validate_dataset_2d(folder)
%   report.checks: mảng struct, mỗi kiểm tra có name, level ('pass'|'warn'|'fail'),
%   value (số đo được), limit (ngưỡng) và note (giải thích tiếng Việt).
%   report.ok = true khi không có kiểm tra nào 'fail'. report.summary: một dòng tóm tắt.
%
%   Chỉ báo lỗi (error) khi thiếu hoặc không đọc được imu.csv, gps.csv. Nội dung hỏng
%   (thiếu cột, NaN, thời gian lùi, file rỗng...) cho ra một kiểm tra 'fail' có tên.
%   Hàm không rẽ nhánh theo tên bộ dữ liệu: chỉ xét sự nhất quán vật lý.
%   Kết quả kiểm tra không được dùng để chọn tuỳ chọn hay giá trị đầu của thuật toán.

% ---- Các ngưỡng, mỗi ngưỡng một dòng lý do ----
G = 9.81;                      % gia tốc trọng trường (m/s^2)
ACCEL_LIMIT = 2*G;             % xe chạy đường không vượt 2 g
GYRO_LIMIT = 3;                % rad/s, xe không quay nhanh hơn thế (khoảng 170 độ/s)
IMU_HZ = [10 1000];            % tần số IMU hợp lý
GPS_HZ = [0.1 20];             % tần số GPS hợp lý
PERIOD_TOLERANCE = 0.01;       % chu kỳ IMU lệch tối đa 1 % so với trung vị
JUMP_SPEED = 70;               % m/s: GPS nhảy nhanh hơn thế là số đọc sai (252 km/h)
MAX_DELAY = 1;                 % s: độ trễ GPS khai báo tối đa (cùng giới hạn với bộ đọc)
VELOCITY_ABS = 0.05;           % m/s: sai số nhỏ nhất cho phép giữa đạo hàm vị trí và vận tốc
VELOCITY_REL = 0.02;           % 2 % tốc độ trung bình bình phương
HEADING_DEG = 2;               % độ: hướng xe so với hướng vận tốc
HEADING_MIN_SPEED = 0.5;       % m/s: dưới tốc độ này hướng vận tốc không xác định
OMEGA_TOL = 0.02;              % rad/s: tốc độ quay thật so với đạo hàm của theta
NOISE_PASS = 3;                % độ lệch chuẩn phần dư IMU tới 3 lần mức khai báo là đạt
NOISE_WARN = 10;               % tới 10 lần là cảnh báo, hơn nữa là lỗi
GPS_RATIO = [0.5 2];           % độ rộng nhiễu GPS đo được so với khai báo
TIME_MATCH = 1e-6;             % s: thời gian đường thật phải trùng thời gian IMU
SNAP_EPS = 1e-9;               % s: sai số làm tròn khi tính khoảng cách tới mẫu IMU

report = struct('folder', folder, 'checks', struct('name', {}, 'level', {}, 'value', {}, ...
    'limit', {}, 'note', {}), 'ok', true, 'summary', '', 'delay_s', 0);

% ---- Đọc file: chỉ thiếu file hoặc không đọc được mới báo lỗi ----
imu = load_table(fullfile(folder, 'imu.csv'), {'t','ax','ay','gyro'});
gps = load_table(fullfile(folder, 'gps.csv'), {'t','x','y'});
truthFile = fullfile(folder, 'ground_truth.csv');
hasTruth = isfile(truthFile);
truth = [];
if hasTruth
    try
        truth = load_table(truthFile, {'t','x','y','vx','vy','theta','omega'});
    catch err
        add('truth_file', 'fail', [], [], ['Không đọc được ground_truth.csv: ' err.message]);
        hasTruth = false;
    end
end
[meta, metaState] = load_meta(fullfile(folder, 'metadata.json'));

% ---- Kiểm tra từng file ----
imuOk = check_table('imu', imu, {'t','ax','ay','gyro'});
gpsOk = check_table('gps', gps, {'t','x','y'});
if gps.rows < 3
    add('gps_count', 'fail', gps.rows, 3, 'Cần ít nhất 3 điểm GPS.');
    gpsOk.time = false;
end

% ---- Độ trễ GPS đã khai báo, rồi thời gian GPS đã sửa ----
delay = 0;
[delayValue, delayState] = declared_delay(meta);
if delayState == "none"
    % không khai báo: không làm gì
elseif delayState == "bad" || abs(delayValue) > MAX_DELAY
    add('gps_delay', 'fail', delayValue, MAX_DELAY, ...
        'gps_time_offset_s phải là một số giây, không quá 1 giây.');
else
    delay = delayValue;
    add('gps_delay', 'pass', delay, MAX_DELAY, 'Đã khai báo độ trễ GPS; thời gian GPS được trừ đi trước khi kiểm.');
end
report.delay_s = delay;
gpsT = [];
if gpsOk.time, gpsT = gps.t - delay; end

% ---- Chu kỳ và tần số ----
if imuOk.time
    dt = diff(imu.t);
    medianDt = median(dt);
    irregular = max(abs(dt - medianDt)) / medianDt;
    add('imu_period_regular', level(irregular <= PERIOD_TOLERANCE, 'warn'), irregular, PERIOD_TOLERANCE, ...
        'Chu kỳ IMU lệch lớn nhất so với trung vị (tỉ lệ).');
    hz = 1 / medianDt;
    add('imu_rate_hz', level(hz >= IMU_HZ(1) && hz <= IMU_HZ(2), 'fail'), hz, IMU_HZ, 'Tần số IMU (Hz).');
end
if gpsOk.time
    hz = 1 / median(diff(gpsT));
    add('gps_rate_hz', level(hz >= GPS_HZ(1) && hz <= GPS_HZ(2), 'fail'), hz, GPS_HZ, 'Tần số GPS (Hz).');
end

% ---- GPS nằm trong thời gian IMU (dùng thời gian đã sửa độ trễ) ----
if imuOk.time && gpsOk.time
    half = median(diff(imu.t)) / 2;
    inside = gpsT(1) >= imu.t(1) - half && gpsT(end) <= imu.t(end) + half;
    add('gps_inside_imu_span', level(inside, 'fail'), [gpsT(1) gpsT(end)], [imu.t(1) imu.t(end)], ...
        'Thời gian GPS (sau khi trừ độ trễ) phải nằm trong thời gian của IMU.');
    if inside
        index = interp1(imu.t, (1:numel(imu.t))', gpsT, 'nearest', 'extrap');
        snap = max(abs(imu.t(index) - gpsT));
        add('gps_snap_ms', 'pass', snap*1000, half*1000, ...
            'Khoảng cách lớn nhất từ một lần đo GPS tới mẫu IMU gần nhất (ms); số đo được gắn vào mẫu đó.');
        add('gps_distinct_samples', level(all(diff(index) ~= 0), 'fail'), sum(diff(index) == 0), 0, ...
            'Số cặp GPS liên tiếp rơi vào cùng một mẫu IMU.');
    end
end

% ---- Độ lớn của số đo IMU ----
if imuOk.values
    peak = max(max(abs(imu.ax)), max(abs(imu.ay)));
    add('imu_accel_limit', level(peak <= ACCEL_LIMIT, 'fail'), peak, ACCEL_LIMIT, ...
        'Gia tốc lớn nhất của IMU (m/s^2); xe không vượt 2 g.');
    peak = max(abs(imu.gyro));
    add('imu_gyro_limit', level(peak <= GYRO_LIMIT, 'fail'), peak, GYRO_LIMIT, ...
        'Tốc độ quay lớn nhất của IMU (rad/s).');
end

% ---- Bước nhảy của GPS: số đọc sai là lỗi thực tế, chỉ cảnh báo ----
if gpsOk.time && gpsOk.values
    speed = hypot(diff(gps.x), diff(gps.y)) ./ diff(gpsT);
    jumps = sum(speed > JUMP_SPEED);
    add('gps_jumps', level(jumps == 0, 'warn'), jumps, JUMP_SPEED, ...
        'Số bước nhảy GPS có tốc độ trung bình vượt giới hạn (m/s); đây là số đọc sai, không phải dữ liệu hỏng.');
end

% ---- Mức nhiễu khai báo ----
imuHz = NaN;
if imuOk.time, imuHz = 1 / median(diff(imu.t)); end
declared = declared_noise(meta, imuHz);
if metaState == "bad"
    add('noise_declared', 'fail', [], [], 'metadata.json không đúng định dạng JSON.');
elseif ~isempty(declared.invalid)
    add('noise_declared', 'fail', [], [], ['Mức nhiễu không phải số dương: ' strjoin(declared.invalid, ', ') '.']);
elseif ~isempty(declared.missing)
    add('noise_declared', 'warn', [], [], ['Chưa khai báo mức nhiễu: ' strjoin(declared.missing, ', ') ...
        '. Thuật toán sẽ dùng giá trị mặc định.']);
else
    add('noise_declared', 'pass', [declared.accel declared.gyro declared.gps], [], ...
        'Đã khai báo đủ mức nhiễu gia tốc, tốc độ quay và GPS.');
end

% ---- Kiểm tra với đường thật ----
if hasTruth
    check_truth();
end

report.ok = ~any(strcmp({report.checks.level}, 'fail'));
levels = {report.checks.level};
report.summary = sprintf('%s: %d kiểm tra đạt, %d cảnh báo, %d lỗi.', ...
    ternary(report.ok, 'Dữ liệu hợp lệ', 'Dữ liệu KHÔNG hợp lệ'), ...
    sum(strcmp(levels, 'pass')), sum(strcmp(levels, 'warn')), sum(strcmp(levels, 'fail')));

% ================= hàm lồng =================
    function add(name, lvl, value, limit, note)
        report.checks(end+1) = struct('name', name, 'level', lvl, 'value', {value}, ...
            'limit', {limit}, 'note', note);
    end

    function ok = check_table(prefix, table, names)
        % Cột, ô số, hữu hạn, thời gian tăng. Trả về cờ cho các kiểm tra sau.
        ok = struct('time', false, 'values', false);
        if table.rows < 2
            add([prefix '_rows'], 'fail', table.rows, 2, 'File không có đủ dòng dữ liệu (cần ít nhất 2).');
            return
        end
        if ~isempty(table.missing)
            add([prefix '_columns'], 'fail', [], [], ['Thiếu hoặc lặp cột: ' strjoin(table.missing, ', ') '.']);
            return
        end
        add([prefix '_columns'], 'pass', [], [], 'Có đủ các cột.');
        if table.badRows > 0
            add([prefix '_format'], 'fail', table.badRows, 0, 'Số dòng có số ô khác số cột.');
            return
        end
        bad = 0;
        for c = 1:numel(names), bad = bad + sum(~isfinite(table.(names{c}))); end
        add([prefix '_finite'], level(bad == 0, 'fail'), bad, 0, 'Số ô không phải số hữu hạn (NaN, Inf, chữ).');
        if bad > 0, return, end
        ok.values = true;
        back = find(diff(table.t) <= 0, 1);
        add([prefix '_time_increasing'], level(isempty(back), 'fail'), back, [], ...
            'Thời gian phải tăng nghiêm ngặt; giá trị là mẫu đầu tiên không tăng (rỗng nếu đạt).');
        ok.time = isempty(back);
    end

    function check_truth()
        names = {'t','x','y','vx','vy','theta','omega'};
        ok = check_table('truth', truth, names);
        if ~ok.time || ~imuOk.time, return, end
        same = truth.rows == imu.rows;
        add('truth_length', level(same, 'fail'), truth.rows, imu.rows, ...
            'Đường thật phải có cùng số dòng với IMU.');
        if ~same, return, end
        offset = max(abs(truth.t - imu.t));
        add('truth_time_match', level(offset <= TIME_MATCH, 'fail'), offset, TIME_MATCH, ...
            'Đường thật phải cùng thời điểm với IMU (s).');
        if offset > TIME_MATCH || truth.rows < 4, return, end
        t = truth.t;
        inner = 2:numel(t)-1;                       % bỏ hai đầu: đạo hàm lệch một phía kém chính xác
        dx = gradient(truth.x, t); dy = gradient(truth.y, t);
        rmsSpeed = sqrt(mean(truth.vx.^2 + truth.vy.^2));
        tol = max(VELOCITY_ABS, VELOCITY_REL*rmsSpeed);
        err = sqrt(mean((dx(inner) - truth.vx(inner)).^2 + (dy(inner) - truth.vy(inner)).^2));
        add('truth_velocity_vs_position', level(err <= tol, 'fail'), err, tol, ...
            'RMS (m/s) giữa đạo hàm của vị trí và vận tốc ghi trong đường thật.');

        speed = hypot(truth.vx, truth.vy);
        moving = speed > HEADING_MIN_SPEED;
        if any(moving)
            d = atan2(sin(truth.theta(moving) - atan2(truth.vy(moving), truth.vx(moving))), ...
                      cos(truth.theta(moving) - atan2(truth.vy(moving), truth.vx(moving))));
            err = rad2deg(sqrt(mean(d.^2)));
            add('truth_heading_vs_velocity', level(err <= HEADING_DEG, 'warn'), err, HEADING_DEG, ...
                'RMS (độ) giữa theta và hướng của vận tốc, khi tốc độ trên 0.5 m/s.');
        else
            add('truth_heading_vs_velocity', 'pass', [], HEADING_DEG, 'Không có đoạn nào xe chạy nhanh hơn 0.5 m/s.');
        end

        rate = gradient(unwrap(truth.theta), t);
        err = sqrt(mean((rate(inner) - truth.omega(inner)).^2));
        add('truth_omega_vs_theta', level(err <= OMEGA_TOL, 'fail'), err, OMEGA_TOL, ...
            'RMS (rad/s) giữa omega và đạo hàm của theta.');

        % IMU so với giá trị suy ra từ đường thật (gia tốc quay về trục xe)
        awx = gradient(truth.vx, t); awy = gradient(truth.vy, t);
        axp =  cos(truth.theta).*awx + sin(truth.theta).*awy;
        ayp = -sin(truth.theta).*awx + cos(truth.theta).*awy;
        pairs = {'ax', imu.ax(inner) - axp(inner), declared.accel; ...
                 'ay', imu.ay(inner) - ayp(inner), declared.accel; ...
                 'gyro', imu.gyro(inner) - truth.omega(inner), declared.gyro};
        for p = 1:size(pairs, 1)
            r = pairs{p,2}; sigma = pairs{p,3};
            add(['imu_' pairs{p,1} '_residual_mean'], 'pass', mean(r), [], ...
                'Trung bình phần dư IMU - đường thật; chỉ báo cáo (độ lệch không đổi là lỗi thực tế).');
            s = std(r);
            if isfinite(sigma) && sigma > 0
                ratio = s / sigma;
                lvl = 'fail';
                if ratio <= NOISE_PASS, lvl = 'pass'; elseif ratio <= NOISE_WARN, lvl = 'warn'; end
                add(['imu_' pairs{p,1} '_residual_std'], lvl, s, [NOISE_PASS NOISE_WARN]*sigma, ...
                    sprintf('Độ lệch chuẩn phần dư IMU = %.3g lần mức khai báo; đạt nếu tới %g lần, cảnh báo tới %g lần.', ...
                    ratio, NOISE_PASS, NOISE_WARN));
            else
                add(['imu_' pairs{p,1} '_residual_std'], 'pass', s, [], ...
                    'Chưa khai báo mức nhiễu nên chỉ báo cáo độ lệch chuẩn phần dư.');
            end
        end

        % GPS so với đường thật tại thời điểm GPS (đã trừ độ trễ)
        if gpsOk.time && gpsOk.values
            tx = interp1(truth.t, truth.x, gpsT); ty = interp1(truth.t, truth.y, gpsT);
            use = isfinite(tx) & isfinite(ty);
            if sum(use) < 3
                add('gps_vs_truth', 'warn', sum(use), 3, 'Quá ít điểm GPS nằm trong thời gian của đường thật.');
            else
                rx = gps.x(use) - tx(use); ry = gps.y(use) - ty(use);
                spread = [1.4826*median(abs(rx - median(rx))), 1.4826*median(abs(ry - median(ry)))];
                if isfinite(declared.gps) && declared.gps > 0
                    ratio = spread / declared.gps;
                    good = all(ratio >= GPS_RATIO(1) & ratio <= GPS_RATIO(2));
                    add('gps_vs_truth', level(good, 'warn'), spread, declared.gps*GPS_RATIO, ...
                        sprintf('Độ rộng nhiễu GPS vững (1.4826 MAD) theo x, y so với mức khai báo: %.3g và %.3g lần.', ratio));
                else
                    add('gps_vs_truth', 'pass', spread, [], 'Chưa khai báo mức nhiễu GPS nên chỉ báo cáo độ rộng nhiễu.');
                end
            end
        end
    end
end

function lvl = level(good, bad)
% 'pass' nếu đạt, ngược lại là mức đã cho ('warn' hoặc 'fail').
if good, lvl = 'pass'; else, lvl = bad; end
end

function out = ternary(cond, a, b)
if cond, out = a; else, out = b; end
end

function table = load_table(path, names)
% Đọc CSV rộng rãi: không báo lỗi vì nội dung. Chỉ báo lỗi khi thiếu hoặc không đọc được file.
[~, base, ext] = fileparts(path);
file = [base ext];
if ~isfile(path)
    error('Thiếu file %s.', file);
end
try
    text = string(fileread(path, 'Encoding', 'UTF-8'));
catch err
    error('Không đọc được file %s: %s', file, err.message);
end
text = erase(text, char(65279));
lines = strip(splitlines(text));
lines = lines(lines ~= "");
table = struct('rows', 0, 'missing', {names}, 'badRows', 0);
for c = 1:numel(names), table.(names{c}) = zeros(0, 1); end
if isempty(lines), return, end
header = strip(erase(split(lines(1), ','), '"'));
body = lines(2:end);
table.rows = numel(body);
table.missing = {};
columns = zeros(1, numel(names));
for c = 1:numel(names)
    found = find(header == names{c});
    if numel(found) ~= 1
        table.missing{end+1} = names{c};
    else
        columns(c) = found;
    end
end
if table.rows == 0 || ~isempty(table.missing), return, end
cells = NaN(table.rows, numel(header));
for r = 1:table.rows
    parts = split(body(r), ',');
    if numel(parts) ~= numel(header)
        table.badRows = table.badRows + 1;       % cả dòng thành NaN, giữ nguyên thứ tự dòng
        continue
    end
    values = str2double(parts);
    values(imag(values) ~= 0) = NaN;
    cells(r, :) = real(values).';
end
for c = 1:numel(names)
    table.(names{c}) = cells(:, columns(c));
end
end

function [meta, state] = load_meta(path)
% state: "missing", "ok" hoặc "bad" (không phải JSON hay không phải đối tượng).
meta = struct();
state = "missing";
if ~isfile(path), return, end
try
    meta = jsondecode(erase(fileread(path, 'Encoding', 'UTF-8'), char(65279)));
    state = "ok";
    if ~isstruct(meta) || ~isscalar(meta), error('x'); end
catch
    meta = struct();
    state = "bad";
end
end

function [value, state] = declared_delay(meta)
% state: "none" (không khai báo), "ok" hoặc "bad". Cùng khóa với bộ đọc.
key = 'gps_time_offset_s';
value = 0; state = "none";
if isfield(meta, key)
    raw = meta.(key);
elseif isfield(meta, 'timing') && isstruct(meta.timing) && isscalar(meta.timing) && isfield(meta.timing, key)
    raw = meta.timing.(key);
else
    return
end
if isnumeric(raw) && isscalar(raw) && isfinite(raw)
    value = raw; state = "ok";
else
    state = "bad";
end
end

function out = declared_noise(meta, imuHz)
% Mức nhiễu mỗi mẫu đã khai báo. Cùng thứ tự và cùng luật chấp nhận với read_dataset_2d:
% khóa của nhóm, mật độ nhiễu, khóa của nhóm khác. "noise" phải là một đối tượng.
% Khóa nhóm khác: một số; riêng GPS được là vectơ. Kiểm tra giá trị gốc trước khi lấy RMS.
out = struct('accel', NaN, 'gyro', NaN, 'gps', NaN, 'missing', {{}}, 'invalid', {{}});
names = {'accel_sigma', 'gyro_sigma', 'gps_sigma'};
fields = {'accel', 'gyro', 'gps'};
other = {'accel_noise_std', 'gyro_noise_std', 'gps_noise_std'};
noise = struct();
if isfield(meta, 'noise')
    if isstruct(meta.noise) && isscalar(meta.noise)
        noise = meta.noise;
    else
        out.invalid{end+1} = 'noise';
        return
    end
end
scalar_ok = @(v) isnumeric(v) && isscalar(v) && isfinite(v) && v >= 0;
for k = 1:3
    name = names{k};
    density = strrep(name, 'sigma', 'noise_density');
    found = true; raw = [];
    if isfield(noise, name)
        raw = noise.(name);
        good = scalar_ok(raw);
    elseif isfield(noise, density)
        raw = noise.(density);
        good = scalar_ok(raw) && isfinite(imuHz) && imuHz > 0;
        if good, raw = raw * sqrt(imuHz); end
    elseif isfield(meta, other{k})
        raw = meta.(other{k});
        good = isnumeric(raw) && ~isempty(raw) && all(isfinite(raw(:))) && all(raw(:) >= 0) && ...
            (isscalar(raw) || (k == 3 && isvector(raw)));
        if good && numel(raw) >= 2
            raw = sqrt(mean(raw(1:2).^2));
        end
    else
        found = false; good = false;
    end
    if ~found
        out.missing{end+1} = name;
    elseif ~good
        out.invalid{end+1} = name;
    else
        out.(fields{k}) = raw;
    end
end
end
