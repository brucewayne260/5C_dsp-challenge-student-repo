function cfg = default_config()
% =========================================================================
%  CẤU HÌNH MẶC ĐỊNH (dùng chung cho cả nhóm)
%  Muốn đổi kịch bản thì sửa trong main_generate_dataset.m, đừng sửa ở đây,
%  để mọi người luôn có cùng một "điểm xuất phát".
%
%  LUẬT CHUNG CỦA NHÓM:
%    - Hệ tọa độ: ENU (Đông - Bắc - Lên), gốc = điểm xuất phát
%    - Hệ body : x trước, y trái, z lên
%    - Đơn vị  : m, m/s, m/s^2, rad, rad/s  (chỉ đổi sang độ khi vẽ / xuất file)
%    - Thời gian bắt đầu từ 0 s
% =========================================================================

cfg.name     = 'default';
cfg.seed     = 42;

% ---------- Phần 1: quỹ đạo ----------
cfg.scenario = 'figure8';   % 'circle' | 'figure8' | 'drone'
cfg.duration = 120;         % tổng thời gian [s]
cfg.fsIMU    = 100;         % tần số IMU [Hz]
cfg.size     = 100;         % kích thước quỹ đạo [m]
cfg.lapTime  = 60;          % thời gian chạy 1 vòng [s]
cfg.tStill   = 5;           % đứng yên đầu & cuối [s]
cfg.rampTime = 5;           % thời gian tăng/giảm tốc [s]
cfg.tTakeoff = 8;           % (drone) thời gian cất/hạ cánh [s]
cfg.altitude = 30;          % (drone) độ cao bay [m]
cfg.hillHeight = 0;         % (xe) độ cao dốc [m], 0 = đường phẳng
cfg.carLeanDegPerMs2 = 1.0; % (xe) thân nghiêng bao nhiêu độ cho mỗi 1 m/s^2

% ---------- Phần 2: IMU ----------
cfg.imuGrade = 'consumer';  % 'ideal' | 'consumer' | 'tactical'

% ---------- Phần 3: GPS ----------
cfg.gps.fs          = 1;        % tần số GPS [Hz]
cfg.gps.sigmaH      = 1.5;      % nhiễu trắng ngang [m]
cfg.gps.sigmaV      = 3.0;      % nhiễu trắng dọc [m]
cfg.gps.corrSigmaH  = 1.0;      % nhiễu có tương quan ngang [m]
cfg.gps.corrSigmaV  = 2.0;      % nhiễu có tương quan dọc [m]
cfg.gps.corrTau     = 30;       % thời gian tương quan [s]
cfg.gps.sigmaVel    = 0.1;      % nhiễu vận tốc [m/s]
cfg.gps.outlierProb = 0.03;     % xác suất một mẫu bị nhảy bậy
cfg.gps.outlierMin  = 15;       % độ lệch outlier nhỏ nhất [m]
cfg.gps.outlierMax  = 40;       % độ lệch outlier lớn nhất [m]
cfg.gps.leverArm    = [0.3 0 0.5];  % ăng-ten lệch so với IMU, hệ body [m]
cfg.gps.outages     = [40 55];  % các khoảng mất sóng [bắt đầu kết thúc; ...] [s]

% ---------- Phần 4: tọa độ & xuất file ----------
cfg.lla0      = [21.0049 105.8433 20];  % gốc ENU (vĩ độ, kinh độ, độ cao)
cfg.outRoot   = 'datasets';             % thư mục lưu
cfg.makePlots = true;                   % vẽ hình kiểm tra
end
