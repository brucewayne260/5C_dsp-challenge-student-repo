%% =========================================================================
%  MAIN - SINH DATA SET IMU + GPS (CHẠY FILE NÀY)
%  =========================================================================
%  Luồng dữ liệu:
%
%    cfg ──► [Phần 1] traj_generate ──► quỹ đạo thật (đáp án)
%                     │
%                     ├──► [Phần 2] imu_generate ──► imu.csv (3 acc + 3 gyro)
%                     │
%                     └──► [Phần 3] gps_generate ──► gps.csv
%                                    │
%            [Phần 4] Frames (đổi hệ tọa độ, hướng) dùng chung cho cả 3 phần
%            [Phần 4] check_dataset (kiểm tra) + save_dataset (xuất file)
%
%  Phân công:
%    Người 1: traj_generate.m
%    Người 2: imu_params.m, imu_generate.m, ins_integrate.m, compare_with_imuSensor.m
%    Người 3: gps_generate.m
%    Người 4: Frames.m, check_dataset.m, save_dataset.m
% =========================================================================
clear; clc; close all;

cfg = default_config();          % luật chung + thông số mặc định

%% ---- Kịch bản dùng cho baseline (đã chốt) ----
cfg.name     = 'S2_figure8_consumer';
cfg.scenario = 'figure8';        % quỹ đạo hình số 8
cfg.imuGrade = 'consumer';       % IMU rẻ (có bias)
cfg.gps.outages = [40 55];       % mất GPS từ giây 40 đến 55

%% ---- Chạy ----
tic;
traj = traj_generate(cfg);                                       % Phần 1
imu  = imu_generate(traj, imu_params(cfg.imuGrade), cfg.seed);   % Phần 2
gps  = gps_generate(traj, cfg.gps, cfg.lla0, cfg.seed + 1);      % Phần 3
rep  = check_dataset(traj, imu, gps, cfg);                       % Phần 4
folder = save_dataset(traj, imu, gps, cfg);                      % Phần 4
if cfg.makePlots
  try
    plot_dataset(traj, imu, gps, cfg, folder);
  catch err
    warning('Bỏ qua hình data: %s', err.message);
  end
end
fprintf('Xong trong %.1f s. Quãng đường: %.0f m, tốc độ max: %.1f km/h\n', toc, ...
        sum(sqrt(sum(diff(traj.pos).^2, 2))), max(sqrt(sum(traj.vel.^2, 2)))*3.6);
