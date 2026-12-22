function make_sim_samples()
%MAKE_SIM_SAMPLES  Các câu trả lời lưu sẵn, dùng khi máy không có MATLAB.
%   File đã có thì giữ nguyên từng byte; muốn tạo lại thì xoá file đó trước.
%   Ghi <tên>.json và samples.json (tên, tiêu đề, tham số) vào web/sample/sim.

here = fileparts(mfilename('fullpath'));
addpath(here, fullfile(here, '..', '..', 'ins_gps_2d'));
folder = fullfile(here, '..', 'sample', 'sim');
if ~exist(folder, 'dir'), mkdir(folder); end
table = jsondecode(fileread(fullfile(here, 'sim_parameters.json')));
base = struct();
for i = 1:numel(table.parameters)
    q = table.parameters(i);
    base.(q.key) = q.default;
end
offset = {'offset_ax', 15, 'offset_ay', -10, 'offset_gyro', 0.25};
cases = { ...
    'baseline',       'Mặc định của baseline',            {}; ...
    'gps-nhieu-manh', 'GPS nhiễu mạnh',                   {'gps_sigma', 8}; ...
    'imu-nhieu-manh', 'IMU nhiễu mạnh',                   {'accel_density', 8000, 'gyro_density', 0.1}; ...
    'khong-loc',      'Không lọc số đo IMU',              {'filter_type', 'none'}; ...
    'xe-chay-nhanh',  'Xe chạy nhanh',                    {'lap_time_s', 20}; ...
    'tin-gps-qua',    'Thuật toán tin GPS quá mức',       {'believed_gps_noise', 0.2}; ...
    'imu-lech',       'IMU bị lệch, chưa chữa',           offset; ...
    'imu-lech-chua',  'IMU bị lệch, thuật toán tự tìm',   [offset, {'estimate_offset', 'on'}]; ...
    'gps-sai-huber',  'GPS báo sai 10 %, bật Huber',      {'wrong_share', 10, 'huber', 'on'}; ...
    'tat-ca',         'Tất cả cùng lúc, chữa cả hai', ...
        [offset, {'gap_length_s', 15, 'wrong_share', 10, 'estimate_offset', 'on', 'huber', 'on'}]};
% sáu kết quả của phần A không có các khoá của nhóm "hard"
isHard = strcmp({table.parameters.group}, 'hard');
hardKeys = {table.parameters(isHard).key};
list = cell(1, size(cases, 1));
for k = 1:size(cases, 1)
    p = base;
    change = cases{k,3};
    for i = 1:2:numel(change), p.(change{i}) = change{i+1}; end
    file = fullfile(folder, [cases{k,1} '.json']);
    if ~exist(file, 'file')
        write(file, web_run_sim(jsonencode(struct('request', 0, 'params', p))));
    end
    if k <= 6, p = rmfield(p, hardKeys); end
    list{k} = struct('name', cases{k,1}, 'title', cases{k,2}, 'params', p);
end
write(fullfile(folder, 'samples.json'), jsonencode(struct('samples', {list})));
end

function write(path, text)
fid = fopen(path, 'w', 'n', 'UTF-8');
fwrite(fid, unicode2native(text, 'UTF-8'));
fclose(fid);
end
