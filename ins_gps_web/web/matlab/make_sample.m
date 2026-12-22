function make_sample()
%MAKE_SAMPLE  Tạo lần chạy lưu sẵn (web/sample) để trang web dùng được khi không có MATLAB.
%   Đi đúng đường mà máy chủ dùng: web_run_baseline, seed 42, tham số mặc định.

here = fileparts(mfilename('fullpath'));
addpath(here, fullfile(here, '..', '..', 'ins_gps_2d'));
folder = fullfile(here, '..', 'sample');
if ~exist(folder, 'dir'), mkdir(folder); end
cfg = default_config_2d();
req = struct('mode', 'baseline', 'seed', cfg.seed, 'filter', cfg.filter, ...
             'run_dir', folder, 'run_id', 'sample', 'source', 'sample');
text = web_run_baseline(jsonencode(req));
fid = fopen(fullfile(folder, 'run.json'), 'w', 'n', 'UTF-8');
closer = onCleanup(@() fclose(fid));
fprintf(fid, '%s', text);
end
