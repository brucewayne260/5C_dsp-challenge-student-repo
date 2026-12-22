function text = web_run_sim(jsonText)
%WEB_RUN_SIM  Một lần chạy cho trang Mô phỏng: chữ JSON vào, chữ JSON ra.
%   Dữ liệu nằm trong bộ nhớ, không ghi file. Phần tính toán dùng đúng
%   make_dataset_2d và run_pipeline_2d trong src/data_generator/baseline và src/algorithm/baseline.
%   Yêu cầu: {"request": n, "params": {đủ mọi khoá của sim_parameters.json}}.
%   Khoảng giá trị đã được máy chủ kiểm tra.
%   Yêu cầu có thêm "run_dir" thì ghi thêm các file dữ liệu vào đó để tải về.

timer = tic;
req = jsondecode(jsonText);
p = req.params;
[data, opts, warnings, believed] = web_sim_data(p);
out = run_pipeline_2d(data, opts);
est = out.est; trace = out.trace;

result.request = req.request;
result.seconds = 0;
result.params = p;
result.believed = believed;                          % mức nhiễu thuật toán đã dùng
result.warnings = [warnings, trace.warnings];
result.converged = est.converged;
result.restart = NaN;                               % NaN thành null
if ~isempty(trace.restart), result.restart = trace.restart; end

g = data.truth;
if isfield(req, 'run_dir')
    write_dataset_2d(req.run_dir, data.files);
    write_csv_2d(fullfile(req.run_dir, 'estimate.csv'), {'t','x','y','vx','vy','theta'}, ...
        [est.t est.x est.y est.vx est.vy est.theta]);
end
at = unique(round(linspace(1, numel(g.t), min(numel(g.t), 600))));
result.truth = struct('t', r5(g.t(at)), 'x', r5(g.x(at)), 'y', r5(g.y(at)), 'theta', r5(g.theta(at)));
% wrong: số đọc nào bị làm sai; weight: trọng số Huber (1 nếu không giảm);
% node: số đọc này thuộc chấm thứ mấy của estimate (đếm từ 0)
result.gps = struct('t', r5(data.gps.t), 'x', r5(data.gps.x), 'y', r5(data.gps.y), ...
                    'wrong', data.wrong(:)', 'weight', r5(trace.weight), 'node', trace.node(:)' - 1);
result.estimate = struct('t', r5(est.t), 'x', r5(est.x), 'y', r5(est.y), 'theta', r5(est.theta), ...
                         'sigma_x', r5(est.sigma_x), 'sigma_y', r5(est.sigma_y));
result.imu_only = struct('t', r5(out.imu_only.t), 'x', r5(out.imu_only.x), 'y', r5(out.imu_only.y));

% Tín hiệu: chia thành tối đa 600 ô. Mỗi ô giữ mẫu thô nhỏ nhất và lớn nhất
% để đỉnh nhiễu không bị mất; true, used, t là trung bình của ô.
used = trace.imu_used; raw = data.imu;
width = ceil(numel(raw.t)/600);
result.signals.t = r5(mean(buckets(raw.t, width), 1, 'omitnan'));
truth = struct('ax', g.ax, 'ay', g.ay, 'gyro', g.omega);
for name = {'ax', 'ay', 'gyro'}
    k = name{1};
    B = buckets(raw.(k), width);
    result.signals.(k) = struct( ...
        'true', r5(mean(buckets(truth.(k), width), 1, 'omitnan')), ...
        'low',  r5(min(B, [], 1)), ...
        'high', r5(max(B, [], 1)), ...
        'used', r5(mean(buckets(used.(k), width), 1, 'omitnan')));
end

% Phổ công suất một phía của số đo trước và sau khi lọc
fs = p.imu_hz;
[f, axRaw] = spectrum_2d(raw.ax, fs);
[~, axUsed] = spectrum_2d(used.ax, fs);
[~, gRaw] = spectrum_2d(raw.gyro, fs);
[~, gUsed] = spectrum_2d(used.gyro, fs);
result.spectrum = struct('f', r5(f), 'ax_raw', s6(axRaw), 'ax_used', s6(axUsed), ...
                         'gyro_raw', s6(gRaw), 'gyro_used', s6(gUsed));

e = out.errors;
result.errors = struct('t', r5(e.t), 'fused', r5(e.fused), 'gps_only', r5(e.gps_only), 'imu_only', r5(e.imu_only));
result.metrics = out.metrics;                       % không làm tròn

% Độ lệch IMU thật và ước lượng được (m/s^2, rad/s); NaN thành null
result.offset = struct('true', data.offset_true, 'est', NaN, 'sigma', NaN);
if ~isempty(trace.offset)
    o = trace.offset;
    result.offset.est = struct('ax', o.ax, 'ay', o.ay, 'gyro', o.gyro);
    result.offset.sigma = struct('ax', o.sigma_ax, 'ay', o.sigma_ay, 'gyro', o.sigma_gyro);
end

% Đoạn mất GPS và sai số riêng trong đoạn đó
result.gap = NaN;
result.metrics.gap = NaN;
if p.gap_length_s > 0
    result.gap = struct('start', p.gap_start_s, 'end', p.gap_start_s + p.gap_length_s);
    inside = est.t >= result.gap.start - 1e-9 & est.t <= result.gap.end + 1e-9;
    if any(inside)
        score = @(v) struct('rmse', sqrt(mean(v(inside).^2)), 'mean', mean(v(inside)), 'max', max(v(inside)));
        result.metrics.gap = struct('fused', score(e.fused), 'imu_only', score(e.imu_only));
    end
end
result.iterations = arrayfun(@(i) struct('cost', i.cost, 'cost_imu', i.cost_imu, 'cost_gps', i.cost_gps), ...
                             trace.iterations);
if isscalar(result.iterations), result.iterations = {result.iterations}; end
result.seconds = round(toc(timer), 4);
text = jsonencode(result);
end

function B = buckets(x, width)
% Xếp x thành các cột dài width; ô cuối thiếu thì bù NaN.
x = x(:);
x(end+1 : width*ceil(numel(x)/width)) = NaN;
B = reshape(x, width, []);
end

function v = r5(v)
v = round(v(:)', 5);
end

function v = s6(v)
v = round(v(:)', 6, 'significant');                 % giá trị phổ rất nhỏ
end
