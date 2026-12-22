function tests = test_filter_2d
%TEST_FILTER_2D  Kiểm thử ba bộ lọc thông thấp.
tests = functiontests(localfunctions);
end

function setupOnce(tc)
root = fileparts(fileparts(fileparts(mfilename('fullpath'))));
addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
        fullfile(root, 'src', 'algorithm', 'baseline'), ...
        fullfile(root, 'src', 'evaluator'));
tc.TestData.types = {'moving_average', 'fir', 'butterworth'};
end

function y = run(x, type)
imu = struct('t', (0:numel(x)-1)'/50, 'ax', x, 'ay', x, 'gyro', x);
out = filter_imu_2d(imu, struct('type', type, 'cutoff_hz', 5, 'window', 5), 50);
y = out.ax;
end

function test_constant_signal_is_unchanged(tc)
x = 3.7*ones(200, 1);
for type = tc.TestData.types
    verifyEqual(tc, run(x, type{1}), x, 'AbsTol', 1e-10);
end
end

function test_20_hz_is_strongly_reduced_at_a_5_hz_cutoff(tc)
x = sin(2*pi*20*(0:999)'/50 + 0.3);
for type = tc.TestData.types
    y = run(x, type{1});
    verifyLessThan(tc, max(abs(y(100:900))), 0.05);
end
end

function test_slow_signal_is_not_delayed(tc)
t = (0:999)'/50;
x = sin(2*pi*0.5*t);
for type = tc.TestData.types
    y = run(x, type{1});
    s = 201:800;                                   % đúng 6 chu kỳ
    phase = atan2(sum(y(s).*cos(2*pi*0.5*t(s))), sum(y(s).*x(s)));
    verifyEqual(tc, phase, 0, 'AbsTol', 1e-3);
end
end

function test_none_returns_the_raw_signal(tc)
x = randn(50, 1);
verifyEqual(tc, run(x, 'none'), x);
end

function test_butterworth_coefficients_equal_butter(tc)
assumeTrue(tc, exist('butter', 'file') == 2, 'Máy không có hàm butter.');
imu = struct('t', (0:9)'/50, 'ax', zeros(10,1), 'ay', zeros(10,1), 'gyro', zeros(10,1));
[~, b, a] = filter_imu_2d(imu, struct('type', 'butterworth', 'cutoff_hz', 5, 'window', 5), 50);
[b0, a0] = butter(2, 5/25);
verifyEqual(tc, b, b0, 'AbsTol', 1e-12);
verifyEqual(tc, a, a0, 'AbsTol', 1e-12);
end

function test_bad_settings_are_rejected(tc)
x = zeros(20, 1);
imu = struct('t', (0:19)'/50, 'ax', x, 'ay', x, 'gyro', x);
verifyTrue(tc, fails(imu, struct('type', 'butterworth', 'cutoff_hz', 25, 'window', 5)));
verifyTrue(tc, fails(imu, struct('type', 'moving_average', 'cutoff_hz', 5, 'window', 4)));
end

function yes = fails(imu, filt)
yes = false;
try
    filter_imu_2d(imu, filt, 50);
catch
    yes = true;
end
end
