function tests = test_data_2d
%TEST_DATA_2D  Kiểm thử bộ sinh dữ liệu và việc đọc, ghi file.
tests = functiontests(localfunctions);
end

function setupOnce(tc)
root = fileparts(fileparts(fileparts(mfilename('fullpath'))));
addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
        fullfile(root, 'src', 'algorithm', 'baseline'), ...
        fullfile(root, 'src', 'evaluator'));
tc.TestData.cfg = default_config_2d();
end

function setup(tc)
tc.TestData.folder = tempname;
write_dataset_2d(tc.TestData.folder, make_dataset_2d(tc.TestData.cfg));
end

function teardown(tc)
rmdir(tc.TestData.folder, 's');
end

function test_closed_form_derivatives_match_finite_differences(tc)
h = 1e-5;
t = (1:0.37:59)';
for type = {'figure8', 'circle', 'line'}
    traj = tc.TestData.cfg.trajectory;
    traj.type = type{1};
    a = generate_trajectory_2d(traj, t - h);
    b = generate_trajectory_2d(traj, t);
    c = generate_trajectory_2d(traj, t + h);
    verifyEqual(tc, b.vx, (c.x - a.x)/(2*h), 'AbsTol', 1e-6);
    verifyEqual(tc, b.vy, (c.y - a.y)/(2*h), 'AbsTol', 1e-6);
    wrap = @(d) atan2(sin(d), cos(d));
    verifyEqual(tc, b.omega, wrap(c.theta - a.theta)/(2*h), 'AbsTol', 1e-6);
    awx = (c.vx - a.vx)/(2*h);
    awy = (c.vy - a.vy)/(2*h);
    verifyEqual(tc, b.ax,  cos(b.theta).*awx + sin(b.theta).*awy, 'AbsTol', 1e-6);
    verifyEqual(tc, b.ay, -sin(b.theta).*awx + cos(b.theta).*awy, 'AbsTol', 1e-6);
end
end

function test_measured_noise_is_within_5_percent_of_metadata(tc)
cfg = tc.TestData.cfg;
cfg.trajectory.duration_s = 600;
d = make_dataset_2d(cfg);
n = d.meta.noise;
verifyEqual(tc, std(d.imu.ax - d.truth.ax), n.accel_sigma, 'RelTol', 0.05);
verifyEqual(tc, std(d.imu.ay - d.truth.ay), n.accel_sigma, 'RelTol', 0.05);
verifyEqual(tc, std(d.imu.gyro - d.truth.omega), n.gyro_sigma, 'RelTol', 0.05);
[~, at] = ismember(d.gps.t, d.truth.t);
verifyEqual(tc, std([d.gps.x - d.truth.x(at); d.gps.y - d.truth.y(at)]), n.gps_sigma, 'RelTol', 0.05);
end

function test_imu_rate_does_not_change_gps_noise(tc)
cfg = tc.TestData.cfg;
a = make_dataset_2d(cfg);
cfg.imu_hz = 100;
b = make_dataset_2d(cfg);
verifyEqual(tc, b.gps.x, a.gps.x, 'AbsTol', 1e-9);
end

function test_rates_that_do_not_divide_are_rejected(tc)
cfg = tc.TestData.cfg;
cfg.gps_hz = 3;
message(tc, @() make_dataset_2d(cfg), 'chia hết');
end

function test_files_have_the_columns_of_the_baseline_and_round_trip(tc)
folder = tc.TestData.folder;
heads = {'imu.csv', 't,ax,ay,gyro'; 'gps.csv', 't,x,y'; 'ground_truth.csv', 't,x,y,vx,vy,theta,omega'};
for k = 1:3
    lines = splitlines(fileread(fullfile(folder, heads{k,1})));
    verifyEqual(tc, lines{1}, heads{k,2});
end
made = make_dataset_2d(tc.TestData.cfg);
d = read_dataset_2d(folder);
verifyEqual(tc, [d.imu.t d.imu.ax d.imu.ay d.imu.gyro], ...
    [made.imu.t made.imu.ax made.imu.ay made.imu.gyro], 'AbsTol', 1e-9);
verifyEqual(tc, [d.gps.t d.gps.x d.gps.y], [made.gps.t made.gps.x made.gps.y], 'AbsTol', 1e-9);
verifyEqual(tc, d.truth.theta, made.truth.theta, 'AbsTol', 1e-9);
verifyEqual(tc, d.meta.noise.gps_sigma, made.meta.noise.gps_sigma, 'AbsTol', 1e-12);
verifyEmpty(tc, d.warnings);
end

function test_columns_are_found_by_name_in_any_order(tc)
file = fullfile(tc.TestData.folder, 'gps.csv');
before = read_dataset_2d(tc.TestData.folder);
write_csv_2d(file, {'y','t','x'}, [before.gps.y before.gps.t before.gps.x]);
after = read_dataset_2d(tc.TestData.folder);
verifyEqual(tc, after.gps.x, before.gps.x, 'AbsTol', 1e-9);
end

function test_ground_truth_and_metadata_are_optional(tc)
delete(fullfile(tc.TestData.folder, 'ground_truth.csv'));
delete(fullfile(tc.TestData.folder, 'metadata.json'));
d = read_dataset_2d(tc.TestData.folder);
verifyEmpty(tc, d.truth);
verifyNotEmpty(tc, d.warnings);
verifyGreaterThan(tc, d.meta.noise.gps_sigma, 0);
end

function test_zero_noise_in_metadata_uses_a_small_lower_limit(tc)
file = fullfile(tc.TestData.folder, 'metadata.json');
put(file, '{"noise":{"accel_sigma":0,"gyro_sigma":0,"gps_sigma":2}}');
d = read_dataset_2d(tc.TestData.folder);
verifyEqual(tc, d.meta.noise.accel_sigma, 1e-3);
verifyEqual(tc, d.meta.noise.gyro_sigma, 2e-5);
verifyNumElements(tc, d.warnings, 2);
end

function test_every_read_error_has_a_clear_message(tc)
good = fileread(fullfile(tc.TestData.folder, 'gps.csv'));
rows = splitlines(strtrim(good));
cases = { ...
    'gps.csv', strjoin(rows(1:3), newline),                              'ít nhất 3'; ...
    'gps.csv', strrep(good, 't,x,y', 't,x,z'),                           'cột "y"'; ...
    'gps.csv', strjoin([rows(1:4); {'1.5,abc,2'}], newline),             'không phải là số'; ...
    'gps.csv', strjoin([rows(1:4); {'1,5,2,3'}], newline),               'số ô'; ...
    'gps.csv', strjoin(rows([1 2 4 3 5]), newline),                      'không tăng dần'; ...
    'gps.csv', sprintf('t,x,y\n0,0,0\n1,1,1\n90,2,2'),                   'không phủ'; ...
    'gps.csv', 't,x,y',                                                  'không có dữ liệu'; ...
    'metadata.json', '{bad',                                             'JSON'; ...
    'metadata.json', '{"noise":{"gps_sigma":-1}}',                       'số dương'};
for k = 1:size(cases, 1)
    file = fullfile(tc.TestData.folder, cases{k,1});
    keep = fileread(file);
    put(file, cases{k,2});
    message(tc, @() read_dataset_2d(tc.TestData.folder), cases{k,3});
    put(file, keep);
end
% IMU bị mất một đoạn đúng lúc có GPS
imuFile = fullfile(tc.TestData.folder, 'imu.csv');
imu = splitlines(strtrim(fileread(imuFile)));
put(imuFile, strjoin(imu([1:25, 29:end]), newline));      % bỏ các mẫu 0.46, 0.48, 0.50 s
message(tc, @() read_dataset_2d(tc.TestData.folder), 'nửa chu kỳ');
delete(imuFile);
message(tc, @() read_dataset_2d(tc.TestData.folder), 'Thiếu file imu.csv');
end

function put(file, text)
fid = fopen(file, 'w', 'n', 'UTF-8');
fwrite(fid, unicode2native(text, 'UTF-8'));
fclose(fid);
end

function message(tc, action, part)
try
    action();
    verifyFail(tc, ['Không báo lỗi, chờ: ' part]);
catch err
    verifySubstring(tc, err.message, part);
end
end
