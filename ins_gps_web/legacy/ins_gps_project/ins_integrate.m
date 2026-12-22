function nav = ins_integrate(t, acc, gyro, p0, v0, R0)
% =========================================================================
%  PHẦN 2 (NGƯỜI 2, đọc thêm) - DẪN ĐƯỜNG CHỈ BẰNG IMU (STRAPDOWN INS)
% =========================================================================
%  Tích phân IMU để ra vị trí, KHÔNG dùng GPS. Dùng để:
%    - Kiểm tra generator: IMU lý tưởng -> tích phân lại phải ra đúng quỹ đạo
%    - Minh họa IMU có sai số thì trôi (drift) nhanh cỡ nào
%
%  Mỗi bước (dt):
%    1) Xoay:     R_{k+1} = R_k * Exp(omega * dt)
%    2) Gia tốc thật trong ENU:  a = R * f + g      (cộng lại trọng lực)
%    3) Vận tốc, vị trí: cộng dồn (dùng trung bình 2 đầu cho chính xác hơn)
% =========================================================================
N  = numel(t);  gN = [0 0 -9.81];
pos = zeros(N,3); vel = zeros(N,3); R = zeros(3,3,N);
pos(1,:) = p0; vel(1,:) = v0; R(:,:,1) = R0;
for k = 1:N-1
  dt = t(k+1) - t(k);
  Rk = R(:,:,k);
  Rn = Rk * Frames.expSO3(0.5*(gyro(k,:) + gyro(k+1,:)) * dt);
  a0 = (Rk * acc(k,:)'  )' + gN;
  a1 = (Rn * acc(k+1,:)')' + gN;
  pos(k+1,:) = pos(k,:) + vel(k,:)*dt + (2*a0 + a1)/6*dt^2;
  vel(k+1,:) = vel(k,:) + 0.5*(a0 + a1)*dt;
  R(:,:,k+1) = Rn;
end
nav = struct('t',t, 'pos',pos, 'vel',vel, 'R',R);
end
