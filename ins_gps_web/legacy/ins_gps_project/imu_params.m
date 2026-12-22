function prm = imu_params(grade)
% =========================================================================
%  PHẦN 2 (NGƯỜI 2) - THÔNG SỐ SAI SỐ IMU
% =========================================================================
%  Trả về thông số sai số cho gia tốc kế (acc) và con quay (gyro).
%    grade = 'ideal'    : không có sai số (dùng để tự kiểm tra)
%            'consumer' : IMU rẻ, cỡ loại trong điện thoại / drone đồ chơi
%            'tactical' : IMU công nghiệp, xịn hơn hàng chục lần
%
%  !!! CÁC SỐ DƯỚI ĐÂY CHỈ LÀ BẬC ĐỘ LỚN ĐỂ CHẠY THỬ.
%  !!! Người 2 nên thay bằng số trong DATASHEET của một IMU thật
%  !!! (ví dụ MPU-6050 cho 'consumer', ADIS16xxx cho 'tactical') và ghi nguồn.
%
%  Ý nghĩa từng loại sai số (mỗi loại là 1 vector 1x3 cho 3 trục x,y,z):
%   bias            : lệch cố định                       [m/s^2] / [rad/s]
%   noiseDensity    : nhiễu trắng (rung lăn tăn)          [m/s^2/sqrt(Hz)] / [rad/s/sqrt(Hz)]
%                     (gyro: còn gọi là Angle Random Walk)
%   randomWalk      : bias trôi dần kiểu "bước ngẫu nhiên" [m/s^2*sqrt(Hz)] / [rad/s*sqrt(Hz)]
%   biasInstability : bias dao động chậm (mô hình Gauss-Markov) [m/s^2] / [rad/s]
%   biasTau         : thời gian tương quan của bias instability [s]
%   scaleFactor     : sai hệ số tỉ lệ (đo 1.00 thành 1.005)  [tỉ lệ, 0.005 = 0.5%]
%   misalign        : 3 trục lắp không vuông góc hoàn hảo   [rad]
% =========================================================================

g = 9.81; ug = 1e-6*g; mg = 1e-3*g; dps = pi/180;

switch lower(grade)
  case 'ideal'
    prm.acc  = mk(0,0,0,0,1,0,0);
    prm.gyro = mk(0,0,0,0,1,0,0);

  case 'consumer'
    prm.acc  = mk([15 -10 20]*mg, ...        % bias
                  400*ug, ...                % noise density
                  20*ug, ...                 % random walk
                  0.1*mg, 100, ...           % bias instability, tau
                  0.005, ...                 % scale factor 0.5%
                  deg2rad(0.5));             % lệch trục 0.5 độ
    prm.gyro = mk([0.3 -0.2 0.25]*dps, ...
                  0.005*dps, ...
                  0.0005*dps, ...
                  0.003*dps, 100, ...
                  0.005, ...
                  deg2rad(0.5));

  case 'tactical'
    prm.acc  = mk([1 -0.8 1.2]*mg, ...
                  30*ug, ...
                  1*ug, ...
                  0.01*mg, 300, ...
                  1e-4, ...
                  deg2rad(0.02));
    prm.gyro = mk([5 -4 6]*dps/3600, ...      % ~5 độ/giờ
                  0.0015*dps, ...
                  1e-5*dps, ...
                  0.5*dps/3600, 300, ...
                  1e-4, ...
                  deg2rad(0.02));

  otherwise
    error('grade phải là ideal / consumer / tactical');
end
prm.grade = lower(grade);
end

function s = mk(bias, nd, rw, bi, tau, sf, mis)
v = @(x) x(:)'.*ones(1,3);
s = struct('bias',v(bias), 'noiseDensity',v(nd), 'randomWalk',v(rw), ...
           'biasInstability',v(bi), 'biasTau',tau, 'scaleFactor',v(sf), 'misalign',mis);
end
