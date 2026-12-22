function [est, trace] = fuse_2d(data, opts)
%FUSE_2D  Kết hợp IMU và GPS bằng factor graph (đồ thị ràng buộc).
%   [est, trace] = fuse_2d(data) hoặc fuse_2d(data, opts).
%   data: kết quả của make_dataset_2d hoặc read_dataset_2d. KHÔNG dùng data.truth.
%   opts.filter, opts.max_iterations: bỏ trống thì dùng mặc định.
%   Tình huống khó (mặc định tắt): opts.estimate_offset, opts.huber ('on'/'off'),
%   opts.huber_limit, opts.fill_gaps ('on'/'off'). opts.fast = 'on': dùng
%   linearize_fast_2d (cùng kết quả, nhanh hơn) thay cho linearize_2d. Phần cộng thêm nằm ở
%   linearize_extra_2d.m, initial_state_robust_2d.m và preintegrate_2d.m (B).
%   est: nghiệm ở mỗi lần có GPS. trace: mọi bước trung gian để vẽ.
%
%   Ẩn số: hướng, vận tốc, vị trí ở mỗi lần có GPS ("chấm"). Tìm ẩn số sao cho
%   một nửa tổng bình phương độ lệch của mọi dây nối là nhỏ nhất
%   (Gauss-Newton, thêm giảm chấn Levenberg-Marquardt khi cần).

cfg = default_config_2d();
if nargin < 2, opts = struct(); end
filt = cfg.filter;
if isfield(opts, 'filter')
    names = fieldnames(opts.filter);
    for k = 1:numel(names), filt.(names{k}) = opts.filter.(names{k}); end
end
maxIter = cfg.max_iterations;
if isfield(opts, 'max_iterations'), maxIter = opts.max_iterations; end

imu = data.imu; gps = data.gps; noise = data.meta.noise;
M = numel(gps.t);                                  % số lần đo GPS

% Các tình huống khó. Bỏ trống thì tắt hết và đúng là thuật toán cơ bản.
on = @(name) isfield(opts, name) && (isequal(opts.(name), 'on') || isequal(opts.(name), true));
estimate = on('estimate_offset');                  % ước lượng ba độ lệch của IMU
huber = [];                                        % ngưỡng Huber
if on('huber')
    huber = 2.5;
    if isfield(opts, 'huber_limit'), huber = opts.huber_limit; end
end

% Mỗi "chấm" thường là một lần có GPS. fill_gaps: đoạn mất GPS vẫn được đặt chấm.
dotTime = gps.t; node = (1:M)';                    % node: chấm của mỗi lần đo GPS
if on('fill_gaps'), [dotTime, node] = fill_dots(gps.t, imu.t); end
K = numel(dotTime);                                % số chấm
idx = interp1(imu.t, (1:numel(imu.t))', dotTime, 'nearest', 'extrap');  % mẫu IMU của mỗi chấm

used = filter_imu_2d(imu, filt, 1/median(diff(imu.t)));
readings = struct('t', dotTime, 'x', zeros(K,1), 'y', zeros(K,1), 'sigma', noise.gps_sigma, 'has', false(K,1));
readings.x = interp1(gps.t, gps.x, dotTime, 'linear', 'extrap');  % chấm không có số đọc: chỉ để đặt
readings.y = interp1(gps.t, gps.y, dotTime, 'linear', 'extrap');
readings.x(node) = gps.x; readings.y(node) = gps.y; readings.has(node) = true;

guess = [];
if estimate || ~isempty(huber)
    [init, guess] = initial_state_robust_2d( ...
        struct('t', gps.t, 'x', gps.x, 'y', gps.y, 'sigma', noise.gps_sigma), dotTime, huber);
else
    init = initial_state_2d(gps);
end

prior = struct('theta', init.theta, 'sigma', deg2rad(30));
% ràng buộc yếu giữ độ lệch quanh 0: 20 độ/s và 50 mg (datasheet MPU-6050)
problem = struct('used', used, 'imu_t', imu.t, 'idx', idx, 'noise', noise, 'readings', readings, ...
                 'huber', huber, 'estimate', estimate, 'sigma_b', [deg2rad(20); 0.4905; 0.4905], ...
                 'guess', guess, 'max_iterations', maxIter, 'fast', on('fast'));
links = join_links(problem, [0; 0; 0]);
best = solve_all(init, init.theta, links, prior, problem);

% Tổng độ lệch cuối F có đúng với mức nhiễu không? Với n số đo dư ra so với số
% ẩn, F thường gần n/2 và dao động khoảng sqrt(n/2). Lớn hơn nhiều, hoặc bộ
% giải không hội tụ, thì nhiều khả năng hướng đầu đoán từ GPS đã sai quá xa.
restart = [];
if ~best.converged || suspicious(best, M, huber)
    heading = init.theta;
    for turn = [pi/2, -pi/2, pi]
        % quay cả hướng và vận tốc đầu đi một góc, rồi giải lại từ đầu
        v = [cos(turn) -sin(turn); sin(turn) cos(turn)] * [init.vx; init.vy];
        start = init; start.vx = v(1); start.vy = v(2);
        prior.theta = init.theta + turn;
        other = solve_all(start, prior.theta, links, prior, problem);
        if other.cost < best.cost
            best = other;
            heading = prior.theta;
        end
    end
    restart = struct('theta', atan2(sin(heading), cos(heading)), 'tried', 4);
end
X = best.X; lin = best.lin; converged = best.converged; done = best.done;
iterations = best.iterations;

warnings = {};
if ~converged
    warnings{end+1} = sprintf('Bộ giải chưa hội tụ sau %d vòng lặp: kết quả có thể chưa tốt.', done);
end
if suspicious(best, M, huber)
    warnings{end+1} = ['Tổng độ lệch cuối vẫn lớn hơn mức mong đợi: mức nhiễu khai báo ' ...
        'có thể chưa đúng, hoặc dữ liệu có lỗi lớn.'];
end

variance = inverse_diagonal(lin.H);
sigma = sqrt(variance(1:5*K));
est = struct('t', dotTime, 'x', X(:,4), 'y', X(:,5), 'vx', X(:,2), 'vy', X(:,3), 'theta', X(:,1), ...
             'sigma_x', sigma(4:5:end), 'sigma_y', sigma(5:5:end), 'converged', converged);
weight = ones(M, 1);                                % trọng số Huber của mỗi số đọc
if ~isempty(huber), weight = lin.weight(node); end
offset = [];                                        % độ lệch ước lượng được và độ tin cậy
if estimate
    s = sqrt(variance(5*K+1:end));
    offset = struct('gyro', best.b(1), 'ax', best.b(2), 'ay', best.b(3), ...
                    'sigma_gyro', s(1), 'sigma_ax', s(2), 'sigma_ay', s(3));
end
trace = struct('imu_used', used, 'initial', init, 'links', links, 'gps_index', idx, ...
               'iterations', iterations, 'filter', filt, 'max_iterations', maxIter);
trace.warnings = warnings;
trace.restart = restart;
trace.node = node;
trace.weight = weight;
trace.offset = offset;
end

function [dotTime, node] = fill_dots(gpsT, imuT)
% Chỗ nào hai lần có GPS cách nhau hơn 1.5 lần bình thường thì đặt thêm chấm
% cách đều (vào đúng một mẫu IMU). Các chấm này không có dây GPS.
usual = median(diff(gpsT));
dotTime = gpsT(1); node = ones(numel(gpsT), 1);
for k = 2:numel(gpsT)
    d = gpsT(k) - gpsT(k-1);
    if d > 1.5*usual
        n = round(d/usual) - 1;
        t = gpsT(k-1) + (1:n)'*d/(n+1);
        dotTime = [dotTime; interp1(imuT, imuT, t, 'nearest', 'extrap')]; %#ok<AGROW>
    end
    dotTime = [dotTime; gpsT(k)]; %#ok<AGROW>
    node(k) = numel(dotTime);
end
end

function links = join_links(p, b)
% Gộp IMU giữa mỗi hai chấm, từ số đo đã trừ độ lệch b = [gyro; ax; ay].
links = struct([]);
for k = 1:numel(p.idx)-1
    s = p.idx(k):p.idx(k+1);
    link = preintegrate_2d(p.imu_t(s), p.used.ax(s) - b(2), p.used.ay(s) - b(3), ...
                           p.used.gyro(s) - b(1), p.noise.accel_sigma, p.noise.gyro_sigma);
    link.T = p.imu_t(p.idx(k+1)) - p.imu_t(p.idx(k));
    link.W = chol(inv(link.P + 1e-14*eye(5)));   % cộng số rất nhỏ để luôn nghịch đảo được
    links = [links link]; %#ok<AGROW>
end
end

function result = solve_all(init, theta, links, prior, p)
% Một lần giải trọn vẹn từ một hướng đầu. Khi ước lượng độ lệch: sửa theo độ
% lệch chỉ là gần đúng (tuyến tính), nên giải xong thì gộp IMU lại với độ lệch
% vừa tìm được rồi giải tiếp, nhiều nhất 2 lần.
X = place_dots([theta, init.vx, init.vy], p.readings, links);
if ~isempty(p.guess)
    X(:,2:3) = [p.guess.vx, p.guess.vy];
    X(:,4:5) = [p.guess.x, p.guess.y];
end
b = zeros(3*p.estimate, 1);
b0 = [0; 0; 0];
result = solve(X, b, b0, links, prior, p, p.max_iterations);
if ~p.estimate, return, end
for pass = 1:2
    left = p.max_iterations - result.done;
    if ~result.converged || left < 1 || max(abs(result.b - b0)) < 1e-6, break, end
    b0 = result.b;
    again = solve(result.X, result.b, b0, join_links(p, b0), prior, p, left);
    again.done = result.done + again.done;
    again.iterations = [result.iterations, again.iterations(2:end)];
    result = again;
end
end

function yes = suspicious(result, M, huber)
% Tổng độ lệch cuối có lớn bất thường không. n = số đo dư ra so với số ẩn.
n = 2*M - 4;
F = result.cost;
many = false;
if ~isempty(huber)
    % Số đọc đã bị giảm trọng số thì không tính: chúng được phép ở xa.
    u = result.lin.u;
    far = u > huber;
    n = max(n - 2*nnz(far), 1);
    F = F - sum(huber*u(far) - 0.5*huber^2);
    many = nnz(far) > M/3;          % quá nhiều số đọc "sai" thì chính lời giải đáng ngờ
end
yes = F > n/2 + 5*sqrt(n/2) || many;
end

function X = place_dots(first, gps, links)
% first = [hướng, vx, vy] của chấm đầu.
% >>> dat-cham
% Nghiệm đoán ban đầu: hướng và vận tốc nối tiếp theo IMU, vị trí lấy từ GPS.
K = numel(gps.t);
X = zeros(K, 5);
X(1,:) = [first, gps.x(1), gps.y(1)];
for k = 1:K-1
    R = [cos(X(k,1)) -sin(X(k,1)); sin(X(k,1)) cos(X(k,1))];
    X(k+1,1)   = X(k,1) + links(k).dtheta;
    X(k+1,2:3) = X(k,2:3) + (R*[links(k).dvx; links(k).dvy])';
    X(k+1,4:5) = [gps.x(k+1), gps.y(k+1)];
end
% <<< dat-cham
end

function result = solve(X, b, b0, links, prior, p, maxIter)
% Lặp Gauss-Newton (có giảm chấn) từ nghiệm đoán X (và độ lệch b nếu ước lượng).
K = size(X, 1);
lin = linearize(X, b, b0, links, prior, p);
n = numel(lin.g);                 % số ẩn: 5 cho mỗi chấm, thêm 3 nếu ước lượng độ lệch
iterations = record(X, lin, NaN);
lambda = 0;                       % hệ số giảm chấn
converged = false;
done = 0;
while done < maxIter
    % >>> giai-he
    % Giải (H + lambda diag(H)) dx = -g để biết nên sửa mỗi ẩn số bao nhiêu.
    A = lin.H + lambda*spdiags(diag(lin.H), 0, n, n);
    dx = -(A \ lin.g);
    % <<< giai-he
    step = max(abs(dx));
    % >>> cap-nhat
    % Sửa thử. Chỉ nhận nếu tổng độ lệch không tăng; nếu tăng thì giảm chấn mạnh hơn.
    Xnew = X + reshape(dx(1:5*K), 5, K)';
    bnew = b + dx(5*K+1:n);       % rỗng khi không ước lượng độ lệch
    new = linearize(Xnew, bnew, b0, links, prior, p);
    before = lin.cost_imu + lin.cost_gps;
    accepted = new.cost_imu + new.cost_gps <= before*(1 + 1e-12);
    converged = step < 1e-6 && lambda <= 1e-3;    % không còn gì đáng sửa
    if accepted
        X = Xnew; b = bnew; lin = new; done = done + 1;
        % Huber sửa trọng số dần nên bước sửa nhỏ đi chậm: dừng khi F gần như đứng yên
        if ~isempty(p.huber) && before - (lin.cost_imu + lin.cost_gps) < 1e-9*before && lambda == 0
            converged = true;
        end
        iterations(end+1) = record(X, lin, step); %#ok<AGROW>
        lambda = lambda/10;
        if lambda < 1e-3, lambda = 0; end
    else
        lambda = max(1e-3, 10*lambda);
    end
    % <<< cap-nhat
    if converged || lambda > 1e8
        break
    end
end
result = struct('X', X, 'b', b, 'lin', lin, 'converged', converged, 'done', done, ...
                'iterations', iterations, 'cost', lin.cost_imu + lin.cost_gps);
end

function lin = linearize(X, b, b0, links, prior, p)
% Không bật gì và chấm nào cũng có GPS: đúng linearize_2d của thuật toán cơ bản.
if isempty(b) && isempty(p.huber) && all(p.readings.has)
    if p.fast
        lin = linearize_fast_2d(X, links, p.readings, prior);
    else
        lin = linearize_2d(X, links, p.readings, prior);
    end
else
    extra = struct('b0', b0, 'huber', p.huber, 'sigma_b', p.sigma_b, 'fast', p.fast);
    lin = linearize_extra_2d(X, b, links, p.readings, prior, extra);
end
end

function item = record(X, lin, step)
% Ghi lại một vòng lặp để trang web vẽ được.
item = struct('cost', lin.cost_imu + lin.cost_gps, 'cost_imu', lin.cost_imu, ...
              'cost_gps', lin.cost_gps, 'step', step, 'x', X(:,4), 'y', X(:,5), 'theta', X(:,1), ...
              'vx', X(:,2), 'vy', X(:,3));
end

function d = inverse_diagonal(H)
% Đường chéo của inv(H): phương sai của từng ẩn số. Với H = R'R thì
% inv(H) = inv(R) inv(R)'. Làm từng khối cột để không tốn bộ nhớ.
n = size(H, 1);
[R, failed] = chol(H);
if failed
    d = nan(n, 1);
    return
end
d = zeros(n, 1);
E = speye(n);
for first = 1:500:n
    cols = first:min(first+499, n);
    Y = R' \ full(E(:, cols));
    d(cols) = sum(Y.^2, 1)';
end
end
