function gps = gps_generate(traj, prm, lla0, seed)
% =========================================================================
%  PHẦN 3 (NGƯỜI 3) - SINH DỮ LIỆU GPS
% =========================================================================
%  Đầu vào  traj : kết quả traj_generate
%           prm  : thông số GPS (xem main_generate_dataset.m, mục cfg.gps)
%           lla0 : gốc tọa độ [vĩ độ kinh độ độ cao]
%           seed : seed ngẫu nhiên
%  Đầu ra   gps  : struct gồm (chỉ những lần có sóng)
%     .t           M x 1   thời điểm có GPS [s]
%     .enu         M x 3   vị trí đo được trong ENU [m]
%     .lla         M x 3   vị trí đo được dạng vĩ độ, kinh độ, độ cao
%     .vel         M x 3   vận tốc đo được [m/s]
%     .isOutlier   M x 1   1 = điểm nhảy bậy (CHỈ để đánh giá, thuật toán không được dùng)
%     .enu_true    M x 3   vị trí thật của ăng-ten
%
%  Mô hình sai số:
%    đo = vị trí ăng-ten thật + nhiễu trắng + nhiễu có tương quan (lệch từ từ)
%         + outlier (thỉnh thoảng lệch vài chục mét)
%    trong các khoảng mất sóng (prm.outages) -> không có dữ liệu
%  Lever arm: ăng-ten gắn lệch so với IMU một đoạn prm.leverArm (hệ body),
%    nên vị trí ăng-ten = vị trí IMU + R * leverArm
% =========================================================================

if nargin < 4, seed = 2; end
rng(seed);

step = round(traj.fs / prm.fs);
idx  = (1:step:numel(traj.t))';
M    = numel(idx);
tg   = traj.t(idx);

%% Vị trí thật của ăng-ten (có lever arm)
pAnt = traj.pos(idx,:);
for i = 1:M
  pAnt(i,:) = pAnt(i,:) + (traj.R(:,:,idx(i)) * prm.leverArm(:))';
end

%% Nhiễu
sig  = [prm.sigmaH prm.sigmaH prm.sigmaV];
white = randn(M,3) .* sig;

% Nhiễu có tương quan (Gauss-Markov): GPS thật lệch "từ từ" chứ không nhảy loạn
phi  = exp(-(1/prm.fs)/prm.corrTau);
sc   = [prm.corrSigmaH prm.corrSigmaH prm.corrSigmaV];
corr = zeros(M,3);  corr(1,:) = randn(1,3).*sc;
for i = 2:M
  corr(i,:) = phi*corr(i-1,:) + sqrt(1-phi^2)*sc.*randn(1,3);
end

enu = pAnt + white + corr;

%% Outlier: lệch ngang ngẫu nhiên từ outlierMin đến outlierMax mét
isOut = rand(M,1) < prm.outlierProb;
ang   = 2*pi*rand(M,1);
mag   = prm.outlierMin + (prm.outlierMax - prm.outlierMin)*rand(M,1);
enu(isOut,1) = enu(isOut,1) + mag(isOut).*cos(ang(isOut));
enu(isOut,2) = enu(isOut,2) + mag(isOut).*sin(ang(isOut));

%% Vận tốc GPS
vel = traj.vel(idx,:) + randn(M,3)*prm.sigmaVel;

%% Mất sóng: bỏ các mẫu nằm trong khoảng outage
valid = true(M,1);
for j = 1:size(prm.outages,1)
  valid = valid & ~(tg >= prm.outages(j,1) & tg <= prm.outages(j,2));
end

%% Đổi ENU -> vĩ độ, kinh độ, độ cao (dùng Phần 4)
lla = Frames.enu2lla(enu, lla0);

gps = struct('t',tg(valid), 'enu',enu(valid,:), 'lla',lla(valid,:), ...
             'vel',vel(valid,:), 'isOutlier',isOut(valid), ...
             'enu_true',pAnt(valid,:), 'idxIMU',idx(valid), 'prm',prm);
end
