%% =========================================================================
%  SINH 4 KỊCH BẢN (đều là quỹ đạo hình số 8, chỉ khác điều kiện)
%  =========================================================================
%   S1_figure8_ideal     : IMU lý tưởng, GPS không outlier, không mất sóng
%                          -> kiểm tra code đúng
%   S2_figure8_consumer  : IMU rẻ, 3% outlier, mất GPS giây 40-55
%                          -> kịch bản chính (đã trình thầy)
%   S3_figure8_tunnel    : như S2 nhưng mất GPS 30 s (giây 40-70)
%                          -> thử chịu mất sóng
%   S4_figure8_outliers  : như S2 nhưng 10% outlier, không mất sóng
%                          -> thử chống outlier
% =========================================================================
clear; clc; close all;

suite = {};

c = default_config(); c.name = 'S1_figure8_ideal';
c.imuGrade = 'ideal'; c.gps.outlierProb = 0; c.gps.outages = zeros(0,2);
suite{end+1} = c;

c = default_config(); c.name = 'S2_figure8_consumer';
suite{end+1} = c;

c = default_config(); c.name = 'S3_figure8_tunnel';
c.gps.outages = [40 70];
suite{end+1} = c;

c = default_config(); c.name = 'S4_figure8_outliers';
c.gps.outlierProb = 0.10; c.gps.outages = zeros(0,2);
suite{end+1} = c;

for i = 1:numel(suite)
  cfg  = suite{i};
  traj = traj_generate(cfg);
  imu  = imu_generate(traj, imu_params(cfg.imuGrade), cfg.seed);
  gps  = gps_generate(traj, cfg.gps, cfg.lla0, cfg.seed + 1);
  check_dataset(traj, imu, gps, cfg);
  folder = save_dataset(traj, imu, gps, cfg);
  if cfg.makePlots
    try                                   % lỗi vẽ hình không làm dừng cả chương trình
      plot_dataset(traj, imu, gps, cfg, folder);
    catch err
      warning('Bỏ qua hình data của %s: %s', cfg.name, err.message);
    end
    close all;
  end
end
