function write_dataset_2d(folder, data)
%WRITE_DATASET_2D  Ghi bốn file của bộ dữ liệu theo baseline.txt.
%   imu.csv, gps.csv, ground_truth.csv (nếu có đường thật) và metadata.json.

if ~exist(folder, 'dir')
    mkdir(folder);
end
write_csv_2d(fullfile(folder, 'imu.csv'), {'t','ax','ay','gyro'}, ...
    [data.imu.t data.imu.ax data.imu.ay data.imu.gyro]);
write_csv_2d(fullfile(folder, 'gps.csv'), {'t','x','y'}, [data.gps.t data.gps.x data.gps.y]);
if ~isempty(data.truth)
    g = data.truth;
    write_csv_2d(fullfile(folder, 'ground_truth.csv'), {'t','x','y','vx','vy','theta','omega'}, ...
        [g.t g.x g.y g.vx g.vy g.theta g.omega]);
end
fid = fopen(fullfile(folder, 'metadata.json'), 'w', 'n', 'UTF-8');
if fid < 0
    error('Không ghi được file metadata.json.');
end
closer = onCleanup(@() fclose(fid));
fprintf(fid, '%s\n', jsonencode(data.meta, 'PrettyPrint', true));
end
