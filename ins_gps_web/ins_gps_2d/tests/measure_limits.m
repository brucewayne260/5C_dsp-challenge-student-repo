function [limits, detail] = measure_limits(seeds)
%MEASURE_LIMITS  Các tỉ số RMSE (có cách chữa / không) trên một tập seed.
%   Nhiễu baseline, 60 giây, độ lệch 15 mg, -10 mg, 0.25 độ/s, mất GPS từ giây
%   20 đến 35, 10 % số đọc sai từ 15 đến 40 m, ngưỡng Huber 2.5.
%   Tỉ số = RMSE trung bình khi có cách chữa / khi không.
%   detail: số trung bình (m) của từng trường hợp, lớn nhất khi có cách chữa,
%   số lần chưa hội tụ và số lần phải thử hướng khác (đếm cả hai lần chạy).

%          độ lệch, mất GPS, sai, ước lượng, Huber
cases = { 'offset',      true,  0,  0,  true,  false
          'offsetInGap', true,  15, 0,  true,  false
          'huber',       false, 0,  10, false, true
          'all',         true,  15, 10, true,  true
          'noFault',     false, 0,  0,  true,  true };
words = {'off', 'on'};
limits = struct();
detail = cell(1, size(cases, 1));
for c = 1:size(cases, 1)
    plain = zeros(numel(seeds), 1); fixed = plain;
    failed = 0; restarted = 0;
    for k = 1:numel(seeds)
        cfg = default_config_2d();
        cfg.seed = seeds(k);
        if cases{c,2}
            cfg.faults.offset_ax = 15e-3*9.81;
            cfg.faults.offset_ay = -10e-3*9.81;
            cfg.faults.offset_gyro = deg2rad(0.25);
        end
        cfg.faults.gap_length_s = cases{c,3};
        cfg.faults.wrong_share = cases{c,4};
        data = make_dataset_2d(cfg);
        for fix = 0:1
            opts = struct('estimate_offset', words{1 + (fix && cases{c,5})}, ...
                          'huber', words{1 + (fix && cases{c,6})}, 'fill_gaps', 'on', 'fast', 'on');
            out = run_pipeline_2d(data, opts);
            value = out.metrics.fused.rmse;
            failed = failed + ~out.est.converged;
            restarted = restarted + ~isempty(out.trace.restart);
            if strcmp(cases{c,1}, 'offsetInGap')
                inside = out.est.t >= 20 - 1e-9 & out.est.t <= 35 + 1e-9;
                value = sqrt(mean(out.errors.fused(inside).^2));
            end
            if fix, fixed(k) = value; else, plain(k) = value; end
        end
    end
    limits.(cases{c,1}) = mean(fixed) / mean(plain);
    if strcmp(cases{c,1}, 'huber'), huberMean = mean(fixed); limits.huberWorst = max(fixed); end
    % trường hợp cuối không có lỗi nào: "không chữa" ở đây là số đọc không sai
    if strcmp(cases{c,1}, 'noFault'), limits.huberToClean = huberMean / mean(plain); end
    if strcmp(cases{c,1}, 'all'), limits.allWorst = max(fixed); end
    detail{c} = struct('key', cases{c,1}, 'plain', mean(plain), 'fixed', mean(fixed), ...
                       'fixed_max', max(fixed), 'not_converged', failed, 'restarted', restarted);
    fprintf('%-12s không chữa %.3f m, có chữa %.3f m (lớn nhất %.3f), tỉ số %.3f\n', ...
        cases{c,1}, mean(plain), mean(fixed), max(fixed), mean(fixed)/mean(plain));
end
end
