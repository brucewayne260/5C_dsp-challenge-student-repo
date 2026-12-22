function [f, P] = spectrum_2d(x, fs)
%SPECTRUM_2D  Phổ mật độ công suất một phía, không cần toolbox.
%   Cắt tín hiệu thành các đoạn chồng nhau một nửa, nhân mỗi đoạn với cửa sổ
%   Hann, lấy FFT rồi lấy trung bình. Đơn vị của P: (đơn vị của x)^2 / Hz.
%   Nhiễu trắng phương sai sigma^2 cho mức phẳng 2*sigma^2/fs.

x = x(:);
L = min(510, 2*floor(numel(x)/2));        % nhiều nhất 256 tần số
w = 0.5 - 0.5*cos(2*pi*(0:L-1)'/L);       % cửa sổ Hann
starts = 1:L/2:numel(x)-L+1;
total = zeros(L/2+1, 1);
for s = starts
    part = x(s:s+L-1);
    X = fft((part - mean(part)).*w);
    total = total + abs(X(1:L/2+1)).^2;
end
P = total / (numel(starts) * fs * sum(w.^2));
P(2:end-1) = 2*P(2:end-1);                % gộp tần số âm vào tần số dương
f = (0:L/2)' * fs / L;
end
