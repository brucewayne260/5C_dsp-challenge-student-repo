classdef Frames
% =========================================================================
%  PHẦN 4 (NGƯỜI 4) - HỆ TỌA ĐỘ & BIỂU DIỄN HƯỚNG
% =========================================================================
%  Bộ "phiên dịch" giữa các hệ tọa độ, các phần khác đều gọi tới đây.
%
%  Các hệ dùng trong project:
%    - LLA  : vĩ độ (độ), kinh độ (độ), độ cao (m)   <- GPS nói kiểu này
%    - ECEF : X, Y, Z (m), gốc ở tâm Trái Đất         <- trạm trung gian
%    - ENU  : Đông, Bắc, Lên (m), gốc tại điểm xuất phát <- hệ chung để tính
%    - Body : x = phía trước, y = bên trái, z = lên trên <- IMU đo kiểu này
%
%  Hướng (attitude) lưu bằng ma trận xoay R (body -> ENU):
%       v_ENU = R * v_body
%  Có hàm đổi qua lại với góc Euler (roll, pitch, yaw) và quaternion.
%
%  Cách gọi: Frames.lla2enu(lla, lla0), Frames.euler2rotm(r,p,y), ...
%  (Tất cả là "static method", không cần tạo đối tượng.)
% =========================================================================

  properties (Constant)
    a  = 6378137.0;                 % bán kính xích đạo WGS84 [m]
    f  = 1/298.257223563;           % độ dẹt Trái Đất
    e2 = (2 - 1/298.257223563)/298.257223563;   % bình phương tâm sai e^2 = f(2-f)
  end

  methods (Static)

    %% ===================== LLA <-> ECEF <-> ENU =========================
    function xyz = lla2ecef(lla)
      % LLA (N x 3: độ, độ, m) -> ECEF (N x 3, m)
      lat = deg2rad(lla(:,1)); lon = deg2rad(lla(:,2)); h = lla(:,3);
      N = Frames.a ./ sqrt(1 - Frames.e2*sin(lat).^2);   % bán kính cong
      xyz = [ (N+h).*cos(lat).*cos(lon), ...
              (N+h).*cos(lat).*sin(lon), ...
              (N*(1-Frames.e2)+h).*sin(lat) ];
    end

    function lla = ecef2lla(xyz)
      % ECEF -> LLA, giải lặp (hội tụ rất nhanh, 5 vòng là thừa)
      x = xyz(:,1); y = xyz(:,2); z = xyz(:,3);
      lon = atan2(y, x);
      p   = hypot(x, y);
      lat = atan2(z, p*(1 - Frames.e2));       % đoán ban đầu
      h   = zeros(size(lat));
      for it = 1:6
        N   = Frames.a ./ sqrt(1 - Frames.e2*sin(lat).^2);
        h   = p./cos(lat) - N;
        lat = atan2(z, p.*(1 - Frames.e2*N./(N+h)));
      end
      lla = [rad2deg(lat), rad2deg(lon), h];
    end

    function Re = ecef2enuMatrix(lla0)
      % Ma trận xoay từ ECEF sang ENU tại điểm gốc lla0 = [lat lon h]
      lat = deg2rad(lla0(1)); lon = deg2rad(lla0(2));
      Re = [ -sin(lon),            cos(lon),           0;
             -sin(lat)*cos(lon),  -sin(lat)*sin(lon),  cos(lat);
              cos(lat)*cos(lon),   cos(lat)*sin(lon),  sin(lat) ];
    end

    function enu = lla2enu(lla, lla0)
      % LLA -> ENU (m) so với gốc lla0
      d   = Frames.lla2ecef(lla) - Frames.lla2ecef(lla0);   % hiệu so với gốc
      enu = (Frames.ecef2enuMatrix(lla0) * d')';           % xoay về Đông-Bắc-Lên
    end

    function lla = enu2lla(enu, lla0)
      % ENU (m) -> LLA, chiều ngược lại của lla2enu
      d   = (Frames.ecef2enuMatrix(lla0)' * enu')';
      lla = Frames.ecef2lla(d + Frames.lla2ecef(lla0));
    end

    %% ===================== HƯỚNG: EULER / MA TRẬN / QUATERNION ==========
    function R = euler2rotm(roll, pitch, yaw)
      % Góc Euler (rad, thứ tự ZYX) -> ma trận xoay body->ENU
      %   R = Rz(yaw) * Ry(pitch) * Rx(roll)
      cr = cos(roll);  sr = sin(roll);
      cp = cos(pitch); sp = sin(pitch);
      cy = cos(yaw);   sy = sin(yaw);
      Rz = [cy -sy 0; sy cy 0; 0 0 1];
      Ry = [cp 0 sp; 0 1 0; -sp 0 cp];
      Rx = [1 0 0; 0 cr -sr; 0 sr cr];
      R  = Rz*Ry*Rx;
    end

    function eul = rotm2euler(R)
      % Ma trận xoay -> [roll pitch yaw] (rad). Lỗi khi pitch = +-90 độ (gimbal lock)
      pitch = -asin(max(-1, min(1, R(3,1))));
      roll  = atan2(R(3,2), R(3,3));
      yaw   = atan2(R(2,1), R(1,1));
      eul = [roll, pitch, yaw];
    end

    function q = rotm2quat(R)
      % Ma trận xoay -> quaternion [w x y z] (độ dài = 1)
      tr = trace(R);
      if tr > 0
        s = 2*sqrt(tr+1);
        q = [0.25*s, (R(3,2)-R(2,3))/s, (R(1,3)-R(3,1))/s, (R(2,1)-R(1,2))/s];
      elseif R(1,1) > R(2,2) && R(1,1) > R(3,3)
        s = 2*sqrt(1+R(1,1)-R(2,2)-R(3,3));
        q = [(R(3,2)-R(2,3))/s, 0.25*s, (R(1,2)+R(2,1))/s, (R(1,3)+R(3,1))/s];
      elseif R(2,2) > R(3,3)
        s = 2*sqrt(1+R(2,2)-R(1,1)-R(3,3));
        q = [(R(1,3)-R(3,1))/s, (R(1,2)+R(2,1))/s, 0.25*s, (R(2,3)+R(3,2))/s];
      else
        s = 2*sqrt(1+R(3,3)-R(1,1)-R(2,2));
        q = [(R(2,1)-R(1,2))/s, (R(1,3)+R(3,1))/s, (R(2,3)+R(3,2))/s, 0.25*s];
      end
      q = q/norm(q);
      if q(1) < 0, q = -q; end      % q và -q là cùng một phép xoay, chọn w >= 0
    end

    function R = quat2rotm(q)
      % Quaternion [w x y z] -> ma trận xoay
      q = q/norm(q); w = q(1); x = q(2); y = q(3); z = q(4);
      R = [1-2*(y^2+z^2),   2*(x*y-w*z),   2*(x*z+w*y);
             2*(x*y+w*z), 1-2*(x^2+z^2),   2*(y*z-w*x);
             2*(x*z-w*y),   2*(y*z+w*x), 1-2*(x^2+y^2)];
    end

    %% ===================== SO(3): Exp / Log ============================
    function S = skew(v)
      % Ma trận phản đối xứng: skew(a)*b = cross(a,b)
      S = [0 -v(3) v(2); v(3) 0 -v(1); -v(2) v(1) 0];
    end

    function R = expSO3(w)
      % Vector xoay (rad) -> ma trận xoay (công thức Rodrigues)
      th = norm(w);
      if th < 1e-12, R = eye(3) + Frames.skew(w); return; end
      K = Frames.skew(w/th);
      R = eye(3) + sin(th)*K + (1-cos(th))*K*K;
    end

    function w = logSO3(R)
      % Ma trận xoay -> vector xoay (rad)
      c  = max(-1, min(1, (trace(R)-1)/2));
      th = acos(c);
      v  = [R(3,2)-R(2,3); R(1,3)-R(3,1); R(2,1)-R(1,2)];
      if th < 1e-7, w = 0.5*v; else, w = th/(2*sin(th))*v; end
      w = w(:)';
    end

  end
end
