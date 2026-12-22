function truth = generate_trajectory_2d(traj, t)
%GENERATE_TRAJECTORY_2D  Đường đi thật (đáp án) tại các thời điểm t.
%   truth = generate_trajectory_2d(traj, t), với traj.type là 'figure8',
%   'circle' hoặc 'line'. Vận tốc, gia tốc, hướng và tốc độ quay được tính
%   từ công thức đạo hàm, không lấy hiệu các điểm liền nhau.
%   ax, ay là gia tốc theo trục xe: x hướng về trước, y sang trái.

t = t(:);
A = traj.half_width_m;          % nửa bề rộng quỹ đạo, m
w = 2*pi / traj.lap_time_s;     % tốc độ góc của tham số s, rad/s
s = w * t;                      % s = 2*pi*t/lap

switch traj.type
    case 'figure8'
        % x = A sin s,   y = (A/2) sin 2s
        x  = A*sin(s);          y  = A/2*sin(2*s);
        vx = A*w*cos(s);        vy = A*w*cos(2*s);
        axm = -A*w^2*sin(s);    aym = -2*A*w^2*sin(2*s);
    case 'circle'
        % x = A sin s,   y = A (1 - cos s)
        x  = A*sin(s);          y  = A*(1 - cos(s));
        vx = A*w*cos(s);        vy = A*w*sin(s);
        axm = -A*w^2*sin(s);    aym = A*w^2*cos(s);
    case 'line'
        % đi thẳng đều: x = A s,   y = (A/2) s
        x  = A*s;               y  = A/2*s;
        vx = A*w*ones(size(t)); vy = A/2*w*ones(size(t));
        axm = zeros(size(t));   aym = zeros(size(t));
    otherwise
        error('Quỹ đạo "%s" không có. Chọn figure8, circle hoặc line.', traj.type);
end

% Hướng xe: theta = atan2(vy, vx). unwrap giữ cho góc liên tục, không nhảy 2*pi.
theta = unwrap(atan2(vy, vx));
% Tốc độ quay: omega = (vx*ay - vy*ax) / (vx^2 + vy^2)
omega = (vx.*aym - vy.*axm) ./ (vx.^2 + vy.^2);

truth = struct('t', t, 'x', x, 'y', y, 'vx', vx, 'vy', vy, 'theta', theta, 'omega', omega);
% Đổi gia tốc từ trục bản đồ sang trục xe: a_xe = R(theta)' * a_bản_đồ
truth.ax =  cos(theta).*axm + sin(theta).*aym;
truth.ay = -sin(theta).*axm + cos(theta).*aym;
end
