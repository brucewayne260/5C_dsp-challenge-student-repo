function tests = test_sweep_2d
%TEST_SWEEP_2D  Kiểm thử đường sai số theo mức nhiễu (bản nhỏ: 2 mức, 3 seed).
tests = functiontests(localfunctions);
end

function setupOnce(tc)
root = fileparts(fileparts(fileparts(mfilename('fullpath'))));
addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
        fullfile(root, 'src', 'algorithm', 'baseline'), ...
        fullfile(root, 'src', 'evaluator'));
end

function test_two_levels_three_seeds(tc)
r = sweep_noise_2d([1 4], 1, 1:3);
verifyEqual(tc, r.seeds, 3);
gps = r.sweeps{1}.levels;
verifyEqual(tc, gps{2}.gps_sigma, 4*gps{1}.gps_sigma, 'AbsTol', 1e-12);
verifyEqual(tc, gps{2}.accel_sigma, gps{1}.accel_sigma);
verifyGreaterThan(tc, gps{2}.gps_only.mean, gps{1}.gps_only.mean);
for level = [gps, r.sweeps{2}.levels]
    a = level{1}.fused;
    verifyLessThanOrEqual(tc, a.p10, a.p90);
    verifyEqual(tc, level{1}.runs, 3);
end
end
