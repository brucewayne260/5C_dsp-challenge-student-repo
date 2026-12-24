function cfg = challenge_config_2d(name)
%CHALLENGE_CONFIG_2D  Cấu hình 5 bộ dữ liệu thử thách 2D của Nhóm 5C.
%   cfg = challenge_config_2d(name) trả về struct tham số cho kịch bản `name`.
%   Gọi không tham số hoặc 'all' không được dùng làm kịch bản; tên hợp lệ gồm:
%     'urban_canyon', 'city_stop_and_turn', 'cheap_imu_moving_start',
%     'gps_timing', 'combined'.
%
%   Quy ước nguồn của từng tham số:
%   - Nguồn đã mở và đối chiếu trực tiếp: ghi rõ tài liệu, mục/trang, URL.
%   - Dẫn lại gián tiếp qua bài báo đã mở: ghi rõ nguồn gốc và bài báo đã mở.
%   - Giá trị làm tròn hoặc lựa chọn của nhóm: ghi rõ "lựa chọn của nhóm" kèm lý do.
%   - Nguồn web chưa mở được (HTTP 403 / quá giờ): ghi "chưa kiểm tra" và
%     tham số liên quan được xếp là lựa chọn của nhóm.

base = default_config_2d();

% ---- Tham số chung cho cả 5 kịch bản ----
cfg = struct();
cfg.name = char(name);
% Thời lượng 120 s: lựa chọn của nhóm (khoảng 1 km xe chạy nội đô).
cfg.duration_s = 120;
% Tần số lấy mẫu theo đặc tả chung 2D (data/baseline/baseline-spec.txt).
cfg.imu_hz = base.imu_hz;   % 50 Hz
cfg.gps_hz = base.gps_hz;   % 2 Hz

% Nhiễu trắng IMU và GPS: dùng lại đúng quy tắc của bộ sinh baseline 2D.
% - Gia tốc kế: 400 ug/sqrt(Hz), MPU-6000/6050 rev 3.2, trang 13 (đã mở trong docs/data-generator.md).
% - Con quay: 0.005 deg/s/sqrt(Hz), MPU-6000/6050 rev 3.2, trang 12 (đã mở trong docs/data-generator.md).
% - GPS: CEP 2.5 m -> sigma = 2.5 / 1.1774 ~ 2.1233 m mỗi trục, u-blox NEO-M8
%   product summary trang 2 và phép đổi CEP (đã mở trong docs/data-generator.md).
cfg.noise = struct( ...
    'type', 'white', ...
    'accel_noise_density', base.noise.accel_noise_density, ...
    'gyro_noise_density',  base.noise.gyro_noise_density, ...
    'gps_cep_m',           base.noise.gps_cep_m, ...
    'gps_sigma',           base.noise.gps_sigma);

% Dung sai cảm biến từ datasheet (chỉ ghi thông tin vào metadata.json):
% MPU-6000/6050 rev 3.2: gia tốc mức 0 g +/-50 mg (trục X, Y, trang 13);
% con quay mức 0 ban đầu +/-20 deg/s (trang 12); u-blox NEO-M8 CEP 2.5 m (trang 2).
cfg.sensor_spec = struct( ...
    'imu_reference', 'MPU-6000/6050 rev 3.2', ...
    'accel_zero_g_tolerance_mg', 50, ...
    'gyro_initial_zro_tolerance_dps', 20, ...
    'gps_reference', 'u-blox NEO-M8', ...
    'gps_cep_m', 2.5);

% Động học tuyến phố (dùng trong route_2d):
% - Tốc độ hành trình 11 m/s (~40 km/h): lựa chọn của nhóm cho xe chạy nội đô.
% - Tốc độ vào cua 90 độ 5.0 m/s: nằm trong vùng tốc độ rẽ 4.6-6.6 m/s
%   (Happer et al., dẫn lại gián tiếp qua Carter et al. SAE 2019-01-0421, mục Introduction trang 1).
% - Bán kính cua 90 độ 15 m: lựa chọn của nhóm -> gia tốc ngang v^2/R = 1.67 m/s^2 (~0.17 g),
%   khớp trung bình đỉnh gia tốc ngang 0.17 g đo trên 86 xe rẽ trái (Carter et al., Summary trang 9).
% - Bán kính quay đầu U-turn 9 m ở tốc độ 3.5 m/s: lựa chọn của nhóm (TxDOT Roadway Design
%   Manual 13.10.1 Table 13-7 chưa kiểm tra do quá giờ kết nối).
% - Gia tốc xuất phát 1.0 m/s^2: nằm trong khoảng 0.85-1.20 m/s^2 (Happer et al., dẫn lại
%   gián tiếp qua Carter et al., trang 1).
% - Phanh 1.5 m/s^2: lựa chọn của nhóm cho phanh êm nội đô (Bae et al. 2019 / Bosetti
%   chưa kiểm tra do MDPI trả HTTP 403).
% - Các tham số dựng biên dạng tuyến (thời gian ramp tốc độ quay >= 1 s, thời gian đứng yên
%   đầu, độ dài các đoạn chạy thẳng, tốc độ trung gian 9.5 m/s ở tuyến B, tốc độ cuối 9.0 m/s
%   ở tuyến A, chiều các khúc cua): lựa chọn của nhóm để các thao tác vừa khớp đúng 120 s;
%   bước tích phân RK4 1 ms theo yêu cầu bài toán.
routeA = struct( ...
    'layout', 'route_a', ...
    'moving_start', false, ...
    'duration_s', cfg.duration_s, ...
    'rk4_step_s', 0.001, ...
    'cruise_speed_mps', 11.0, ...
    'turn90_speed_mps', 5.0, ...
    'turn90_radius_m', 15.0, ...
    'uturn_speed_mps', 3.5, ...
    'uturn_radius_m', 9.0, ...
    'accel_max_mps2', 1.0, ...
    'brake_max_mps2', 1.5, ...
    'stop_duration_s', 8.0, ...            % dừng 8 s: lựa chọn của nhóm (chờ đèn đỏ / giao lộ)
    'yaw_ramp_s', 1.2, ...                 % thời gian tăng/giảm tốc độ quay (>= 1 s): lựa chọn của nhóm
    'initial_still_s', 3.0, ...            % đứng yên ban đầu khi moving_start=false: lựa chọn của nhóm
    'turn90_signs', [+1, -1, -1, +1], ...  % 4 khúc cua 90 độ (trái, phải, phải, trái): lựa chọn của nhóm
    'cruise_durations_s', [3.0, 3.5, 3.5, 3.0], ... % 4 đoạn chạy đều 11 m/s trước mỗi cua: lựa chọn của nhóm
    'end_speed_mps', 9.0);                 % tốc độ đích sau cua thứ 4 để khớp 120 s: lựa chọn của nhóm

routeB = struct( ...
    'layout', 'route_b', ...
    'moving_start', false, ...
    'duration_s', cfg.duration_s, ...
    'rk4_step_s', 0.001, ...
    'cruise_speed_mps', 11.0, ...
    'turn90_speed_mps', 5.0, ...
    'turn90_radius_m', 15.0, ...
    'uturn_speed_mps', 3.5, ...
    'uturn_radius_m', 9.0, ...
    'accel_max_mps2', 1.0, ...
    'brake_max_mps2', 1.5, ...
    'stop_duration_s', 8.0, ...            % 2 lần dừng 8 s: lựa chọn của nhóm (đèn đỏ / giao lộ)
    'yaw_ramp_s', 1.05, ...                % thời gian tăng/giảm tốc độ quay (>= 1 s): lựa chọn của nhóm
    'initial_still_s', 2.5, ...            % đứng yên ban đầu khi moving_start=false: lựa chọn của nhóm
    'initial_cruise_s', 2.0, ...           % đoạn chạy đều 11 m/s trước cua 1: lựa chọn của nhóm
    'turn90_signs', [+1, -1, -1, +1], ...  % 4 khúc cua 90 độ hai chiều: lựa chọn của nhóm
    'mid_speed_mps', 9.5, ...              % tốc độ thẳng trung gian giữa cua 2 và U-turn: lựa chọn của nhóm
    'mid_cruise_s', 1.0, ...               % thời gian giữ tốc độ trung gian 9.5 m/s: lựa chọn của nhóm
    'uturn_sign', +1);                     % quay đầu 180 độ sang trái: lựa chọn của nhóm

cfg.route = routeA;

% Mặc định không có sai số bổ sung ngoài nhiễu trắng
cfg.imu_errors = struct( ...
    'bias_ax', 0, ...
    'bias_ay', 0, ...
    'bias_gyro', 0, ...
    'gyro_drift_sigma', 0, ...
    'gyro_drift_tau', 0);

% Các tham số biến thiên chậm trong đợt GPS sai (lựa chọn của nhóm):
% Với u chạy đều từ -0.5 (mẫu đầu đợt) đến +0.5 (mẫu cuối đợt), tổng độ trôi đầu-cuối
% được rút đều trong [-burst_mag_drift_span_max_m, +burst_mag_drift_span_max_m]
% (lệch tối đa +/-1.5 m ở hai đầu quanh biên độ gốc, sau đó kẹp trong [10, 40] m) và
% [-burst_dir_drift_span_max_deg, +burst_dir_drift_span_max_deg] (lệch tối đa +/-6.0 độ ở hai đầu).
% event_guard_fixes = 1: lựa chọn của nhóm, giữ ít nhất 1 bước GPS (0.5 s) đệm giữa các cửa sổ sự kiện.
cfg.gps_errors = struct( ...
    'slow_sigma_m', 0, ...
    'slow_tau_s', 0, ...
    'num_bursts', 0, ...
    'burst_min_fixes', 4, ...
    'burst_max_fixes', 10, ...
    'burst_offset_min_m', 10, ...
    'burst_offset_max_m', 40, ...
    'burst_mag_drift_span_max_m', 3.0, ...
    'burst_dir_drift_span_max_deg', 12.0, ...
    'event_guard_fixes', 1, ...
    'outage_duration_s', 0, ...
    'event_window_s', [10 110], ...
    'init_window_s', 5.0, ...
    'min_initial_fixes_5s', 3, ...
    'max_placement_tries', 1000, ...
    'time_offset_s', 0, ...
    'drop_prob', 0);

% Các bộ sai số dùng lại giữa các kịch bản
% - Độ lệch cố định IMU rẻ: +30 mg (x), -20 mg (y), +0.5 deg/s (con quay): lựa chọn của nhóm
%   nằm trong dung sai datasheet MPU-6050 (+/-50 mg, +/-20 deg/s), như sau một lần hiệu chuẩn thô.
% - Trôi độ lệch con quay: mô hình Gauss-Markov bậc 1, sigma = 0.002 deg/s, tau = 100 s:
%   lựa chọn của nhóm (Rudyk et al. Sensors 2020 20(17) 4841 chưa kiểm tra do MDPI trả HTTP 403).
cheapImu = struct( ...
    'bias_ax',          30e-3 * 9.81, ...
    'bias_ay',         -20e-3 * 9.81, ...
    'bias_gyro',        deg2rad(0.5), ...
    'gyro_drift_sigma', deg2rad(0.002), ...
    'gyro_drift_tau',   100.0);

% - GPS phố nhà cao tầng:
%   + Sai số biến thiên chậm Gauss-Markov bậc 1 (sigma 3 m/trục, tau 60 s): lựa chọn của nhóm,
%     gợi ý từ nhận xét sai số GNSS đô thị "time-correlated" (Bai, Wen, Hsu, arXiv:2109.00683, mục I trang 1).
%   + 4 đợt số đọc sai liên tiếp (4-10 mẫu, lệch 10-40 m một hướng ngẫu nhiên, đổi chậm trong đợt):
%     mức lệch vài chục mét theo Groves et al. (ION GNSS+ 2013, mục 1 trang 2: "typically tens of metres")
%     và sai số cực đại 38.53 m trong Bai et al. (mục V Bảng 1 trang 6); kéo dài vài giây theo
%     Angrisano (luận án tiến sĩ, chương 6 trang 116: "for several seconds"); số đợt 4 và 4-10 mẫu
%     là lựa chọn của nhóm.
%   + Mất GPS 20 s: trong khoảng mất ngắn 15-20 s ở nội đô (Angrisano, chương 6 trang 136-137).
urbanGps = cfg.gps_errors;
urbanGps.slow_sigma_m = 3.0;
urbanGps.slow_tau_s = 60.0;
urbanGps.num_bursts = 4;
urbanGps.burst_min_fixes = 4;
urbanGps.burst_max_fixes = 10;
urbanGps.burst_offset_min_m = 10.0;
urbanGps.burst_offset_max_m = 40.0;
urbanGps.outage_duration_s = 20.0;

% - Độ trễ thời gian GPS 0.33 s: lựa chọn làm tròn của nhóm, gợi ý từ ước lượng 0.326 s
%   trên u-blox M8M dùng dấu thời gian phần mềm (Liao et al., arXiv:2008.10469, mục 3 Bảng 5 trang 8).
% - Rớt ngẫu nhiên 10 % số đọc GPS: lựa chọn của nhóm (mô phỏng mất gói tin).

% ---- 5 kịch bản cố định, hạt giống 5001 đến 5005 không thay đổi ----
switch cfg.name
    case 'urban_canyon'
        cfg.seed = 5001;
        cfg.route = routeA;
        cfg.route.moving_start = false;
        cfg.gps_errors = urbanGps;
        cfg.effect_types = {'gps_correlated_error', 'gps_wrong_reading_bursts', 'gps_outage'};
        cfg.summary_vi = 'Xe chạy tuyến phố A (4 khúc cua 90 độ, xuất phát đứng yên) trong hẻm nhà cao tầng: GPS có sai số tương quan chậm, 4 đợt số đọc sai liên tiếp và 1 đoạn mất sóng 20 s.';
        cfg.tests_vi = 'Khả năng giảm trọng số bền vững trước các chuỗi số đọc GPS sai liên tiếp và mức trôi quán tính trong đoạn mất GPS 20 s.';

    case 'city_stop_and_turn'
        cfg.seed = 5002;
        cfg.route = routeB;
        cfg.route.moving_start = false;
        cfg.effect_types = {'city_turns', 'u_turn', 'stops'};
        cfg.summary_vi = 'Xe chạy tuyến phố B gồm 4 khúc cua 90 độ hai chiều, 1 lần quay đầu chữ U và 2 lần dừng 8 s; IMU và GPS chỉ có nhiễu trắng.';
        cfg.tests_vi = 'Khả năng giữ góc hướng khi xe đứng yên (GPS không cho hướng ở 0 m/s), tốc độ quay cao khi quay đầu và tăng/giảm tốc liên tục.';

    case 'cheap_imu_moving_start'
        cfg.seed = 5003;
        cfg.route = routeA;
        cfg.route.moving_start = true;
        cfg.imu_errors = cheapImu;
        cfg.effect_types = {'moving_start', 'imu_constant_bias', 'imu_gyro_bias_drift'};
        cfg.summary_vi = 'Xe chạy tuyến phố A nhưng đã ở tốc độ 11 m/s ngay tại t = 0; IMU có độ lệch cố định và trôi chậm ở con quay; GPS chỉ có nhiễu trắng.';
        cfg.tests_vi = 'Khả năng ước lượng độ lệch IMU (bias) và tự khởi tạo khi không có đoạn đứng yên ban đầu.';

    case 'gps_timing'
        cfg.seed = 5004;
        cfg.route = routeB;
        cfg.route.moving_start = false;
        cfg.gps_errors.time_offset_s = 0.33;
        cfg.gps_errors.drop_prob = 0.10;
        cfg.effect_types = {'city_turns', 'u_turn', 'stops', 'gps_time_offset', 'gps_dropped_fixes'};
        cfg.summary_vi = 'Xe chạy tuyến phố B; dấu thời gian GPS bị trễ 0.33 s (đã khai báo trong metadata.json) và 10 % số đọc GPS bị rớt ngẫu nhiên.';
        cfg.tests_vi = 'Khả năng đọc đúng độ trễ GPS đã khai báo và xử lý khoảng thời gian GPS không đều khi bị rớt mẫu.';

    case 'combined'
        cfg.seed = 5005;
        cfg.route = routeB;
        cfg.route.moving_start = true;
        cfg.imu_errors = cheapImu;
        cfg.gps_errors = urbanGps;
        cfg.gps_errors.time_offset_s = 0.33;
        cfg.gps_errors.drop_prob = 0.10;
        cfg.effect_types = {'moving_start', 'city_turns', 'u_turn', 'stops', ...
            'imu_constant_bias', 'imu_gyro_bias_drift', ...
            'gps_correlated_error', 'gps_wrong_reading_bursts', 'gps_outage', ...
            'gps_time_offset', 'gps_dropped_fixes'};
        cfg.summary_vi = 'Kịch bản tổng hợp trên tuyến phố B xuất phát đang chạy 11 m/s: kết hợp IMU có độ lệch và trôi chậm, GPS hẻm đô thị (tương quan chậm, 4 đợt sai, mất sóng 20 s), trễ 0.33 s và rớt 10 % mẫu.';
        cfg.tests_vi = 'Sức chịu đựng tổng thể của thuật toán khi mọi nguồn sai số thực tế xảy ra cùng lúc.';

    otherwise
        error('challenge_config_2d:unknownScenario', ...
            'Không có kịch bản thử thách "%s". Các tên hợp lệ: urban_canyon, city_stop_and_turn, cheap_imu_moving_start, gps_timing, combined.', ...
            cfg.name);
end
end
