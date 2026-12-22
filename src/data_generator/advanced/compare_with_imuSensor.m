%% =========================================================================
%  PHẦN 2 (NGƯỜI 2) - ĐỐI CHIẾU VỚI HÀM imuSensor CỦA MATLAB
%  =========================================================================
%  Cần Navigation Toolbox hoặc Sensor Fusion and Tracking Toolbox.
%  Mục đích: chứng minh mô hình IMU tự viết (imu_generate) cho kết quả giống
%  công cụ chuẩn của MATLAB -> slide "kiểm tra chéo" rất có giá trị.
%
%  Tài liệu: https://www.mathworks.com/help/fusion/ug/introduction-to-simulating-imu-measurements.html
% =========================================================================
clear; clc; close all;
cfg  = default_config();
traj = traj_generate(cfg);
N    = numel(traj.t);

%% 1) IMU lý tưởng của nhóm
mine = imu_generate(traj, imu_params('ideal'), 1);

%% 2) IMU lý tưởng của MATLAB
% imuSensor cần: gia tốc & vận tốc góc trong hệ ENU, và hướng dạng
% "frame rotation" ENU -> body (tức là R' của nhóm mình).
angvelENU = zeros(N,3); Rbn = zeros(3,3,N);
for k = 1:N
  angvelENU(k,:) = (traj.R(:,:,k) * traj.omega_b(k,:)')';
  Rbn(:,:,k)     = traj.R(:,:,k)';
end
IMU = imuSensor('accel-gyro', 'SampleRate', cfg.fsIMU, 'ReferenceFrame', 'ENU');
[accTB, gyroTB] = IMU(traj.acc, angvelENU, Rbn);

dA = max(abs(accTB(:)  - mine.acc_true(:)));
dG = max(abs(gyroTB(:) - mine.gyro_true(:)));
fprintf('Chênh lệch lớn nhất (lý tưởng): acc %.2e m/s^2, gyro %.2e rad/s\n', dA, dG);
% Nếu acc lệch đúng 2*9.81 trên trục z -> hai bên dùng quy ước dấu trọng lực khác nhau.

%% 3) Cùng thông số sai số 'consumer' cho imuSensor
p = imu_params('consumer');
IMU2 = imuSensor('accel-gyro', 'SampleRate', cfg.fsIMU, 'ReferenceFrame', 'ENU');
IMU2.Accelerometer = accelparams('ConstantBias', p.acc.bias, 'NoiseDensity', p.acc.noiseDensity, ...
    'RandomWalk', p.acc.randomWalk, 'BiasInstability', p.acc.biasInstability);
IMU2.Gyroscope = gyroparams('ConstantBias', p.gyro.bias, 'NoiseDensity', p.gyro.noiseDensity, ...
    'RandomWalk', p.gyro.randomWalk, 'BiasInstability', p.gyro.biasInstability);
[accTB2, gyroTB2] = IMU2(traj.acc, angvelENU, Rbn);
mine2 = imu_generate(traj, p, 1);

figure; for i = 1:3
  subplot(2,3,i);   plot(traj.t, mine2.acc(:,i), traj.t, accTB2(:,i)); grid on; title(sprintf('acc %c', 'x'+i-1));
  subplot(2,3,i+3); plot(traj.t, rad2deg(mine2.gyro(:,i)), traj.t, rad2deg(gyroTB2(:,i))); grid on; title(sprintf('gyro %c', 'x'+i-1));
end
legend('Nhóm tự viết', 'imuSensor');
% Hai đường không trùng từng điểm (nhiễu ngẫu nhiên khác nhau) nhưng phải
% cùng mức nhiễu, cùng độ lệch. Có thể so thêm bằng hàm allanvar.
