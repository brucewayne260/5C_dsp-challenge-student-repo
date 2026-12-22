function imu = imu_generate(traj, prm, seed)
% =========================================================================
%  PHẦN 2 (NGƯỜI 2) - SINH DỮ LIỆU IMU (3 GIA TỐC KẾ + 3 CON QUAY)
% =========================================================================
%  Từ chuyển động thật -> IMU "lẽ ra phải đo được gì" -> cộng sai số.
%
%  Đầu vào  traj : kết quả của traj_generate
%           prm  : thông số sai số, từ imu_params(...)
%           seed : số seed ngẫu nhiên (để chạy lại ra đúng kết quả)
%  Đầu ra   imu  : struct gồm
%     .t                 N x 1
%     .acc, .gyro        N x 3   số đo có sai số       [m/s^2], [rad/s]
%     .acc_true, .gyro_true      số đo lý tưởng
%     .bias_acc, .bias_gyro      bias thật theo thời gian (đáp án cho bài toán ước lượng bias)
%
%  Mô hình:
%    LÝ TƯỞNG
%      gia tốc kế đo "lực riêng":   f_b = R' * (a - g),  g = [0 0 -9.81]
%        -> đứng yên vẫn đo được +9.81 trên trục z (cảm nhận trọng lực)
%      con quay đo vận tốc góc trong hệ body: omega_b
%    CÓ SAI SỐ (cho từng trục)
%      đo = M * (1+SF) .* thật  +  bias  +  bias_trôi(t)  +  bias_dao_động(t)  +  nhiễu_trắng
% =========================================================================

if nargin < 3, seed = 1; end
rng(seed);

N  = numel(traj.t);  dt = 1/traj.fs;
gN = [0 0 -9.81];

%% Lý tưởng
acc_true = zeros(N,3);
for k = 1:N
  acc_true(k,:) = (traj.R(:,:,k)' * (traj.acc(k,:) - gN)')';
end
gyro_true = traj.omega_b;

%% Cộng sai số
[acc,  bias_acc ] = add_errors(acc_true,  prm.acc,  dt);
[gyro, bias_gyro] = add_errors(gyro_true, prm.gyro, dt);

imu = struct('t',traj.t, 'acc',acc, 'gyro',gyro, ...
             'acc_true',acc_true, 'gyro_true',gyro_true, ...
             'bias_acc',bias_acc, 'bias_gyro',bias_gyro, 'prm',prm);
end

% ------------------------------------------------------------------------
function [meas, bias_t] = add_errors(x, p, dt)
N = size(x,1);

% (a) Sai hệ số tỉ lệ + lệch trục
M = eye(3) + p.misalign*[0 1 -1; -1 0 1; 1 -1 0];   % ma trận lệch trục nhỏ (cố định)
xs = (M * (x .* (1 + p.scaleFactor))')';

% (b) Bias trôi (random walk): mỗi bước cộng một lượng ngẫu nhiên nhỏ
b_rw = cumsum([zeros(1,3); randn(N-1,3) .* p.randomWalk * sqrt(dt)]);

% (c) Bias dao động chậm (Gauss-Markov bậc 1): b(k) = phi*b(k-1) + nhiễu
phi  = exp(-dt/p.biasTau);
b_gm = zeros(N,3);
b_gm(1,:) = randn(1,3) .* p.biasInstability;
q = p.biasInstability * sqrt(1 - phi^2);
for k = 2:N
  b_gm(k,:) = phi*b_gm(k-1,:) + q.*randn(1,3);
end

% (d) Nhiễu trắng: độ lệch chuẩn = noiseDensity * sqrt(tần số lấy mẫu)
white = randn(N,3) .* p.noiseDensity / sqrt(dt);

bias_t = p.bias + b_rw + b_gm;
meas   = xs + bias_t + white;
end
