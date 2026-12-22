function lin = linearize_fast_2d(X, links, gps, prior)
%LINEARIZE_FAST_2D  Cùng phép tính với linearize_2d.m, nhưng dựng mọi dây một lượt.
%   Đầu vào, đầu ra và kết quả giống hệt (giống từng bit, xem tests/test_fast_2d.m).
%   Chỉ dùng cho các thanh trượt, phép so sánh và các bảng số (opts.fast = 'on' của
%   fuse_2d). Muốn hiểu công thức thì đọc linearize_2d.m: mỗi dây một vòng lặp.

K = size(X, 1);
n = K - 1;                                   % số dây IMU
S = [0 -1; 1 0];

% 1. Dây IMU: chuyển động giữa hai chấm so với số đo IMU đã gộp.
%    Mọi dây được tính một lượt: chiều thứ ba của mỗi mảng là số thứ tự dây.
i = 1:n; j = 2:K;                            % chấm đầu và chấm cuối của mỗi dây
page = @(v) reshape(v.', size(v, 2), 1, []);          % hàng k của v -> cột ở trang k
c = reshape(cos(X(i,1)), 1, 1, n);
s = reshape(sin(X(i,1)), 1, 1, n);
Rt = [c s; -s c];                                     % R' của chấm đầu
T = reshape([links.T], 1, 1, n);
ev = pagemtimes(Rt, page(X(j,2:3) - X(i,2:3)));       % vận tốc đổi, theo trục xe
ep = pagemtimes(Rt, page(X(j,4:5) - X(i,4:5) - X(i,2:3).*[links.T]'));   % dịch chuyển
turn = X(j,1) - X(i,1) - [links.dtheta]';

e = zeros(5, 1, n);                          % độ lệch của mỗi dây
e(1,1,:) = atan2(sin(turn), cos(turn));
e(2:3,1,:) = ev - page([[links.dvx]' [links.dvy]']);
e(4:5,1,:) = ep - page([[links.dx]' [links.dy]']);

Ji = zeros(5, 5, n); Jj = Ji;                % đạo hàm theo chấm đầu và chấm cuối
Ji(1,1,:) = -1;                    Jj(1,1,:) = 1;
Ji(2:3,1,:) = -pagemtimes(S, ev);  Ji(2:3,2:3,:) = -Rt;    Jj(2:3,2:3,:) = Rt;
Ji(4:5,1,:) = -pagemtimes(S, ep);  Ji(4:5,2:3,:) = -Rt.*T;
Ji(4:5,4:5,:) = -Rt;               Jj(4:5,4:5,:) = Rt;

block = [Ji Jj];                             % 5 x 10 cho mỗi dây
rImu = zeros(5, n);
for k = 1:n                                  % chia cho độ tin cậy: W'W = inv(P)
    rImu(:,k) = links(k).W * e(:,1,k);
    block(:,:,k) = links(k).W * block(:,:,k);
end
rowImu = reshape(1:5*n, 5, 1, n);
colImu = reshape(5*(0:n-1), 1, 1, n) + (1:10);        % cột của chấm k và chấm k+1
I = repmat(rowImu, 1, 10); Jc = repmat(colImu, 5, 1);

% 2. Dây GPS: vị trí trừ số đọc GPS
rowGps = 5*n + (1:2*K)';
colGps = reshape(5*(0:K-1) + [4; 5], [], 1);
rGps = reshape([X(:,4) - gps.x, X(:,5) - gps.y]', [], 1) / gps.sigma;

% 3. Giữ nhẹ hướng của chấm đầu quanh giá trị đoán (để đường thẳng đều vẫn giải được)
rows = 5*n + 2*K + 1;
turn = X(1,1) - prior.theta;
rPrior = atan2(sin(turn), cos(turn)) / prior.sigma;

r = [rImu(:); rGps; rPrior];
J = sparse([I(:); rowGps; rows], [Jc(:); colGps; 1], ...
           [block(:); repmat(1/gps.sigma, 2*K, 1); 1/prior.sigma], rows, 5*K);
isGps = false(rows, 1);
isGps(rowGps) = true;
lin = struct('r', r, 'J', J, 'H', J'*J, 'g', J'*r, ...
             'cost_imu', 0.5*sum(r(~isGps).^2), 'cost_gps', 0.5*sum(r(isGps).^2));
end
