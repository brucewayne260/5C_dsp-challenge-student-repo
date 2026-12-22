function make_noise_sweep()
%MAKE_NOISE_SWEEP  Ghi web/sample/noise_sweep.json (chạy vài phút là cùng).

here = fileparts(mfilename('fullpath'));
root = fullfile(here, '..', '..');
addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
        fullfile(root, 'src', 'algorithm', 'baseline'), ...
        fullfile(root, 'src', 'evaluator'));
text = jsonencode(sweep_noise_2d());
fid = fopen(fullfile(here, '..', 'sample', 'noise_sweep.json'), 'w', 'n', 'UTF-8');
if fid < 0, error('Không ghi được file noise_sweep.json.'); end
closer = onCleanup(@() fclose(fid));
fprintf(fid, '%s', text);
end
