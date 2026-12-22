function lin = linearize_extra_2d(X, b, links, gps, prior, extra)
%LINEARIZE_EXTRA_2D  linearize_2d cộng thêm phần cho các tình huống khó.
%   X, prior: như linearize_2d.
%   b: [] hoặc ba độ lệch không đổi của IMU [gyro; ax; ay] đang ước lượng.
%   links: dây IMU gộp từ số đo đã trừ extra.b0; links(k).B là đạo hàm theo độ lệch.
%   gps: .x, .y (một giá trị cho MỖI chấm), .sigma, .has (chấm nào có số đọc).
%   extra: .b0 (3x1), .huber (ngưỡng c, hoặc [] khi không dùng),
%          .sigma_b (3x1, độ lệch chuẩn của ràng buộc yếu giữ b quanh 0),
%          .fast (không bắt buộc): dùng linearize_fast_2d.
%   cost_imu, cost_gps là giá trị thật của hàm cần làm nhỏ (GPS theo Huber).

K = size(X, 1);
n = numel(b);                    % 0 hoặc 3

% 1. Sửa mỗi dây theo độ lệch: số đo đã gộp + B*(b - b0)
if n > 0
    for k = 1:K-1
        v = [links(k).dtheta; links(k).dvx; links(k).dvy; links(k).dx; links(k).dy] ...
            + links(k).B*(b - extra.b0);
        links(k).dtheta = v(1); links(k).dvx = v(2); links(k).dvy = v(3);
        links(k).dx = v(4); links(k).dy = v(5);
    end
end

% 2. Độ lệch và đạo hàm như bình thường
if isfield(extra, 'fast') && extra.fast
    base = linearize_fast_2d(X, links, gps, prior);    % cùng phép tính, nhanh hơn
else
    base = linearize_2d(X, links, gps, prior);
end
r = base.r; J = base.J;

% 3. Huber: số đọc GPS ở xa chỉ kéo với lực không đổi. Chấm không có số đọc: bỏ.
rowX = 5*(K-1) + (1:2:2*K)';
rowY = rowX + 1;
u = hypot(r(rowX), r(rowY));     % khoảng cách chia cho sigma của GPS
u(~gps.has) = 0;
weight = ones(K, 1);
cost = 0.5*u.^2;
if ~isempty(extra.huber)
    c = extra.huber;
    far = u > c;
    weight(far) = c ./ u(far);
    cost(far) = c*u(far) - 0.5*c^2;
end
root = sqrt(weight .* gps.has);
scale = ones(numel(r), 1);
scale(rowX) = root;
scale(rowY) = root;
r = scale .* r;
J = scale .* J;                        % nhân từng hàng
costImu = base.cost_imu;

% 4. Ba ẩn số độ lệch: thêm ba cột -W*B và một ràng buộc yếu quanh 0
if n > 0
    Jb = zeros(5*(K-1), 3);
    for k = 1:K-1
        Jb(5*(k-1) + (1:5), :) = -links(k).W * links(k).B;
    end
    pull = b ./ extra.sigma_b;
    J = [J, [sparse(Jb); sparse(numel(r) - 5*(K-1), 3)];
         sparse(3, 5*K), spdiags(1./extra.sigma_b, 0, 3, 3)];
    r = [r; pull];
    costImu = costImu + 0.5*sum(pull.^2);
end

lin = struct('r', r, 'J', J, 'H', J'*J, 'g', J'*r, ...
             'cost_imu', costImu, 'cost_gps', sum(cost(gps.has)), ...
             'u', u, 'weight', weight);
end
