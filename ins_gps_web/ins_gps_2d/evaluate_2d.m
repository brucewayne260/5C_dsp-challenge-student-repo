function [errors, metrics] = evaluate_2d(est, gps, imuOnly, truth, imuT)
%EVALUATE_2D  Chấm điểm: sai số vị trí so với đường thật tại các lần có GPS.
%   imuOnly: .x, .y tại các chấm (cùng thời điểm với est). imuT: thời gian các
%   mẫu IMU. Đoạn mất GPS có chấm mà không có số đọc: errors.gps_only là NaN ở đó.
%   Trả về [] nếu không có đường thật hoặc đường thật không phủ đủ thời gian.

errors = []; metrics = [];
if isempty(truth), return, end

% >>> cham-diem
% Đường thật được đọc ở mẫu IMU gần nhất với mỗi lần đo GPS.
t = interp1(imuT, imuT, est.t, 'nearest', 'extrap');
j = interp1(truth.t, (1:numel(truth.t))', t, 'nearest', 'extrap');
if any(abs(truth.t(j) - t) > median(diff(imuT))), return, end
x = truth.x(j); y = truth.y(j);

% sai số vị trí = khoảng cách giữa điểm ước lượng và điểm thật
[~, node] = ismember(gps.t, est.t);          % chấm của mỗi lần đo GPS
onlyGps = hypot(gps.x - x(node), gps.y - y(node));
errors = struct('t', est.t, ...
    'fused',    hypot(est.x - x, est.y - y), ...
    'gps_only', NaN(numel(est.t), 1), ...
    'imu_only', hypot(imuOnly.x - x, imuOnly.y - y));
errors.gps_only(node) = onlyGps;
% RMSE = căn của trung bình bình phương; mean = trung bình; max = lớn nhất
score = @(e) struct('rmse', sqrt(mean(e.^2)), 'mean', mean(e), 'max', max(e));
metrics = struct('fused', score(errors.fused), 'gps_only', score(onlyGps), ...
                 'imu_only', score(errors.imu_only));
% <<< cham-diem
end
