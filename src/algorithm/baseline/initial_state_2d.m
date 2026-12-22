function init = initial_state_2d(gps)
%INITIAL_STATE_2D  Đoán trạng thái lúc đầu chỉ từ GPS (không dùng đường thật).
%   Khớp một parabol p(tau) = c0 + c1 tau + c2 tau^2 qua vài điểm GPS đầu
%   theo phương pháp bình phương nhỏ nhất. Khi đó vị trí đầu là c0, vận tốc
%   đầu là c1, hướng đầu là hướng của vận tốc.

% >>> khoi-tao
n = min(9, numel(gps.t));
tau = gps.t(1:n) - gps.t(1);
c = [ones(n,1), tau, tau.^2] \ [gps.x(1:n), gps.y(1:n)];
init = struct('theta', atan2(c(2,2), c(2,1)), ...
              'vx', c(2,1), 'vy', c(2,2), ...
              'x', c(1,1), 'y', c(1,2), ...
              'gps_used', n);
% <<< khoi-tao
end
