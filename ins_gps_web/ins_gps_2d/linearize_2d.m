function lin = linearize_2d(X, links, gps, prior)
%LINEARIZE_2D  Độ lệch của mọi dây nối và đạo hàm của chúng tại nghiệm đoán X.
%   X: K x 5, mỗi hàng [theta vx vy x y] của một chấm (một lần có GPS).
%   links(k): dây IMU giữa chấm k và k+1 (preintegrate_2d, thêm T và W).
%   gps: .x, .y, .sigma.   prior: .theta, .sigma (chỉ cho hướng của chấm đầu).
%   Kết quả: r (độ lệch đã chia độ tin cậy), J (đạo hàm của r), H = J'J,
%   g = J'r, cost_imu, cost_gps (một nửa tổng bình phương độ lệch).

% >>> tinh-do-lech
K = size(X, 1);
rows = 5*(K-1) + 2*K + 1;
r = zeros(rows, 1);
I = zeros(50*(K-1) + 2*K + 1, 1); Jc = I; V = I; n = 0;
S = [0 -1; 1 0];

% 1. Dây IMU: chuyển động giữa hai chấm so với số đo IMU đã gộp
for k = 1:K-1
    d = links(k); T = d.T;
    R = [cos(X(k,1)) -sin(X(k,1)); sin(X(k,1)) cos(X(k,1))];
    ev = R' * (X(k+1,2:3) - X(k,2:3))';                      % vận tốc đổi, theo trục xe
    ep = R' * (X(k+1,4:5) - X(k,4:5) - X(k,2:3)*T)';         % dịch chuyển, theo trục xe
    turn = X(k+1,1) - X(k,1) - d.dtheta;
    e = [atan2(sin(turn), cos(turn)); ev - [d.dvx; d.dvy]; ep - [d.dx; d.dy]];

    Ji = zeros(5); Jj = zeros(5);              % đạo hàm theo chấm k và chấm k+1
    Ji(1,1) = -1;              Jj(1,1) = 1;
    Ji(2:3,1) = -S*ev;         Ji(2:3,2:3) = -R';     Jj(2:3,2:3) = R';
    Ji(4:5,1) = -S*ep;         Ji(4:5,2:3) = -R'*T;
    Ji(4:5,4:5) = -R';         Jj(4:5,4:5) = R';

    row = 5*(k-1) + (1:5);
    r(row) = d.W * e;                          % chia cho độ tin cậy: W'W = inv(P)
    block = d.W * [Ji Jj];
    [c, q] = meshgrid(5*(k-1) + (1:10), row);
    I(n+(1:50)) = q(:); Jc(n+(1:50)) = c(:); V(n+(1:50)) = block(:); n = n + 50;
end

% 2. Dây GPS: vị trí trừ số đọc GPS
row0 = 5*(K-1);
for k = 1:K
    row = row0 + 2*(k-1) + (1:2);
    r(row) = [X(k,4) - gps.x(k); X(k,5) - gps.y(k)] / gps.sigma;
    I(n+(1:2)) = row; Jc(n+(1:2)) = 5*(k-1) + [4 5]; V(n+(1:2)) = 1/gps.sigma; n = n + 2;
end

% 3. Giữ nhẹ hướng của chấm đầu quanh giá trị đoán (để đường thẳng đều vẫn giải được)
turn = X(1,1) - prior.theta;
r(rows) = atan2(sin(turn), cos(turn)) / prior.sigma;
I(n+1) = rows; Jc(n+1) = 1; V(n+1) = 1/prior.sigma; n = n + 1;

J = sparse(I(1:n), Jc(1:n), V(1:n), rows, 5*K);
isGps = false(rows, 1);
isGps(row0 + (1:2*K)) = true;
lin = struct('r', r, 'J', J, 'H', J'*J, 'g', J'*r, ...
             'cost_imu', 0.5*sum(r(~isGps).^2), 'cost_gps', 0.5*sum(r(isGps).^2));
% <<< tinh-do-lech
end
