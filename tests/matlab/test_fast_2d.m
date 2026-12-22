function tests = test_fast_2d
%TEST_FAST_2D  linearize_fast_2d cho kết quả giống hệt linearize_2d (từng bit).
tests = functiontests(localfunctions);
end

function setupOnce(tc)
root = fileparts(fileparts(fileparts(mfilename('fullpath'))));
addpath(fullfile(root, 'src', 'data_generator', 'baseline'), ...
        fullfile(root, 'src', 'algorithm', 'baseline'), ...
        fullfile(root, 'src', 'evaluator'), ...
        fullfile(root, 'web', 'matlab'));
end

function same(tc, data, opts, where)
opts.fast = 'off';
slow = run_pipeline_2d(data, opts);
opts.fast = 'on';
fast = run_pipeline_2d(data, opts);
verifyTrue(tc, isequaln(fast.est, slow.est), where);
verifyTrue(tc, isequaln(fast.trace.iterations, slow.trace.iterations), where);
verifyTrue(tc, isequaln(fast.trace.offset, slow.trace.offset), where);
verifyTrue(tc, isequaln(fast.metrics, slow.metrics), where);
end

function test_five_cases_on_several_seeds(tc)
%        độ lệch, mất GPS, sai, ước lượng, Huber
cases = {1, 0,  0,  'off', 'off'          % lệch mà không chữa: phải thử hướng khác
         1, 0,  0,  'on',  'off'
         1, 15, 0,  'on',  'off'
         0, 0,  10, 'off', 'on'
         1, 15, 10, 'on',  'on'
         0, 0,  0,  'on',  'on'
         0, 0,  0,  'off', 'off'};
for c = 1:size(cases, 1)
    for seed = [1 7 42]
        cfg = default_config_2d();
        cfg.seed = seed;
        if cases{c,1}
            cfg.faults.offset_ax = 15e-3*9.81;
            cfg.faults.offset_ay = -10e-3*9.81;
            cfg.faults.offset_gyro = deg2rad(0.25);
        end
        cfg.faults.gap_length_s = cases{c,2};
        cfg.faults.wrong_share = cases{c,3};
        opts = struct('estimate_offset', cases{c,4}, 'huber', cases{c,5}, 'fill_gaps', 'on');
        same(tc, make_dataset_2d(cfg), opts, sprintf('case %d seed %d', c, seed));
    end
end
end

function test_all_stored_examples(tc)
web = fullfile(fileparts(fileparts(mfilename('fullpath'))), '..', 'web');
table = jsondecode(fileread(fullfile(web, 'matlab', 'sim_parameters.json')));
samples = jsondecode(fileread(fullfile(web, 'sample', 'sim', 'samples.json'))).samples;
if ~iscell(samples), samples = num2cell(samples); end
for k = 1:numel(samples)
    p = struct();
    for i = 1:numel(table.parameters), p.(table.parameters(i).key) = table.parameters(i).default; end
    names = fieldnames(samples{k}.params);
    for i = 1:numel(names), p.(names{i}) = samples{k}.params.(names{i}); end
    [data, opts] = web_sim_data(p);
    same(tc, data, opts, samples{k}.name);
end
end

function test_readable_version_is_the_default(tc)
data = make_dataset_2d(default_config_2d());
profile on
fuse_2d(data);
info = profile('info');
profile off
names = {info.FunctionTable.FunctionName};
verifyTrue(tc, any(strcmp(names, 'linearize_2d')));
verifyFalse(tc, any(strcmp(names, 'linearize_fast_2d')));
end
