function make_noise_sweep()
%MAKE_NOISE_SWEEP  Ghi web/sample/noise_sweep.json (chạy vài phút là cùng).

here = fileparts(mfilename('fullpath'));
addpath(fullfile(here, '..', '..', 'ins_gps_2d'));
text = jsonencode(sweep_noise_2d());
fid = fopen(fullfile(here, '..', 'sample', 'noise_sweep.json'), 'w', 'n', 'UTF-8');
if fid < 0, error('Không ghi được file noise_sweep.json.'); end
closer = onCleanup(@() fclose(fid));
fprintf(fid, '%s', text);
end
