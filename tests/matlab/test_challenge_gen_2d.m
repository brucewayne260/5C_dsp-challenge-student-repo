function tests = test_challenge_gen_2d
%TEST_CHALLENGE_GEN_2D  Kiểm thử bộ sinh 5 bộ dữ liệu thử thách 2D của Nhóm 5C.
tests = functiontests(localfunctions);
end

function setupOnce(tc)
root = fileparts(fileparts(fileparts(mfilename('fullpath'))));
addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
        fullfile(root, 'src', 'algorithm', 'baseline'), ...
        fullfile(root, 'src', 'evaluator'), ...
        fullfile(root, 'src', 'data_generator', 'challenge'));

tc.TestData.names = {'urban_canyon', 'city_stop_and_turn', ...
                     'cheap_imu_moving_start', 'gps_timing', 'combined'};
tc.TestData.dirA = tempname;
tc.TestData.dirB = tempname;

t0 = tic;
tc.TestData.summaryA = generate_challenge_2d(tc.TestData.dirA);
tc.TestData.summaryB = generate_challenge_2d(tc.TestData.dirB);
tc.TestData.elapsed = toc(t0);
end

function teardownOnce(tc)
if exist(tc.TestData.dirA, 'dir')
    rmdir(tc.TestData.dirA, 's');
end
if exist(tc.TestData.dirB, 'dir')
    rmdir(tc.TestData.dirB, 's');
end
end

function test_five_folders_and_all_required_files_exist(tc)
names = tc.TestData.names;
files = {'imu.csv', 'gps.csv', 'ground_truth.csv', 'metadata.json', 'events.json', 'README.md'};
for k = 1:numel(names)
    folder = fullfile(tc.TestData.dirA, names{k});
    verifyTrue(tc, isfolder(folder), ['Thiếu thư mục ' names{k}]);
    for f = 1:numel(files)
        p = fullfile(folder, files{f});
        verifyTrue(tc, isfile(p), ['Thiếu file ' p]);
    end
end
verifyLessThan(tc, tc.TestData.elapsed, 60);
end

function test_regeneration_produces_byte_identical_csvs(tc)
names = tc.TestData.names;
csvs = {'imu.csv', 'gps.csv', 'ground_truth.csv'};
for k = 1:numel(names)
    for c = 1:numel(csvs)
        a = read_bytes(fullfile(tc.TestData.dirA, names{k}, csvs{c}));
        b = read_bytes(fullfile(tc.TestData.dirB, names{k}, csvs{c}));
        verifyEqual(tc, a, b, sprintf('CSV không giống hệt từng byte: %s/%s', names{k}, csvs{c}));
    end
end
end

function test_all_self_checks_and_reader_pass_without_warnings(tc)
names = tc.TestData.names;
for k = 1:numel(names)
    folder = fullfile(tc.TestData.dirA, names{k});
    % Tự kiểm tra độc lập trên các file đã ghi ra đĩa
    chk = check_challenge_2d(folder);
    verifyTrue(tc, chk.ok, ['Tự kiểm tra thất bại cho ' names{k}]);

    % Đọc bằng read_dataset_2d không sinh cảnh báo
    d = read_dataset_2d(folder);
    verifyEmpty(tc, d.warnings, ['read_dataset_2d có cảnh báo cho ' names{k}]);

    % Bộ kiểm tra validate_dataset_2d (nếu có) đánh giá dữ liệu hợp lệ
    if exist('validate_dataset_2d', 'file') == 2
        rep = validate_dataset_2d(folder);
        verifyTrue(tc, rep.ok, ['validate_dataset_2d báo lỗi cho ' names{k} ': ' rep.summary]);
    end
end
end

function test_csv_headers_match_baseline_spec_exactly(tc)
names = tc.TestData.names;
expected = {'imu.csv', 't,ax,ay,gyro'; ...
            'gps.csv', 't,x,y'; ...
            'ground_truth.csv', 't,x,y,vx,vy,theta,omega'};
for k = 1:numel(names)
    folder = fullfile(tc.TestData.dirA, names{k});
    for h = 1:size(expected, 1)
        lines = splitlines(fileread(fullfile(folder, expected{h, 1})));
        verifyEqual(tc, lines{1}, expected{h, 2}, ...
            sprintf('Sai dòng tiêu đề trong %s/%s', names{k}, expected{h, 1}));
    end
end
end

function test_metadata_has_both_key_styles_and_no_event_times(tc)
names = tc.TestData.names;
forbidden = {'faults', 'outage', 'outages', 'bursts', 'events', 'bias', ...
             'offset', 'wrong_t', 'dropped', 'gap', 'self_checks'};
for k = 1:numel(names)
    folder = fullfile(tc.TestData.dirA, names{k});
    meta = jsondecode(erase(fileread(fullfile(folder, 'metadata.json'), 'Encoding', 'UTF-8'), char(65279)));
    % Cả hai bộ khoá nhiễu phải có mặt và bằng nhau
    verifyEqual(tc, meta.accel_noise_std, meta.noise.accel_sigma, 'AbsTol', 1e-12);
    verifyEqual(tc, meta.gyro_noise_std,  meta.noise.gyro_sigma,  'AbsTol', 1e-12);
    verifyEqual(tc, meta.gps_noise_std,   meta.noise.gps_sigma,   'AbsTol', 1e-12);

    % Không rò rỉ khoá sự kiện thực tế
    keys = fieldnames(meta);
    for f = 1:numel(forbidden)
        verifyFalse(tc, ismember(forbidden{f}, keys), ...
            sprintf('metadata.json của %s chứa khoá cấm "%s".', names{k}, forbidden{f}));
    end

    % challenge chỉ chứa tên kịch bản và danh sách tên loại hiệu ứng (chuỗi)
    verifyEqual(tc, meta.challenge.scenario, names{k});
    verifyTrue(tc, iscellstr(meta.challenge.effects) || isstring(meta.challenge.effects));
end
end

function test_delayed_combined_time_convention_and_outage_boundaries(tc)
% Kiểm tra quy ước thời gian vật lý trên kịch bản combined (có trễ 0.33 s + mất sóng + đợt sai)
folder = fullfile(tc.TestData.dirA, 'combined');
meta   = jsondecode(erase(fileread(fullfile(folder, 'metadata.json'), 'Encoding', 'UTF-8'), char(65279)));
events = jsondecode(erase(fileread(fullfile(folder, 'events.json'),   'Encoding', 'UTF-8'), char(65279)));
gpsRaw = read_csv_2d(fullfile(folder, 'gps.csv'), {'t', 'x', 'y'});
d      = read_dataset_2d(folder);

verifyEqual(tc, events.time_convention, 'physical');
verifyEqual(tc, meta.gps_time_offset_s, 0.33, 'AbsTol', 1e-12);

% Thời gian GPS sau khi trừ độ trễ khai báo trùng với kết quả của read_dataset_2d
tPhys = gpsRaw.t - meta.gps_time_offset_s;
verifyEqual(tc, tPhys, d.gps.t, 'AbsTol', 1e-9);
verifyGreaterThanOrEqual(tc, min(tPhys), d.imu.t(1) - 1e-9);
verifyLessThanOrEqual(tc, max(tPhys), d.imu.t(end) + 1e-9);

% Kiểm tra cửa sổ mất sóng và 4 đợt số đọc sai theo thời gian vật lý
w = events.gps.outage.window_phys_s;
verifyGreaterThan(tc, w(1), 10);
verifyLessThan(tc, w(2), 110);
verifyEqual(tc, w(2) - w(1), 20, 'AbsTol', 1e-9);
verifyEqual(tc, sum(tPhys >= w(1) - 1e-9 & tPhys <= w(2) + 1e-9), 0);

bursts = events.gps.bursts;
verifyNumElements(tc, bursts, 4);
for b = 1:numel(bursts)
    bs = bursts(b).start_phys_s;
    be = bursts(b).end_phys_s;
    verifyGreaterThan(tc, bs, 10);
    verifyLessThan(tc, be, 110);
    % Không chồng lấn với cửa sổ mất sóng
    verifyTrue(tc, be < w(1) - 1e-9 || bs > w(2) + 1e-9, ...
        sprintf('Đợt sai %d chồng lên cửa sổ mất sóng.', b));
    % Không chồng lấn với các đợt khác
    for b2 = b + 1:numel(bursts)
        verifyTrue(tc, be < bursts(b2).start_phys_s - 1e-9 || bs > bursts(b2).end_phys_s + 1e-9, ...
            sprintf('Đợt sai %d chồng lên đợt %d.', b, b2));
    end
end

% Thử cả hai biên cửa sổ mất sóng: chèn giả 1 mẫu GPS đúng biên w(1) + delay hoặc w(2) + delay
% phải làm check_challenge_2d báo lỗi 'check_challenge_2d:failed' (nhận ra vi phạm mất sóng)
for edgeIdx = 1:2
    badDir = tempname;
    copyfile(folder, badDir);
    cleanupBad = onCleanup(@() rmdir(badDir, 's'));
    tBad = [gpsRaw.t; w(edgeIdx) + meta.gps_time_offset_s];
    xBad = [gpsRaw.x; gpsRaw.x(1)];
    yBad = [gpsRaw.y; gpsRaw.y(1)];
    [tBad, ord] = sort(tBad);
    write_csv_2d(fullfile(badDir, 'gps.csv'), {'t', 'x', 'y'}, [tBad xBad(ord) yBad(ord)]);
    try
        check_challenge_2d(badDir);
        verifyFail(tc, 'Chèn mẫu GPS tại biên mất sóng nhưng check_challenge_2d không báo lỗi.');
    catch err
        verifyEqual(tc, err.identifier, 'check_challenge_2d:failed');
        verifySubstring(tc, err.message, 'cửa sổ mất sóng');
    end
    clear cleanupBad;
end
end

function test_config_and_manifests_document_burst_drift_and_route_choices(tc)
% Mọi hằng số trôi trong đợt GPS sai và dựng biên dạng tuyến nằm trong challenge_config_2d
% và được ghi rõ kèm nguồn/lựa chọn của nhóm trong README.md.
names = tc.TestData.names;
for k = 1:numel(names)
    cfg = challenge_config_2d(names{k});
    verifyEqual(tc, cfg.gps_errors.burst_mag_drift_span_max_m, 3.0, 'AbsTol', 1e-12);
    verifyEqual(tc, cfg.gps_errors.burst_dir_drift_span_max_deg, 12.0, 'AbsTol', 1e-12);
    verifyEqual(tc, cfg.gps_errors.event_guard_fixes, 1);
    verifyEqual(tc, cfg.route.rk4_step_s, 0.001, 'AbsTol', 1e-12);
    verifyGreaterThanOrEqual(tc, cfg.route.yaw_ramp_s, 1.0);

    md = fileread(fullfile(tc.TestData.dirA, names{k}, 'README.md'), 'Encoding', 'UTF-8');
    verifySubstring(tc, md, 'Bảng tham số dựng biên dạng tuyến đường');
    verifySubstring(tc, md, sprintf('%.2f s', cfg.route.yaw_ramp_s));
    if cfg.gps_errors.num_bursts > 0
        verifySubstring(tc, md, 'u ∈ [-0.5, +0.5]');
        verifySubstring(tc, md, '[-3.0, +3.0] m');
        verifySubstring(tc, md, '±1.5 m');
        verifySubstring(tc, md, '[-12.0°, +12.0°]');
        verifySubstring(tc, md, '±6.0°');
    end
end
end

function bytes = read_bytes(path)
fid = fopen(path, 'r');
assert(fid >= 0, 'Không mở được %s', path);
closer = onCleanup(@() fclose(fid));
bytes = fread(fid, Inf, '*uint8');
end
