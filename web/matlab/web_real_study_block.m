function text = web_real_study_block(imu, gps, densities, seedList, settingsJson)
%WEB_REAL_STUDY_BLOCK  Một khối bản ghi xe thật, nhiều hạt giống, bốn cách: chỉ GPS, cơ bản, có độ lệch, có độ lệch + Huber.
%   Cùng một GPS nhiễu cho cả bốn cách của một hạt giống. Trả về JSON: mỗi hạt giống một dòng
%   {seed, gps, plain, offset, huber (RMSE, m), metrics.<cách> = {rmse, mean, max} (m), converged, restarted, cost_ratio}.
settings = jsondecode(settingsJson);
p = struct('gps_sigma', settings.gps_sigma, 'filter_type', settings.filter_type, ...
           'filter_cutoff_hz', settings.filter_cutoff_hz, 'filter_window', 5, ...
           'max_iterations', settings.max_iterations, 'huber_limit', settings.huber_limit, 'start_s', settings.start_s, ...
           'imu_noise_scale', settings.imu_noise_scale);
methods = struct('plain', {{false, false}}, 'offset', {{true, false}}, 'huber', {{true, true}});
names = fieldnames(methods);
rows = cell(numel(seedList), 1);
for s = 1:numel(seedList)
    p.seed = seedList(s);
    row = struct('seed', seedList(s));
    for k = 1:numel(names)
        flags = methods.(names{k});
        p.estimate_offset = flags{1}; p.huber = flags{2};
        [data, opts] = web_real_data(imu, gps, densities, p);
        out = run_pipeline_2d(data, opts);
        row.(names{k}) = out.metrics.fused.rmse;
        row.metrics.(names{k}) = struct('rmse', out.metrics.fused.rmse, 'mean', out.metrics.fused.mean, 'max', out.metrics.fused.max);
        row.converged.(names{k}) = logical(out.est.converged);
        row.restarted.(names{k}) = ~isempty(out.trace.restart);
        row.gps = out.metrics.gps_only.rmse;
        row.metrics.gps = struct('rmse', out.metrics.gps_only.rmse, 'mean', out.metrics.gps_only.mean, 'max', out.metrics.gps_only.max);
        row.imu_only.(names{k}) = out.metrics.imu_only.rmse;
        % tổng độ lệch cuối so với n/2 (n = 2M - 4 như fuse_2d); dùng cho cách chọn k, không dùng đường tham chiếu
        row.cost_ratio.(names{k}) = out.trace.iterations(end).cost / ((2*numel(data.gps.t) - 4) / 2);
    end
    rows{s} = row;
end
text = jsonencode(struct('rows', {rows}));
end
