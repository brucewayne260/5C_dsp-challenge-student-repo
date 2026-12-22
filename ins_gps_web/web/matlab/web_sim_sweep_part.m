function text = web_sim_sweep_part(jsonText)
%WEB_SIM_SWEEP_PART  Một phần của đường sai số theo mức nhiễu.
%   Yêu cầu: {"params", "vary": "gps"|"imu", "factor", "first", "last"}.
%   Chạy các seed từ first tới last, nhưng dừng sau lần chạy đầu tiên làm tổng
%   thời gian vượt 0.05 giây, để thanh trượt không phải chờ lâu.

timer = tic;
req = jsondecode(jsonText);
p = req.params;
if strcmp(req.vary, 'gps')
    p.gps_sigma = p.gps_sigma * req.factor;
else
    p.accel_density = p.accel_density * req.factor;
    p.gyro_density = p.gyro_density * req.factor;
end
fused = []; gps = []; failed = 0; restarted = 0;
for seed = req.first:req.last
    p.seed = seed;
    [data, opts] = web_sim_data(p);
    out = run_pipeline_2d(data, opts);
    fused(end+1) = out.metrics.fused.rmse; %#ok<AGROW>
    gps(end+1) = out.metrics.gps_only.rmse; %#ok<AGROW>
    failed = failed + ~out.est.converged;
    restarted = restarted + ~isempty(out.trace.restart);
    if toc(timer) > 0.05, break, end
end
noise = data.files.meta.noise;
text = jsonencode(struct('fused', {num2cell(fused)}, 'gps_only', {num2cell(gps)}, ...
    'not_converged', failed, 'restarted', restarted, 'gps_sigma', noise.gps_sigma, ...
    'accel_sigma', noise.accel_sigma, 'gyro_sigma', noise.gyro_sigma));
end
