%% =========================================================================
%  CHẠY BASELINE fg_simple TRÊN CẢ 4 KỊCH BẢN + IN BẢNG SO SÁNH
%  =========================================================================
%  Cần chạy generate_scenario_suite.m trước (hoặc chạy run_all.m).
%  Mỗi kịch bản cho ra trong thư mục của nó:
%    fg_simple_map.png, fg_simple_error.png, fg_simple_attitude.png,
%    fg_simple_estimate.csv
% =========================================================================
clear; clc; close all;

scen = {'S1_figure8_ideal', 'S2_figure8_consumer', ...
        'S3_figure8_tunnel', 'S4_figure8_outliers'};

R = cell(size(scen));
for i = 1:numel(scen)
  R{i} = fg_simple(fullfile('datasets', scen{i}));
  close all;
end

%% Bảng tổng hợp RMSE vị trí ngang (đưa thẳng vào slide)
fprintf('\n================= TỔNG HỢP RMSE VỊ TRÍ NGANG (m) =================\n');
fprintf('%-22s %10s %12s %14s %14s\n', 'Kịch bản', 'Chỉ GPS', 'Chỉ IMU', 'Baseline FG', 'Lúc mất GPS');
for i = 1:numel(scen)
  r = R{i};
  fprintf('%-22s %10.2f %12.1f %14.2f %14.2f\n', scen{i}, ...
          r.rmse.gps(1), r.rmse.imu(1), r.rmse.fg(1), r.rmseOutageFG);
end
fprintf('==================================================================\n');
fprintf('(Lúc mất GPS = NaN nghĩa là kịch bản đó không có đoạn mất sóng)\n');
