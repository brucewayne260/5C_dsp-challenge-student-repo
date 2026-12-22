function path = imu_only_2d(t, ax, ay, gyro, init)
%IMU_ONLY_2D  Đường đi nếu chỉ cộng dồn IMU, bắt đầu từ trạng thái đoán init.
%   Cộng dồn theo quy tắc hình thang: tốc độ quay -> hướng, gia tốc (đổi sang
%   trục bản đồ) -> vận tốc -> vị trí. Sai số nhỏ cộng lại nên lớn dần.

theta = init.theta + cumtrapz(t, gyro);
awx = cos(theta).*ax - sin(theta).*ay;       % a_bản_đồ = R(theta) a_xe
awy = sin(theta).*ax + cos(theta).*ay;
vx = init.vx + cumtrapz(t, awx);
vy = init.vy + cumtrapz(t, awy);
path = struct('t', t, 'x', init.x + cumtrapz(t, vx), 'y', init.y + cumtrapz(t, vy), 'theta', theta);
end
