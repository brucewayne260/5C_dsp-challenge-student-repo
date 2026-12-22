function [init, guess] = initial_state_robust_2d(gps, dotTime, limit)
%INITIAL_STATE_ROBUST_2D  Đoán trạng thái đầu khi có bật một cách chữa.
%   Giống initial_state_2d (parabol qua vài điểm GPS đầu), thêm hai điều:
%   - limit khác [] (đang dùng Huber): điểm ở xa parabol được giảm trọng số;
%   - guess: vị trí và vận tốc đoán cho MỌI chấm (thời điểm dotTime), lấy từ
%     GPS đã làm mượt. IMU bị lệch thì vận tốc cộng dồn từ IMU trôi rất xa.
%   gps: .t, .x, .y, .sigma.

n = min(9, numel(gps.t));
tau = gps.t(1:n) - gps.t(1);
M = [ones(n,1), tau, tau.^2];
z = [gps.x(1:n), gps.y(1:n)];
w = ones(n, 1);
passes = 1;
if ~isempty(limit), passes = 10; end
for pass = 1:passes
    c = (w.*M) \ (w.*z);
    if ~isempty(limit)
        u = hypot(z(:,1) - M*c(:,1), z(:,2) - M*c(:,2)) / gps.sigma;
        w = min(1, limit ./ max(u, 1e-9));
    end
end
init = struct('theta', atan2(c(2,2), c(2,1)), ...
              'vx', c(2,1), 'vy', c(2,2), ...
              'x', c(1,1), 'y', c(1,2), ...
              'gps_used', n);

% vị trí ở mọi chấm: nội suy từ GPS (chấm trong đoạn mất GPS cũng có chỗ đặt)
guess.x = interp1(gps.t, gps.x, dotTime, 'linear', 'extrap');
guess.y = interp1(gps.t, gps.y, dotTime, 'linear', 'extrap');
% vận tốc: độ dốc của đường vị trí đã làm mượt
guess.vx = gradient(smoothdata(guess.x, 'gaussian', 9), dotTime);
guess.vy = gradient(smoothdata(guess.y, 'gaussian', 9), dotTime);
end
