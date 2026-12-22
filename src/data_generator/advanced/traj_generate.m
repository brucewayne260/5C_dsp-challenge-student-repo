function traj = traj_generate(cfg)
% =========================================================================
%  PHẦN 1 (NGƯỜI 1) - SINH QUỸ ĐẠO THẬT (GROUND TRUTH)
% =========================================================================
%  Tạo chuyển động "thật" của xe/drone theo thời gian. Đây là ĐÁP ÁN
%  mà sau này thuật toán fusion phải đoán lại.
%
%  Đầu vào  cfg: cấu hình (xem main_generate_dataset.m)
%  Đầu ra   traj: struct gồm
%     .t        N x 1   thời gian [s]
%     .pos      N x 3   vị trí ENU [m]
%     .vel      N x 3   vận tốc ENU [m/s]
%     .acc      N x 3   gia tốc ENU [m/s^2]
%     .eul      N x 3   [roll pitch yaw] [rad]
%     .R        3x3xN   ma trận xoay body -> ENU
%     .omega_b  N x 3   vận tốc góc trong hệ body [rad/s]  (con quay lý tưởng đo cái này)
%     .fs       tần số lấy mẫu [Hz]
%
%  Các bước:
%   1) Chọn hình dạng đường đi P(s) (tròn, số 8, ...)
%   2) Cho xe đứng yên -> tăng tốc êm -> chạy -> giảm tốc -> đứng yên
%   3) Đạo hàm số: vị trí -> vận tốc -> gia tốc
%   4) Tính hướng: yaw theo hướng chạy, roll/pitch theo cách xe/drone nghiêng
%   5) Từ hướng liên tiếp -> vận tốc góc
% =========================================================================

fs = cfg.fsIMU;  dt = 1/fs;
t  = (0:dt:cfg.duration)';   N = numel(t);
g  = 9.81;
A  = cfg.size;

%% 1) Hình dạng đường đi theo tham số s (s tăng 2*pi = 1 vòng)
switch lower(cfg.scenario)
  case 'circle'
    P = @(s) [A*sin(s), A*(1-cos(s)), 0*s];
  case {'figure8', 'drone'}
    P = @(s) [A*sin(s), A/2*sin(2*s), 0*s];
  otherwise
    error('Kịch bản không hợp lệ: %s', cfg.scenario);
end
isDrone = strcmpi(cfg.scenario, 'drone');

%% 2) Lịch chuyển động
tStill = cfg.tStill;                  % đứng yên đầu & cuối (để ước lượng bias)
if isDrone, tTake = cfg.tTakeoff; else, tTake = 0; end
tMove0 = tStill + tTake;              % bắt đầu chạy ngang
tMove1 = cfg.duration - tStill - tTake;   % kết thúc chạy ngang
Tr     = cfg.rampTime;                % thời gian tăng/giảm tốc
if tMove1 - tMove0 < 2*Tr, error('duration quá ngắn so với tStill/rampTime'); end

w    = 2*pi/cfg.lapTime;                                   % tốc độ "quay vòng"
gain = smoother((t - tMove0)/Tr) .* smoother((tMove1 - t)/Tr);   % 0 -> 1 -> 0 mượt
s    = cumtrapz(t, w*gain);                                % tham số trên đường đi

pos = P(s);
if isDrone   % cất cánh lên cfg.altitude rồi hạ cánh
  pos(:,3) = cfg.altitude * smoother((t - tStill)/tTake) ...
                          .* smoother((cfg.duration - tStill - t)/tTake);
elseif cfg.hillHeight > 0   % xe chạy qua dốc nhẹ
  pos(:,3) = cfg.hillHeight * (1 - cos(s))/2;
end

%% 3) Vận tốc, gia tốc (đạo hàm số trung tâm)
vel = ddt(pos, dt);
acc = ddt(vel, dt);

%% 4) Hướng
% yaw: theo hướng vận tốc. Khi đứng yên thì dùng hướng tiếp tuyến của đường đi.
tang = P(s + 1e-4) - P(s - 1e-4);
tang = tang ./ max(vecnorm3(tang), 1e-12);
yaw  = unwrap(atan2(vel(:,2) + 0.05*tang(:,2), vel(:,1) + 0.05*tang(:,1)));

% Gia tốc tách theo hướng xe: phía trước (aF) và sang trái (aL)
aF =  acc(:,1).*cos(yaw) + acc(:,2).*sin(yaw);
aL = -acc(:,1).*sin(yaw) + acc(:,2).*cos(yaw);

if isDrone
  % Drone nghiêng về phía muốn tăng tốc (lực đẩy hướng theo a - g)
  roll  = -atan2(aL, g);
  pitch =  atan2(aF, g);
else
  % Xe ô tô: thân nghiêng ra ngoài khi rẽ, chúi đầu khi phanh (vài độ)
  k = deg2rad(cfg.carLeanDegPerMs2);
  roll  =  k*aL;
  pitch = -0.7*k*aF;
  % xe lên/xuống dốc thì mũi xe ngóc/chúi theo dốc
  pitch = pitch - atan2(vel(:,3), max(hypot(vel(:,1),vel(:,2)), 0.5));
end

R = zeros(3,3,N);
for k = 1:N
  R(:,:,k) = Frames.euler2rotm(roll(k), pitch(k), yaw(k));
end

%% 5) Vận tốc góc trong hệ body:  omega_b = Log(R_{k-1}' * R_{k+1}) / (2 dt)
omega_b = zeros(N,3);
for k = 1:N
  k0 = max(k-1, 1); k1 = min(k+1, N);
  omega_b(k,:) = Frames.logSO3(R(:,:,k0)' * R(:,:,k1)) / ((k1-k0)*dt);
end

traj = struct('t',t, 'pos',pos, 'vel',vel, 'acc',acc, 'eul',[roll pitch yaw], ...
              'R',R, 'omega_b',omega_b, 'fs',fs);
end

% ------------------------------------------------------------------------
function y = smoother(x)
% Hàm bậc 5 đi mượt từ 0 lên 1 (đạo hàm bậc 1, 2 đều = 0 ở hai đầu)
x = min(max(x,0),1);
y = x.^3 .* (x.*(6*x - 15) + 10);
end

function d = ddt(x, dt)
% Đạo hàm theo thời gian bằng sai phân trung tâm
d = zeros(size(x));
d(2:end-1,:) = (x(3:end,:) - x(1:end-2,:)) / (2*dt);
d(1,:)   = (x(2,:) - x(1,:)) / dt;
d(end,:) = (x(end,:) - x(end-1,:)) / dt;
end

function n = vecnorm3(v)
n = sqrt(sum(v.^2, 2));
end
