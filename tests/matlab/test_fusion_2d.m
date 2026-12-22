function tests = test_fusion_2d
%TEST_FUSION_2D  Kiểm thử phần kết hợp IMU và GPS.
tests = functiontests(localfunctions);
end

function setupOnce(tc)
root = fileparts(fileparts(fileparts(mfilename('fullpath'))));
addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
        fullfile(root, 'src', 'algorithm', 'baseline'), ...
        fullfile(root, 'src', 'evaluator'));
tc.TestData.cfg = default_config_2d();
tc.TestData.data = make_dataset_2d(tc.TestData.cfg);
end

function test_noise_free_data_gives_rmse_below_1_cm(tc)
d = tc.TestData.data;
d.imu.ax = d.truth.ax; d.imu.ay = d.truth.ay; d.imu.gyro = d.truth.omega;
[~, at] = ismember(d.gps.t, d.truth.t);
d.gps.x = d.truth.x(at); d.gps.y = d.truth.y(at);
out = run_pipeline_2d(d, struct('filter', struct('type', 'none')));
verifyLessThan(tc, out.metrics.fused.rmse, 0.01);
end

function test_joined_imu_increments_match_the_true_motion(tc)
g = tc.TestData.data.truth;
for i = 1:25:numel(g.t)-25
    s = i:i+25;
    link = preintegrate_2d(g.t(s), g.ax(s), g.ay(s), g.omega(s), 0.03, 6e-4);
    j = i + 25;
    T = g.t(j) - g.t(i);
    R = [cos(g.theta(i)) -sin(g.theta(i)); sin(g.theta(i)) cos(g.theta(i))];
    dv = R' * [g.vx(j) - g.vx(i); g.vy(j) - g.vy(i)];
    dp = R' * [g.x(j) - g.x(i) - g.vx(i)*T; g.y(j) - g.y(i) - g.vy(i)*T];
    verifyEqual(tc, [link.dtheta link.dvx link.dvy link.dx link.dy], ...
        [g.theta(j) - g.theta(i), dv', dp'], 'AbsTol', 1e-4);
end
end

function test_derivatives_match_finite_differences(tc)
rng(1);
K = 4;
X = randn(K, 5);
for k = 1:K-1
    links(k) = struct('dtheta', randn, 'dvx', randn, 'dvy', randn, 'dx', randn, 'dy', randn, ...
                      'T', 0.5, 'W', eye(5)); %#ok<AGROW>
end
gps = struct('x', randn(K,1), 'y', randn(K,1), 'sigma', 1);
prior = struct('theta', 0.1, 'sigma', 1);
lin = linearize_2d(X, links, gps, prior);
h = 1e-6;
for n = 1:5*K
    step = zeros(5, K);
    step(n) = h;
    plus = linearize_2d(X + step', links, gps, prior);
    minus = linearize_2d(X - step', links, gps, prior);
    verifyEqual(tc, full(lin.J(:,n)), (plus.r - minus.r)/(2*h), 'AbsTol', 1e-6);
end
verifyEqual(tc, lin.cost_imu + lin.cost_gps, 0.5*sum(lin.r.^2), 'AbsTol', 1e-9);
end

function test_fusion_is_good_for_seeds_1_to_20(tc)
cfg = tc.TestData.cfg;
cost = zeros(20, 1);
for seed = 1:20
    cfg.seed = seed;
    out = run_pipeline_2d(make_dataset_2d(cfg));
    m = out.metrics;
    verifyTrue(tc, out.est.converged, sprintf('seed %d', seed));
    verifyLessThan(tc, m.fused.rmse, 1.0, sprintf('seed %d', seed));
    verifyLessThan(tc, m.fused.rmse, 0.35*m.gps_only.rmse, sprintf('seed %d', seed));
    verifyLessThanOrEqual(tc, numel(out.trace.iterations) - 1, 15, sprintf('seed %d', seed));
    cost(seed) = out.trace.iterations(end).cost;
end
verifyGreaterThan(tc, mean(cost), 110);
verifyLessThan(tc, mean(cost), 128);
end

function test_baseline_noise_needs_no_restart(tc)
cfg = tc.TestData.cfg;
for seed = 1:20
    cfg.seed = seed;
    [~, trace] = fuse_2d(make_dataset_2d(cfg));
    verifyEmpty(tc, trace.restart, sprintf('seed %d', seed));
    verifyEmpty(tc, trace.warnings, sprintf('seed %d', seed));
end
end

function test_restart_solves_unseen_seeds_with_8_times_gps_noise(tc)
cfg = tc.TestData.cfg;
cfg.noise.gps_sigma = 8*cfg.noise.gps_sigma;
used = 0;
for seed = 121:170                      % không dùng 101..120: để dành cho bảng số của phần B
    cfg.seed = seed;
    data = make_dataset_2d(cfg);
    [est, trace] = fuse_2d(data);
    n = 2*numel(data.gps.t) - 4;
    verifyTrue(tc, est.converged, sprintf('seed %d', seed));
    verifyLessThan(tc, trace.iterations(end).cost, n/2 + 5*sqrt(n/2), sprintf('seed %d', seed));
    used = used + ~isempty(trace.restart);
end
verifyGreaterThan(tc, used, 0);
fprintf('Seed 121..170, nhiễu GPS x8: thử lại %d lần.\n', used);
end

function test_noise_declared_10_times_too_small_gives_a_warning(tc)
d = tc.TestData.data;
for name = {'accel_sigma', 'gyro_sigma', 'gps_sigma'}
    d.meta.noise.(name{1}) = d.meta.noise.(name{1}) / 10;
end
[~, trace] = fuse_2d(d);
verifyNotEmpty(tc, trace.restart);
verifySubstring(tc, strjoin(trace.warnings, ' '), 'mức mong đợi');
end

function test_straight_line_at_constant_speed_is_solvable(tc)
cfg = tc.TestData.cfg;
cfg.trajectory.type = 'line';
out = run_pipeline_2d(make_dataset_2d(cfg));
verifyTrue(tc, out.est.converged);
verifyTrue(tc, all(isfinite([out.est.x; out.est.sigma_x; out.est.theta])));
verifyLessThan(tc, out.metrics.fused.rmse, 1.5);
end

function test_estimate_does_not_depend_on_ground_truth(tc)
d = tc.TestData.data;
a = fuse_2d(d);
d.truth = [];
b = fuse_2d(d);
verifyEqual(tc, b, a);
out = run_pipeline_2d(d);
verifyEmpty(tc, out.metrics);
verifyEmpty(tc, out.errors);
end

function test_iteration_limit_gives_a_warning(tc)
[est, trace] = fuse_2d(tc.TestData.data, struct('max_iterations', 1));
verifyFalse(tc, est.converged);
verifyNotEmpty(tc, trace.warnings);
end
