function folder = save_dataset(traj, imu, gps, cfg)
% =========================================================================
%  PHẦN 4 (NGƯỜI 4) - XUẤT DATA SET
% =========================================================================
%  Tạo thư mục datasets/<tên kịch bản>/ gồm:
%    imu.csv           t, acc_x..z [m/s^2], gyro_x..z [rad/s]           <- đầu vào thuật toán
%    gps.csv           t, lat, lon, alt, E, N, U [m], vE, vN, vU [m/s]  <- đầu vào thuật toán
%    ground_truth.csv  đáp án: vị trí, vận tốc, hướng, quaternion, bias thật
%    gps_truth.csv     đáp án GPS: vị trí ăng-ten thật, cờ outlier (thuật toán KHÔNG được dùng)
%    config.json       toàn bộ thông số đã dùng để sinh data
%    dataset.mat       tất cả struct (traj, imu, gps, cfg) cho MATLAB
% =========================================================================
folder = fullfile(cfg.outRoot, cfg.name);
if ~exist(folder, 'dir'), mkdir(folder); end

writecsv(fullfile(folder,'imu.csv'), 't,acc_x,acc_y,acc_z,gyro_x,gyro_y,gyro_z', ...
         [imu.t imu.acc imu.gyro]);

writecsv(fullfile(folder,'gps.csv'), 't,lat,lon,alt,E,N,U,vE,vN,vU', ...
         [gps.t gps.lla gps.enu gps.vel], {'%.4f','%.9f','%.9f','%.4f'});

N = numel(traj.t); q = zeros(N,4);
for k = 1:N, q(k,:) = Frames.rotm2quat(traj.R(:,:,k)); end
writecsv(fullfile(folder,'ground_truth.csv'), ...
  ['t,pE,pN,pU,vE,vN,vU,roll_deg,pitch_deg,yaw_deg,qw,qx,qy,qz,' ...
   'bias_acc_x,bias_acc_y,bias_acc_z,bias_gyro_x,bias_gyro_y,bias_gyro_z'], ...
  [traj.t traj.pos traj.vel rad2deg(traj.eul) q imu.bias_acc imu.bias_gyro]);

writecsv(fullfile(folder,'gps_truth.csv'), 't,E_true,N_true,U_true,is_outlier', ...
         [gps.t gps.enu_true double(gps.isOutlier)]);

if exist('jsonencode', 'builtin') || exist('jsonencode', 'file')
  fid = fopen(fullfile(folder,'config.json'), 'w');
  fprintf(fid, '%s', jsonencode(cfg));  fclose(fid);
end
save(fullfile(folder,'dataset.mat'), 'traj', 'imu', 'gps', 'cfg');
fprintf('Đã lưu data set vào: %s\n', folder);
end

function writecsv(fname, header, data, firstFmts)
% Ghi CSV có dòng tiêu đề (chạy được cả MATLAB lẫn Octave)
nc  = size(data,2);
fmt = repmat({'%.6f'}, 1, nc);
if nargin > 3, fmt(1:numel(firstFmts)) = firstFmts; end
fid = fopen(fname, 'w');
fprintf(fid, '%s\n', header);
fprintf(fid, [strjoin(fmt, ',') '\n'], data');
fclose(fid);
end
