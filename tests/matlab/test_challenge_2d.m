function tests = test_challenge_2d
%TEST_CHALLENGE_2D  Bộ đọc nhận khóa của nhóm khác, kiểm tra dữ liệu, chạy thử thách.
%   Không cần dữ liệu của nhóm khác: dữ liệu tự sinh từ hạt giống 42.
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
tc.TestData.extra = {};
end

function teardown(tc)
rmdir(tc.TestData.folder, 's');
for k = 1:numel(tc.TestData.extra)
    if isfolder(tc.TestData.extra{k}), rmdir(tc.TestData.extra{k}, 's'); end
end
end

% ---------- bộ đọc ----------

function test_seed42_has_no_warnings_and_no_notes(tc)
d = read_dataset_2d(tc.TestData.folder);
verifyEmpty(tc, d.warnings);
verifyTrue(tc, isfield(d, 'notes'));
verifyEmpty(tc, d.notes);
made = make_dataset_2d(tc.TestData.cfg);
verifyEqual(tc, d.gps.t, made.gps.t, 'AbsTol', 1e-9);
end

function test_other_keys_are_mapped_with_notes_not_warnings(tc)
put(fullfile(tc.TestData.folder, 'metadata.json'), ...
    '{"accel_noise_std":0.15,"gyro_noise_std":0.02,"gps_noise_std":1.2}');
d = read_dataset_2d(tc.TestData.folder);
verifyEmpty(tc, d.warnings);
verifyEqual(tc, d.meta.noise.accel_sigma, 0.15);
verifyEqual(tc, d.meta.noise.gyro_sigma, 0.02);
verifyEqual(tc, d.meta.noise.gps_sigma, 1.2);
verifyNumElements(tc, d.notes, 3);
verifyTrue(tc, contains(d.notes{1}, 'accel_noise_std'));
end

function test_our_keys_win_over_other_keys(tc)
put(fullfile(tc.TestData.folder, 'metadata.json'), ...
    ['{"noise":{"accel_sigma":0.3,"gyro_sigma":0.04,"gps_sigma":2},' ...
     '"accel_noise_std":9,"gyro_noise_std":9,"gps_noise_std":9}']);
d = read_dataset_2d(tc.TestData.folder);
verifyEqual(tc, [d.meta.noise.accel_sigma d.meta.noise.gyro_sigma d.meta.noise.gps_sigma], [0.3 0.04 2]);
verifyEmpty(tc, d.warnings);
verifyEmpty(tc, d.notes);
end

function test_density_key_still_comes_before_other_keys(tc)
put(fullfile(tc.TestData.folder, 'metadata.json'), ...
    '{"noise":{"accel_noise_density":0.01,"gyro_sigma":0.04,"gps_sigma":2},"accel_noise_std":9}');
d = read_dataset_2d(tc.TestData.folder);
verifyEqual(tc, d.meta.noise.accel_sigma, 0.01*sqrt(50), 'RelTol', 1e-12);
end

function test_gps_noise_vector_uses_x_and_y(tc)
file = fullfile(tc.TestData.folder, 'metadata.json');
put(file, '{"gps_noise_std":[1.2,1.2,3.0],"accel_noise_std":0.1,"gyro_noise_std":0.01}');
d = read_dataset_2d(tc.TestData.folder);
verifyEqual(tc, d.meta.noise.gps_sigma, 1.2, 'AbsTol', 1e-12);
verifyEmpty(tc, d.warnings);
put(file, '{"gps_noise_std":[1.0,2.0],"accel_noise_std":0.1,"gyro_noise_std":0.01}');
d = read_dataset_2d(tc.TestData.folder);
verifyEqual(tc, d.meta.noise.gps_sigma, sqrt(2.5), 'AbsTol', 1e-12);
verifyNumElements(tc, d.warnings, 1);
end

function test_declared_gps_delay_is_subtracted(tc)
folder = tc.TestData.folder;
before = read_dataset_2d(folder);
shifted(folder, 0.03);
for json = {'{"gps_time_offset_s":0.03}', '{"timing":{"gps_time_offset_s":0.03}}'}
    put(fullfile(folder, 'metadata.json'), json{1});
    d = read_dataset_2d(folder);
    verifyEqual(tc, d.gps.t, before.gps.t, 'AbsTol', 1e-9);
    verifyTrue(tc, any(contains(d.notes, 'gps_time_offset_s')));
    verifyTrue(tc, all(contains(d.warnings, 'không có')));      % chỉ cảnh báo thiếu độ nhiễu
end
end

function test_bad_gps_delay_is_an_error(tc)
folder = tc.TestData.folder;
for json = {'{"gps_time_offset_s":"abc"}', '{"gps_time_offset_s":2}', '{"timing":{"gps_time_offset_s":[1,2]}}'}
    put(fullfile(folder, 'metadata.json'), json{1});
    message(tc, @() read_dataset_2d(folder), 'gps_time_offset_s');
end
end

function test_gps_off_the_imu_grid_gets_a_note(tc)
folder = tc.TestData.folder;
shifted(folder, 0.004);
d = read_dataset_2d(folder);
verifyEmpty(tc, d.warnings);
verifyNumElements(tc, d.notes, 1);
verifyTrue(tc, contains(d.notes{1}, 'gần nhất'));
verifyTrue(tc, contains(d.notes{1}, '4 ms'));
out = run_pipeline_2d(d);                          % vẫn chạy được
verifyTrue(tc, out.est.converged);
end

function test_reader_and_validator_agree_on_bad_noise_metadata(tc)
% Cùng luật: chỉ GPS được là vectơ, giá trị gốc phải hữu hạn và không âm, "noise" là một đối tượng.
folder = tc.TestData.folder;
file = fullfile(folder, 'metadata.json');
ok = '"accel_noise_std":0.1,"gyro_noise_std":0.01';
bad = { ...
    ['{' ok ',"gps_noise_std":[-2.1,2.1]}'];                 % âm, nhưng bình phương lên thì hợp lệ
    ['{' ok ',"gps_noise_std":[2.1,-2.1,3]}'];
    '{"accel_noise_std":[0.02,0.04],"gyro_noise_std":0.01,"gps_noise_std":2}';   % gia tốc là vectơ
    '{"accel_noise_std":0.1,"gyro_noise_std":[0.01,0.01],"gps_noise_std":2}';    % con quay là vectơ
    '{"accel_noise_std":0.1,"gyro_noise_std":0.01,"gps_noise_std":[[1,2],[3,4]]}'; % ma trận
    '{"noise":[{"accel_sigma":0.1,"gyro_sigma":0.01,"gps_sigma":2},{"accel_sigma":0.1,"gyro_sigma":0.01,"gps_sigma":2}]}'; % danh sách đối tượng
    '{"noise":5}'};
for k = 1:numel(bad)
    put(file, bad{k});
    r = validate_dataset_2d(folder);                  % không ném lỗi
    verifyFalse(tc, r.ok, bad{k});
    verifyEqual(tc, level_of(r, 'noise_declared'), 'fail', bad{k});
    message(tc, @() read_dataset_2d(folder), 'metadata.json');
end
% dạng hợp lệ vẫn được cả hai chấp nhận
put(file, ['{' ok ',"gps_noise_std":[2.1,2.1,3]}']);
verifyTrue(tc, validate_dataset_2d(folder).ok);
verifyEqual(tc, read_dataset_2d(folder).meta.noise.gps_sigma, 2.1, 'AbsTol', 1e-12);
end

% ---------- kiểm tra dữ liệu ----------

function test_validator_passes_seed42(tc)
r = validate_dataset_2d(tc.TestData.folder);
verifyTrue(tc, r.ok, r.summary);
verifyFalse(tc, any(strcmp({r.checks.level}, 'warn')));
verifyTrue(tc, any(strcmp({r.checks.name}, 'truth_velocity_vs_position')));
end

function test_validator_fails_a_copy_with_zero_velocity(tc)
file = fullfile(tc.TestData.folder, 'ground_truth.csv');
g = read_csv_2d(file, {'t','x','y','vx','vy','theta','omega'});
write_csv_2d(file, {'t','x','y','vx','vy','theta','omega'}, ...
    [g.t g.x g.y 0*g.vx 0*g.vy g.theta g.omega]);
r = validate_dataset_2d(tc.TestData.folder);
verifyFalse(tc, r.ok);
verifyEqual(tc, level_of(r, 'truth_velocity_vs_position'), 'fail');
end

function test_validator_does_not_need_truth_or_metadata(tc)
delete(fullfile(tc.TestData.folder, 'ground_truth.csv'));
delete(fullfile(tc.TestData.folder, 'metadata.json'));
r = validate_dataset_2d(tc.TestData.folder);
verifyTrue(tc, r.ok);
verifyEqual(tc, level_of(r, 'noise_declared'), 'warn');
end

function test_validator_uses_the_corrected_gps_time(tc)
folder = tc.TestData.folder;
shifted(folder, 0.5);                              % cuối GPS vượt quá cuối IMU
put(fullfile(folder, 'metadata.json'), '{"gps_time_offset_s":0.5,"accel_noise_std":0.1,"gyro_noise_std":0.01,"gps_noise_std":1}');
r = validate_dataset_2d(folder);
verifyEqual(tc, level_of(r, 'gps_inside_imu_span'), 'pass');
put(fullfile(folder, 'metadata.json'), '{"accel_noise_std":0.1,"gyro_noise_std":0.01,"gps_noise_std":1}');
r = validate_dataset_2d(folder);
verifyEqual(tc, level_of(r, 'gps_inside_imu_span'), 'fail');
end

function test_validator_flags_gps_jumps_as_a_warning(tc)
file = fullfile(tc.TestData.folder, 'gps.csv');
g = read_csv_2d(file, {'t','x','y'});
g.x(40) = g.x(40) + 200;
write_csv_2d(file, {'t','x','y'}, [g.t g.x g.y]);
r = validate_dataset_2d(tc.TestData.folder);
verifyTrue(tc, r.ok);
verifyEqual(tc, level_of(r, 'gps_jumps'), 'warn');
end

function test_validator_names_every_kind_of_malformed_content(tc)
folder = tc.TestData.folder;
imu = fileread(fullfile(folder, 'imu.csv'));
gps = fileread(fullfile(folder, 'gps.csv'));
gt = fileread(fullfile(folder, 'ground_truth.csv'));
irows = splitlines(strtrim(imu));
grows = splitlines(strtrim(gps));
trows = splitlines(strtrim(gt));
join = @(rows) strjoin(rows, newline);
swap = @(rows) rows([1:10, 12, 11, 13:end]);       % hai dòng đổi chỗ: thời gian đi lùi
cases = { ...
    'imu.csv', strrep(imu, 't,ax,ay,gyro', 't,ax,ay,gz'),          'imu_columns'; ...
    'imu.csv', join([irows(1:9); {'0.2,1,NaN,3'}; irows(11:end)]),  'imu_finite'; ...
    'imu.csv', join(swap(irows)),                                  'imu_time_increasing'; ...
    'imu.csv', join([irows(1:9); {'0.2,1,2'}; irows(11:end)]),      'imu_format'; ...
    'imu.csv', 't,ax,ay,gyro',                                     'imu_rows'; ...
    'imu.csv', '',                                                 'imu_rows'; ...
    'gps.csv', strrep(gps, 't,x,y', 't,x,z'),                      'gps_columns'; ...
    'gps.csv', join([grows(1:9); {'4.5,abc,2'}; grows(11:end)]),    'gps_finite'; ...
    'gps.csv', join(swap(grows)),                                  'gps_time_increasing'; ...
    'gps.csv', join(grows(1:3)),                                   'gps_count'; ...
    'gps.csv', '',                                                 'gps_rows'; ...
    'ground_truth.csv', strrep(gt, ',omega', ',w'),                'truth_columns'; ...
    'ground_truth.csv', join([trows(1:9); {regexprep(trows{10}, '^([^,]*),[^,]*,', '$1,Inf,')}; trows(11:end)]), 'truth_finite'; ...
    'ground_truth.csv', join(swap(trows)),                         'truth_time_increasing'; ...
    'ground_truth.csv', join(trows(1:end-5)),                      'truth_length'; ...
    'ground_truth.csv', 't,x,y,vx,vy,theta,omega',                 'truth_rows'; ...
    'ground_truth.csv', '',                                        'truth_rows'; ...
    'metadata.json', '{"gps_time_offset_s":"x"}',                  'gps_delay'; ...
    'metadata.json', '{bad',                                       'noise_declared'};
for k = 1:size(cases, 1)
    file = fullfile(folder, cases{k,1});
    keep = fileread(file);
    put(file, cases{k,2});
    try
        r = validate_dataset_2d(folder);
    catch err
        verifyFail(tc, sprintf('caso %d (%s) ném lỗi: %s', k, cases{k,3}, err.message));
        put(file, keep);
        continue
    end
    verifyFalse(tc, r.ok, cases{k,3});
    verifyEqual(tc, level_of(r, cases{k,3}), 'fail', sprintf('%s (trường hợp %d)', cases{k,3}, k));
    put(file, keep);
end
end

function test_validator_throws_only_for_a_missing_imu_or_gps_file(tc)
folder = tc.TestData.folder;
delete(fullfile(folder, 'imu.csv'));
message(tc, @() validate_dataset_2d(folder), 'Thiếu file imu.csv');
write_dataset_2d(folder, make_dataset_2d(tc.TestData.cfg));
delete(fullfile(folder, 'gps.csv'));
message(tc, @() validate_dataset_2d(folder), 'Thiếu file gps.csv');
end

% ---------- chạy thử thách ----------

function test_runner_writes_all_files(tc)
out = tempname; tc.TestData.extra{end+1} = out;
result = run_challenge_2d(tc.TestData.folder, out);
verifyTrue(tc, result.valid);
for config = {'plain', 'remedies'}
    verifyTrue(tc, isfile(fullfile(out, config{1}, 'estimate.csv')));
    verifyTrue(tc, isfile(fullfile(out, config{1}, 'trajectory.png')));
end
text = fileread(fullfile(out, 'result.json'));
json = jsondecode(text);
verifyTrue(tc, json.valid);
verifyEqual(tc, fieldnames(json.configs)', {'plain', 'remedies'});
verifyTrue(tc, json.configs.plain.converged);
verifyEqual(tc, json.configs.plain.metrics.fused.rmse, result.run.plain.metrics.fused.rmse, 'RelTol', 1e-12);
verifyEqual(tc, fieldnames(json.configs.remedies.options)', {'estimate_offset', 'huber', 'fill_gaps'});
for f = fieldnames(json.files)'
    verifyEqual(tc, numel(json.files.(f{1}).sha256), 64);
end
verifyTrue(tc, isfield(json, 'matlab_version') && isfield(json.validator, 'checks'));
% sha256 so với công cụ của hệ điều hành
if ispc
    [~, listing] = system(sprintf('certutil -hashfile "%s" SHA256', fullfile(tc.TestData.folder, 'imu.csv')));
    lines = splitlines(strtrim(listing));
    verifyEqual(tc, json.files.imu_csv.sha256, strrep(strtrim(lines{2}), ' ', ''));
end
% estimate.csv khớp kết quả trong bộ nhớ (đã làm tròn 12 chữ số)
e = read_csv_2d(fullfile(out, 'plain', 'estimate.csv'), {'t','x','y','vx','vy','theta'});
verifyEqual(tc, e.x, result.run.plain.est.x, 'AbsTol', 1e-9);
end

function test_runner_reports_invalid_data_but_still_runs(tc)
file = fullfile(tc.TestData.folder, 'ground_truth.csv');
g = read_csv_2d(file, {'t','x','y','vx','vy','theta','omega'});
write_csv_2d(file, {'t','x','y','vx','vy','theta','omega'}, [g.t g.x g.y 0*g.vx 0*g.vy g.theta g.omega]);
out = tempname; tc.TestData.extra{end+1} = out;
result = run_challenge_2d(tc.TestData.folder, out);
verifyFalse(tc, result.valid);
verifyTrue(tc, isfile(fullfile(out, 'plain', 'estimate.csv')));
% kết quả kiểm tra không làm đổi cách chạy: ước lượng giống hệt khi đường thật hợp lệ
good = read_dataset_2d(tc.TestData.folder);
verifyTrue(tc, isequaln(run_pipeline_2d(good).est, result.run.plain.est));
end

function test_runner_survives_unreadable_content(tc)
put(fullfile(tc.TestData.folder, 'gps.csv'), sprintf('t,x,y\n0,0,0\n1,NaN,1\n2,1,1\n3,2,2'));
out = tempname; tc.TestData.extra{end+1} = out;
result = run_challenge_2d(tc.TestData.folder, out);
verifyFalse(tc, result.valid);
verifyNotEmpty(tc, result.read_error);
verifyTrue(tc, isfile(fullfile(out, 'result.json')));
end

function test_algorithm_does_not_read_the_truth(tc)
withTruth = tc.TestData.folder;
without = tempname; tc.TestData.extra{end+1} = without;
mkdir(without);
for name = {'imu.csv', 'gps.csv', 'metadata.json'}
    copyfile(fullfile(withTruth, name{1}), fullfile(without, name{1}));
end
outA = tempname; outB = tempname; tc.TestData.extra(end+1:end+2) = {outA, outB};
a = run_challenge_2d(withTruth, outA);
b = run_challenge_2d(without, outB);
for config = {'plain', 'remedies'}
    c = config{1};
    % ước lượng đầy đủ độ chính xác, thời điểm các nút, hội tụ, cảnh báo và số vòng lặp
    verifyTrue(tc, isequaln(a.run.(c).est, b.run.(c).est), c);
    verifyTrue(tc, isequaln(a.run.(c).est.t, b.run.(c).est.t), c);
    verifyEqual(tc, a.run.(c).est.converged, b.run.(c).est.converged);
    verifyEqual(tc, numel(a.run.(c).trace.iterations), numel(b.run.(c).trace.iterations));
    verifyTrue(tc, isequaln(a.run.(c).trace.warnings, b.run.(c).trace.warnings));
    verifyNotEmpty(tc, a.run.(c).metrics);
    verifyEmpty(tc, b.run.(c).metrics);
    verifyEmpty(tc, b.configs.(c).metrics);
end
% không có đường thật thì kiểm tra dữ liệu bỏ qua phần so với đường thật, không lỗi
verifyTrue(tc, b.valid);
end

% ---------- hàm phụ ----------

function shifted(folder, delay)
% Dời mọi thời gian GPS thêm delay giây (GPS đến muộn).
file = fullfile(folder, 'gps.csv');
g = read_csv_2d(file, {'t','x','y'});
write_csv_2d(file, {'t','x','y'}, [g.t + delay, g.x, g.y]);
end

function lvl = level_of(report, name)
k = find(strcmp({report.checks.name}, name));
assert(~isempty(k), 'không có kiểm tra "%s"', name);
lvl = report.checks(k(1)).level;
end

function put(file, text)
fid = fopen(file, 'w', 'n', 'UTF-8');
fprintf(fid, '%s', text);
fclose(fid);
end

function message(tc, fcn, expected)
try
    fcn();
    verifyFail(tc, 'đáng lẽ phải báo lỗi');
catch err
    verifySubstring(tc, err.message, expected);
end
end
