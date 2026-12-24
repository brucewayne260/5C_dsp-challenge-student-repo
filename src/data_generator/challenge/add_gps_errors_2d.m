function [gps, gpsEvents, gpsRealised] = add_gps_errors_2d(truth, cfg)
%ADD_GPS_ERRORS_2D  Lấy mẫu GPS và thêm các sai số thực tế theo thời gian vật lý.
%   [gps, gpsEvents, gpsRealised] = add_gps_errors_2d(truth, cfg)
%   Quy ước thời gian:
%     - Mọi sự kiện (mất sóng, đợt số đọc sai, rớt mẫu) được xác định theo thời
%       gian đo VẬT LÝ (physical time).
%     - Dấu thời gian ghi ra gps.csv = thời gian vật lý + time_offset_s.
%   Các luồng ngẫu nhiên riêng biệt (không ảnh hưởng chéo):
%     - seed + 1: nhiễu trắng GPS (x, y)
%     - seed + 3: sai số biến thiên chậm Gauss-Markov bậc 1 (x, y)
%     - seed + 4: chọn cửa sổ mất sóng và 4 đợt số đọc sai (từ chối hữu hạn, tối đa 1000 lần)
%     - seed + 5: chọn các mẫu GPS bị rớt ngẫu nhiên

ratio = cfg.imu_hz / cfg.gps_hz;
step = round(ratio);
if abs(ratio - step) > 1e-9 || step < 1
    error('add_gps_errors_2d:badRates', ...
        'Tần số IMU (%g Hz) phải chia hết cho tần số GPS (%g Hz).', cfg.imu_hz, cfg.gps_hz);
end

ge = cfg.gps_errors;
delay = ge.time_offset_s;

% Lịch đo GPS vật lý nằm đúng trên lưới IMU và cả thời gian ghi cũng nằm trong [0, duration_s]
idxAll = (1:step:numel(truth.t))';
keepSched = truth.t(idxAll) <= cfg.duration_s - max(delay, 0) + 1e-9;
idx = idxAll(keepSched);
tPhys = truth.t(idx);
M = numel(tPhys);
dtGps = 1 / cfg.gps_hz;

xTrue = truth.x(idx);
yTrue = truth.y(idx);

% 1. Nhiễu trắng GPS (luồng seed + 1)
seedWhite = mod(cfg.seed + 1, 2^32);
sWhite = RandStream('mt19937ar', 'Seed', seedWhite);
w = randn(sWhite, M, 2);
whiteX = cfg.noise.gps_sigma * w(:, 1);
whiteY = cfg.noise.gps_sigma * w(:, 2);

% 2. Sai số tương quan chậm Gauss-Markov bậc 1 (luồng seed + 3)
seedSlow = mod(cfg.seed + 3, 2^32);
slowX = zeros(M, 1);
slowY = zeros(M, 1);
hasSlow = ge.slow_sigma_m > 0 && ge.slow_tau_s > 0;
if hasSlow
    sSlow = RandStream('mt19937ar', 'Seed', seedSlow);
    z = randn(sSlow, M, 2);
    phi = exp(-dtGps / ge.slow_tau_s);
    scale = ge.slow_sigma_m * sqrt(1 - phi^2);
    slow = zeros(M, 2);
    slow(1, :) = ge.slow_sigma_m * z(1, :);
    for k = 2:M
        slow(k, :) = phi * slow(k - 1, :) + scale * z(k, :);
    end
    slowX = slow(:, 1);
    slowY = slow(:, 2);
end

% 3. Cửa sổ mất sóng và các đợt số đọc sai (luồng seed + 4)
seedEv = mod(cfg.seed + 4, 2^32);
sEv = RandStream('mt19937ar', 'Seed', seedEv);

winLo = ge.event_window_s(1);
winHi = ge.event_window_s(2);
occupied = false(M, 1);  % đánh dấu các chỉ số đã bị chiếm (gồm 1 mẫu đệm hai bên)

inOutage = false(M, 1);
hasOutage = ge.outage_duration_s > 0;
outageWin = [];
if hasOutage
    % Chọn điểm đầu cửa sổ mất sóng trên lưới thời gian vật lý sao cho nằm hẳn trong (10, 110) s
    cand = find(tPhys > winLo + 1e-9 & (tPhys + ge.outage_duration_s) < winHi - 1e-9);
    if isempty(cand)
        error('add_gps_errors_2d:noOutageSlot', 'Không tìm được vị trí đặt cửa sổ mất sóng GPS.');
    end
    pick = cand(randi(sEv, numel(cand)));
    tStart = tPhys(pick);
    tEnd   = tStart + ge.outage_duration_s;
    outageWin = [tStart, tEnd];
    inOutage = (tPhys >= tStart - 1e-9) & (tPhys <= tEnd + 1e-9);
    outIdx = find(inOutage);
    padLo = max(1, outIdx(1) - ge.event_guard_fixes);
    padHi = min(M, outIdx(end) + ge.event_guard_fixes);
    occupied(padLo:padHi) = true;
end

burstX = zeros(M, 1);
burstY = zeros(M, 1);
isBurst = false(M, 1);
burstList = struct('start_phys_s', {}, 'end_phys_s', {}, 'num_scheduled_fixes', {}, ...
    'num_emitted_fixes', {}, 'base_offset_m', {}, 'base_direction_deg', {}, ...
    'max_offset_m', {}, 'min_offset_m', {});

if ge.num_bursts > 0
    for b = 1:ge.num_bursts
        placed = false;
        for tries = 1:ge.max_placement_tries
            L = randi(sEv, [ge.burst_min_fixes, ge.burst_max_fixes]);
            cand = find(tPhys > winLo + 1e-9);
            cand = cand(cand + L - 1 <= M);
            cand = cand(tPhys(cand + L - 1) < winHi - 1e-9);
            if isempty(cand)
                error('add_gps_errors_2d:noBurstCandidates', ...
                    'Không có vị trí hợp lệ nào cho đợt số đọc sai thứ %d.', b);
            end
            k0 = cand(randi(sEv, numel(cand)));
            k1 = k0 + L - 1;
            if ~any(occupied(k0:k1))
                placed = true;
                break
            end
        end
        if ~placed
            error('add_gps_errors_2d:burstPlacementFailed', ...
                'Không đặt được đợt số đọc sai thứ %d sau %d lần thử.', b, ge.max_placement_tries);
        end

        padLo = max(1, k0 - ge.event_guard_fixes);
        padHi = min(M, k1 + ge.event_guard_fixes);
        occupied(padLo:padHi) = true;

        % Biên độ gốc đều trong [10, 40] m theo một hướng ngẫu nhiên, đổi tuyến tính chậm trong đợt.
        % Với u chạy từ -0.5 (mẫu đầu) đến +0.5 (mẫu cuối), magDrift và dirDrift là tổng độ trôi
        % đầu-cuối (lệch ở hai đầu bằng +/-0.5 lần giá trị trôi, kẹp biên độ trong [10, 40] m).
        baseMag = ge.burst_offset_min_m + (ge.burst_offset_max_m - ge.burst_offset_min_m) * rand(sEv);
        baseDir = 2 * pi * rand(sEv);
        magDrift = (2 * rand(sEv) - 1) * ge.burst_mag_drift_span_max_m;
        dirDrift = deg2rad((2 * rand(sEv) - 1) * ge.burst_dir_drift_span_max_deg);

        mags = zeros(L, 1);
        for j = 1:L
            if L > 1
                u = (j - 1) / (L - 1) - 0.5;
            else
                u = 0;
            end
            mj = min(ge.burst_offset_max_m, max(ge.burst_offset_min_m, baseMag + u * magDrift));
            aj = baseDir + u * dirDrift;
            burstX(k0 + j - 1) = mj * cos(aj);
            burstY(k0 + j - 1) = mj * sin(aj);
            isBurst(k0 + j - 1) = true;
            mags(j) = mj;
        end

        burstList(b) = struct( ...
            'start_phys_s',        tPhys(k0), ...
            'end_phys_s',          tPhys(k1), ...
            'num_scheduled_fixes', L, ...
            'num_emitted_fixes',   L, ...
            'base_offset_m',       baseMag, ...
            'base_direction_deg',  rad2deg(baseDir), ...
            'max_offset_m',        max(mags), ...
            'min_offset_m',        min(mags));
    end
    % Sắp xếp danh sách đợt theo thứ tự thời gian tăng dần cho dễ đọc
    [~, order] = sort([burstList.start_phys_s]);
    burstList = burstList(order);
end

% 4. Rớt mẫu ngẫu nhiên ngoài cửa sổ mất sóng (luồng seed + 5)
seedDrop = mod(cfg.seed + 5, 2^32);
dropped = false(M, 1);
hasDrop = ge.drop_prob > 0;
if hasDrop
    sDrop = RandStream('mt19937ar', 'Seed', seedDrop);
    uDrop = rand(sDrop, M, 1);
    dropped = (uDrop < ge.drop_prob) & ~inOutage;
end

emit = ~inOutage & ~dropped;

% Kiểm tra điều kiện có ít nhất 3 mẫu GPS trong 5 s đầu (theo thời gian vật lý)
initCount = sum(tPhys(emit) <= ge.init_window_s + 1e-9);
if initCount < ge.min_initial_fixes_5s
    error('add_gps_errors_2d:tooFewInitialFixes', ...
        'Chỉ còn %d mẫu GPS trong 5 s đầu (yêu cầu ít nhất %d).', ...
        initCount, ge.min_initial_fixes_5s);
end

% Cập nhật số mẫu phát thực tế trong từng đợt sai (sau khi tính rớt mẫu)
for b = 1:numel(burstList)
    inB = emit & (tPhys >= burstList(b).start_phys_s - 1e-9) & (tPhys <= burstList(b).end_phys_s + 1e-9);
    burstList(b).num_emitted_fixes = sum(inB);
end

% 5. Ghép các thành phần và cộng độ trễ khai báo vào dấu thời gian ghi ra
xMeas = xTrue + whiteX + slowX + burstX;
yMeas = yTrue + whiteY + slowY + burstY;
tWritten = tPhys(emit) + delay;

gps = struct( ...
    't', tWritten, ...
    'x', xMeas(emit), ...
    'y', yMeas(emit));

schedOutside = sum(~inOutage);
dropCount = sum(dropped);
dropShare = 0;
if schedOutside > 0
    dropShare = dropCount / schedOutside;
end

gpsEvents = struct( ...
    'time_convention', 'physical', ...
    'time_offset_s',   delay, ...
    'scheduled_count', M, ...
    'scheduled_outside_outage_count', schedOutside, ...
    'emitted_count',   sum(emit), ...
    'initial_fixes_5s', initCount, ...
    'slow_error', struct( ...
        'enabled',     hasSlow, ...
        'model',       'first_order_gauss_markov', ...
        'stream_seed', seedSlow, ...
        'sigma_m',     ge.slow_sigma_m, ...
        'tau_s',       ge.slow_tau_s), ...
    'outage', struct( ...
        'enabled',       hasOutage, ...
        'window_phys_s', outageWin, ...
        'duration_s',    ge.outage_duration_s, ...
        'removed_count', sum(inOutage)), ...
    'bursts', burstList, ...
    'dropped', struct( ...
        'enabled',        hasDrop, ...
        'stream_seed',    seedDrop, ...
        'target_prob',    ge.drop_prob, ...
        'dropped_count',  dropCount, ...
        'dropped_share',  dropShare, ...
        'dropped_phys_t', tPhys(dropped)), ...
    'emitted_components', struct( ...
        't_phys',    tPhys(emit), ...
        't_written', tWritten, ...
        'slow_x',    slowX(emit), ...
        'slow_y',    slowY(emit), ...
        'burst_x',   burstX(emit), ...
        'burst_y',   burstY(emit), ...
        'is_burst',  isBurst(emit)));

gpsRealised = struct( ...
    't_phys',   tPhys(emit), ...
    't_written', tWritten, ...
    'x_true',   xTrue(emit), ...
    'y_true',   yTrue(emit), ...
    'white_x',  whiteX(emit), ...
    'white_y',  whiteY(emit), ...
    'slow_x',   slowX(emit), ...
    'slow_y',   slowY(emit), ...
    'burst_x',  burstX(emit), ...
    'burst_y',  burstY(emit), ...
    'is_burst', isBurst(emit));
end
