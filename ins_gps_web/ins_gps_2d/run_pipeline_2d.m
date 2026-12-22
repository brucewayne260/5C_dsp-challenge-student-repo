function out = run_pipeline_2d(data, opts)
%RUN_PIPELINE_2D  Chạy trọn chuỗi: kết hợp, chỉ dùng IMU, chấm điểm.

if nargin < 2, opts = struct(); end
[out.est, out.trace] = fuse_2d(data, opts);
used = out.trace.imu_used;
first = out.trace.gps_index(1);
s = first:numel(used.t);
path = imu_only_2d(used.t(s), used.ax(s), used.ay(s), used.gyro(s), out.trace.initial);
at = out.trace.gps_index - first + 1;
out.imu_only = struct('t', out.est.t, 'x', path.x(at), 'y', path.y(at));
[out.errors, out.metrics] = evaluate_2d(out.est, data.gps, out.imu_only, data.truth, data.imu.t);
end
