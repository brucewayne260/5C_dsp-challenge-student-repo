function [out, b, a] = filter_imu_2d(imu, filt, fs)
%FILTER_IMU_2D  Lọc thông thấp số đo IMU: giữ biến đổi chậm, bớt nhiễu nhanh.
%   filt.type: 'none', 'moving_average' (trung bình trượt), 'fir' hoặc
%   'butterworth'. fs là số mẫu trong một giây (Hz).
%   b, a: hệ số bộ lọc đã tính.

% >>> loc-nhieu
% Bộ lọc dạng: a(1) y(n) = b(1) x(n) + b(2) x(n-1) + ... - a(2) y(n-1) - ...
[b, a] = design(filt, fs);
out = imu;
if ~isscalar(b)
    out.ax   = zero_phase(b, a, imu.ax, filt, fs);
    out.ay   = zero_phase(b, a, imu.ay, filt, fs);
    out.gyro = zero_phase(b, a, imu.gyro, filt, fs);
end
end

function [b, a] = design(filt, fs)
% Tính hệ số b, a của bộ lọc.
a = 1;
switch filt.type
    case 'none'
        b = 1;
    case 'moving_average'
        % Trung bình của W mẫu liền nhau, W lẻ.
        W = filt.window;
        if W < 1 || W ~= round(W) || mod(W, 2) ~= 1
            error('Cửa sổ trung bình trượt phải là số nguyên lẻ (đang là %g).', W);
        end
        b = ones(1, W) / W;
    case 'fir'
        % Cửa sổ sinc: h(m) = sin(2 pi fc m / fs) / (pi m), nhân cửa sổ Hamming,
        % rồi chia cho tổng để tổng các hệ số bằng 1.
        check_cutoff(filt.cutoff_hz, fs);
        fc = filt.cutoff_hz / fs;
        L = 2*ceil(1.65/fc) + 1;          % độ dài lẻ; tần số cắt thấp cần lọc dài
        m = (0:L-1) - (L-1)/2;
        h = 2*fc*ones(1, L);
        h(m ~= 0) = sin(2*pi*fc*m(m ~= 0)) ./ (pi*m(m ~= 0));
        h = h .* (0.54 - 0.46*cos(2*pi*(0:L-1)/(L-1)));
        b = h / sum(h);
    case 'butterworth'
        % Butterworth bậc 2, đổi từ mạch tương tự bằng phép biến đổi song tuyến tính.
        check_cutoff(filt.cutoff_hz, fs);
        W = tan(pi*filt.cutoff_hz/fs);
        n = 1 / (1 + sqrt(2)*W + W^2);
        b = n * [W^2, 2*W^2, W^2];
        a = [1, 2*n*(W^2 - 1), n*(1 - sqrt(2)*W + W^2)];
    otherwise
        error('Loại bộ lọc "%s" không có.', filt.type);
end
end
% <<< loc-nhieu

function check_cutoff(fc, fs)
% Tần số cắt phải nhỏ hơn tần số Nyquist (một nửa tần số lấy mẫu).
if ~(fc > 0 && fc < fs/2)
    error('Tần số cắt phải lớn hơn 0 và nhỏ hơn %g Hz (đang là %g Hz).', fs/2, fc);
end
end

function y = zero_phase(b, a, x, filt, fs)
% Lọc xuôi rồi lọc ngược: hai lần trễ triệt tiêu nhau nên tín hiệu không bị trễ.
% Hai đầu được nối thêm phần lật gương để đỡ méo ở mép.
N = numel(x);
if strcmp(filt.type, 'butterworth')
    pad = ceil(3*fs/filt.cutoff_hz);
else
    pad = numel(b);
end
pad = min(pad, N - 1);
long = [2*x(1) - x(pad+1:-1:2); x(:); 2*x(N) - x(N-1:-1:N-pad)];

% Trạng thái đầu của bộ lọc, như thể tín hiệu đã bằng mẫu đầu từ trước.
order = max(numel(a), numel(b));
bb = [b zeros(1, order - numel(b))];
aa = [a zeros(1, order - numel(a))];
zi = flip(cumsum(flip(bb(2:end) - aa(2:end))))';

long = filter(b, a, long, zi*long(1));
long = flip(long);
long = filter(b, a, long, zi*long(1));
long = flip(long);
y = long(pad+1:pad+N);
end
