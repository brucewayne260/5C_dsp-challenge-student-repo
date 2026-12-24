function result = run_challenge_2d(folder, outFolder)
%RUN_CHALLENGE_2D  Chạy thuật toán 2D trên một bộ dữ liệu bất kỳ và ghi kết quả.
%   result = run_challenge_2d(folder, outFolder)
%   Làm theo thứ tự: kiểm tra dữ liệu (validate_dataset_2d), đọc (read_dataset_2d),
%   chạy hai cấu hình CỐ ĐỊNH rồi ghi vào outFolder:
%     result.json                  tóm tắt: file vào (sha256), kiểm tra, ghi chú, kết quả
%     <cấu hình>/estimate.csv      t,x,y,vx,vy,theta
%     <cấu hình>/trajectory.png    hình quỹ đạo
%   Hai cấu hình đã khai báo từ trước, không đổi sau khi xem điểm:
%     plain    = mặc định (struct())
%     remedies = estimate_offset, huber, fill_gaps đều bật
%   Thuật toán KHÔNG đọc ground_truth.csv; chỉ bước chấm điểm đọc. Kết quả kiểm tra dữ
%   liệu không được dùng để chọn tuỳ chọn. result.valid = false khi dữ liệu không hợp lệ,
%   nhưng vẫn chạy nếu đọc được.
%   result.run.<cấu hình> giữ kết quả đầy đủ (độ chính xác gốc) của run_pipeline_2d.

configs = struct( ...
    'plain', struct(), ...
    'remedies', struct('estimate_offset', 'on', 'huber', 'on', 'fill_gaps', 'on'));
if ~isfolder(outFolder), mkdir(outFolder); end

report = validate_dataset_2d(folder);
result = struct('folder', folder, 'valid', report.ok, 'report', report, ...
    'read_error', '', 'warnings', {{}}, 'notes', {{}}, 'run', struct(), 'configs', struct());

data = [];
try
    data = read_dataset_2d(folder);
    result.warnings = data.warnings;
    result.notes = data.notes;
catch err
    result.read_error = err.message;      % không đọc được thì không chạy, nhưng vẫn ghi result.json
    result.valid = false;
end

names = fieldnames(configs);
for k = 1:numel(names)
    name = names{k};
    opts = configs.(name);
    entry = struct('options', opts, 'error', '', 'converged', false, 'iterations', NaN, ...
        'seconds', NaN, 'warnings', {{}}, 'metrics', []);
    if ~isempty(data)
        clock = tic;
        try
            out = run_pipeline_2d(data, opts);
            entry.seconds = toc(clock);
            entry.converged = out.est.converged;
            entry.iterations = numel(out.trace.iterations) - 1;
            entry.warnings = out.trace.warnings;
            entry.metrics = out.metrics;
            result.run.(name) = out;
            write_outputs(fullfile(outFolder, name), data, out);
        catch err
            entry.error = err.message;
        end
    end
    result.configs.(name) = entry;
end

summary = struct('folder', folder, 'files', input_hashes(folder), 'valid', result.valid, ...
    'validator', report, 'read_error', result.read_error, 'warnings', {result.warnings}, ...
    'notes', {result.notes}, 'configs', result.configs, ...
    'matlab_version', version(), 'matlab_release', version('-release'));
fid = fopen(fullfile(outFolder, 'result.json'), 'w', 'n', 'UTF-8');
if fid < 0
    error('Không ghi được result.json trong %s.', outFolder);
end
closer = onCleanup(@() fclose(fid));
fprintf(fid, '%s\n', jsonencode(summary, 'PrettyPrint', true, 'ConvertInfAndNaN', true));
end

function write_outputs(folder, data, out)
if ~isfolder(folder), mkdir(folder); end
e = out.est;
write_csv_2d(fullfile(folder, 'estimate.csv'), {'t','x','y','vx','vy','theta'}, ...
    [e.t e.x e.y e.vx e.vy e.theta]);
% vẽ ngầm, không hiện cửa sổ
old = get(0, 'DefaultFigureVisible');
set(0, 'DefaultFigureVisible', 'off');
restore = onCleanup(@() set(0, 'DefaultFigureVisible', old));
fig = plot_result_2d(data, out, fullfile(folder, 'trajectory.png'));
close(fig);
end

function files = input_hashes(folder)
% sha256 của từng file đầu vào có mặt (Java MessageDigest).
files = struct();
for name = {'imu.csv', 'gps.csv', 'ground_truth.csv', 'metadata.json'}
    path = fullfile(folder, name{1});
    if isfile(path)
        key = strrep(name{1}, '.', '_');
        files.(key) = struct('file', name{1}, 'sha256', sha256_file(path));
    end
end
end

function hex = sha256_file(path)
fid = fopen(path, 'r');
if fid < 0
    error('Không đọc được %s.', path);
end
bytes = fread(fid, Inf, '*uint8');
fclose(fid);
digest = java.security.MessageDigest.getInstance('SHA-256');
digest.update(bytes);
raw = typecast(digest.digest(), 'uint8');
hex = lower(reshape(dec2hex(raw, 2).', 1, []));
end
