function text = web_run_real(jsonText, imu, gps, densities)
%WEB_RUN_REAL  Một lần chạy cho tab "Dữ liệu thật": chữ JSON vào, chữ JSON ra.
%   imu, gps, densities: khối bản ghi do web/kitti.py cắt, trong bộ nhớ. Dùng đúng run_pipeline_2d.
%   Yêu cầu: {"request": n, "params": {...}, "block": {...}, "warnings": [...]}.
%   Yêu cầu có thêm "run_dir" thì ghi estimate.csv (t,x,y,vx,vy,theta) vào đó để tải về.
%   Đường tham chiếu (GPS chính xác của bản ghi) được dùng làm "truth"; không có tín hiệu thật,
%   độ lệch thật, số đọc sai. Câu trả lời giữ các dòng GPS đầy đủ ("nodes") để chấm lại được.

timer = tic;
req = jsondecode(jsonText);
p = req.params;
[data, opts, warnings, believed] = web_real_data(imu, gps, densities, p);
out = run_pipeline_2d(data, opts);
est = out.est; trace = out.trace;

result.request = req.request;
result.seconds = 0;
result.reference = true;
result.params = p;
result.believed = believed;
result.block = req.block;
result.warnings = [req.warnings(:)', warnings, trace.warnings];
result.converged = est.converged;
result.restart = NaN;
if ~isempty(trace.restart), result.restart = trace.restart; end

if isfield(req, 'run_dir')
    write_csv_2d(fullfile(req.run_dir, 'estimate.csv'), {'t','x','y','vx','vy','theta'}, ...
        [est.t est.x est.y est.vx est.vy est.theta]);
end
g = data.truth;
result.truth = struct('t', r5(data.gps.t), 'x', r5(g.x), 'y', r5(g.y));
result.gps = struct('t', r5(data.gps.t), 'x', r5(data.gps.x), 'y', r5(data.gps.y), ...
                    'weight', r5(trace.weight), 'node', trace.node(:)' - 1);
result.estimate = struct('t', r5(est.t), 'x', r5(est.x), 'y', r5(est.y), 'theta', r5(est.theta), ...
                         'sigma_x', r5(est.sigma_x), 'sigma_y', r5(est.sigma_y));
result.imu_only = struct('t', r5(out.imu_only.t), 'x', r5(out.imu_only.x), 'y', r5(out.imu_only.y));
% các dòng GPS đầy đủ: tham chiếu, số đọc nhiễu, ước lượng (chỉ ở nút có GPS)
node = trace.node(:);
result.nodes = struct('t', r5(data.gps.t), 'ref_x', r5(g.x), 'ref_y', r5(g.y), ...
                      'gps_x', r5(data.gps.x), 'gps_y', r5(data.gps.y), ...
                      'est_x', r5(est.x(node)), 'est_y', r5(est.y(node)), 'est_theta', r5(est.theta(node)));

used = trace.imu_used; raw = data.imu;
width = ceil(numel(raw.t)/600);
result.signals.t = r5(mean(buckets(raw.t, width), 1, 'omitnan'));
for name = {'ax', 'ay', 'gyro'}
    k = name{1};
    B = buckets(raw.(k), width);
    result.signals.(k) = struct('true', NaN, 'true_reason', 'unknown', ...
        'low', r5(min(B, [], 1)), 'high', r5(max(B, [], 1)), ...
        'used', r5(mean(buckets(used.(k), width), 1, 'omitnan')));
end
fs = 1 / median(diff(raw.t));
[f, axRaw] = spectrum_2d(raw.ax, fs);
[~, axUsed] = spectrum_2d(used.ax, fs);
[~, gRaw] = spectrum_2d(raw.gyro, fs);
[~, gUsed] = spectrum_2d(used.gyro, fs);
result.spectrum = struct('f', r5(f), 'ax_raw', s6(axRaw), 'ax_used', s6(axUsed), ...
                         'gyro_raw', s6(gRaw), 'gyro_used', s6(gUsed));

e = out.errors;
result.errors = struct('t', r5(e.t), 'fused', r5(e.fused), 'gps_only', r5(e.gps_only), 'imu_only', r5(e.imu_only));
result.metrics = out.metrics;
result.offset = struct('true', NaN, 'true_reason', 'unknown', 'est', NaN, 'sigma', NaN);
if ~isempty(trace.offset)
    o = trace.offset;
    result.offset.est = struct('ax', o.ax, 'ay', o.ay, 'gyro', o.gyro);
    result.offset.sigma = struct('ax', o.sigma_ax, 'ay', o.sigma_ay, 'gyro', o.sigma_gyro);
end
result.iterations = arrayfun(@(i) struct('cost', i.cost, 'cost_imu', i.cost_imu, 'cost_gps', i.cost_gps), ...
                             trace.iterations);
if isscalar(result.iterations), result.iterations = {result.iterations}; end
% tổng độ lệch cuối so với n/2 (n = số đo dư, như fuse_2d dùng): chẩn đoán, không phải kiểm định chính xác
M = numel(data.gps.t);
result.diagnosis = struct('final_cost', trace.iterations(end).cost, 'half_n', (2*M - 4)/2);
result.seconds = round(toc(timer), 4);
text = jsonencode(result);
end

function B = buckets(x, width)
x = x(:);
x(end+1 : width*ceil(numel(x)/width)) = NaN;
B = reshape(x, width, []);
end

function v = r5(v)
v = round(v(:)', 5);
end

function v = s6(v)
v = round(v(:)', 6, 'significant');
end
