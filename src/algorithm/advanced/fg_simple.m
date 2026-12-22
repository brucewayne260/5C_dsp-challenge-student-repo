function res = fg_simple(folder, opts)
% =========================================================================
%  FACTOR GRAPH CƠ BẢN NHẤT (KHÔNG CÓ BIAS): IMU + GPS
% =========================================================================
%  Cách chạy:   fg_simple('datasets/S2_figure8_consumer')
%
%  Giống fg_baseline.m nhưng BỎ HẲN BIAS IMU:
%    - Mỗi nút chỉ có 3 ẩn: hướng R, vị trí p, vận tốc v  (9 con số)
%    - Chỉ có 3 loại factor:
%        Prior : nút đầu - xe đứng yên tại gốc, biết hướng ban đầu
%        IMU   : nối nút k với k+1 - tóm tắt 100 số đo IMU (preintegration)
%        GPS   : gắn vào nút k - "lúc này xe ở chỗ GPS báo"
%    - Coi IMU không có bias -> IMU rẻ (bias lớn) sẽ "khai sai" có hệ thống,
%      kết quả kém hơn fg_baseline. Thêm bias lại = cải tiến đầu tiên.
%
%  Tổng phạt (viết kiểu 1 chiều cho dễ nhìn):
%    J = prior
%      + sum_k [ (x_{k+1} - x_k - v_k*T - dp_k)^2/sp^2 + (v_{k+1} - v_k - dv_k)^2/sv^2 ]   <- IMU
%      + sum_k   (x_k - z_k)^2 / sG^2                                                    <- GPS
%  Bản 3D thêm: số hạng hướng (xoay bao nhiêu) và gia tốc phải xoay theo hướng xe.
%
%  Đầu ra: res (sai số), hình fg_simple_*.png, file fg_simple_estimate.csv
% =========================================================================
if nargin < 1, folder = fullfile('datasets', 'S2_figure8_consumer'); end
if nargin < 2, opts = struct(); end
opts = setdef(opts, 'nodeRate',  1);      % số nút mỗi giây
opts = setdef(opts, 'batch',     10);     % mỗi đợt thêm bao nhiêu nút
opts = setdef(opts, 'maxIter',   30);
opts = setdef(opts, 'makePlots', true);
opts = setdef(opts, 'verbose',   true);
g = [0; 0; -9.81];

%% ========== 1) ĐỌC DATA ==========
imuM = dlmread(fullfile(folder, 'imu.csv'), ',', 1, 0);
gpsM = dlmread(fullfile(folder, 'gps.csv'), ',', 1, 0);
gtM  = dlmread(fullfile(folder, 'ground_truth.csv'), ',', 1, 0);   % CHỈ để chấm điểm + trạng thái đầu
S    = load(fullfile(folder, 'dataset.mat'), 'cfg', 'imu');         % CHỈ lấy thông số nhiễu
cfg  = S.cfg;  prm = S.imu.prm;

tI  = imuM(:,1);  acc = imuM(:,2:4);  gyr = imuM(:,5:7);
fs  = round(1/median(diff(tI)));  dtI = 1/fs;
tG  = gpsM(:,1);
zG  = Frames.lla2enu(gpsM(:,2:4), cfg.lla0);      % GPS: kinh/vĩ độ -> ENU (mét)

gt.t = gtM(:,1); gt.p = gtM(:,2:4); gt.v = gtM(:,5:7); gt.eul = deg2rad(gtM(:,8:10));

%% ========== 2) CHỌN NÚT: mỗi giây 1 nút ==========
step    = round(fs/opts.nodeRate);
nodeIdx = (1:step:numel(tI))';
K       = numel(nodeIdx);
tN      = tI(nodeIdx);
gpsNode = zeros(numel(tG),1);                     % GPS thứ i gắn vào nút nào
for i = 1:numel(tG)
  [d, k] = min(abs(tN - tG(i)));
  if d < 0.5*dtI, gpsNode(i) = k; end
end
hasG = gpsNode > 0;

%% ========== 3) ĐỘ TIN CẬY (sigma) ==========
sAcc = max(prm.acc.noiseDensity(1),  1e-4) / sqrt(dtI);   % nhiễu 1 mẫu IMU
sGyr = max(prm.gyro.noiseDensity(1), 1e-6) / sqrt(dtI);
sigGPS = max([hypot(cfg.gps.sigmaH, cfg.gps.corrSigmaH)*[1 1], ...
              hypot(cfg.gps.sigmaV, cfg.gps.corrSigmaV)], 0.05);
sigPrior = [deg2rad([1 1 2]), 0.1*[1 1 1], 0.05*[1 1 1]];   % hướng, vị trí, vận tốc

%% ========== 4) PRIOR: trạng thái ban đầu ==========
X0.R = Frames.euler2rotm(gt.eul(1,1), gt.eul(1,2), gt.eul(1,3));
X0.p = gt.p(1,:)';  X0.v = gt.v(1,:)';

%% ========== 5) PREINTEGRATION (không trừ bias) ==========
PI = cell(K-1,1);
for k = 1:K-1
  m = nodeIdx(k):nodeIdx(k+1);
  PI{k} = preintegrate(acc(m,:), gyr(m,:), dtI, sAcc, sGyr);
end

%% ========== 6) DỰNG GRAPH DẦN DẦN VÀ GIẢI ==========
fac.PI = PI; fac.g = g; fac.X0 = X0;
fac.Wprior = diag(1./sigPrior);  fac.Wgps = diag(1./sigGPS);
fac.gpsAll = gpsNode(hasG);      fac.zAll = zG(hasG,:);

X.R = repmat(X0.R, [1 1 K]); X.p = zeros(K,3); X.v = zeros(K,3);
X.p(1,:) = X0.p'; X.v(1,:) = X0.v';
if opts.verbose
  fprintf('\n===== FACTOR GRAPH CƠ BẢN (KHÔNG BIAS): %s =====\n', folder);
  fprintf('Nút: %d | Factor: 1 prior + %d IMU + %d GPS | Ẩn số: %d\n', K, K-1, nnz(hasG), 9*K);
end
Kcur = 1;
while Kcur < K
  Knew = min(K, Kcur + opts.batch);
  for k = Kcur+1:Knew                          % đoán nút mới: đi tiếp từ nút trước theo IMU
    X = set_node(X, k, predict(node(X,k-1), fac.PI{k-1}, g));
  end
  Kcur = Knew;
  X = lm_solve(X, fac, Kcur, 8);               % giải graph hiện có
end
[X, cost, nIt] = lm_solve(X, fac, K, opts.maxIter);   % giải toàn bộ lần cuối
if opts.verbose, fprintf('Hội tụ sau %d vòng cuối. Tổng phạt J = %.1f\n', nIt, cost); end

%% ========== 7) CHẤM ĐIỂM ==========
pT   = gt.p(nodeIdx,:);
eFG  = X.p - pT;
eGPS = zG - gt.p(round(tG*fs)+1,:);
nav  = ins_integrate(tI, acc, gyr, X0.p', X0.v', X0.R);
eIMU = nav.pos(nodeIdx,:) - pT;
rmsH = @(e) sqrt(mean(sum(e(:,1:2).^2, 2)));
rms3 = @(e) sqrt(mean(sum(e.^2, 2)));
mxH  = @(e) max(sqrt(sum(e(:,1:2).^2, 2)));

eulFG = zeros(K,3);
for k = 1:K, eulFG(k,:) = Frames.rotm2euler(X.R(:,:,k)); end
eAtt = mod(eulFG - gt.eul(nodeIdx,:) + pi, 2*pi) - pi;

inOut = false(K,1);
for j = 1:size(cfg.gps.outages,1)
  inOut = inOut | (tN >= cfg.gps.outages(j,1) & tN <= cfg.gps.outages(j,2));
end

res.t = tN; res.X = X; res.eul = eulFG;
res.rmse.gps = [rmsH(eGPS) rms3(eGPS) mxH(eGPS)];
res.rmse.imu = [rmsH(eIMU) rms3(eIMU) mxH(eIMU)];
res.rmse.fg  = [rmsH(eFG)  rms3(eFG)  mxH(eFG)];
res.rmseVel  = rms3(X.v - gt.v(nodeIdx,:));
res.rmseAttDeg = rad2deg(sqrt(mean(eAtt.^2)));
res.rmseOutageFG = NaN; if any(inOut), res.rmseOutageFG = rmsH(eFG(inOut,:)); end

if opts.verbose
  fprintf('\n------------------- KẾT QUẢ (sai số vị trí, mét) -------------------\n');
  fprintf('%-22s %12s %12s %12s\n', 'Phương pháp', 'RMSE ngang', 'RMSE 3D', 'Max ngang');
  fprintf('%-22s %12.3f %12.3f %12.3f\n', 'Chỉ GPS',          res.rmse.gps);
  fprintf('%-22s %12.3f %12.3f %12.3f\n', 'Chỉ IMU',          res.rmse.imu);
  fprintf('%-22s %12.3f %12.3f %12.3f\n', 'FG cơ bản',        res.rmse.fg);
  if ~isnan(res.rmseOutageFG)
    fprintf('FG cơ bản trong đoạn mất GPS: RMSE ngang %.3f m\n', res.rmseOutageFG);
  end
  fprintf('Vận tốc RMSE: %.3f m/s | Hướng RMSE (roll, pitch, yaw): %.2f, %.2f, %.2f độ\n', ...
          res.rmseVel, res.rmseAttDeg);
  fprintf('---------------------------------------------------------------------\n');
end

%% ========== 8) LƯU + VẼ ==========
fid = fopen(fullfile(folder, 'fg_simple_estimate.csv'), 'w');
fprintf(fid, 't,pE,pN,pU,vE,vN,vU,roll_deg,pitch_deg,yaw_deg\n');
fprintf(fid, [repmat('%.6f,', 1, 9) '%.6f\n'], [tN X.p X.v rad2deg(eulFG)]');
fclose(fid);
if opts.makePlots
  plot_results(folder, cfg, tN, X, eulFG, gt, nodeIdx, tG, zG, nav, eFG, eGPS, inOut);
end
end

% =========================================================================
%  PREINTEGRATION: gộp số đo IMU giữa 2 nút thành 1 bản tóm tắt + độ tin cậy
% =========================================================================
function P = preintegrate(acc, gyr, dt, sA, sG)
dR = eye(3); dv = zeros(3,1); dp = zeros(3,1);
C  = zeros(9); Qn = diag([sG^2*[1 1 1], sA^2*[1 1 1]]);
for m = 1:size(acc,1)-1
  % --- bản tóm tắt: xoay gia tốc về hệ lúc bắt đầu, cộng dồn ---
  Rn = dR*Frames.expSO3(0.5*(gyr(m,:) + gyr(m+1,:))'*dt);
  a0 = dR*acc(m,:)';  a1 = Rn*acc(m+1,:)';
  % --- độ tin cậy: nhiễu từng mẫu cộng dồn lại ---
  a = acc(m,:)'; Rs = Frames.expSO3(gyr(m,:)'*dt);
  A = eye(9); B = zeros(9,6);
  A(1:3,1:3) = Rs';
  A(4:6,1:3) = -dR*Frames.skew(a)*dt;
  A(7:9,1:3) = -0.5*dR*Frames.skew(a)*dt^2;
  A(7:9,4:6) = eye(3)*dt;
  B(1:3,1:3) = eye(3)*dt; B(4:6,4:6) = dR*dt; B(7:9,4:6) = 0.5*dR*dt^2;
  C = A*C*A' + B*Qn*B';
  % --- cập nhật ---
  dp = dp + dv*dt + (2*a0 + a1)/6*dt^2;
  dv = dv + 0.5*(a0 + a1)*dt;
  dR = Rn;
end
P.dR = dR; P.dv = dv; P.dp = dp; P.dT = (size(acc,1)-1)*dt;
P.W  = chol(inv(C + 1e-12*eye(9)));        % "căn bậc hai" của độ tin cậy
end

% =========================================================================
%  CÁC FACTOR: độ lệch = đoán - khai, nhân độ tin cậy
% =========================================================================
function r = res_imu(ni, nj, P, g)
T  = P.dT;
rR = Frames.logSO3(P.dR' * ni.R' * nj.R)';                         % xoay
rv = ni.R' * (nj.v - ni.v - g*T) - P.dv;                           % vận tốc
rp = ni.R' * (nj.p - ni.p - ni.v*T - 0.5*g*T^2) - P.dp;            % vị trí
r  = P.W * [rR; rv; rp];
end

function r = res_prior(n, X0, W)
r = W * [Frames.logSO3(X0.R' * n.R)'; n.p - X0.p; n.v - X0.v];
end

% =========================================================================
%  LEVENBERG-MARQUARDT trên Kcur nút đầu tiên
% =========================================================================
function [X, cost, it] = lm_solve(X, fac, Kcur, maxIter)
fac.gpsNode = fac.gpsAll(fac.gpsAll <= Kcur);
fac.zG      = fac.zAll(fac.gpsAll <= Kcur, :);
Xs.R = X.R(:,:,1:Kcur); Xs.p = X.p(1:Kcur,:); Xs.v = X.v(1:Kcur,:);
[r, Jac] = build_system(Xs, fac, true);
cost = 0.5*(r'*r); lambda = 1e-4; it = 0;
for it = 1:maxIter
  H  = Jac'*Jac;  gr = Jac'*r;
  dx = -(H + lambda*spdiags(diag(H), 0, size(H,1), size(H,2))) \ gr;
  Xn = apply_update(Xs, dx);
  rn = build_system(Xn, fac, false);
  costN = 0.5*(rn'*rn);
  if costN < cost                        % tốt hơn -> nhận
    rel = (cost - costN)/cost;
    Xs = Xn; lambda = max(lambda/3, 1e-10);
    [r, Jac] = build_system(Xs, fac, true);
    cost = 0.5*(r'*r);
    if rel < 1e-6 || norm(dx) < 1e-6, break; end
  else                                   % tệ hơn -> bỏ, "phanh" mạnh hơn
    lambda = lambda*10;
    if lambda > 1e6, break; end
  end
end
X.R(:,:,1:Kcur) = Xs.R; X.p(1:Kcur,:) = Xs.p; X.v(1:Kcur,:) = Xs.v;
end

% =========================================================================
%  DỰNG HỆ: vector độ lệch r và ma trận đạo hàm J (thưa, tính bằng sai phân số)
% =========================================================================
function [r, Jac] = build_system(X, fac, needJ)
K = size(X.p,1);  nG = numel(fac.gpsNode);
nRes = 9 + 9*(K-1) + 3*nG;
r = zeros(nRes,1); row = 0; e = 1e-6;
I = []; Jc = []; V = []; nz = 0;
if needJ, cap = 81 + (K-1)*9*18 + nG*9; I = zeros(cap,1); Jc = I; V = I; end

% Prior
n1 = node(X,1); rr = res_prior(n1, fac.X0, fac.Wprior);
r(1:9) = rr;
if needJ
  Jl = zeros(9,9);
  for c = 1:9, Jl(:,c) = (res_prior(perturb(n1,c,e), fac.X0, fac.Wprior) - rr)/e; end
  [I,Jc,V,nz] = put(I,Jc,V,nz, Jl, 0, 0);
end
row = 9;

% IMU
for k = 1:K-1
  ni = node(X,k); nj = node(X,k+1); P = fac.PI{k};
  rr = res_imu(ni, nj, P, fac.g);
  r(row+(1:9)) = rr;
  if needJ
    Ji = zeros(9,9); Jj = zeros(9,9);
    for c = 1:9
      Ji(:,c) = (res_imu(perturb(ni,c,e), nj, P, fac.g) - rr)/e;
      Jj(:,c) = (res_imu(ni, perturb(nj,c,e), P, fac.g) - rr)/e;
    end
    [I,Jc,V,nz] = put(I,Jc,V,nz, Ji, row, 9*(k-1));
    [I,Jc,V,nz] = put(I,Jc,V,nz, Jj, row, 9*k);
  end
  row = row + 9;
end

% GPS: đạo hàm theo vị trí chính là ma trận độ tin cậy
for i = 1:nG
  k = fac.gpsNode(i);
  r(row+(1:3)) = fac.Wgps * (X.p(k,:) - fac.zG(i,:))';
  if needJ, [I,Jc,V,nz] = put(I,Jc,V,nz, fac.Wgps, row, 9*(k-1)+3); end
  row = row + 3;
end

Jac = [];
if needJ, Jac = sparse(I(1:nz), Jc(1:nz), V(1:nz), nRes, 9*K); end
end

function [I,Jc,V,nz] = put(I,Jc,V,nz, B, r0, c0)
[ii, jj, vv] = find(B); n = numel(vv);
I(nz+(1:n)) = r0 + ii; Jc(nz+(1:n)) = c0 + jj; V(nz+(1:n)) = vv; nz = nz + n;
end

% =========================================================================
%  TIỆN ÍCH
% =========================================================================
function n = node(X, k)
n.R = X.R(:,:,k); n.p = X.p(k,:)'; n.v = X.v(k,:)';
end

function X = set_node(X, k, n)
X.R(:,:,k) = n.R; X.p(k,:) = n.p'; X.v(k,:) = n.v';
end

function n = perturb(n, c, e)        % dịch 1 thành phần một chút (hướng thì xoay thêm)
d = zeros(9,1); d(c) = e;
n.R = n.R*Frames.expSO3(d(1:3)); n.p = n.p + d(4:6); n.v = n.v + d(7:9);
end

function X = apply_update(X, dx)
K = size(X.p,1); d = reshape(dx, 9, K);
for k = 1:K, X.R(:,:,k) = X.R(:,:,k)*Frames.expSO3(d(1:3,k)); end
X.p = X.p + d(4:6,:)'; X.v = X.v + d(7:9,:)';
end

function n = predict(ni, P, g)       % đi tiếp từ nút trước theo bản tóm tắt IMU
T = P.dT;
n.R = ni.R*P.dR;
n.v = ni.v + g*T + ni.R*P.dv;
n.p = ni.p + ni.v*T + 0.5*g*T^2 + ni.R*P.dp;
end

function s = setdef(s, f, v)
if ~isfield(s, f), s.(f) = v; end
end

% =========================================================================
%  VẼ HÌNH
% =========================================================================
function plot_results(folder, cfg, tN, X, eulFG, gt, nodeIdx, tG, zG, nav, eFG, eGPS, inOut)
f1 = figure('Name','FG co ban - ban do','Position',[50 50 950 720]); hold on; grid on; axis equal;
plot(gt.p(:,1), gt.p(:,2), 'g-', 'LineWidth', 2.5);
plot(zG(:,1), zG(:,2), 'b.', 'MarkerSize', 11);
plot(X.p(:,1), X.p(:,2), 'r.-', 'LineWidth', 1.4, 'MarkerSize', 10);
if any(inOut), plot(X.p(inOut,1), X.p(inOut,2), 'ko', 'MarkerSize', 6, 'LineWidth', 1.2); end
lim = axis;
plot(nav.pos(:,1), nav.pos(:,2), '--', 'Color', [.5 .5 .5]);
axis(lim + [-1 1 -1 1]*0.12*max(lim(2)-lim(1), lim(4)-lim(3)));
xlabel('Đông E [m]'); ylabel('Bắc N [m]');
title(sprintf('FG cơ bản (không bias) | RMSE ngang: GPS %.2f m, FG %.2f m', ...
      sqrt(mean(sum(eGPS(:,1:2).^2,2))), sqrt(mean(sum(eFG(:,1:2).^2,2)))));
L = {'Đường thật', 'GPS', 'FG cơ bản'};
if any(inOut), L{end+1} = 'FG lúc mất GPS'; end
L{end+1} = 'Chỉ IMU';
legend(L, 'Location', 'northeast');

f2 = figure('Name','FG co ban - sai so','Position',[80 80 1000 420]); hold on; grid on;
eH = sqrt(sum(eFG(:,1:2).^2,2));
for j = 1:size(cfg.gps.outages,1)
  o = cfg.gps.outages(j,:);
  fill([o(1) o(2) o(2) o(1)], [0 0 1 1]*max(30, 1.2*max(eH)), [.9 .9 .9], 'EdgeColor', 'none');
end
plot(tG, sqrt(sum(eGPS(:,1:2).^2,2)), 'b.', 'MarkerSize', 10);
plot(tN, eH, 'r-', 'LineWidth', 1.6);
ylim([0 max(5, 1.1*max(eH))]);
xlabel('t [s]'); ylabel('Sai số ngang [m]');
title('Sai số vị trí theo thời gian (vùng xám = mất GPS)');
if size(cfg.gps.outages,1) > 0, legend({'Mất GPS','Chỉ GPS','FG cơ bản'});
else, legend({'Chỉ GPS','FG cơ bản'}); end

f3 = figure('Name','FG co ban - huong','Position',[140 140 1100 380]);
lb = {'roll','pitch','yaw'};
for i = 1:3
  subplot(1,3,i); hold on; grid on;
  plot(tN, rad2deg(gt.eul(nodeIdx,i)), 'k-', 'LineWidth', 1.4);
  plot(tN, rad2deg(eulFG(:,i)), 'r.');
  title([lb{i} ' [deg]']); xlabel('t [s]');
  if i == 1, legend({'Thật','FG cơ bản'}); end
end

figs = [f1 f2 f3]; nm = {'fg_simple_map','fg_simple_error','fg_simple_attitude'};
for i = 1:3
  try
    saveas(figs(i), fullfile(folder, [nm{i} '.png']));
  catch err
    warning('Không lưu được %s: %s', nm{i}, err.message);
  end
end
end
