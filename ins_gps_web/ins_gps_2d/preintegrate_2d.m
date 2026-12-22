function link = preintegrate_2d(t, ax, ay, gyro, sigmaA, sigmaG)
%PREINTEGRATE_2D  Gộp các mẫu IMU giữa hai lần có GPS thành một "dây nối".
%   Đầu vào: mẫu đầu và mẫu cuối trùng với hai lần đo GPS.
%   Đầu ra (theo trục xe tại mẫu đầu): dtheta (góc đã quay), dvx, dvy (vận tốc
%   thay đổi), dx, dy (quãng dịch chuyển chưa kể vận tốc ban đầu) và P là ma
%   trận hiệp phương sai 5x5, thứ tự theta, vx, vy, x, y (độ tin cậy).
%   B (5x3): nếu mọi số đo bị trừ đi một độ lệch không đổi b = [gyro; ax; ay]
%   thì [dtheta; dvx; dvy; dx; dy] đổi đi B*b. Chỉ dùng khi ước lượng độ lệch.

% >>> gop-imu
dtheta = 0; dv = [0; 0]; dp = [0; 0];
P = zeros(5);
S = [0 -1; 1 0];                               % đạo hàm của phép quay: dR/dtheta = S*R
Q = diag([sigmaG^2, sigmaA^2, sigmaA^2]);      % phương sai nhiễu của một mẫu
E = [0 1 0; 0 0 1];                            % ax, ay trong b = [gyro; ax; ay]
dTh = [0 0 0]; dDv = zeros(2,3); dDp = zeros(2,3);    % đạo hàm của dtheta, dv, dp theo b
for m = 1:numel(t)-1
    dt = t(m+1) - t(m);
    % góc quay: cộng dồn tốc độ quay trung bình của hai mẫu
    theta1 = dtheta + 0.5*(gyro(m) + gyro(m+1))*dt;
    R0 = [cos(dtheta) -sin(dtheta); sin(dtheta) cos(dtheta)];
    R1 = [cos(theta1) -sin(theta1); sin(theta1) cos(theta1)];
    % đưa gia tốc của hai mẫu về cùng trục xe lúc đầu
    a0 = R0*[ax(m); ay(m)];
    a1 = R1*[ax(m+1); ay(m+1)];
    am = 0.5*(a0 + a1);

    % lan truyền độ tin cậy: P = F P F' + G Q G'
    F = eye(5);
    F(2:3,1) = S*am*dt;
    F(4:5,1) = 0.5*S*am*dt^2;
    F(4:5,2:3) = eye(2)*dt;
    G = zeros(5,3);
    G(1,1) = dt;
    G(2:3,2:3) = R0*dt;
    G(4:5,2:3) = 0.5*R0*dt^2;
    P = F*P*F' + G*Q*G';

    % đạo hàm của đúng ba phép cộng dồn ở trên và dưới, theo độ lệch b
    dTh1 = dTh - [dt 0 0];
    da0 = S*a0*dTh - R0*E;
    da1 = S*a1*dTh1 - R1*E;
    dDp = dDp + dDv*dt + (2*da0 + da1)/6*dt^2;
    dDv = dDv + (da0 + da1)/2*dt;
    dTh = dTh1;

    % quãng dịch chuyển, rồi vận tốc (gia tốc coi như đổi đều trong một bước)
    dp = dp + dv*dt + (2*a0 + a1)/6*dt^2;
    dv = dv + am*dt;
    dtheta = theta1;
end
link = struct('dtheta', dtheta, 'dvx', dv(1), 'dvy', dv(2), 'dx', dp(1), 'dy', dp(2), 'P', P, 'B', [dTh; dDv; dDp]);
% <<< gop-imu
end
