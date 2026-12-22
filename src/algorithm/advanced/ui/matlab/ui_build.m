function [traj, imu, gps, cfg] = ui_build(p)
% Sinh dữ liệu theo thông số từ giao diện, dùng đúng các hàm của baseline
% (default_config, imu_params, traj_generate, imu_generate, gps_generate).
% Không sửa file nào trong src/data_generator/advanced.

cfg = default_config();
cfg.name     = 'ui';
cfg.seed     = double(p.seed);
cfg.scenario = char(p.scenario);
cfg.duration = p.duration;
cfg.size     = p.size;
cfg.lapTime  = p.lapTime;
cfg.tStill   = p.tStill;
cfg.rampTime = p.rampTime;
cfg.hillHeight = p.hillHeight;
cfg.carLeanDegPerMs2 = p.carLean;
cfg.altitude = p.altitude;
cfg.tTakeoff = p.tTakeoff;
cfg.imuGrade = char(p.imuGrade);

g = cfg.gps;
g.sigmaH      = p.gpsSigmaH;
g.sigmaV      = p.gpsSigmaV;
g.corrSigmaH  = p.gpsCorrH;
g.corrSigmaV  = p.gpsCorrV;
g.corrTau     = max(p.gpsTau, 0.1);
g.sigmaVel    = p.gpsSigmaVel;
g.outlierProb = p.outlierProb;
g.outlierMin  = p.outlierMin;
g.outlierMax  = max(p.outlierMax, p.outlierMin);
g.leverArm    = [p.leverX p.leverY p.leverZ];
if p.outageEnd > p.outageStart
  g.outages = [p.outageStart p.outageEnd];
else
  g.outages = zeros(0, 2);
end
cfg.gps = g;

% Thông số IMU của cấp đã chọn, nhân thêm các hệ số từ thanh trượt
prm = imu_params(cfg.imuGrade);
for s = {'acc', 'gyro'}
  q = prm.(s{1});
  q.bias            = q.bias * p.biasScale;
  q.noiseDensity    = q.noiseDensity * p.noiseScale;
  q.randomWalk      = q.randomWalk * p.driftScale;
  q.biasInstability = q.biasInstability * p.driftScale;
  q.scaleFactor     = q.scaleFactor * p.sfScale;
  q.misalign        = q.misalign * p.sfScale;
  prm.(s{1}) = q;
end

traj = traj_generate(cfg);
imu  = imu_generate(traj, prm, cfg.seed);
gps  = gps_generate(traj, cfg.gps, cfg.lla0, cfg.seed + 1);
end
