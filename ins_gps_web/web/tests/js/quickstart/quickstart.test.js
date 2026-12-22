import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STEP_IDS,
  buildFrames,
  describeFrame,
  summarizeResult,
  explainImuDrift,
  formatCost,
  computeIntervalPrediction,
  computeGpsResiduals,
  computeImuResiduals,
  chooseDominantResiduals,
  findWorstErrorPoint,
  computeStepArrows,
  getStepFirstFrameIndex,
} from '../../../static/js/quickstart/frames.js';
import { makeMockRun } from './mock_run.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const STEPS_PATH = path.join(REPO_ROOT, 'web/content/quickstart/steps.json');
const SAMPLE_RUN_PATH = path.join(REPO_ROOT, 'web/sample/run.json');

const stepsData = JSON.parse(fs.readFileSync(STEPS_PATH, 'utf8'));
const stepsList = stepsData.steps;
const stepsLines = stepsData.lines;
const stepsById = Object.fromEntries(stepsList.map((s) => [s.id, s]));

function assertCleanReaderText(str, context) {
  assert.equal(typeof str, 'string', `${context}: must be string`);
  assert.ok(!str.includes('undefined'), `${context}: contains "undefined": ${str}`);
  assert.ok(!str.includes('NaN'), `${context}: contains "NaN": ${str}`);
  assert.ok(!str.includes('#0'), `${context}: contains 0-based "#0": ${str}`);
  assert.ok(!/\bGPS 0\b/.test(str), `${context}: contains 0-based "GPS 0": ${str}`);
  assert.ok(!/10\^/.test(str), `${context}: contains raw caret "10^": ${str}`);
}

test('steps.json follows {lines, steps} pseudocode format with every contract step id, loopSteps, and restart block', () => {
  assert.ok(Array.isArray(stepsLines) && stepsLines.length > 20);
  assert.ok(Array.isArray(stepsList));

  const idsInSteps = stepsList.map((s) => s.id);
  assert.deepEqual(idsInSteps, STEP_IDS);

  for (const id of STEP_IDS) {
    const s = stepsById[id];
    assert.ok(s, `missing step metadata for ${id}`);
    assert.ok(s.title && s.title.length > 0, `empty title for ${id}`);
    assert.ok(s.explanation && s.explanation.length > 0, `empty explanation for ${id}`);
    assert.ok(!s.title.includes('đồ thị nhân tố'), `${id}: should use factor graph terminology`);

    const matchingLines = stepsLines.filter((l) => l.id === id);
    assert.ok(matchingLines.some((l) => l.kind === 'code'), `${id}: must have at least one code line`);
    assert.ok(matchingLines.some((l) => l.kind === 'comment'), `${id}: must have a Vietnamese comment line`);
  }

  for (const l of stepsLines) {
    assert.equal(typeof l.indent, 'number');
    assert.ok(l.kind === 'code' || l.kind === 'comment');
    assert.ok(typeof l.text === 'string' && l.text.length > 0);
  }

  assert.ok(stepsLines.some((l) => Array.isArray(l.loopSteps) && l.loopSteps.includes('gop-imu')));
  assert.ok(stepsLines.some((l) => Array.isArray(l.loopSteps) && l.loopSteps.includes('tinh-do-lech')));
  assert.ok(stepsLines.some((l) => l.when === 'restart'));
});

test('buildFrames covers all 9 steps in order, every interval (0..4 single then groups of 10), and every iteration', () => {
  const run = makeMockRun({ K: 31, numIterations: 5 });
  const frames = buildFrames(run);

  const firstIdx = getStepFirstFrameIndex(frames);
  for (let i = 0; i < STEP_IDS.length; i++) {
    assert.ok(firstIdx[STEP_IDS[i]] !== undefined, `step ${STEP_IDS[i]} missing`);
    if (i > 0) {
      assert.ok(
        firstIdx[STEP_IDS[i]] > firstIdx[STEP_IDS[i - 1]],
        `step ${STEP_IDS[i]} should appear after ${STEP_IDS[i - 1]}`,
      );
    }
  }

  const gopFrames = frames.filter((f) => f.step === 'gop-imu');
  assert.equal(gopFrames.length, 8);
  for (let k = 0; k < 5; k++) {
    assert.equal(gopFrames[k].interval, k);
    assert.equal(gopFrames[k].intervalEnd, k);
  }
  assert.deepEqual(
    gopFrames.slice(5).map((f) => [f.interval, f.intervalEnd]),
    [
      [5, 14],
      [15, 24],
      [25, 29],
    ],
  );

  const coveredIntervals = new Set();
  for (const f of gopFrames) {
    for (let k = f.interval; k <= f.intervalEnd; k++) {
      assert.ok(!coveredIntervals.has(k), `interval ${k} covered twice`);
      coveredIntervals.add(k);
    }
  }
  assert.equal(coveredIntervals.size, 30);

  const solverFrames = frames.filter((f) =>
    ['tinh-do-lech', 'giai-he', 'cap-nhat'].includes(f.step),
  );
  assert.equal(solverFrames.length, 15);
  for (let it = 1; it <= 5; it++) {
    const base = (it - 1) * 3;
    assert.equal(solverFrames[base].step, 'tinh-do-lech');
    assert.equal(solverFrames[base].iteration, it);
    assert.equal(solverFrames[base + 1].step, 'giai-he');
    assert.equal(solverFrames[base + 1].iteration, it);
    assert.equal(solverFrames[base + 2].step, 'cap-nhat');
    assert.equal(solverFrames[base + 2].iteration, it);
  }

  for (const frame of frames) {
    const desc = describeFrame(frame, run, stepsById);
    assertCleanReaderText(desc.title, frame.step);
    assertCleanReaderText(desc.text, frame.step);
    assertCleanReaderText(desc.badge, frame.step);
  }
});

test('edge case: K = 3 works cleanly', () => {
  const run = makeMockRun({ K: 3, numIterations: 2 });
  const frames = buildFrames(run);
  const gopFrames = frames.filter((f) => f.step === 'gop-imu');
  assert.equal(gopFrames.length, 2);
  assert.equal(gopFrames[0].interval, 0);
  assert.equal(gopFrames[1].interval, 1);

  for (const frame of frames) {
    const desc = describeFrame(frame, run, stepsById);
    assertCleanReaderText(desc.text, `K=3 ${frame.step}`);
  }
});

test('edge case: no ground truth (truth, errors, metrics are null)', () => {
  const run = makeMockRun({ K: 12, withTruth: false, numIterations: 3 });
  const frames = buildFrames(run);
  assert.ok(frames.length > 0);
  for (const frame of frames) {
    const desc = describeFrame(frame, run, stepsById);
    assertCleanReaderText(desc.text, `noTruth ${frame.step}`);
  }
  const summary = summarizeResult(run);
  assertCleanReaderText(summary, 'noTruth summary');
  assert.ok(summary.includes('Không có đường thật'));
  assert.equal(findWorstErrorPoint(run), null);
});

test('edge case: one accepted iteration and degenerate zero accepted iterations', () => {
  const runOne = makeMockRun({ K: 10, numIterations: 1 });
  const framesOne = buildFrames(runOne);
  const capOne = framesOne.filter((f) => f.step === 'cap-nhat');
  assert.equal(capOne.length, 1);
  assert.equal(capOne[0].iteration, 1);
  for (const frame of framesOne) {
    assertCleanReaderText(describeFrame(frame, runOne, stepsById).text, `oneIter ${frame.step}`);
  }

  const runZero = makeMockRun({ K: 10, numIterations: 0 });
  const framesZero = buildFrames(runZero);
  assert.equal(framesZero.filter((f) => f.step === 'cap-nhat').length, 1);
  for (const frame of framesZero) {
    assertCleanReaderText(describeFrame(frame, runZero, stepsById).text, `zeroIter ${frame.step}`);
  }
});

test('edge case: converged = false mentions non-convergence warning on last cap-nhat', () => {
  const run = makeMockRun({
    K: 10,
    numIterations: 2,
    converged: false,
    warnings: ['Bộ giải đạt số vòng lặp tối đa.'],
  });
  const frames = buildFrames(run);
  const lastCap = frames.filter((f) => f.step === 'cap-nhat').at(-1);
  const desc = describeFrame(lastCap, run, stepsById);
  assertCleanReaderText(desc.text, 'not converged');
  assert.ok(desc.text.includes('chưa hội tụ'));
});

test('summarizeResult is truthful when fusion is NOT better than GPS', () => {
  const runBad = makeMockRun({ K: 12, fusionWorseThanGps: true });
  const textBad = summarizeResult(runBad);
  assertCleanReaderText(textBad, 'fusion worse');
  assert.ok(textBad.includes('chưa tốt hơn chỉ dùng GPS'));

  const runGood = makeMockRun({ K: 12, fusionWorseThanGps: false });
  const textGood = summarizeResult(runGood);
  assertCleanReaderText(textGood, 'fusion better');
  assert.ok(textGood.includes('giảm'));
});

test('computeGpsResiduals returns 1-based top 3 and computeStepArrows enlarges tiny steps', () => {
  const iterState = { x: [0, 10, 20, 30], y: [0, 0, 0, 0] };
  const gps = { t: [0, 0.5, 1.0, 1.5], x: [0, 13, 21, 35], y: [0, 4, 0, 0] };
  const res = computeGpsResiduals(iterState, gps);
  assert.equal(res.top3.length, 3);
  assert.equal(res.top3[0].dist, 5);
  assert.equal(res.top3[1].dist, 5);
  assert.equal(res.top3[2].dist, 1);
  assert.ok(res.top3.every((item) => item.label === item.index + 1));

  const nextState = { x: [0.01, 10.01, 20.01, 30.01], y: [0, 0, 0, 0] };
  const arrows = computeStepArrows(iterState, nextState, 100);
  assert.ok(arrows.scale > 1, `expected enlargement scale > 1, got ${arrows.scale}`);
});

test('computeImuResiduals matches exact R(theta)^T * (p_{k+1} - p_k - v_k*T) - [dx, dy] formula', () => {
  // Heading 90 deg (pi/2): forward is +y, left is -x
  const th = Math.PI / 2;
  const run = {
    gps: { t: [0, 0.5], x: [0, 0], y: [0, 5] },
    intervals: [{ start: 0, end: 25, dx: 0.2, dy: 0.1, dvx: 0, dvy: 0, dtheta: 0 }],
    meta: { sampling_rate: { imu_hz: 50, gps_hz: 2 } },
  };
  // v_0 = (0, 8) -> v_0 * T = (0, 4). p_1 - p_0 - v_0*T = (0, 1).
  // R(pi/2)^T * (0, 1) = (1, 0) in vehicle frame. Residual = hypot(1 - 0.2, 0 - 0.1) = hypot(0.8, -0.1)
  const iterState = {
    x: [0, 0],
    y: [0, 5],
    theta: [th, th],
    vx: [0, 0],
    vy: [8, 8],
    cost_imu: 100,
    cost_gps: 0,
  };
  const imuRes = computeImuResiduals(iterState, run);
  const expected = Math.hypot(0.8, -0.1);
  assert.ok(Math.abs(imuRes.lengths[0] - expected) < 1e-9, `got ${imuRes.lengths[0]} vs ${expected}`);
  assert.equal(imuRes.top3[0].fromLabel, 1);
  assert.equal(imuRes.top3[0].toLabel, 2);

  const dominant = chooseDominantResiduals(iterState, run);
  assert.equal(dominant.dominant, 'imu');
  assert.equal(dominant.allGpsZero, true);
});

test('findWorstErrorPoint handles zero-error run cleanly', () => {
  const run = makeMockRun({ K: 6, withTruth: true });
  run.estimate.x = [...run.truth.x];
  run.estimate.y = [...run.truth.y];
  const worst = findWorstErrorPoint(run);
  assert.ok(worst !== null);
  assert.equal(worst.err, 0);
  assert.equal(worst.label, 1);
});

test('explainImuDrift and formatCost use superscript exponents and compute m/s velocity offset', () => {
  const withTruth = makeMockRun({ K: 15, withTruth: true });
  const textWith = explainImuDrift(withTruth);
  assertCleanReaderText(textWith, 'explainImuDrift with truth');
  assert.ok(textWith.includes('m/s'), `expected m/s in: ${textWith}`);

  const withoutTruth = makeMockRun({ K: 15, withTruth: false });
  const textWithout = explainImuDrift(withoutTruth);
  assertCleanReaderText(textWithout, 'explainImuDrift without truth');
  assert.ok(!textWithout.includes('m/s'));

  assert.equal(formatCost(7.83e9), '7.83 × 10⁹');
  assert.equal(formatCost(127.456), '127.46');
});

test('dat-cham handles run.restart (null/missing unchanged; object adds restart sentence)', () => {
  const runNoRestart = makeMockRun({ K: 10, restart: null });
  const descNone = describeFrame({ step: 'dat-cham' }, runNoRestart, stepsById);
  assertCleanReaderText(descNone.text, 'dat-cham no restart');
  assert.ok(!descNone.text.includes('thử 4 hướng'));

  const runMissing = makeMockRun({ K: 10 });
  delete runMissing.restart;
  const descMissing = describeFrame({ step: 'dat-cham' }, runMissing, stepsById);
  assert.equal(descMissing.text, descNone.text);

  const runRestart = makeMockRun({ K: 10, restart: { theta: Math.PI / 2, tried: 4 } });
  const descRestart = describeFrame({ step: 'dat-cham' }, runRestart, stepsById);
  assertCleanReaderText(descRestart.text, 'dat-cham with restart');
  assert.ok(descRestart.text.includes('4 hướng'));
  assert.ok(descRestart.text.includes('90.0 độ'));
});

test('computeGpsResiduals maps gps.node cleanly when GPS has a gap (M < K)', () => {
  const iterState = { x: [0, 10, 20, 30, 40], y: [0, 0, 0, 0, 0] };
  const gps = { t: [0, 0.5, 2.0], x: [0, 11, 43], y: [0, 0, 0], node: [0, 1, 4] };
  const res = computeGpsResiduals(iterState, gps);
  assert.equal(res.lengths.length, 3);
  assert.equal(res.lengths[0], 0);
  assert.equal(res.lengths[1], 1);
  assert.equal(res.lengths[2], 3);
  assert.equal(res.top3[0].dotIndex, 4);
  assert.equal(res.top3[0].label, 5);
});

test('stored sample run: numerical checks for interval 3, iter 0 vs final residuals, and worst error', (t) => {
  if (!fs.existsSync(SAMPLE_RUN_PATH)) {
    t.skip('web/sample/run.json not generated yet');
    return;
  }
  const sampleRun = JSON.parse(fs.readFileSync(SAMPLE_RUN_PATH, 'utf8'));
  const frames = buildFrames(sampleRun);
  assert.ok(frames.length >= 10);

  // Every frame produces clean 1-based text without undefined, NaN, #0, GPS 0, or 10^
  for (const frame of frames) {
    const desc = describeFrame(frame, sampleRun, stepsById);
    assertCleanReaderText(desc.title, `sample ${frame.step}`);
    assertCleanReaderText(desc.text, `sample ${frame.step}`);
    assertCleanReaderText(desc.badge, `sample ${frame.step}`);
  }

  // Finding 1 regression: interval index 2 (3rd interval, GPS 3 -> GPS 4)
  // accelOffsetMag is small (~0.03 m), while totalDist including v_k*T is ~3-5 m (not 0.03 m!)
  const pred2 = computeIntervalPrediction(sampleRun, 2);
  assert.ok(pred2 !== null);
  assert.equal(pred2.stepsCount, 25);
  assert.equal(pred2.sampleCount, 26);
  assert.ok(pred2.accelOffsetMag < 0.2, `expected small accelOffsetMag, got ${pred2.accelOffsetMag}`);
  assert.ok(pred2.totalDist > 1.0, `expected totalDist > 1 m with starting velocity, got ${pred2.totalDist}`);
  assert.ok(pred2.constDist > 1.0, `expected constDist > 1 m, got ${pred2.constDist}`);
  const gop2Desc = describeFrame({ step: 'gop-imu', interval: 2, intervalEnd: 2 }, sampleRun, stepsById);
  assert.ok(gop2Desc.text.includes('GPS 3 tới GPS 4'), `expected 1-based GPS 3 tới GPS 4: ${gop2Desc.text}`);
  assert.ok(gop2Desc.text.includes('lệch thêm'), `expected accel-offset phrasing: ${gop2Desc.text}`);

  // Finding 2 regression: iteration 0 has all GPS residuals = 0 and large IMU residuals;
  // final iteration has small IMU residuals and moderate GPS residuals
  const iter0 = sampleRun.iterations[0];
  const iterLast = sampleRun.iterations[sampleRun.iterations.length - 1];
  assert.ok(Array.isArray(iter0.vx) && iter0.vx.length === sampleRun.gps.t.length);
  assert.ok(Array.isArray(iter0.vy) && iter0.vy.length === sampleRun.gps.t.length);

  const res0 = chooseDominantResiduals(iter0, sampleRun);
  assert.equal(res0.allGpsZero, true, 'at iter 0 dots sit on GPS so GPS residuals must be 0');
  assert.equal(res0.dominant, 'imu', 'at iter 0 IMU residuals dominate');
  assert.ok(res0.imu.maxDist > 1.0, `expected large IMU residual at iter 0, got ${res0.imu.maxDist}`);

  const resLast = chooseDominantResiduals(iterLast, sampleRun);
  assert.ok(
    resLast.imu.maxDist < 0.25,
    `expected small IMU residual at final iteration, got ${resLast.imu.maxDist}`,
  );
  assert.ok(
    resLast.imu.maxDist < res0.imu.maxDist * 0.1,
    'IMU residuals must drop sharply by final iteration',
  );

  // Finding 4 regression: worst error point matches real error range (0 < err < 5 m)
  const worst = findWorstErrorPoint(sampleRun);
  assert.ok(worst !== null && worst.err > 0 && worst.err < 5);

  assertCleanReaderText(summarizeResult(sampleRun), 'sample summary');
  const driftNote = explainImuDrift(sampleRun);
  assertCleanReaderText(driftNote, 'sample driftNote');
  assert.ok(driftNote.includes('m/s'));
});
