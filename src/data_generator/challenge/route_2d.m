function truth = route_2d(routeCfg, t)
%ROUTE_2D  Sinh đường đi thật 2D cho tuyến phố từ biên dạng tốc độ và tốc độ quay trơn.
%   truth = route_2d(routeCfg, t) trả về struct gồm t, x, y, vx, vy, theta, omega, ax, ay.
%   Quy ước hệ trục (giống baseline 2D):
%     - x, y, vx, vy trong hệ bản đồ; theta quay ngược chiều kim đồng hồ từ trục x.
%     - ax = dv/dt (dọc thân xe, tới là dương), ay = v * omega (ngang thân xe, trái là dương).
%   Tốc độ thay đổi bằng chuyển tiếp cosin nâng (raised cosine); tốc độ quay tăng/giảm
%   trơn trong ít nhất 1 s; cua ở tốc độ không đổi; khi dừng: v = 0, omega = 0, giữ nguyên theta.
%   Vị trí (x, y) được tích phân theo bước 1 ms bằng RK4 (quy tắc Simpson cho hệ phụ thuộc t).

t = t(:);
if numel(t) < 2 || any(diff(t) <= 0)
    error('route_2d:badTime', 'Dãy thời gian t phải có ít nhất 2 mẫu và tăng nghiêm ngặt.');
end

segs = build_segments(routeCfg);
totalT = segs(end).t1;
if t(1) < -1e-12 || t(end) > totalT + 1e-9
    error('route_2d:timeRange', ...
        'Thời gian yêu cầu [%.6g, %.6g] vượt phạm vi tuyến đường [0, %.6g] s.', ...
        t(1), t(end), totalT);
end

% Tích phân (x, y) trên lưới mịn bước rk4_step_s (1 ms) bằng RK4 (chèn các mốc thời gian t nếu không trùng lưới).
hTarget = routeCfg.rk4_step_s;
tGrid = (0:round(totalT / hTarget))' * hTarget;
tGrid(end) = totalT;
tAll = unique([tGrid; t]);

% Bảo đảm mỗi bước tích phân <= 1 ms
dtAll = diff(tAll);
if any(dtAll > hTarget + 1e-9)
    error('route_2d:gridStep', 'Bước lưới tích phân vượt 1 ms.');
end

[vAll, ~, thAll, ~] = eval_profile(segs, tAll);
tMid = 0.5 * (tAll(1:end-1) + tAll(2:end));
[vMid, ~, thMid, ~] = eval_profile(segs, tMid);

vxAll = vAll .* cos(thAll);
vyAll = vAll .* sin(thAll);
vxMid = vMid .* cos(thMid);
vyMid = vMid .* sin(thMid);

% RK4 cho phương trình dx/dt = vx(t), dy/dt = vy(t) trên mỗi đoạn con [t_j, t_{j+1}]:
% k1 = f(t_j), k2 = k3 = f(t_j + dt/2), k4 = f(t_{j+1}).
dx = (dtAll / 6) .* (vxAll(1:end-1) + 4*vxMid + vxAll(2:end));
dy = (dtAll / 6) .* (vyAll(1:end-1) + 4*vyMid + vyAll(2:end));
xAll = [0; cumsum(dx)];
yAll = [0; cumsum(dy)];

% Lấy mẫu tại đúng các mốc thời gian t
[~, idx] = ismember(t, tAll);
if any(idx == 0)
    % Dự phòng sai số làm tròn rất nhỏ
    idx = interp1(tAll, (1:numel(tAll))', t, 'nearest', 'extrap');
end

[v, ax, theta, omega] = eval_profile(segs, t);
truth = struct();
truth.t     = t;
truth.x     = xAll(idx);
truth.y     = yAll(idx);
truth.vx    = v .* cos(theta);
truth.vy    = v .* sin(theta);
truth.theta = theta;
truth.omega = omega;
truth.ax    = ax;
truth.ay    = v .* omega;
end

function segs = build_segments(r)
% Tạo danh sách các đoạn nối tiếp phủ đúng [0, duration_s].
vCruise = r.cruise_speed_mps;
vTurn   = r.turn90_speed_mps;
R90     = r.turn90_radius_m;
vU      = r.uturn_speed_mps;
RU      = r.uturn_radius_m;
aAcc    = r.accel_max_mps2;
aBrk    = r.brake_max_mps2;
tStop   = r.stop_duration_s;

% Thời gian chuyển tiếp cosin nâng để đạt đúng đỉnh gia tốc: D = (pi/2) * |dv| / a_max
durSpeed = @(v1, v2) (pi/2) * abs(v2 - v1) / ternary_num(v2 >= v1, aAcc, aBrk);

% Thời gian một khúc cua với tăng/giảm tốc độ quay trơn trong tRamp (>= 1 s):
% tổng góc quay = omega_peak * (tEff), tổng thời gian = tEff + tRamp.
omega90 = vTurn / R90;
tEff90  = (pi/2) / omega90;
omegaU  = vU / RU;
tEffU   = pi / omegaU;

segs = struct('type', {}, 't0', {}, 't1', {}, 'v0', {}, 'v1', {}, ...
              'theta0', {}, 'dtheta', {}, 'omega_peak', {}, 't_ramp', {});
tCur = 0;
vCur = 0;
thCur = 0;

    function add_seg(kind, dur, vNext, dth, wPeak, tRamp)
        if dur <= 0
            error('route_2d:badDuration', 'Độ dài đoạn "%s" phải dương (nhận %g s).', kind, dur);
        end
        s.type = kind;
        s.t0 = tCur;
        s.t1 = tCur + dur;
        s.v0 = vCur;
        s.v1 = vNext;
        s.theta0 = thCur;
        s.dtheta = dth;
        s.omega_peak = wPeak;
        s.t_ramp = tRamp;
        segs(end+1) = s; %#ok<AGROW>
        tCur = s.t1;
        vCur = vNext;
        thCur = thCur + dth;
    end

    function add_const(dur, vVal)
        vCur = vVal;
        add_seg('const', dur, vVal, 0, 0, 0);
    end

    function add_speed(vNext)
        d = durSpeed(vCur, vNext);
        add_seg('speed', d, vNext, 0, 0, 0);
    end

    function add_turn(signDir, angleAbs, wPeak, tRamp)
        tEff = angleAbs / wPeak;
        if tEff < tRamp
            error('route_2d:shortTurn', 'Khúc cua quá ngắn so với thời gian tăng tốc độ quay.');
        end
        dur = tEff + tRamp;
        add_seg('turn', dur, vCur, signDir * angleAbs, signDir * wPeak, tRamp);
    end

switch r.layout
    case 'route_a'
        % Tuyến phố A: 4 khúc cua 90 độ, mọi tham số lấy từ challenge_config_2d.
        tRamp = r.yaw_ramp_s;
        cDur  = r.cruise_durations_s;
        signs = r.turn90_signs;
        dStart = r.initial_still_s + durSpeed(0, vCruise);
        if r.moving_start
            % Đã chạy ở tốc độ hành trình 11 m/s ngay tại t = 0
            add_const(dStart, vCruise);
        else
            % Xuất phát đứng yên rồi tăng tốc êm lên 11 m/s
            add_const(r.initial_still_s, 0);
            add_speed(vCruise);
        end
        add_const(cDur(1), vCruise);
        add_speed(vTurn);
        add_turn(signs(1), pi/2, omega90, tRamp);    % Cua 1
        add_speed(vCruise);
        add_const(cDur(2), vCruise);
        add_speed(vTurn);
        add_turn(signs(2), pi/2, omega90, tRamp);    % Cua 2
        add_speed(vCruise);
        add_const(cDur(3), vCruise);
        add_speed(vTurn);
        add_turn(signs(3), pi/2, omega90, tRamp);    % Cua 3
        add_speed(vCruise);
        add_const(cDur(4), vCruise);
        add_speed(vTurn);
        add_turn(signs(4), pi/2, omega90, tRamp);    % Cua 4
        add_speed(r.end_speed_mps);
        remT = r.duration_s - tCur;
        if remT <= 0
            error('route_2d:overflow', 'Tuyến phố A vượt thời lượng %g s (đang %g s).', r.duration_s, tCur);
        end
        add_const(remT, vCur);

    case 'route_b'
        % Tuyến phố B: 4 khúc cua 90 độ hai chiều, 1 quay đầu chữ U và 2 lần dừng 8 s.
        tRamp = r.yaw_ramp_s;
        signs = r.turn90_signs;
        dStart = r.initial_still_s + durSpeed(0, vCruise) + r.initial_cruise_s;
        if r.moving_start
            add_const(dStart, vCruise);
        else
            add_const(r.initial_still_s, 0);
            add_speed(vCruise);
            add_const(r.initial_cruise_s, vCruise);
        end
        add_speed(vTurn);
        add_turn(signs(1), pi/2, omega90, tRamp);    % Cua 1
        add_speed(0);
        add_const(tStop, 0);                         % Dừng 1
        add_speed(vTurn);
        add_turn(signs(2), pi/2, omega90, tRamp);    % Cua 2
        add_speed(r.mid_speed_mps);
        add_const(r.mid_cruise_s, r.mid_speed_mps);
        add_speed(vU);
        add_turn(r.uturn_sign, pi, omegaU, tRamp);   % Quay đầu chữ U
        add_speed(vTurn);
        add_turn(signs(3), pi/2, omega90, tRamp);    % Cua 3
        add_speed(0);
        add_const(tStop, 0);                         % Dừng 2
        add_speed(vTurn);
        add_turn(signs(4), pi/2, omega90, tRamp);    % Cua 4
        remT = r.duration_s - tCur;
        if remT <= 0
            error('route_2d:overflow', 'Tuyến phố B vượt thời lượng %g s (đang %g s).', r.duration_s, tCur);
        end
        add_const(remT, vCur);

    otherwise
        error('route_2d:unknownLayout', 'Không có tuyến đường "%s".', r.layout);
end
end

function [v, ax, theta, omega] = eval_profile(segs, t)
% Tính chính xác v(t), ax(t) = dv/dt, theta(t) và omega(t) trên các đoạn.
N = numel(t);
v     = zeros(N, 1);
ax    = zeros(N, 1);
theta = zeros(N, 1);
omega = zeros(N, 1);

edges = [segs.t0, segs(end).t1];
% Gán chỉ số đoạn cho từng điểm thời gian
bin = discretize(t, edges);
bin(t <= edges(1)) = 1;
bin(t >= edges(end)) = numel(segs);

for k = 1:numel(segs)
    mask = (bin == k);
    if ~any(mask)
        continue
    end
    s = segs(k);
    u = t(mask) - s.t0;
    D = s.t1 - s.t0;

    switch s.type
        case 'const'
            v(mask)     = s.v0;
            ax(mask)    = 0;
            omega(mask) = 0;
            theta(mask) = s.theta0;

        case 'speed'
            dv = s.v1 - s.v0;
            v(mask)     = s.v0 + 0.5 * dv * (1 - cos(pi * u / D));
            ax(mask)    = 0.5 * dv * (pi / D) * sin(pi * u / D);
            omega(mask) = 0;
            theta(mask) = s.theta0;

        case 'turn'
            v(mask)  = s.v0;
            ax(mask) = 0;
            tr = s.t_ramp;
            tf = D - 2*tr;
            w0 = s.omega_peak;

            wk = zeros(size(u));
            thk = zeros(size(u));

            m1 = u <= tr;
            m2 = (u > tr) & (u <= tr + tf);
            m3 = u > tr + tf;

            if any(m1)
                u1 = u(m1);
                wk(m1)  = 0.5 * w0 * (1 - cos(pi * u1 / tr));
                thk(m1) = 0.5 * w0 * (u1 - (tr / pi) * sin(pi * u1 / tr));
            end
            if any(m2)
                u2 = u(m2);
                wk(m2)  = w0;
                thk(m2) = 0.5 * w0 * tr + w0 * (u2 - tr);
            end
            if any(m3)
                u3 = u(m3) - (tr + tf);
                wk(m3)  = 0.5 * w0 * (1 + cos(pi * u3 / tr));
                thk(m3) = w0 * (0.5 * tr + tf) + 0.5 * w0 * (u3 + (tr / pi) * sin(pi * u3 / tr));
            end

            omega(mask) = wk;
            theta(mask) = s.theta0 + thk;
    end
end
end

function out = ternary_num(cond, a, b)
if cond
    out = a;
else
    out = b;
end
end
