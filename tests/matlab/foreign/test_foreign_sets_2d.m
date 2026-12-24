function tests = test_foreign_sets_2d
%TEST_FOREIGN_SETS_2D  Kiểm tra bộ đọc, bộ kiểm tra dữ liệu và bộ chạy trên dữ liệu 2D của nhóm 5B.
%   Dữ liệu của nhóm khác KHÔNG nằm trong kho này. Đặt biến môi trường FOREIGN_DATA_ROOT là
%   thư mục chứa hai bản sao (DSP_Team5A_FactorGraph và Group5B_FactorGraph). Thiếu biến hoặc
%   thiếu bộ nào thì bài kiểm tra tương ứng được bỏ qua, không báo lỗi.
%   Cách chạy: setenv('FOREIGN_DATA_ROOT', '...'); runtests('tests/matlab/foreign')
%   runtests('tests/matlab') không chạy thư mục này (không xét thư mục con).
tests = functiontests(localfunctions);
end

function setupOnce(tc)
root = fileparts(fileparts(fileparts(fileparts(mfilename('fullpath')))));
addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
        fullfile(root, 'src', 'algorithm', 'baseline'), ...
        fullfile(root, 'src', 'evaluator'));
tc.TestData.root = getenv('FOREIGN_DATA_ROOT');
end

function folder = find_set(tc, name)
assumeTrue(tc, ~isempty(tc.TestData.root), ...
    'Chưa đặt biến môi trường FOREIGN_DATA_ROOT: bỏ qua kiểm thử dữ liệu nhóm khác.');
folder = fullfile(tc.TestData.root, 'Group5B_FactorGraph', 'data', 'baseline', name);
assumeTrue(tc, isfolder(folder), sprintf('Không thấy bộ dữ liệu %s: bỏ qua.', folder));
end

function test_validator_fails_custom_equation(tc)
r = validate_dataset_2d(find_set(tc, 'baseline_custom_equation'));
verifyFalse(tc, r.ok, r.summary);
k = strcmp({r.checks.name}, 'truth_velocity_vs_position');
verifyEqual(tc, r.checks(k).level, 'fail');
end

function test_validator_passes_the_other_two_sets(tc)
for name = {'baseline_preset', 'baseline_random_fourier'}
    r = validate_dataset_2d(find_set(tc, name{1}));
    verifyTrue(tc, r.ok, [name{1} ': ' r.summary]);
end
end

function test_reader_reports_notes_not_warnings_for_the_5b_keys(tc)
for name = {'baseline_preset', 'baseline_random_fourier', 'baseline_custom_equation'}
    d = read_dataset_2d(find_set(tc, name{1}));
    verifyEmpty(tc, d.warnings, name{1});
    verifyNumElements(tc, d.notes, 3, name{1});
    verifyEqual(tc, d.meta.noise.accel_sigma, 0.15);
end
end

function test_runner_runs_on_baseline_preset(tc)
folder = find_set(tc, 'baseline_preset');
out = tempname;
cleanup = onCleanup(@() rmdir(out, 's'));
result = run_challenge_2d(folder, out);
verifyTrue(tc, result.valid);
verifyTrue(tc, isfile(fullfile(out, 'result.json')));
verifyTrue(tc, isfile(fullfile(out, 'plain', 'estimate.csv')));
verifyTrue(tc, isfile(fullfile(out, 'remedies', 'trajectory.png')));
verifyNotEmpty(tc, result.configs.plain.metrics);
end
