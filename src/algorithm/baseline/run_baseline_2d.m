function out = run_baseline_2d()
%RUN_BASELINE_2D  Chạy baseline từ đầu đến cuối: gõ run_baseline_2d trong MATLAB.
%   Tạo dữ liệu vào datasets/baseline_seed42, kết hợp, chấm điểm, in bảng,
%   lưu estimate.csv và hình trajectory.png.

here = fileparts(mfilename('fullpath'));
cfg = default_config_2d();
folder = fullfile(here, 'datasets', sprintf('baseline_seed%d', cfg.seed));
write_dataset_2d(folder, make_dataset_2d(cfg));
data = read_dataset_2d(folder);
out = run_pipeline_2d(data);

e = out.est;
write_csv_2d(fullfile(folder, 'estimate.csv'), {'t','x','y','vx','vy','theta'}, ...
    [e.t e.x e.y e.vx e.vy e.theta]);
m = out.metrics;
fprintf('\nSai số vị trí (m)      RMSE   Trung bình   Lớn nhất\n');
rows = {'Kết hợp IMU + GPS', m.fused; 'Chỉ dùng GPS', m.gps_only; 'Chỉ dùng IMU', m.imu_only};
for k = 1:3
    v = rows{k,2};
    fprintf('%-20s %7.3f %10.3f %11.3f\n', rows{k,1}, v.rmse, v.mean, v.max);
end
fprintf('Số vòng lặp: %d. Kết quả ở thư mục %s\n', numel(out.trace.iterations) - 1, folder);
plot_result_2d(data, out, fullfile(folder, 'trajectory.png'));
end
