function rep = check_dataset(traj, imu, gps, cfg)
% =========================================================================
%  PHẦN 4 (NGƯỜI 4) - KIỂM TRA DATA SET CÓ ĐÚNG KHÔNG
% =========================================================================
%  Đây là phần làm cho project "chỉn chu": chứng minh data sinh ra đúng.
%   [1] Đổi hệ tọa độ đi rồi về phải ra đúng giá trị ban đầu
%   [2] Đứng yên -> gia tốc kế lý tưởng đo đúng [0 0 9.81]
%   [3] VÒNG KÍN: IMU lý tưởng tích phân lại phải ra đúng quỹ đạo
%   [4] Nhiễu IMU sinh ra có đúng mức đã đặt không (đo lúc đứng yên)
%   [5] Nhiễu GPS sinh ra có đúng mức đã đặt không
% =========================================================================
fprintf('\n================ KIỂM TRA DATA SET: %s ================\n', cfg.name);
rep = struct();

%% [1] Đổi hệ tọa độ đi rồi về
enu  = (rand(500,3) - 0.5) .* [10000 10000 500];
back = Frames.lla2enu(Frames.enu2lla(enu, cfg.lla0), cfg.lla0);
rep.coordRoundTrip_m = max(abs(back(:) - enu(:)));
report('[1] ENU -> LLA -> ENU (sai lệch lớn nhất)', rep.coordRoundTrip_m, 'm', rep.coordRoundTrip_m < 1e-3);

%% [2] Trọng lực lúc đứng yên
kS = 1:round(0.8*cfg.tStill*traj.fs);
g_meas = mean(imu.acc_true(kS,:), 1);
rep.gravityErr = norm(g_meas - [0 0 9.81]);
report('[2] Gia tốc kế lý tưởng lúc đứng yên lệch [0 0 9.81]', rep.gravityErr, 'm/s^2', rep.gravityErr < 1e-3);

%% [3] Vòng kín: IMU lý tưởng -> tích phân -> so với quỹ đạo thật
nav = ins_integrate(traj.t, imu.acc_true, imu.gyro_true, traj.pos(1,:), traj.vel(1,:), traj.R(:,:,1));
e   = sqrt(sum((nav.pos - traj.pos).^2, 2));
rep.closedLoopMax_m = max(e);
report(sprintf('[3] VÒNG KÍN: IMU lý tưởng tích phân %.0f s, lệch lớn nhất', traj.t(end)), ...
       rep.closedLoopMax_m, 'm', rep.closedLoopMax_m < 0.5);

%% [4] Nhiễu IMU lúc đứng yên: độ lệch chuẩn phải ~ noiseDensity*sqrt(fs)
p = imu.prm;
expA = p.acc.noiseDensity(1)  * sqrt(traj.fs);
expG = p.gyro.noiseDensity(1) * sqrt(traj.fs);
sA = mean(std(imu.acc(kS,:)  - imu.acc_true(kS,:)));
sG = mean(std(imu.gyro(kS,:) - imu.gyro_true(kS,:)));
if expA > 0
  report(sprintf('[4a] Nhiễu acc: đo %.4f / đặt %.4f', sA, expA), sA/expA, 'lần', abs(sA/expA-1) < 0.3);
  report(sprintf('[4b] Nhiễu gyro: đo %.5f / đặt %.5f', sG, expG), sG/expG, 'lần', abs(sG/expG-1) < 0.3);
  bEst = mean(imu.acc(kS,1:2) - imu.acc_true(kS,1:2));
  fprintf('     Bias acc x,y ước lượng lúc đứng yên: [%.4f %.4f]  (đặt: [%.4f %.4f]) m/s^2\n', ...
          bEst, p.acc.bias(1:2));
  fprintf('     (Khác nhau là bình thường: lệch trục làm một phần trọng lực 9.81 lọt sang x, y)\n');
else
  fprintf('  [4] IMU lý tưởng: bỏ qua kiểm tra nhiễu\n');
end
rep.imuNoiseRatio = [sA/max(expA,eps), sG/max(expG,eps)];

%% [5] Nhiễu GPS (bỏ outlier)
if ~isempty(gps.t)
  r   = gps.enu(~gps.isOutlier,:) - gps.enu_true(~gps.isOutlier,:);
  sH  = std(reshape(r(:,1:2),[],1));
  expH = hypot(cfg.gps.sigmaH, cfg.gps.corrSigmaH);
  rep.gpsNoiseRatio = sH/max(expH,eps);
  report(sprintf('[5] Nhiễu GPS ngang: đo %.2f m / đặt %.2f m', sH, expH), rep.gpsNoiseRatio, 'lần', ...
         expH==0 || abs(rep.gpsNoiseRatio-1) < 0.4);
  fprintf('     Số mẫu GPS: %d, outlier: %d, mất sóng: %d s\n', numel(gps.t), sum(gps.isOutlier), ...
          round(sum(diff(cfg.gps.outages,1,2))));
end
fprintf('=====================================================================\n');
end

function report(name, val, unit, ok)
if ok, tag = 'ĐẠT '; else, tag = 'XEM LẠI'; end
fprintf('  %-62s %10.4g %-6s [%s]\n', name, val, unit, tag);
end
