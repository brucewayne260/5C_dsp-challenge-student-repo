function summary = generate_challenge_2d(outRoot)
%GENERATE_CHALLENGE_2D  Sinh, tự kiểm tra và ghi trọn 5 bộ dữ liệu thử thách 2D của Nhóm 5C.
%   summary = generate_challenge_2d()                ghi vào 'data/challenge/team-5C'
%   summary = generate_challenge_2d(outRoot)         ghi vào thư mục outRoot
%
%   Với mỗi bộ dữ liệu:
%     1. Sinh dữ liệu và bảng sự kiện thực tế (make_challenge_2d).
%     2. Ghi 4 file chuẩn bằng write_dataset_2d của baseline (không sửa đổi).
%     3. Ghi events.json, chạy tự kiểm tra check_challenge_2d trên file đã ghi,
%        sau đó lưu luôn kết quả tự kiểm tra (self_checks) vào events.json.
%     4. Ghi README.md (manifest tiếng Việt) chép trực tiếp số liệu từ kết quả tự kiểm tra.

if nargin < 1 || isempty(outRoot)
    outRoot = fullfile('data', 'challenge', 'team-5C');
end

ensure_paths();

names = {'urban_canyon', 'city_stop_and_turn', 'cheap_imu_moving_start', ...
         'gps_timing', 'combined'};

if ~exist(outRoot, 'dir')
    mkdir(outRoot);
end

summary = struct('name', {}, 'folder', {}, 'seed', {}, 'events', {}, 'checks', {});

for k = 1:numel(names)
    name = names{k};
    cfg = challenge_config_2d(name);
    [data, events, realised] = make_challenge_2d(cfg);

    folder = fullfile(outRoot, name);
    write_dataset_2d(folder, data);
    write_json(fullfile(folder, 'events.json'), events);

    % Tự kiểm tra trên chính các file vừa ghi (đọc lại qua read_dataset_2d và read_csv_2d)
    checks = check_challenge_2d(folder, cfg, realised);

    % Lưu kết quả tự kiểm tra vào events.json để làm nguồn số liệu cho manifest
    events.self_checks = checks;
    write_json(fullfile(folder, 'events.json'), events);

    % Ghi manifest tiếng Việt với mọi con số trích trực tiếp từ checks và events
    write_manifest_md(fullfile(folder, 'README.md'), cfg, events, checks);

    summary(k) = struct('name', name, 'folder', folder, 'seed', cfg.seed, ...
        'events', events, 'checks', checks);
end
end

function ensure_paths()
% Thêm đường dẫn baseline nếu người gọi chưa addpath trước.
if exist('write_dataset_2d', 'file') == 0 || exist('read_dataset_2d', 'file') == 0
    here = fileparts(mfilename('fullpath'));
    root = fileparts(fileparts(fileparts(here)));
    addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
            fullfile(root, 'src', 'algorithm', 'baseline'));
end
end

function write_json(path, obj)
fid = fopen(path, 'w', 'n', 'UTF-8');
if fid < 0
    error('generate_challenge_2d:writeFailed', 'Không ghi được file %s.', path);
end
closer = onCleanup(@() fclose(fid));
fprintf(fid, '%s\n', jsonencode(obj, 'PrettyPrint', true));
end

function write_manifest_md(path, cfg, events, checks)
% Ghi manifest README.md bằng tiếng Việt giản dị cho từng bộ dữ liệu.
L = {};
    function put(varargin)
        L{end+1} = sprintf(varargin{:}); %#ok<AGROW>
    end

accelSigma = cfg.noise.accel_noise_density * sqrt(cfg.imu_hz);
gyroSigma  = cfg.noise.gyro_noise_density  * sqrt(cfg.imu_hz);
gpsSigma   = cfg.noise.gps_sigma;

put('# Bộ dữ liệu thử thách 2D — `%s` (Nhóm 5C)', cfg.name);
put('');
put('## 1. Mô tả kịch bản');
put('');
put('- **Tên bộ dữ liệu:** `%s`', cfg.name);
put('- **Hạt giống cố định (seed):** `%d` (các luồng ngẫu nhiên tách riêng `seed + 0 .. seed + 5`).', cfg.seed);
put('- **Nội dung:** %s', cfg.summary_vi);
put('- **Quy ước thời gian:** Mọi sự kiện (cửa sổ mất sóng, đợt số đọc sai, mẫu bị rớt) được xác định theo **thời gian đo vật lý** (`"time_convention": "physical"` trong `events.json`). Dấu thời gian ghi trong `gps.csv` bằng thời gian vật lý cộng độ trễ khai báo `gps_time_offset_s` (nếu có).');
put('');

put('## 2. Phân loại file (đầu vào và chấm điểm)');
put('');
put('| File | Vai trò | Cột / Nội dung chính |');
put('|---|---|---|');
put('| `imu.csv` | **Đầu vào thuật toán** | `t,ax,ay,gyro` (50 Hz, `ax` hướng tới, `ay` hướng trái, `gyro` rad/s ngược chiều kim đồng hồ) |');
put('| `gps.csv` | **Đầu vào thuật toán** | `t,x,y` (danh định 2 Hz, tọa độ phẳng m; nếu có trễ thì `t = t_vật_lý + gps_time_offset_s`) |');
put('| `metadata.json` | **Đầu vào thuật toán** | Tần số, mức nhiễu trắng (cả hai bộ khóa), quy ước trục, thông số datasheet, danh sách loại hiệu ứng (không lộ thời điểm/độ lớn sự kiện), `gps_time_offset_s` khi có trễ |');
put('| `ground_truth.csv` | **Chỉ dùng chấm điểm** | `t,x,y,vx,vy,theta,omega` tại các mốc thời gian IMU. **Thuật toán không được đọc file này.** |');
put('| `events.json` | **Chỉ dùng chấm điểm và giải thích** | Sự kiện thực tế đã sinh (bias, đợt số đọc sai, mất sóng, rớt mẫu) và kết quả tự kiểm tra `self_checks`. **Thuật toán không được đọc file này.** |');
put('');

put('## 3. Bảng tham số và nguồn gốc');
put('');
put('Quy ước phân loại trong bảng: **Giá trị đo/thông số từ nguồn đã mở**, **Giá trị làm tròn gợi ý từ nguồn**, **Nguồn dẫn lại gián tiếp**, **Lựa chọn của nhóm** (kèm lý do; nguồn không mở được ghi rõ *chưa kiểm tra*).');
put('');
put('| Tham số | Giá trị | Loại / Nguồn gốc |');
put('|---|---|---|');
put('| Thời lượng | `120 s` | **Lựa chọn của nhóm**: xấp xỉ 1 km xe chạy nội đô |');
put('| Tần số lấy mẫu | IMU `50 Hz`, GPS danh định `2 Hz` | **Đặc tả chung 2D**: `data/baseline/baseline-spec.txt` |');
put('| Nhiễu trắng gia tốc kế | `400 µg/√Hz` → `σ = %.5f m/s²` mỗi mẫu | **Thông số từ nguồn đã mở**: datasheet MPU-6000/6050 rev 3.2, trang 13 (đã đối chiếu trong `docs/data-generator.md` mục 13) |', accelSigma);
put('| Nhiễu trắng con quay | `0.005 °/s/√Hz` → `σ = %.6f rad/s` mỗi mẫu | **Thông số từ nguồn đã mở**: datasheet MPU-6000/6050 rev 3.2, trang 12 (`docs/data-generator.md` mục 13) |', gyroSigma);
put('| Nhiễu trắng GPS | CEP `2.5 m` → `σ = %.4f m` mỗi trục (`2.5 / 1.1774`) | **Thông số từ nguồn đã mở + quy đổi chuẩn**: u-blox NEO-M8 product summary trang 2 (`docs/data-generator.md` mục 13) |', gpsSigma);
put('| Tốc độ hành trình | `11.0 m/s` (~40 km/h) | **Lựa chọn của nhóm**: tốc độ chạy nội đô |');
put('| Cua 90° | Tốc độ `5.0 m/s`, bán kính `15 m` (gia tốc ngang đỉnh `1.67 m/s² ≈ 0.17 g`) | Tốc độ trong dải `4.6–6.6 m/s` (**nguồn dẫn lại gián tiếp**: Happer et al. qua Carter et al., SAE 2019-01-0421, mục Introduction trang 1); bán kính `15 m` là **lựa chọn của nhóm** để khớp trung bình đỉnh `0.17 g` (**giá trị đo từ nguồn đã mở**: Carter et al., Summary trang 9) |');
put('| Tăng tốc từ lúc dừng | Đỉnh `1.0 m/s²` (chuyển tiếp cosin nâng) | **Nguồn dẫn lại gián tiếp**: nằm trong khoảng `0.85–1.20 m/s²` của Happer et al. qua Carter et al., SAE 2019-01-0421, trang 1 |');
put('| Phanh giảm tốc | Đỉnh `1.5 m/s²` (chuyển tiếp cosin nâng) | **Lựa chọn của nhóm**: phanh êm nội đô (Bae et al., Electronics 2019 8(9) 943 / Bosetti: *chưa kiểm tra*, MDPI trả HTTP 403) |');

if strcmp(cfg.route.layout, 'route_b')
    put('| Quay đầu chữ U (U-turn) | Tốc độ `3.5 m/s`, bán kính `9.0 m` (góc `180°`) | **Lựa chọn của nhóm**: quay đầu gọn trong phố (TxDOT Roadway Design Manual 13.10.1 Table 13-7: *chưa kiểm tra*, quá giờ kết nối) |');
    put('| Dừng xe giữa tuyến | 2 lần dừng, mỗi lần `8.0 s` (`v = 0, ω = 0`) | **Lựa chọn của nhóm**: mô phỏng dừng đèn đỏ / giao lộ |');
end

if cfg.route.moving_start
    put('| Trạng thái lúc `t = 0` | Xe đang chạy sẵn ở `11.0 m/s` | **Lựa chọn của nhóm**: kiểm tra khởi tạo khi không có pha đứng yên |');
else
    put('| Trạng thái lúc `t = 0` | Xe đứng yên rồi tăng tốc êm | **Lựa chọn của nhóm**: xuất phát từ điểm đỗ |');
end

if events.imu.constant_bias.enabled
    put('| Độ lệch cố định IMU (bias) | `ax = +30 mg` (`+0.2943 m/s²`), `ay = -20 mg` (`-0.1962 m/s²`), `gyro = +0.5 °/s` (`+0.008727 rad/s`) | **Lựa chọn của nhóm**: nằm trong dung sai ban đầu `±50 mg` (X, Y) và `±20 °/s` của datasheet MPU-6000/6050 rev 3.2 trang 13 và 12 (như sau một lần hiệu chuẩn thô) |');
end

if events.imu.gyro_drift.enabled
    put('| Trôi chậm độ lệch con quay | Gauss–Markov bậc 1, `σ = 0.002 °/s`, `τ = 100 s` | **Lựa chọn của nhóm**: cả mô hình Gauss–Markov, `σ` lẫn `τ` đều do nhóm chọn (Rudyk et al., Sensors 2020 20(17) 4841: *chưa kiểm tra*, MDPI trả HTTP 403) |');
end

if events.gps.slow_error.enabled
    put('| Sai số tương quan chậm GPS | Gauss–Markov bậc 1, `σ = 3.0 m` mỗi trục, `τ = 60 s` | **Lựa chọn của nhóm**, gợi ý từ nhận xét sai số GNSS đô thị mang tính tương quan theo thời gian (*"time-correlated"*, Bai, Wen, Hsu, arXiv:2109.00683, mục I trang 1 — đã mở) |');
end

if ~isempty(events.gps.bursts)
    ge = cfg.gps_errors;
    put('| Đợt số đọc GPS sai | `4` đợt, mỗi đợt `4–10` mẫu liên tiếp, biên độ gốc đều trong `10–40 m` theo một hướng ngẫu nhiên | Mức lệch vài chục mét theo **nguồn đã mở**: Groves et al. (ION GNSS+ 2013, mục 1 trang 2: *"typically tens of metres"*), cực đại `38.53 m` trong Bai et al. (mục V Bảng 1 trang 6), kéo dài vài giây theo Angrisano (chương 6 trang 116: *"for several seconds"*); số đợt và số mẫu mỗi đợt là **lựa chọn của nhóm** |');
    put('| Biến thiên chậm trong mỗi đợt GPS sai | Tuyến tính theo `u ∈ [-0.5, +0.5]` từ mẫu đầu đến mẫu cuối: tổng độ trôi biên độ đầu–cuối chọn đều trong `[-%.1f, +%.1f] m` (lệch tối đa `±%.1f m` ở hai đầu so với biên độ gốc, kẹp trong `[10, 40] m`); tổng độ trôi góc hướng đầu–cuối chọn đều trong `[-%.1f°, +%.1f°]` (lệch tối đa `±%.1f°` ở hai đầu); đệm tối thiểu `%d` mẫu GPS (`%.1f s`) giữa các cửa sổ | **Lựa chọn của nhóm**: mô phỏng hướng và quãng phản xạ NLOS biến đổi chậm khi xe di chuyển qua mặt nhà cao tầng, đồng thời tách rõ ranh giới giữa các đợt và cửa sổ mất sóng |', ...
        ge.burst_mag_drift_span_max_m, ge.burst_mag_drift_span_max_m, 0.5 * ge.burst_mag_drift_span_max_m, ...
        ge.burst_dir_drift_span_max_deg, ge.burst_dir_drift_span_max_deg, 0.5 * ge.burst_dir_drift_span_max_deg, ...
        ge.event_guard_fixes, ge.event_guard_fixes / cfg.gps_hz);
end

if events.gps.outage.enabled
    put('| Mất sóng GPS | 1 đoạn dài `20 s` trong khoảng `[10, 110] s` (thời gian vật lý) | **Nguồn đã mở**: nằm trong khoảng mất sóng ngắn `15–20 s` đo trên xe ở trung tâm Calgary (Angrisano, luận án tiến sĩ, chương 6 trang 136–137) |');
end

if cfg.gps_errors.time_offset_s ~= 0
    put('| Độ trễ dấu thời gian GPS | `+%.2f s` (khai báo trong `gps_time_offset_s`) | **Giá trị làm tròn của nhóm**, gợi ý từ ước lượng `0.326 s` trên u-blox M8M dùng dấu thời gian phần mềm (**giá trị đo từ nguồn đã mở**: Liao et al., arXiv:2008.10469, mục 3 Bảng 5 trang 8) |', cfg.gps_errors.time_offset_s);
end

if events.gps.dropped.enabled
    put('| Rớt mẫu GPS ngẫu nhiên | Xác suất mục tiêu `10 %%` ngoài đoạn mất sóng (thực tế `%d/%d = %.2f %%`) | **Lựa chọn của nhóm**: mô phỏng mất gói tin truyền |', ...
        events.gps.dropped.dropped_count, events.gps.scheduled_outside_outage_count, ...
        100 * events.gps.dropped.dropped_share);
end
put('');

% Bảng gọn ghi rõ toàn bộ tham số dựng tuyến (lựa chọn của nhóm) để tái lập đầy đủ
r = cfg.route;
put('### Bảng tham số dựng biên dạng tuyến đường (`%s`)', r.layout);
put('');
put('| Tham số dựng tuyến | Giá trị | Phân loại và lý do |');
put('|---|---|---|');
put('| Bước tích phân RK4 (`rk4_step_s`) | `%.3f s` (`1 ms`) | Theo quy cách dựng quỹ đạo mượt ở bước `1 ms` |', r.rk4_step_s);
put('| Thời gian tăng/giảm tốc độ quay (`yaw_ramp_s`) | `%.2f s` | **Lựa chọn của nhóm** (`≥ 1 s`): vào và ra cua mượt, không nhảy bậc tốc độ quay |', r.yaw_ramp_s);
put('| Thứ tự chiều 4 khúc cua 90° (`turn90_signs`) | `+90°, -90°, -90°, +90°` | **Lựa chọn của nhóm**: cua đủ hai chiều trái và phải |');
if strcmp(r.layout, 'route_a')
    if r.moving_start
        put('| Đoạn đầu (`moving_start = true`) | Chạy đều `%.1f m/s` (cùng tổng độ dài với pha đứng yên `%.1f s` + tăng tốc) | **Lựa chọn của nhóm**: giữ nguyên thời điểm 4 khúc cua so với bản xuất phát đứng yên |', r.cruise_speed_mps, r.initial_still_s);
    else
        put('| Đứng yên đầu (`initial_still_s`) | `%.1f s` | **Lựa chọn của nhóm**: pha đứng yên ngắn trước khi tăng tốc từ `0` lên `%.1f m/s` |', r.initial_still_s, r.cruise_speed_mps);
    end
    put('| Các đoạn chạy đều `11.0 m/s` trước cua (`cruise_durations_s`) | `%.1f, %.1f, %.1f, %.1f s` | **Lựa chọn của nhóm**: phân bố đoạn thẳng giữa 4 giao lộ |', r.cruise_durations_s(1), r.cruise_durations_s(2), r.cruise_durations_s(3), r.cruise_durations_s(4));
    put('| Tốc độ đích sau cua 4 (`end_speed_mps`) | `%.1f m/s` (phần còn lại chạy đều tới `120 s`) | **Lựa chọn của nhóm**: tăng tốc êm sau cua cuối và chốt vừa đúng `120 s` |', r.end_speed_mps);
else
    if r.moving_start
        put('| Đoạn đầu (`moving_start = true`) | Chạy đều `%.1f m/s` (cùng tổng độ dài với đứng yên `%.1f s` + tăng tốc + `%.1f s` chạy đều) | **Lựa chọn của nhóm**: giữ nguyên thời điểm các khúc cua, quay đầu và điểm dừng |', r.cruise_speed_mps, r.initial_still_s, r.initial_cruise_s);
    else
        put('| Đứng yên đầu & chạy đều đầu (`initial_still_s`, `initial_cruise_s`) | `%.1f s` đứng yên; `%.1f s` chạy đều `%.1f m/s` | **Lựa chọn của nhóm**: pha đứng yên ngắn và đoạn hành trình trước cua 1 |', r.initial_still_s, r.initial_cruise_s, r.cruise_speed_mps);
    end
    put('| Đoạn thẳng trung gian trước quay đầu (`mid_speed_mps`, `mid_cruise_s`) | `%.1f m/s`, giữ `%.1f s` | **Lựa chọn của nhóm**: tốc độ trung gian giữa cua 2 và quay đầu chữ U để xếp gọn đủ 4 cua, 1 quay đầu và 2 lần dừng `8 s` trong `120 s` |', r.mid_speed_mps, r.mid_cruise_s);
    put('| Chiều quay đầu chữ U (`uturn_sign`) | `+180°` (sang trái); phần còn lại sau cua 4 chạy đều `%.1f m/s` tới `120 s` | **Lựa chọn của nhóm**: hoàn tất đúng thời lượng `120 s` |', r.turn90_speed_mps);
end
put('');

put('## 4. Vì sao kịch bản sát thực tế và kiểm tra điều gì');
put('');
put('- **Tính thực tế:** Quỹ đạo được dựng từ biên dạng tốc độ và tốc độ quay trơn có giới hạn gia tốc dọc, gia tốc ngang, tốc độ quay và tốc độ tương đương xe con chạy nội đô; nhiễu trắng dùng thông số của cặp cảm biến phổ biến MPU-6050 và u-blox NEO-M8; các hiệu ứng hẻm đô thị, mất sóng, trễ thời gian và độ lệch IMU bám theo các hiện tượng đã ghi nhận trong thực nghiệm xe ngoài trời.');
put('- **Kịch bản kiểm tra:** %s', cfg.tests_vi);
put('');

put('## 5. Kết quả tự kiểm tra (`check_challenge_2d`, trích từ `events.json`)');
put('');
put('Mọi chỉ số dưới đây được đo trên chính các file CSV và JSON đã ghi ra đĩa (đọc lại qua `read_dataset_2d` và `read_csv_2d`).');
put('');
put('| Kiểm tra | Giá trị đo được | Giới hạn | Kết quả |');
put('|---|---:|---:|---|');
put('| Vòng kín 50 Hz — sai số vị trí lớn nhất | `%.6f m` | `≤ %.2f m` | ĐẠT |', ...
    checks.closed_loop.max_pos_err_m, checks.closed_loop.limit_pos_m);
put('| Vòng kín 50 Hz — sai số góc hướng lớn nhất | `%.6f °` | `≤ %.2f °` | ĐẠT |', ...
    checks.closed_loop.max_heading_err_deg, checks.closed_loop.limit_heading_deg);
put('| Nhất quán đường thật — RMS vận tốc | `%.6f m/s` | `≤ %.3f m/s` | ĐẠT |', ...
    checks.truth_consistency.vel_rms_mps, checks.truth_consistency.limit_vel_rms_mps);
put('| Nhất quán đường thật — RMS tốc độ quay | `%.6f rad/s` | `≤ %.4f rad/s` | ĐẠT |', ...
    checks.truth_consistency.omega_rms_radps, checks.truth_consistency.limit_omega_rms_radps);
put('| Nhiễu trắng IMU `ax` (lệch so với khai báo) | `%.5f m/s²` (`%.2f %%`) | `≤ 5.00 %%` | ĐẠT |', ...
    checks.noise.imu_ax_std, 100 * checks.noise.imu_ax_rel_err);
put('| Nhiễu trắng IMU `ay` (lệch so với khai báo) | `%.5f m/s²` (`%.2f %%`) | `≤ 5.00 %%` | ĐẠT |', ...
    checks.noise.imu_ay_std, 100 * checks.noise.imu_ay_rel_err);
put('| Nhiễu trắng IMU `gyro` (lệch so với khai báo) | `%.6f rad/s` (`%.2f %%`) | `≤ 5.00 %%` | ĐẠT |', ...
    checks.noise.imu_gyro_std, 100 * checks.noise.imu_gyro_rel_err);
put('| Nhiễu trắng GPS `x` (mẫu phát, so với 2.12 m) | `%.4f m` (`%.2f %%`) | `≤ 15.00 %%` | ĐẠT |', ...
    checks.noise.gps_x_std_m, 100 * checks.noise.gps_x_rel_err_ref);
put('| Nhiễu trắng GPS `y` (mẫu phát, so với 2.12 m) | `%.4f m` (`%.2f %%`) | `≤ 15.00 %%` | ĐẠT |', ...
    checks.noise.gps_y_std_m, 100 * checks.noise.gps_y_rel_err_ref);
put('| Động học — gia tốc ngang lớn nhất | `%.4f m/s²` | `≤ %.2f m/s²` | ĐẠT |', ...
    checks.dynamics.max_lateral_mps2, checks.dynamics.limit_lateral_mps2);
put('| Động học — tăng tốc lớn nhất | `%.4f m/s²` | `≤ %.2f m/s²` | ĐẠT |', ...
    checks.dynamics.max_accel_mps2, checks.dynamics.limit_accel_mps2);
put('| Động học — phanh lớn nhất | `%.4f m/s²` | `≤ %.2f m/s²` | ĐẠT |', ...
    checks.dynamics.max_braking_mps2, checks.dynamics.limit_braking_mps2);
put('| Động học — tốc độ quay lớn nhất | `%.4f rad/s` | `≤ %.2f rad/s` | ĐẠT |', ...
    checks.dynamics.max_abs_omega_radps, checks.dynamics.limit_omega_radps);
put('| Động học — tốc độ lớn nhất | `%.4f m/s` | `≤ %.2f m/s` | ĐẠT |', ...
    checks.dynamics.max_speed_mps, checks.dynamics.limit_speed_mps);
put('| Thời gian — cảnh báo `read_dataset_2d` | `%d` | `0` | ĐẠT |', ...
    checks.timing.read_warnings_count);
put('| Thời gian — sai lệch chu kỳ IMU | `%.3e s` | `≤ 1e-9 s` | ĐẠT |', ...
    checks.timing.imu_dt_max_err_s);
put('| Thời gian — mẫu GPS rơi vào cửa sổ mất sóng | `%d` | `0` | ĐẠT |', ...
    checks.timing.outage_violations);
put('| Thời gian — số mẫu GPS trong 5 s đầu | `%d` | `≥ 3` | ĐẠT |', ...
    checks.timing.initial_fixes_5s);
if checks.timing.dropped_enabled
    put('| Thời gian — tỉ lệ rớt GPS ngoài đoạn mất sóng | `%.2f %%` | `[5, 15] %%` | ĐẠT |', ...
        100 * checks.timing.dropped_share);
end
put('');

if checks.canyon_error_stats.applicable
    cs = checks.canyon_error_stats;
    put('### So sánh sai số tổng của GPS với thực nghiệm đô thị (báo cáo, không phải cổng chặn)');
    put('');
    put('| Chỉ số sai số vị trí 2D của GPS | Bộ `%s` này | Bai et al. (2021) — hẻm đô thị 1 (u-blox M8T) |', cfg.name);
    put('|---|---:|---:|');
    put('| Trung bình (mean) | `%.2f m` | `%.2f m` |', cs.mean_m, cs.bai_canyon1_ref.mean_m);
    put('| Độ lệch chuẩn (SD) | `%.2f m` | `%.2f m` |', cs.std_m, cs.bai_canyon1_ref.std_m);
    put('| Lớn nhất (max) | `%.2f m` | `%.2f m` |', cs.max_m, cs.bai_canyon1_ref.max_m);
    put('');
end

put('## 6. Cách tái tạo bộ dữ liệu');
put('');
put('Chạy từ thư mục gốc của kho (`5C_repo`):');
put('');
put('```matlab');
put('addpath(''src/data_generator/baseline'',''src/algorithm/baseline'',''src/evaluator'',''src/data_generator/challenge'');');
put('generate_challenge_2d(''data/challenge/team-5C'');');
put('```');
put('');
put('## 7. Tài liệu tham chiếu');
put('');
put('- MPU-6000/6050 Product Specification rev 3.2, trang 12–13 (đã mở trong `docs/data-generator.md` mục 13): <https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf>');
put('- u-blox NEO-M8 Product Summary, trang 2 (đã mở trong `docs/data-generator.md` mục 13): <https://cdn.shopify.com/s/files/1/1560/1473/files/NEO-M8_ProductSummary_UBX-16000345.pdf>');
put('- Carter et al., SAE 2019-01-0421, trang 1 và 9 (đã mở; dẫn lại Happer et al. ở trang 1): <https://jsheld.com/uploads/PDFs/Lateral-and-Tangential-Accelerations-of-Left-Turning-Vehicles-from-Naturalistic-Observations.pdf>');
if events.gps.slow_error.enabled || ~isempty(events.gps.bursts)
    put('- Groves et al., ION GNSS+ 2013, mục 1 trang 2 (đã mở): <https://discovery.ucl.ac.uk/id/eprint/1394968/1/ION_GNSS13_B6_2_Groves_et_al_1_0%%20%%28NLOS%%29.pdf>');
    put('- Bai, Wen, Hsu, arXiv:2109.00683, mục I trang 1 và mục V Bảng 1 trang 6 (đã mở): <https://arxiv.org/pdf/2109.00683>');
end
if events.gps.outage.enabled || ~isempty(events.gps.bursts)
    put('- Angrisano, luận án tiến sĩ, chương 6 trang 116 và 136–137 (đã mở): <https://www.ucalgary.ca/engo_webdocs/other/Angrisano_PhD%%20Thesis_ENG2.pdf>');
end
if cfg.gps_errors.time_offset_s ~= 0
    put('- Liao et al., arXiv:2008.10469, mục 3 Bảng 5 trang 8 (đã mở): <https://arxiv.org/pdf/2008.10469>');
end
put('- Bae et al., Electronics 2019 8(9) 943 (*chưa kiểm tra*, MDPI trả HTTP 403): <https://www.mdpi.com/2079-9292/8/9/943/htm>');
if strcmp(cfg.route.layout, 'route_b')
    put('- TxDOT Roadway Design Manual 13.10.1 Table 13-7 (*chưa kiểm tra*, quá giờ kết nối).');
end
if events.imu.gyro_drift.enabled
    put('- Rudyk et al., Sensors 2020 20(17) 4841 (*chưa kiểm tra*, MDPI trả HTTP 403): <https://www.mdpi.com/1424-8220/20/17/4841/htm>');
end

fid = fopen(path, 'w', 'n', 'UTF-8');
if fid < 0
    error('generate_challenge_2d:writeManifestFailed', 'Không ghi được manifest %s.', path);
end
closer = onCleanup(@() fclose(fid));
fprintf(fid, '%s\n', strjoin(L, newline));
end
