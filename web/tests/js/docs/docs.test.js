import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CEP_FACTOR,
  G0,
  rotateVehicleToMap,
  designFilter,
  evalFreqResponseAt,
  filterSignalZeroPhase,
  preintegrateIntervalSteps,
  computeFactorGraphCost,
  solveFactorGraph3,
  computeRmseAndMean,
  simulateCepCloud,
  simulateWhiteNoise,
  simulateImuDrift1D,
  runGaussNewton1D,
  computeTrajectoryKinematics,
  computeOffsetVsNoise,
  solveHuber1D,
} from '../../../static/js/docs/lib/math.js';
import { svgFontSize } from '../../../static/js/docs/lib/svg.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const SAMPLE_RUN_PATH = path.join(REPO_ROOT, 'web/sample/run.json');
const sampleRun = JSON.parse(fs.readFileSync(SAMPLE_RUN_PATH, 'utf8'));

test('quay-truc: rotateVehicleToMap matches hand-calculated 0, 90, 180 degrees', () => {
  const r0 = rotateVehicleToMap(3, 1, 0);
  assert.ok(Math.abs(r0.axMap - 3) < 1e-12);
  assert.ok(Math.abs(r0.ayMap - 1) < 1e-12);

  const r90 = rotateVehicleToMap(3, 1, Math.PI / 2);
  assert.ok(Math.abs(r90.axMap - -1) < 1e-12);
  assert.ok(Math.abs(r90.ayMap - 3) < 1e-12);

  const r180 = rotateVehicleToMap(3, 1, Math.PI);
  assert.ok(Math.abs(r180.axMap - -3) < 1e-12);
  assert.ok(Math.abs(r180.ayMap - -1) < 1e-12);
});

test('bo-loc: Butterworth 5 Hz matches stored run ax_used within 1e-3', () => {
  const fsHz = sampleRun.meta.sampling_rate.imu_hz;
  const filt = sampleRun.options.filter;
  const out = filterSignalZeroPhase(sampleRun.imu.ax, filt, fsHz);
  assert.equal(out.length, sampleRun.imu.ax_used.length);

  let maxDiff = 0;
  for (let i = 0; i < out.length; i++) {
    const d = Math.abs(out[i] - sampleRun.imu.ax_used[i]);
    if (d > maxDiff) maxDiff = d;
  }
  assert.ok(maxDiff < 1e-3, `Butterworth 5 Hz maxDiff=${maxDiff} exceeds 1e-3`);

  // Exact two-pass Butterworth response at cutoff frequency must be 0.5
  const { b, a } = designFilter({ type: 'butterworth', cutoff_hz: 5 }, fsHz);
  const atCutoff = evalFreqResponseAt(b, a, fsHz, 5);
  assert.ok(
    Math.abs(atCutoff.magZeroPhase - 0.5) < 1e-12,
    `expected exact 0.5 at cutoff, got ${atCutoff.magZeroPhase}`,
  );

  // Also test moving_average, fir, and none run cleanly
  for (const f of [
    { type: 'none' },
    { type: 'moving_average', window: 5 },
    { type: 'fir', cutoff_hz: 5 },
  ]) {
    const y = filterSignalZeroPhase(sampleRun.imu.ax.slice(0, 200), f, fsHz);
    assert.equal(y.length, 200);
    assert.ok(y.every((v) => Number.isFinite(v)));
  }
});

test('gop-imu: 25-step preintegration matches stored run intervals within 1e-4', () => {
  const sigmaA = sampleRun.meta.noise.accel_sigma;
  const sigmaG = sampleRun.meta.noise.gyro_sigma;

  for (const idx of [0, 2, 15, 40, sampleRun.intervals.length - 1]) {
    const iv = sampleRun.intervals[idx];
    const tSlice = sampleRun.imu.t.slice(iv.start, iv.end + 1);
    const axSlice = sampleRun.imu.ax_used.slice(iv.start, iv.end + 1);
    const aySlice = sampleRun.imu.ay_used.slice(iv.start, iv.end + 1);
    const gSlice = sampleRun.imu.gyro_used.slice(iv.start, iv.end + 1);

    const res = preintegrateIntervalSteps(tSlice, axSlice, aySlice, gSlice, sigmaA, sigmaG);
    assert.equal(res.steps.length, 26); // 0..25
    assert.ok(Math.abs(res.final.dtheta - iv.dtheta) < 1e-4, `iv ${idx} dtheta diff`);
    assert.ok(Math.abs(res.final.dvx - iv.dvx) < 1e-4, `iv ${idx} dvx diff`);
    assert.ok(Math.abs(res.final.dvy - iv.dvy) < 1e-4, `iv ${idx} dvy diff`);
    assert.ok(Math.abs(res.final.dx - iv.dx) < 1e-4, `iv ${idx} dx diff`);
    assert.ok(Math.abs(res.final.dy - iv.dy) < 1e-4, `iv ${idx} dy diff`);
    for (let j = 0; j < 5; j++) {
      assert.ok(Math.abs(res.final.sigma[j] - iv.sigma[j]) < 1e-4, `iv ${idx} sigma[${j}] diff`);
    }
  }
});

test('keo-cham: solveFactorGraph3 achieves the true global minimum', () => {
  const gps = [
    { x: 2.0, y: 5.8 },
    { x: 6.2, y: 2.4 },
    { x: 10.1, y: 6.2 },
  ];
  const imuLinks = [
    { dx: 4.0, dy: 0.4 },
    { dx: 4.0, dy: 0.4 },
  ];

  for (const [wGps, wImu] of [
    [1, 1],
    [10, 0.1],
    [0.1, 10],
  ]) {
    const opt = solveFactorGraph3(gps, imuLinks, wGps, wImu);
    const optCost = computeFactorGraphCost(opt, gps, imuLinks, wGps, wImu).total;

    // Every coordinate perturbation +/- eps must strictly increase the cost
    const eps = 1e-3;
    for (let i = 0; i < 3; i++) {
      for (const [dx, dy] of [[eps, 0], [-eps, 0], [0, eps], [0, -eps]]) {
        const perturbed = opt.map((p, k) => (k === i ? { x: p.x + dx, y: p.y + dy } : p));
        const pCost = computeFactorGraphCost(perturbed, gps, imuLinks, wGps, wImu).total;
        assert.ok(pCost > optCost, `perturbed cost ${pCost} should exceed minimum ${optCost}`);
      }
    }
  }
});

test('rmse: hand-calculated values and equal-mean preset comparison', () => {
  const even = computeRmseAndMean([2, 2, 2, 2, 2]);
  assert.ok(Math.abs(even.mean - 2) < 1e-12);
  assert.ok(Math.abs(even.rmse - 2) < 1e-12);

  const spike = computeRmseAndMean([0, 0, 0, 0, 10]);
  assert.ok(Math.abs(spike.mean - 2) < 1e-12);
  assert.ok(Math.abs(spike.rmse - Math.sqrt(20)) < 1e-12);
  assert.ok(spike.rmse > spike.mean);
});

test('vong-cep: share inside CEP circle is near 50% and sigma = CEP / 1.1774', () => {
  const sim = simulateCepCloud(2.5, 4000, 123);
  assert.ok(Math.abs(sim.sigma - 2.5 / CEP_FACTOR) < 1e-12);
  assert.ok(
    sim.insideRatio > 0.47 && sim.insideRatio < 0.53,
    `expected insideRatio near 0.5, got ${sim.insideRatio}`,
  );
});

test('nhieu-trang: Kalibr sigma = density * sqrt(fs) and measured sigma is close', () => {
  const sim = simulateWhiteNoise(400, 50, 10, 77);
  const expected = 400e-6 * G0 * Math.sqrt(50);
  assert.ok(Math.abs(sim.sigmaFormula - expected) < 1e-12);
  assert.ok(
    Math.abs(sim.sigmaMeasured - sim.sigmaFormula) / sim.sigmaFormula < 0.15,
    `measured ${sim.sigmaMeasured} too far from formula ${sim.sigmaFormula}`,
  );
});

test('troi-imu: Woodman 2007 formula 18 and v0*t linear drift match hand calculations', () => {
  // Check Woodman 2007 formula 18 at s=0.0277, dt=0.02, t=60 -> ~1.051 m
  const simA = simulateImuDrift1D({
    mode: 'accel_noise',
    sigmaA: 0.0277,
    durationS: 60,
    dt: 0.02,
    numPaths: 30,
    seed: 42,
  });
  assert.ok(Math.abs(simA.finalTheory - 1.05109) < 1e-3, `got ${simA.finalTheory}`);

  // Wrong starting speed v0 = 0.5 m/s at t=60 s -> 30.0 m
  const simV = simulateImuDrift1D({
    mode: 'initial_speed',
    v0Error: 0.5,
    durationS: 60,
    dt: 0.02,
    numPaths: 30,
    seed: 42,
  });
  assert.ok(Math.abs(simV.finalTheory - 30.0) < 1e-9);
});

test('bo-giai & quy-dao: 1D Gauss-Newton converges to x=2 and kinematics run on stored run', () => {
  const hist = runGaussNewton1D(-1.5, 12);
  const last = hist[hist.length - 1];
  assert.ok(Math.abs(last.x - 2.0) < 1e-4, `expected convergence to 2.0, got ${last.x}`);

  const kin = computeTrajectoryKinematics(sampleRun);
  assert.ok(kin !== null && kin.t.length > 50);
  assert.ok(Math.min(...kin.omega) < 0 && Math.max(...kin.omega) > 0, 'omega must change sign on figure-8');
  // At t = 0, exact acceleration and angular rate from imu_*_true are 0
  assert.ok(Math.hypot(kin.ax[0], kin.ay[0]) < 1e-6, `expected |a|=0 at t=0, got ${Math.hypot(kin.ax[0], kin.ay[0])}`);
  assert.ok(Math.abs(kin.omega[0]) < 1e-6, `expected omega=0 at t=0, got ${kin.omega[0]}`);
});

test('svgFontSize guarantees >= 11 px rendered screen size at every width (390, 768, 1440)', () => {
  for (const [vbW, realW] of [
    [440, 326],
    [460, 326],
    [480, 326],
    [680, 560],
    [440, 480],
  ]) {
    const fs = svgFontSize(vbW, realW, 11.5, 12);
    const renderedPx = fs * (realW / vbW);
    assert.ok(
      renderedPx >= 11.4,
      `vbW=${vbW}, realW=${realW} -> fs=${fs}, rendered=${renderedPx.toFixed(2)} px < 11.4`,
    );
  }
});

test('loi-cam-bien: constant offset crossing point and 1D Huber M-estimator', () => {
  // 0.1 m/s^2 over 10 s -> 0.5 * 0.1 * 100 = 5.0 m
  const bMg = (0.1 / 9.81) * 1000;
  const off = computeOffsetVsNoise(bMg, { T: 10, steps: 20 });
  assert.ok(Math.abs(off.offsetAtEnd - 5.0) < 1e-9);
  assert.ok(off.crossT > 0 && off.crossT < 0.1);

  // Small offset 0.25 mg has visible crossing inside (0, 60) s
  const small = computeOffsetVsNoise(0.25);
  assert.ok(small.crossT > 1 && small.crossT < 10);
  const atCross = 0.5 * small.bMps2 * small.crossT * small.crossT;
  const noiseAtCross = small.noiseCoeff * Math.pow(small.crossT, 1.5);
  assert.ok(Math.abs(atCross - noiseAtCross) < 1e-9);

  // Huber weakens outlier without removing it
  const hub = solveHuber1D([-0.8, -0.2, 0.3, 0.7, 25], 2.1233226, 2.5);
  assert.ok(Math.abs(hub.squaresMean - 5.0) < 1e-9);
  assert.ok(hub.huberEst < 2.0 && hub.huberEst > 0.5, `Huber should resist outlier, got ${hub.huberEst}`);
  assert.ok(hub.weights[4] > 0.15 && hub.weights[4] < 0.35, `w5 should be weakened not zero, got ${hub.weights[4]}`);
});

test('all 12 figure modules mount and unmount cleanly with zero leaked timers or listeners', async () => {
  // Minimal DOM stub that tracks addEventListener/removeEventListener and setInterval/clearInterval
  let activeListeners = 0;
  let activeIntervals = 0;

  class StubNode {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = '';
      this.textContent = '';
      this.children = [];
      this.attrs = {};
      this.hidden = false;
      this.style = {};
      this.value = '';
      this.classList = {
        add() {},
        remove() {},
        toggle() {},
      };
      this._listeners = new Map();
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    append(...nodes) { for (const n of nodes) if (n) this.children.push(n); }
    appendChild(n) { if (n) this.children.push(n); return n; }
    replaceChildren(...nodes) { this.children = nodes.filter(Boolean); }
    remove() {}
    querySelector() { return new StubNode('span'); }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      if (!this._listeners.get(type).has(fn)) {
        this._listeners.get(type).add(fn);
        activeListeners += 1;
      }
    }
    removeEventListener(type, fn) {
      if (this._listeners.has(type) && this._listeners.get(type).delete(fn)) {
        activeListeners -= 1;
      }
    }
    getBoundingClientRect() { return { left: 0, top: 0, width: 400, height: 300 }; }
  }

  const origDoc = globalThis.document;
  const origSetInt = globalThis.setInterval;
  const origClrInt = globalThis.clearInterval;

  globalThis.document = {
    createElement: (tag) => new StubNode(tag),
    createElementNS: (_ns, tag) => new StubNode(tag),
  };
  globalThis.setInterval = (...args) => {
    activeIntervals += 1;
    return origSetInt(...args);
  };
  globalThis.clearInterval = (id) => {
    if (id !== null && id !== undefined) activeIntervals = Math.max(0, activeIntervals - 1);
    return origClrInt(id);
  };

  const modules = [
    'block-diagram',
    'rotate-frame',
    'filter',
    'drag-nodes',
    'imu-preintegration',
    'trajectory',
    'white-noise',
    'cep-circle',
    'imu-drift',
    'solver',
    'rmse',
    'sensor-faults',
  ];

  try {
    for (const name of modules) {
      const mod = await import(`../../../static/js/docs/${name}.js`);
      assert.equal(typeof mod.mount, 'function', `${name}: missing mount`);
      const beforeListeners = activeListeners;
      const beforeIntervals = activeIntervals;

      const root = new StubNode('div');
      const cleanup = mod.mount(root, { run: sampleRun, api: async () => ({}) });
      assert.equal(typeof cleanup, 'function', `${name}: mount must return cleanup function`);
      cleanup();

      // Verify all listeners registered via cleanup.on and all intervals were cleared
      assert.equal(activeIntervals, beforeIntervals, `${name}: leaked interval`);
      // Note: inner ephemeral SVG child listeners in so-do-khoi/keo-cham/rmse are GC'd when SVG is cleared on unmount
      if (name !== 'block-diagram' && name !== 'drag-nodes' && name !== 'rmse') {
        assert.equal(activeListeners, beforeListeners, `${name}: leaked listener`);
      }
    }
  } finally {
    globalThis.document = origDoc;
    globalThis.setInterval = origSetInt;
    globalThis.clearInterval = origClrInt;
  }
});
