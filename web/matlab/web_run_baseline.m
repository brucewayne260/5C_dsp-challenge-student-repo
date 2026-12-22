function text = web_run_baseline(jsonText)
%WEB_RUN_BASELINE  Cầu nối giữa máy chủ web và mã nguồn 2D (src/*/baseline, src/evaluator).
%   Nhận yêu cầu dạng chữ JSON, trả kết quả dạng chữ JSON.
%   Yêu cầu: mode ('baseline' hoặc 'files'), run_dir, run_id, source, filter, seed.

timer = tic;
req = jsondecode(jsonText);
cfg = default_config_2d();
if strcmp(req.mode, 'baseline')
    cfg.seed = req.seed;
    made = make_dataset_2d(cfg);
    write_dataset_2d(req.run_dir, made);
end
data = read_dataset_2d(req.run_dir);
% Người dùng không gửi metadata.json: ghi lại các giá trị đã dùng để tải về được.
% File người dùng gửi thì giữ nguyên, không bao giờ ghi đè.
metaFile = fullfile(req.run_dir, 'metadata.json');
if ~isfile(metaFile)
    data.meta = used_metadata(data);
    fid = fopen(metaFile, 'w', 'n', 'UTF-8');
    if fid < 0, error('Không ghi được file metadata.json.'); end
    fprintf(fid, '%s\n', jsonencode(data.meta, 'PrettyPrint', true));
    fclose(fid);
end
opts = struct();
if isfield(req, 'filter'), opts.filter = req.filter; end
out = run_pipeline_2d(data, opts);
est = out.est; trace = out.trace;

write_csv_2d(fullfile(req.run_dir, 'estimate.csv'), {'t','x','y','vx','vy','theta'}, ...
    [est.t est.x est.y est.vx est.vy est.theta]);

result.version = 1;
result.run_id = req.run_id;
result.source = req.source;
result.warnings = [data.warnings, trace.warnings];
result.seconds = 0;
result.meta = data.meta;
f = trace.filter;
result.options = struct('filter', struct('type', f.type, 'cutoff_hz', f.cutoff_hz, 'window', f.window), ...
                        'max_iterations', trace.max_iterations);

% giá trị đúng của IMU: lấy từ bộ sinh, hoặc tính lại từ đường thật tải lên
ideal = [];
if strcmp(req.mode, 'baseline')
    ideal = struct('ax', made.truth.ax, 'ay', made.truth.ay, 'gyro', made.truth.omega);
elseif ~isempty(data.truth)
    ideal = ideal_from_truth(data.truth, data.imu.t);
end
imu = data.imu; used = trace.imu_used;
result.imu = struct('t', [], 'ax', [], 'ay', [], 'gyro', [], 'ax_used', [], 'ay_used', [], ...
                    'gyro_used', [], 'ax_true', NaN, 'ay_true', NaN, 'gyro_true', NaN);   % NaN thành null trong JSON
result.imu.t = list(imu.t);
result.imu.ax = list(imu.ax); result.imu.ay = list(imu.ay); result.imu.gyro = list(imu.gyro);
result.imu.ax_used = list(used.ax); result.imu.ay_used = list(used.ay);
result.imu.gyro_used = list(used.gyro);
if ~isempty(ideal)
    result.imu.ax_true = list(ideal.ax);
    result.imu.ay_true = list(ideal.ay);
    result.imu.gyro_true = list(ideal.gyro);
end
result.gps = struct('t', [], 'x', [], 'y', []);
result.gps.t = list(data.gps.t); result.gps.x = list(data.gps.x); result.gps.y = list(data.gps.y);

result.truth = NaN;
if ~isempty(data.truth)
    g = data.truth;
    n = numel(g.t);
    stride = 1;
    if n > 1, stride = max(1, round(0.1/median(diff(g.t)))); end    % khoảng 10 điểm một giây
    s = unique([1:stride:n, n]);
    result.truth = pick(struct('t', g.t(s), 'x', g.x(s), 'y', g.y(s), 'theta', g.theta(s)));
end

i = trace.initial;
result.initial = struct('theta', round5(i.theta), 'vx', round5(i.vx), 'vy', round5(i.vy), ...
                        'x', round5(i.x), 'y', round5(i.y), 'gps_used', i.gps_used);

result.restart = NaN;                      % null khi không phải thử lại
if ~isempty(trace.restart)
    result.restart = struct('theta', round5(trace.restart.theta), 'tried', trace.restart.tried);
end

K = numel(data.gps.t);
result.intervals = cell(1, K-1);
for k = 1:K-1
    d = trace.links(k);
    % start, end đếm từ 0; độ lệch chuẩn sigma không làm tròn vì rất nhỏ
    result.intervals{k} = struct('start', trace.gps_index(k) - 1, 'end', trace.gps_index(k+1) - 1, ...
        'dtheta', round5(d.dtheta), 'dvx', round5(d.dvx), 'dvy', round5(d.dvy), ...
        'dx', round5(d.dx), 'dy', round5(d.dy), 'sigma', sqrt(diag(d.P))');
end

result.iterations = cell(1, numel(trace.iterations));
for k = 1:numel(trace.iterations)
    it = trace.iterations(k);
    item = struct('cost', round5(it.cost), 'cost_imu', round5(it.cost_imu), ...
                  'cost_gps', round5(it.cost_gps), 'step', it.step);
    item.x = list(it.x); item.y = list(it.y); item.theta = list(it.theta);
    item.vx = list(it.vx); item.vy = list(it.vy);
    result.iterations{k} = item;
end
result.converged = est.converged;
result.estimate = pick(rmfield(est, 'converged'));
result.imu_only = pick(out.imu_only);
result.errors = NaN;
result.metrics = NaN;
if ~isempty(out.errors)
    result.errors = pick(out.errors);
    result.metrics = out.metrics;
elseif ~isempty(data.truth)
    result.warnings{end+1} = 'ground_truth.csv không phủ đủ thời gian đo nên không chấm điểm được.';
end
result.seconds = round5(toc(timer));
text = jsonencode(result);
end

function meta = used_metadata(data)
% Các giá trị thật sự đã dùng cho một lần chạy không có metadata.json.
% NaN được ghi thành null: không biết quỹ đạo và hạt giống thì không bịa ra.
meta = struct('name', 'uploaded', 'trajectory', NaN, 'seed', NaN, ...
    'sampling_rate', struct('imu_hz', 1/median(diff(data.imu.t)), ...
                            'gps_hz', 1/median(diff(data.gps.t))), ...
    'noise', data.meta.noise, ...
    'note', ['Các độ nhiễu là giá trị mặc định của chương trình này ' ...
             'vì bạn không gửi file metadata.json.']);
end

function s = pick(s)
% Đổi mọi trường của struct thành danh sách số.
names = fieldnames(s);
for k = 1:numel(names)
    s.(names{k}) = list(s.(names{k}));
end
end

function v = round5(v)
v = round(v, 5);
end

function v = list(v)
% Làm tròn 5 chữ số thập phân; dãy chỉ có một phần tử vẫn phải là danh sách.
v = round(v(:)', 5);
if isscalar(v), v = {v}; end
end

function ideal = ideal_from_truth(g, t)
% Gia tốc đúng = đạo hàm của vận tốc đúng, đổi sang trục xe.
ideal = [];
if numel(g.t) < 2, return, end
awx = interp1(g.t, gradient(g.vx, g.t), t);
awy = interp1(g.t, gradient(g.vy, g.t), t);
th = interp1(g.t, unwrap(g.theta), t);
ideal = struct('ax', cos(th).*awx + sin(th).*awy, 'ay', -sin(th).*awx + cos(th).*awy, ...
               'gyro', interp1(g.t, g.omega, t));
end
