function make_fault_study()
%MAKE_FAULT_STUDY  Ghi web/sample/fault_study.json: tác dụng của hai cách chữa
%   trên các seed 1..20 ("first") và 101..120 ("held_out"), vài phút.
%   Phép đo nằm ở tests/matlab/measure_limits.m.
%   ratio = remedy / plain; worst = lần lớn nhất khi có cách chữa (m);
%   not_converged, restarted đếm cả hai lần chạy (không chữa và có chữa).

here = fileparts(mfilename('fullpath'));
root = fullfile(here, '..', '..');
addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
        fullfile(root, 'src', 'algorithm', 'baseline'), ...
        fullfile(root, 'src', 'evaluator'), ...
        fullfile(root, 'tests', 'matlab'));
cfg = default_config_2d();
huberLimit = 2.5;

result = struct('version', 1);
result.made_with = struct( ...
    'gps_sigma', cfg.noise.gps_sigma, ...
    'accel_sigma', cfg.noise.accel_noise_density*sqrt(cfg.imu_hz), ...
    'gyro_sigma', cfg.noise.gyro_noise_density*sqrt(cfg.imu_hz), ...
    'duration_s', cfg.trajectory.duration_s, 'imu_hz', cfg.imu_hz, 'gps_hz', cfg.gps_hz, ...
    'offset', struct('ax', 15e-3*9.81, 'ay', -10e-3*9.81, 'gyro', deg2rad(0.25)), ...
    'gap', struct('start', 20, 'end', 35), ...
    'wrong', struct('share', 10, 'min_m', 15, 'max_m', 40), ...
    'huber_limit', huberLimit);

sets = struct('first', 1:20, 'held_out', 101:120);
result.sets = struct('first', struct('seeds', sets.first), 'held_out', struct('seeds', sets.held_out));

% tên trong measure_limits, tên trong file, cách chữa, đo trên đoạn nào
names = {'offset',      'offset',     'offset', 'whole'
         'offsetInGap', 'offset_gap', 'offset', 'gap'
         'huber',       'wrong',      'huber',  'whole'
         'all',         'all',        'both',   'whole'
         'noFault',     'none',       'both',   'whole'};
result.cases = struct();
for c = 1:size(names, 1)
    result.cases.(names{c,2}) = struct('remedy', names{c,3}, 'measure', names{c,4});
end
for set = {'first', 'held_out'}
    s = set{1};
    fprintf('Seed %d..%d\n', sets.(s)(1), sets.(s)(end));
    [~, detail] = measure_limits(sets.(s));
    for c = 1:size(names, 1)
        d = detail{c};
        assert(strcmp(d.key, names{c,1}));
        result.cases.(names{c,2}).(s) = struct( ...
            'plain', d.plain, 'remedy', d.fixed, 'ratio', d.fixed/d.plain, 'worst', d.fixed_max, ...
            'not_converged', d.not_converged, 'restarted', d.restarted);
    end
    % số đọc sai: ba lần chạy đi cặp trên cùng các seed
    result.wrong_paired.(s) = struct('clean', result.cases.none.(s).plain, ...
        'wrong_plain', result.cases.wrong.(s).plain, 'wrong_huber', result.cases.wrong.(s).remedy);
end

% sai số độ lệch chia cho sigma, trên đúng các seed của hai tập: 1..20 và 101..120
result.sigma_check = fault_sigma_check([sets.first, sets.held_out]);

fid = fopen(fullfile(here, '..', 'sample', 'fault_study.json'), 'w', 'n', 'UTF-8');
if fid < 0, error('Không ghi được file fault_study.json.'); end
closer = onCleanup(@() fclose(fid));
fprintf(fid, '%s', jsonencode(result));
end
