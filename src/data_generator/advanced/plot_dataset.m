function plot_dataset(traj, imu, gps, cfg, folder)
% =========================================================================
%  VẼ HÌNH KIỂM TRA (dùng chung, đưa thẳng vào slide/báo cáo)
%   Hình 1: bản đồ - đường thật, GPS, outlier, vùng mất sóng, "bóng ma" chỉ dùng IMU
%   Hình 2: 3 acc + 3 gyro - đo được vs thật
%   Hình 3: hướng (roll, pitch, yaw), tốc độ, độ cao
%   Hình 4: sai số theo thời gian
% =========================================================================
nav = ins_integrate(traj.t, imu.acc, imu.gyro, traj.pos(1,:), traj.vel(1,:), traj.R(:,:,1));
ghostErr = sqrt(sum((nav.pos - traj.pos).^2, 2));

%% Hình 1: bản đồ
f1 = figure('Name','Ban do','Position',[50 50 900 700]); hold on; grid on; axis equal;
plot(traj.pos(:,1), traj.pos(:,2), 'g-', 'LineWidth', 2);
plot(gps.enu(~gps.isOutlier,1), gps.enu(~gps.isOutlier,2), 'b.', 'MarkerSize', 12);
plot(gps.enu(gps.isOutlier,1),  gps.enu(gps.isOutlier,2),  'o', 'Color',[1 .5 0], 'MarkerSize', 7, 'LineWidth', 1.5);
for j = 1:size(cfg.gps.outages,1)
  k = traj.t >= cfg.gps.outages(j,1) & traj.t <= cfg.gps.outages(j,2);
  plot(traj.pos(k,1), traj.pos(k,2), 'k-', 'LineWidth', 5);
end
lim = axis;
plot(nav.pos(:,1), nav.pos(:,2), 'r--', 'LineWidth', 1.2);
axis(lim + [-1 1 -1 1]*0.15*max(lim(2)-lim(1), lim(4)-lim(3)));
xlabel('Đông E [m]'); ylabel('Bắc N [m]');
title(sprintf('%s | IMU: %s | bóng ma lệch %.0f m sau %.0f s', strrep(cfg.name,'_','\_'), ...
      cfg.imuGrade, ghostErr(end), traj.t(end)));
legend({'Đường thật','GPS','GPS outlier','Đoạn mất GPS','Chỉ dùng IMU'}, 'Location','best');

%% Hình 2: IMU
f2 = figure('Name','IMU','Position',[80 80 1200 650]);
names = {'acc x','acc y','acc z','gyro x','gyro y','gyro z'};
for i = 1:6
  subplot(2,3,i); hold on; grid on;
  if i <= 3, m = imu.acc(:,i); tr = imu.acc_true(:,i); u = 'm/s^2';
  else,      m = rad2deg(imu.gyro(:,i-3)); tr = rad2deg(imu.gyro_true(:,i-3)); u = 'deg/s'; end
  plot(imu.t, m, 'Color', [0.6 0.75 1]); plot(imu.t, tr, 'k-', 'LineWidth', 1.3);
  title(names{i}); xlabel('t [s]'); ylabel(u);
  if i == 1, legend({'Đo được','Thật'}); end
end

%% Hình 3: hướng, tốc độ, độ cao
f3 = figure('Name','Huong','Position',[110 110 1000 650]);
lbl = {'roll','pitch','yaw'};
for i = 1:3
  subplot(2,2,i); plot(traj.t, rad2deg(traj.eul(:,i)), 'LineWidth', 1.3); grid on;
  title([lbl{i} ' [deg]']); xlabel('t [s]');
end
subplot(2,2,4);
ax = plotyy(traj.t, sqrt(sum(traj.vel.^2,2))*3.6, traj.t, traj.pos(:,3));
ylabel(ax(1), 'tốc độ [km/h]'); ylabel(ax(2), 'độ cao [m]'); grid on;
title('Tốc độ & độ cao'); xlabel('t [s]');

%% Hình 4: sai số theo thời gian
f4 = figure('Name','Sai so','Position',[140 140 1000 450]);
subplot(1,2,1); semilogy(traj.t, max(ghostErr,1e-3), 'r', 'LineWidth', 1.3); grid on;
title('Chỉ dùng IMU: lệch so với đường thật'); xlabel('t [s]'); ylabel('m (thang log)');
subplot(1,2,2); hold on; grid on;
gErr = sqrt(sum((gps.enu(:,1:2) - gps.enu_true(:,1:2)).^2, 2));
stem(gps.t, gErr, 'b.'); plot(gps.t(gps.isOutlier), gErr(gps.isOutlier), 'o', 'Color',[1 .5 0]);
title('Sai số ngang của GPS'); xlabel('t [s]'); ylabel('m');

if nargin > 4
  figs = [f1 f2 f3 f4]; nm = {'fig1_map','fig2_imu','fig3_attitude','fig4_errors'};
  for i = 1:4
    try
      saveas(figs(i), fullfile(folder, [nm{i} '.png']));
    catch err
      warning('Không lưu được %s: %s', nm{i}, err.message);
    end
  end
end
end
