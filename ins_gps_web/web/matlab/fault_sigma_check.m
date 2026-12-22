function check = fault_sigma_check(seeds)
%FAULT_SIGMA_CHECK  Sai số độ lệch chia cho sigma thuật toán tự báo (rms), trường hợp
%   chỉ có độ lệch (15 mg, -10 mg, 0.25 độ/s) và bật ước lượng. Gần 1 là báo đúng.
%   check.seeds là số seed, check.seed_list là các seed đã dùng.

truth = [15e-3*9.81, -10e-3*9.81, deg2rad(0.25)];
cfg = default_config_2d();
cfg.faults.offset_ax = truth(1); cfg.faults.offset_ay = truth(2); cfg.faults.offset_gyro = truth(3);
z = zeros(numel(seeds), 3);
for k = 1:numel(seeds)
    cfg.seed = seeds(k);
    [~, trace] = fuse_2d(make_dataset_2d(cfg), struct('estimate_offset', 'on', 'fill_gaps', 'on', 'fast', 'on'));
    o = trace.offset;
    z(k,:) = ([o.ax o.ay o.gyro] - truth) ./ [o.sigma_ax o.sigma_ay o.sigma_gyro];
end
rms = sqrt(mean(z.^2));
check = struct('seeds', numel(seeds), 'seed_list', seeds(:)', 'ax', rms(1), 'ay', rms(2), 'gyro', rms(3));
end
