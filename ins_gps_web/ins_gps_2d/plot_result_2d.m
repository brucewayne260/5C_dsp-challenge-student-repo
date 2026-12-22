function fig = plot_result_2d(data, out, pngPath)
%PLOT_RESULT_2D  Hình so sánh quỹ đạo thật và quỹ đạo sau khi chạy thuật toán.
%   fig = plot_result_2d(data, out, pngPath). Có pngPath thì lưu thêm file PNG.

fig = figure('Color', 'w', 'Position', [100 100 900 650]);
if exist('theme', 'file') || exist('theme', 'builtin')
    theme(fig, 'light');          % nền sáng, không theo giao diện của MATLAB trên máy
end
ax = axes(fig); hold(ax, 'on'); grid(ax, 'on'); axis(ax, 'equal');
ax.Toolbar.Visible = 'off';
hex = @(s) sscanf(s, '%2x')' / 255;
names = {};
if ~isempty(data.truth)
    plot(ax, data.truth.x, data.truth.y, '-', 'Color', hex('2f3b4c'), 'LineWidth', 1.5);
    names{end+1} = 'Đường thật';
end
plot(ax, out.imu_only.x, out.imu_only.y, '--', 'Color', hex('7b4fc9'), 'LineWidth', 1.2);
plot(ax, data.gps.x, data.gps.y, '.', 'Color', hex('2a78d6'), 'MarkerSize', 10);
plot(ax, out.est.x, out.est.y, '.-', 'Color', hex('d9660a'), 'LineWidth', 1.5, 'MarkerSize', 9);
names = [names, {'Chỉ dùng IMU', 'GPS', 'Kết hợp IMU + GPS'}];
legend(ax, names, 'Location', 'best');
xlabel(ax, 'x, hướng Đông (m)'); ylabel(ax, 'y, hướng Bắc (m)');
title(ax, 'So sánh quỹ đạo');
if nargin > 2 && ~isempty(pngPath)
    exportgraphics(fig, pngPath, 'Resolution', 150);
end
end
