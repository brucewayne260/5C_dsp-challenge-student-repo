function tests = test_faults_2d
%TEST_FAULTS_2D  Kiểm thử các tình huống khó: độ lệch IMU, mất GPS, GPS sai.
tests = functiontests(localfunctions);
end

function setupOnce(tc)
root = fileparts(fileparts(fileparts(mfilename('fullpath'))));
addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
        fullfile(root, 'src', 'algorithm', 'baseline'), ...
        fullfile(root, 'src', 'evaluator'));
end

function cfg = config(seed, hasOffset, gapLength, wrongShare)
cfg = default_config_2d();
cfg.seed = seed;
if hasOffset                                  % cỡ độ lệch của nút "IMU rẻ như tuần 2"
    cfg.faults.offset_ax = 15e-3*9.81;
    cfg.faults.offset_ay = -10e-3*9.81;
    cfg.faults.offset_gyro = deg2rad(0.25);
end
cfg.faults.gap_length_s = gapLength;
cfg.faults.wrong_share = wrongShare;
end

function opts = options(estimate, huber)
words = {'off', 'on'};
opts = struct('estimate_offset', words{estimate+1}, 'huber', words{huber+1}, 'fill_gaps', 'on');
end

function test_faults_off_gives_the_same_numbers_as_before(tc)
cfg = default_config_2d();
data = make_dataset_2d(cfg);
a = run_pipeline_2d(data);
b = run_pipeline_2d(data, options(false, false));
verifyEqual(tc, b.est, a.est);
verifyEqual(tc, b.errors, a.errors);
verifyEqual(tc, b.metrics, a.metrics);
verifyFalse(tc, isfield(data.meta, 'faults'));
verifyFalse(tc, any(data.wrong));
end

function test_derivative_by_the_offsets_matches_finite_differences(tc)
data = make_dataset_2d(config(1, true, 0, 0));
s = 1:26;
h = 1e-4;
button = [deg2rad(0.25); 15e-3*9.81; -10e-3*9.81];    % [gyro; ax; ay]
for b = [zeros(3,1), button]
    for last = [2 26]                                  % một bước đơn và cả một dây
        k = s(1:last);
        link = @(v) preintegrate_2d(data.imu.t(k), data.imu.ax(k) - v(2), data.imu.ay(k) - v(3), ...
                                    data.imu.gyro(k) - v(1), 0.03, 6e-4);
        values = @(l) [l.dtheta; l.dvx; l.dvy; l.dx; l.dy];
        B = zeros(5,3);
        for n = 1:3
            step = zeros(3,1); step(n) = h;
            B(:,n) = (values(link(b + step)) - values(link(b - step))) / (2*h);
        end
        got = link(b);
        verifyEqual(tc, got.B, B, 'AbsTol', 1e-6);
    end
end
end

function test_gap_and_wrong_readings_leave_the_other_numbers_alone(tc)
plain = make_dataset_2d(config(3, false, 0, 0));
bad = make_dataset_2d(config(3, false, 15, 10));
keep = plain.gps.t < 20 - 1e-9 | plain.gps.t > 35 + 1e-9;
verifyEqual(tc, bad.gps.t, plain.gps.t(keep));
verifyEqual(tc, bad.imu, plain.imu);
x = plain.gps.x(keep);
verifyEqual(tc, bad.gps.x(~bad.wrong), x(~bad.wrong));
far = hypot(bad.gps.x - x, bad.gps.y - plain.gps.y(keep));
verifyGreaterThanOrEqual(tc, far(bad.wrong), 15 - 1e-9);
verifyLessThanOrEqual(tc, far(bad.wrong), 40 + 1e-9);
end

function test_dots_fill_the_gap(tc)
data = make_dataset_2d(config(2, false, 15, 0));
[est, trace] = fuse_2d(data, options(false, false));
full = make_dataset_2d(config(2, false, 0, 0));
verifyEqual(tc, est.t, full.gps.t, 'AbsTol', 1e-12);
verifyEqual(tc, est.t(trace.node), data.gps.t);
short = fuse_2d(data);                                  % không đặt thêm chấm
verifyEqual(tc, numel(short.t), numel(data.gps.t));
end

function test_largest_seed_with_wrong_readings(tc)
a = make_dataset_2d(config(4294967294, false, 0, 10));
b = make_dataset_2d(config(4294967294, false, 0, 10));
verifyEqual(tc, b, a);
verifyTrue(tc, any(a.wrong));
end

function test_algorithm_does_not_read_the_answers(tc)
data = make_dataset_2d(config(5, true, 15, 10));
[a, ta] = fuse_2d(data, options(true, true));
data.truth = [];
data.wrong = ~data.wrong;
data.meta = rmfield(data.meta, 'faults');
[b, tb] = fuse_2d(data, options(true, true));
verifyEqual(tc, b, a);
verifyEqual(tc, tb.offset, ta.offset);
end

function test_limits_for_seeds_1_to_20(tc)
limits = measure_limits(1:20);
verifyLessThan(tc, limits.offset, 0.10, 'chỉ có độ lệch');
verifyLessThan(tc, limits.offsetInGap, 0.10, 'độ lệch và mất GPS, sai số trong đoạn mất');
% chỉ có số đọc sai (plan-simulation-b, mục 6 điểm 2)
verifyLessThanOrEqual(tc, limits.huberToClean, 1.5, 'Huber so với không chữa khi không có số sai');
verifyLessThan(tc, limits.huber, 0.60, 'Huber so với không chữa khi có số sai');
verifyLessThanOrEqual(tc, limits.huberWorst, 1.2, 'Huber, seed xấu nhất');
verifyLessThan(tc, limits.all, 0.15, 'đủ ba lỗi');
verifyLessThan(tc, limits.allWorst, 1.6, 'đủ ba lỗi, seed xấu nhất');
verifyLessThanOrEqual(tc, limits.noFault, 1.30, 'không lỗi mà bật cả hai');
end

function test_development_check_offset_uncertainty_seeds_1_to_40(tc)
% Kiểm tra lúc viết mã. Số chính thức (seed 1..20 và 101..120) ở web/sample/fault_study.json.
z = zeros(40, 3);
truth = [15e-3*9.81, -10e-3*9.81, deg2rad(0.25)];
for seed = 1:40
    [~, trace] = fuse_2d(make_dataset_2d(config(seed, true, 0, 0)), options(true, false));
    o = trace.offset;
    z(seed,:) = ([o.ax o.ay o.gyro] - truth) ./ [o.sigma_ax o.sigma_ay o.sigma_gyro];
end
rms = sqrt(mean(z.^2));
fprintf('Sai số độ lệch chia cho sigma (rms) ax, ay, gyro: %.2f %.2f %.2f\n', rms);
verifyGreaterThan(tc, rms, 0.7);
verifyLessThan(tc, rms, 1.4);
end
