function web_sim_figure(jsonText, pngPath)
%WEB_SIM_FIGURE  Hình do MATLAB vẽ cho lần chạy trên trang Mô phỏng:
%   quỹ đạo, sai số theo thời gian và phổ gia tốc, trên một tờ.

req = jsondecode(jsonText);
[data, opts] = web_sim_data(req.params);
out = run_pipeline_2d(data, opts);
hex = @(s) sscanf(s, '%2x')' / 255;
truthColor = hex('2f3b4c'); imuColor = hex('7b4fc9');
gpsColor = hex('2a78d6');   fusedColor = hex('d9660a');

fig = figure('Visible', 'off', 'Color', 'w', 'Position', [100 100 1100 800]);
closer = onCleanup(@() close(fig));
if exist('theme', 'file') || exist('theme', 'builtin')
    theme(fig, 'light');          % nền sáng, không theo giao diện của MATLAB trên máy
end
tiles = tiledlayout(fig, 2, 2, 'TileSpacing', 'compact', 'Padding', 'compact');

ax = nexttile(tiles, 1, [2 1]); hold(ax, 'on'); grid(ax, 'on'); axis(ax, 'equal');
plot(ax, data.truth.x, data.truth.y, '-', 'Color', truthColor, 'LineWidth', 1.5);
plot(ax, out.imu_only.x, out.imu_only.y, '--', 'Color', imuColor);
plot(ax, data.gps.x, data.gps.y, '.', 'Color', gpsColor);
plot(ax, out.est.x, out.est.y, '.-', 'Color', fusedColor, 'LineWidth', 1.2);
% giữ khung hình quanh đường thật: đường chỉ dùng IMU có thể đi rất xa
pad = 0.3*max([max(data.truth.x) - min(data.truth.x), max(data.truth.y) - min(data.truth.y), 1]);
xlim(ax, [min(data.truth.x) - pad, max(data.truth.x) + pad]);
ylim(ax, [min(data.truth.y) - pad, max(data.truth.y) + pad]);
names = {'Đường thật', 'Chỉ dùng IMU', 'GPS', 'Kết hợp IMU + GPS'};
if any(data.wrong)
    plot(ax, data.gps.x(data.wrong), data.gps.y(data.wrong), 'o', 'Color', hex('c0392b'), 'MarkerSize', 9);
    names{end+1} = 'Số đọc GPS bị làm sai';
end
legend(ax, names, 'Location', 'southoutside');
xlabel(ax, 'x, hướng Đông (m)'); ylabel(ax, 'y, hướng Bắc (m)'); title(ax, 'Quỹ đạo');
ax.Toolbar.Visible = 'off';

ax = nexttile(tiles, 2); e = out.errors;
semilogy(ax, e.t, e.imu_only, '--', 'Color', imuColor); hold(ax, 'on'); grid(ax, 'on');
semilogy(ax, e.t, e.gps_only, '.', 'Color', gpsColor);
semilogy(ax, e.t, e.fused, '-', 'Color', fusedColor, 'LineWidth', 1.2);
legend(ax, {'Chỉ dùng IMU', 'GPS', 'Kết hợp IMU + GPS'}, 'Location', 'best');
xlabel(ax, 't (s)'); ylabel(ax, 'sai số vị trí (m)'); title(ax, 'Sai số theo thời gian');
ax.Toolbar.Visible = 'off';

ax = nexttile(tiles, 4);
[f, raw] = spectrum_2d(data.imu.ax, req.params.imu_hz);
[~, used] = spectrum_2d(out.trace.imu_used.ax, req.params.imu_hz);
semilogy(ax, f, raw, '-', 'Color', gpsColor); hold(ax, 'on'); grid(ax, 'on');
semilogy(ax, f, used, '-', 'Color', fusedColor, 'LineWidth', 1.2);
legend(ax, {'ax đo được', 'ax sau khi lọc'}, 'Location', 'best');
xlabel(ax, 'tần số (Hz)'); ylabel(ax, 'mật độ công suất ((m/s^2)^2/Hz)'); title(ax, 'Phổ của gia tốc');
ax.Toolbar.Visible = 'off';

exportgraphics(fig, pngPath, 'Resolution', 110);
end
