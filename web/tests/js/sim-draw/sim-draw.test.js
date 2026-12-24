import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  formatPower10,
  formatFilterLabel,
  niceLinearTicks,
  niceLogTicks,
  makeScaleLinear,
  makeScaleLog,
  findIndexAtTime,
  interpolateAtTime,
  interpolateAngleAtTime,
  computeSignalRange,
  computeErrorCap,
  computeBounds2D,
  convertOffsetsToDisplay,
  isInGap,
  findNearestGpsReading,
  getRunDuration,
  VIEW_PRESETS_3D,
  project3D,
  fitProjection3D,
  createClock,
} from '../../../static/js/sim/draw/core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');

function loadSampleRun() {
  const candidates = [
    path.join(REPO_ROOT, 'web/sample/sim/baseline.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  }
  // Fallback synthetic run with 600 buckets and 121 GPS nodes
  const t = Array.from({ length: 121 }, (_, i) => i * 0.5);
  return {
    truth: { t, x: t.map((s) => 40 * Math.sin(s / 10)), y: t.map((s) => 20 * Math.sin(s / 5)), theta: t.map(() => 0) },
    gps: { t, x: t.map((s) => 40 * Math.sin(s / 10)), y: t.map((s) => 20 * Math.sin(s / 5)) },
    estimate: { t, x: t.map((s) => 40 * Math.sin(s / 10)), y: t.map((s) => 20 * Math.sin(s / 5)), theta: t.map(() => 0), sigma_x: t.map(() => 0.3), sigma_y: t.map(() => 0.3) },
    imu_only: { t, x: t.map((s) => s * 100), y: t.map((s) => -s * 50) },
    signals: { t, ax: { low: t.map(() => -1), high: t.map(() => 1), used: t.map(() => 0), true: t.map(() => 0) } },
    errors: { t, fused: t.map(() => 0.4), gps_only: t.map(() => 2.5), imu_only: t.map((s) => s * 10) },
  };
}

const exampleRun = loadSampleRun();

test('scales, ticks, and superscript log labels', () => {
  const lin = makeScaleLinear(0, 100, 10, 210);
  assert.equal(lin(0), 10);
  assert.equal(lin(50), 110);
  assert.equal(lin(100), 210);

  const ticks = niceLinearTicks(0, 60, 5);
  assert.ok(ticks.length >= 4 && ticks[0] >= 0 && ticks[ticks.length - 1] <= 60);

  const logInfo = niceLogTicks(127, 7.8e9);
  assert.equal(logInfo.eMin, 2);
  assert.equal(logInfo.eMax, 10);
  assert.equal(formatPower10(9), '10⁹');
  assert.equal(formatPower10(-3), '10⁻³');

  const logS = makeScaleLog(2, 10, 200, 0);
  assert.ok(Math.abs(logS(100) - 200) < 1e-9);
  assert.ok(Math.abs(logS(1e10) - 0) < 1e-9);

  // Filter labels match sim_parameters.json choices
  assert.equal(formatFilterLabel({ filter_type: 'none' }), 'Không lọc');
  assert.equal(formatFilterLabel({ filter_type: 'butterworth', filter_cutoff_hz: 5 }), 'Lọc: Butterworth (5 Hz)');
  assert.equal(formatFilterLabel({ filter_type: 'fir', filter_cutoff_hz: 6 }), 'Lọc: FIR (6 Hz)');
  assert.equal(formatFilterLabel({ filter_type: 'moving_average', filter_window: 5 }), 'Lọc: Trung bình trượt (5 mẫu)');
});

test('buckets / time search, interpolation, and angle wrapping', () => {
  const t = [0, 1, 2, 3];
  const v = [10, 20, 30, 40];
  assert.equal(findIndexAtTime(t, -1), 0);
  assert.equal(findIndexAtTime(t, 0), 0);
  assert.equal(findIndexAtTime(t, 1.5), 1);
  assert.equal(findIndexAtTime(t, 10), 3);

  assert.equal(interpolateAtTime(t, v, 1.5), 25);
  assert.equal(interpolateAtTime(t, v, 0), 10);

  // Angle wrapping across +/- pi
  const a = [Math.PI - 0.1, -Math.PI + 0.1];
  const mid = interpolateAngleAtTime([0, 1], a, 0.5);
  assert.ok(Math.abs(Math.abs(mid) - Math.PI) < 1e-9, `expected near pi, got ${mid}`);

  // Signal bucket min/max range & error cap
  const sigRange = computeSignalRange(exampleRun.signals.ax);
  assert.ok(sigRange.yMax > sigRange.yMin);
  const errCap = computeErrorCap(exampleRun.errors);
  assert.ok(errCap > 0 && errCap < 50, `error cap should exclude huge IMU drift, got ${errCap}`);
});

test('project3D and fitProjection3D fill frame cleanly for top, side, and tilt presets', () => {
  const base = { cx: 200, cy: 150, scale: 100 };
  const pFloor = project3D(0, 0, 0, { ...VIEW_PRESETS_3D.side, ...base });
  const pTop = project3D(0, 0, 1, { ...VIEW_PRESETS_3D.side, ...base });
  assert.ok(pTop.y < pFloor.y, 'time z=1 must project higher (smaller screen y) than z=0');

  const topA = project3D(1, 0, 0, { ...VIEW_PRESETS_3D.top, ...base });
  const topB = project3D(1, 0, 1, { ...VIEW_PRESETS_3D.top, ...base });
  assert.ok(Math.abs(topA.x - topB.x) < 1e-6 && Math.abs(topA.y - topB.y) < 2, 'top view collapses z');

  // fitProjection3D must keep all 8 box corners inside [0..W, 0..H] and use > 60% of height or width
  const W = 500, H = 320;
  for (const preset of Object.values(VIEW_PRESETS_3D)) {
    const view = fitProjection3D(W, H, preset.yaw, preset.pitch);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const nx of [-1, 1]) for (const ny of [-1, 1]) for (const nz of [0, 1]) {
      const p = project3D(nx, ny, nz, view);
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    assert.ok(minX >= 40 && maxX <= W - 10, `X out of frame: [${minX}, ${maxX}]`);
    assert.ok(minY >= 15 && maxY <= H - 10, `Y out of frame: [${minY}, ${maxY}]`);
    assert.ok((maxY - minY) / H > 0.7 || (maxX - minX) / W > 0.7, '3D box should fill frame');
  }
});

test('computeBounds2D excludes drifted imu_only and runs well under 8 ms', () => {
  const t0 = performance.now();
  let bounds;
  for (let i = 0; i < 100; i++) {
    bounds = computeBounds2D(exampleRun, [{ title: 'pin1', run: exampleRun }]);
  }
  const perCallMs = (performance.now() - t0) / 100;
  assert.ok(perCallMs < 4, `computeBounds2D took ${perCallMs.toFixed(3)} ms per call (target < 4 ms)`);
  assert.ok(bounds.span > 50 && bounds.span < 250, `bounds should fit figure-8 without drifted imu_only, got span=${bounds.span}`);
  assert.equal(getRunDuration(exampleRun), 60);
});

test('createClock starts at end, stays at end across duration changes, plays from 0, and respects prefers-reduced-motion', () => {
  let fakeNow = 0;
  let queued = null;
  const ticks = [];
  const clock = createClock({
    reducedMotion: false,
    now: () => fakeNow,
    raf: (fn) => { queued = fn; return 1; },
    cancelRaf: () => { queued = null; },
    onTick: (t) => ticks.push(t),
  });
  // First setDuration starts at end so all curves render in full colour
  clock.setDuration(60, true);
  assert.equal(clock.time, 60);
  assert.equal(clock.atEnd, true);

  // Changing duration while at end keeps time at the new end
  clock.setDuration(120, true);
  assert.equal(clock.time, 120);
  assert.equal(clock.atEnd, true);

  // Pressing play at the end restarts from 0
  clock.play(2);
  assert.equal(clock.time, 0);
  assert.equal(clock.playing, true);
  fakeNow = 500;
  queued(fakeNow);
  assert.ok(clock.time > 0 && clock.time < 120 && clock.playing);

  // Changing duration mid-run preserves current time
  const midTime = clock.time;
  clock.setDuration(30, true);
  assert.equal(clock.time, midTime);
  clock.pause();
  assert.equal(clock.playing, false);

  // Reduced motion no longer jumps to the end: playback is stepped for everyone
  const rmClock = createClock({ reducedMotion: true, raf: () => 1, cancelRaf: () => {} });
  rmClock.setDuration(60, false);
  rmClock.play(1);
  assert.equal(rmClock.time, 0);
  assert.equal(rmClock.playing, true);
  rmClock.pause();
});

test('createClock plays in steps: 1 step = 1 s of data shown for 1 s / speed, last step lands on the end', () => {
  for (const speed of [0.5, 1, 2, 4, 8]) {
    for (const reducedMotion of [false, true]) {
      let fakeNow = 0;
      let queued = null;
      const ticks = [];
      const clock = createClock({
        reducedMotion,
        now: () => fakeNow,
        raf: (fn) => { queued = fn; return 1; },
        cancelRaf: () => { queued = null; },
        onTick: (t) => ticks.push(t),
      });
      clock.setDuration(3.5, false);       // 3 whole steps, then the fractional end
      clock.play(speed);
      const stepMs = 1000 / speed;
      const seen = [];
      for (let i = 0; i < 10 && clock.playing; i++) {
        fakeNow += stepMs / 2; queued(fakeNow);          // half a step: nothing moves
        assert.equal(clock.time, seen.length ? seen[seen.length - 1] : 0);
        fakeNow += stepMs / 2; queued(fakeNow);          // full step: exactly +1 s of data
        seen.push(clock.time);
      }
      assert.deepEqual(seen, [1, 2, 3, 3.5], `speed ${speed} reducedMotion ${reducedMotion}`);
      assert.equal(clock.playing, false);
      assert.equal(clock.atEnd, true);
    }
  }
});

test('createClock step(dir) moves one whole second, pauses playback, and stays inside the run', () => {
  let queued = null;
  const clock = createClock({ now: () => 0, raf: (fn) => { queued = fn; return 1; }, cancelRaf: () => { queued = null; } });
  clock.setDuration(10, false);
  clock.setTime(2.4);
  clock.play(1);
  clock.step(1);
  assert.equal(clock.playing, false);
  assert.equal(clock.time, 3);
  clock.step(-1);
  assert.equal(clock.time, 2);
  clock.setTime(0);
  clock.step(-1);
  assert.equal(clock.time, 0);
  clock.setTime(9.5);
  clock.step(1);
  assert.equal(clock.time, 10);
  assert.equal(clock.atEnd, true);
  clock.step(1);
  assert.equal(clock.time, 10);
});

test('createViews raises internal runSerial on different runs (same request & lengths) so every chart redraws, and skips static redraws on same-run playback', async () => {
  const drawCounts = new Map();
  class StubCanvasCtx {
    constructor(canvas) { this.canvas = canvas; }
    setTransform() {}
    clearRect() { drawCounts.set(this.canvas, (drawCounts.get(this.canvas) || 0) + 1); }
    save() {} restore() {} beginPath() {} closePath() {} rect() {} clip() {}
    moveTo() {} lineTo() {} arc() {} ellipse() {} stroke() {} fill() {} fillRect() {}
    fillText() {} setLineDash() {}
  }
  class StubEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = '';
      this.textContent = '';
      this.children = [];
      this.style = {};
      this.width = 0;
      this.height = 0;
      this.hidden = false;
      this.attrs = {};
      this.classList = { add() {}, toggle() {} };
    }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(n) { this.children.push(n); return n; }
    replaceChildren(...nodes) { this.children = [...nodes]; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    addEventListener() {} removeEventListener() {}
    getBoundingClientRect() { return { width: 480, height: 220, left: 0, top: 0 }; }
    getContext() { return new StubCanvasCtx(this); }
  }
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const rafQueue = [];
  globalThis.document = { createElement: (tag) => new StubEl(tag) };
  globalThis.window = { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
  globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
  globalThis.cancelAnimationFrame = () => {};
  const flushRaf = () => {
    while (rafQueue.length > 0) rafQueue.shift()(performance.now());
  };

  try {
    const { createViews } = await import('../../../static/js/sim/draw/index.js');
    const mapHost = new StubEl('div');
    const spaceHost = new StubEl('div');
    const chartsHost = new StubEl('div');
    const views = createViews({ map: mapHost, space: spaceHost, charts: chartsHost });

    const panels = chartsHost.children[0].children; // 6 chart panels
    const getReadout = (idx) => panels[idx].children[0].children[1].textContent;
    const getSr = (idx) => panels[idx].children[3].textContent;
    const chartCanvases = panels.map((p) => p.children[2].children[0]);

    const loadOrSynth = (name, override) => {
      const p = path.join(REPO_ROOT, 'web/sample/sim', `${name}.json`);
      if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
      return { ...exampleRun, request: 0, ...override };
    };
    const baseline = loadOrSynth('baseline', {});
    const tinGpsQua = loadOrSynth('tin-gps-qua', {
      iterations: baseline.iterations.map((it, i) => ({ ...it, cost: i === baseline.iterations.length - 1 ? 3143.6 : it.cost })),
    });
    const khongLoc = loadOrSynth('khong-loc', { params: { ...baseline.params, filter_type: 'none' } });
    // Sanity check: both have request 0 and same iteration length
    assert.equal(baseline.request, tinGpsQua.request);
    assert.equal(baseline.iterations.length, tinGpsQua.iterations.length);

    const levelsA = [{ factor: 1, fused: { mean: 0.4, p10: 0.3, p90: 0.5 }, gps_only: { mean: 3.0, p10: 2.8, p90: 3.2 } }];
    const levelsB = [{ factor: 1, fused: { mean: 0.4, p10: 0.3, p90: 0.5 }, gps_only: { mean: 3.0, p10: 2.8, p90: 3.2 } }];

    // 1. First run
    views.setRun(baseline, { pinned: [], keepTime: true });
    views.setNoiseCurve(levelsA, 'gps');
    flushRaf();
    for (let i = 0; i < 6; i++) assert.equal(drawCounts.get(chartCanvases[i]), 1, `chart ${i + 1} initial draw`);
    assert.match(getReadout(1), /Butterworth/);
    assert.match(getReadout(4), /127\.2/);

    // 2. Same run during playback (time changes, same runSerial & noiseSerial): static Charts 2, 5, 6 MUST NOT redraw
    views.setTime(10); flushRaf();
    views.setTime(25); flushRaf();
    views.setTime(40); flushRaf();
    assert.equal(drawCounts.get(chartCanvases[1]), 1, 'Chart 2 stays cached during same-run playback');
    assert.equal(drawCounts.get(chartCanvases[4]), 1, 'Chart 5 stays cached during same-run playback');
    assert.equal(drawCounts.get(chartCanvases[5]), 1, 'Chart 6 stays cached during same-run playback');

    // 3. Different run with SAME request (0) and SAME lengths + different noiseLevels -> EVERY chart redraws
    const before = chartCanvases.map((c) => drawCounts.get(c));
    views.setRun(tinGpsQua, { pinned: [], keepTime: true });
    views.setNoiseCurve(levelsB, 'gps');
    flushRaf();
    for (let i = 0; i < 6; i++) {
      assert.equal(drawCounts.get(chartCanvases[i]), before[i] + 1, `chart ${i + 1} must redraw on new run/noise serial`);
    }
    assert.match(getReadout(4), /3143\.6/);
    assert.match(getSr(4), /3143\.6/);

    // 4. Switch to khong-loc (also request 0) -> Chart 2 redraws and shows Không lọc
    views.setRun(khongLoc, { pinned: [{ title: 'Ghim 1', run: baseline }], keepTime: true });
    flushRaf();
    assert.equal(getReadout(1), 'Không lọc');
    assert.match(getSr(1), /Không lọc/);

    views.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

test('Part B pure helpers: convertOffsetsToDisplay, isInGap, findNearestGpsReading, and null gps_only error cap', () => {
  assert.equal(convertOffsetsToDisplay(null), null);
  assert.equal(convertOffsetsToDisplay({ true: { ax: 0.1, ay: 0, gyro: 0 }, est: null, sigma: null }), null);

  const rows = convertOffsetsToDisplay({
    true: { ax: 15e-3 * 9.81, ay: -10e-3 * 9.81, gyro: (0.25 * Math.PI) / 180 },
    est: { ax: 14.5e-3 * 9.81, ay: -9.8e-3 * 9.81, gyro: (0.24 * Math.PI) / 180 },
    sigma: { ax: 1e-3 * 9.81, ay: 1e-3 * 9.81, gyro: (0.01 * Math.PI) / 180 },
  });
  assert.equal(rows.length, 3);
  assert.ok(Math.abs(rows[0].trueVal - 15) < 1e-9 && rows[0].unit === 'mg');
  assert.ok(Math.abs(rows[1].trueVal - -10) < 1e-9 && rows[1].unit === 'mg');
  assert.ok(Math.abs(rows[2].trueVal - 0.25) < 1e-9 && rows[2].unit === '°/s');

  const gap = { start: 20, end: 35 };
  assert.equal(isInGap(19.5, gap), false);
  assert.equal(isInGap(20, gap), true);
  assert.equal(isInGap(35, gap), true);
  assert.equal(isInGap(35.5, gap), false);
  assert.equal(isInGap(25, null), false);

  const gps = { t: [0, 10], x: [0, 50], y: [0, 0], node: [0, 20], wrong: [false, true], weight: [1.0, 0.18] };
  const hit = findNearestGpsReading(gps, (x) => x * 2, (y) => y, 98, 3, 14);
  assert.ok(hit && hit.index === 1 && hit.wrong === true && hit.node === 20);
  assert.ok(Math.abs(hit.weight - 0.18) < 1e-9);
  assert.equal(findNearestGpsReading(gps, (x) => x * 2, (y) => y, 500, 500, 14), null);

  const cap = computeErrorCap({ fused: [0.2, 0.5], gps_only: [2.0, null, 3.0], imu_only: [1, 50] });
  assert.ok(Number.isFinite(cap) && cap > 3 && cap < 15);
});

test('Part B createViews: Chart 7 visibility, gps M < K with node/wrong/weight, gap & null errors, Chart 6 stays last child of grid', async () => {
  class StubCanvasCtx {
    setTransform() {} clearRect() {} save() {} restore() {} beginPath() {} closePath() {}
    rect() {} clip() {} moveTo() {} lineTo() {} arc() {} ellipse() {} stroke() {} fill() {}
    fillRect() {} fillText() {} setLineDash() {}
  }
  class StubEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = '';
      this.textContent = '';
      this.children = [];
      this.style = {};
      this.width = 0;
      this.height = 0;
      this.hidden = false;
      this.attrs = {};
      this.parentElement = null;
      this.classList = { add() {}, toggle() {} };
    }
    append(...nodes) { for (const n of nodes) { n.parentElement = this; this.children.push(n); } }
    appendChild(n) { n.parentElement = this; this.children.push(n); return n; }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    addEventListener() {} removeEventListener() {}
    getBoundingClientRect() { return { width: 520, height: 220, left: 0, top: 0 }; }
    getContext() { return new StubCanvasCtx(); }
  }
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const rafQueue = [];
  globalThis.document = { createElement: (tag) => new StubEl(tag) };
  globalThis.window = { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
  globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
  globalThis.cancelAnimationFrame = () => {};
  const flushRaf = () => { while (rafQueue.length > 0) rafQueue.shift()(performance.now()); };

  try {
    const { createViews } = await import('../../../static/js/sim/draw/index.js');
    const mapHost = new StubEl('div');
    const spaceHost = new StubEl('div');
    const chartsHost = new StubEl('div');
    const views = createViews({ map: mapHost, space: spaceHost, charts: chartsHost });

    const grid = chartsHost.children[0];
    const chart7Panel = chartsHost.children[1];
    assert.equal(grid.children.length, 6, 'Chart 6 must remain the 6th and last child of .sd-charts-grid');

    // Part A run (no offset estimated): Chart 7 stays hidden
    views.setRun(exampleRun, { keepTime: true });
    flushRaf();
    assert.equal(chart7Panel.hidden, true);

    // Part B run: M < K gps readings with gap [20, 35], wrong & weight, null errors.gps_only, and estimated offsets
    const K = exampleRun.estimate.t.length;
    const keepIdx = [];
    for (let i = 0; i < K; i++) {
      const ti = exampleRun.estimate.t[i];
      if (ti < 20 || ti > 35) keepIdx.push(i);
    }
    const partBRun = {
      ...exampleRun,
      request: 1,
      gap: { start: 20, end: 35 },
      gps: {
        t: keepIdx.map((i) => exampleRun.gps.t[i]),
        x: keepIdx.map((i) => exampleRun.gps.x[i] + (i === 5 ? 25 : 0)),
        y: keepIdx.map((i) => exampleRun.gps.y[i]),
        node: keepIdx,
        wrong: keepIdx.map((i) => i === 5),
        weight: keepIdx.map((i) => (i === 5 ? 0.15 : 1.0)),
      },
      errors: {
        ...exampleRun.errors,
        gps_only: exampleRun.errors.t.map((ti, i) => (ti >= 20 && ti <= 35 ? null : exampleRun.errors.gps_only[i])),
      },
      offset: {
        true: { ax: 15e-3 * 9.81, ay: -10e-3 * 9.81, gyro: (0.25 * Math.PI) / 180 },
        est: { ax: 14.6e-3 * 9.81, ay: -10.2e-3 * 9.81, gyro: (0.245 * Math.PI) / 180 },
        sigma: { ax: 0.8e-3 * 9.81, ay: 0.8e-3 * 9.81, gyro: (0.012 * Math.PI) / 180 },
      },
    };
    assert.ok(partBRun.gps.t.length < partBRun.estimate.t.length, 'M < K');

    views.setRun(partBRun, { keepTime: true });
    views.setTime(27); // inside the gap -> Chart 3 readout should say GPS=mất
    flushRaf();
    assert.equal(chart7Panel.hidden, false, 'Chart 7 must show when offsets are estimated');
    const c3Readout = grid.children[2].children[0].children[1].textContent;
    assert.match(c3Readout, /GPS=mất/);
    const c7Sr = chart7Panel.children[3].textContent;
    assert.match(c7Sr, /mg/);
    assert.match(c7Sr, /°\/s/);

    // Switch back to Part A run -> Chart 7 hides again
    views.setRun(exampleRun, { keepTime: true });
    flushRaf();
    assert.equal(chart7Panel.hidden, true);
    views.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

test('Part C (reference: true): honest labels ("Đường tham chiếu (GPS chính xác)"), no true signals/offsets, no wrong-reading marks, clean switch back to 2D', async () => {
  const drawnTexts = [];
  const drawnRedRings = [];
  class StubCanvasCtx {
    constructor() { this.strokeStyle = ''; }
    setTransform() {} clearRect() {} save() {} restore() {} beginPath() {} closePath() {}
    rect() {} clip() {} moveTo() {} lineTo() {} ellipse() {} stroke() {} fill() {}
    fillRect() {} setLineDash() {}
    fillText(t) { drawnTexts.push(String(t)); }
    arc(x, y, r) { if (this.strokeStyle === '#a12622' && r >= 4.5) drawnRedRings.push(r); }
  }
  class StubEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = '';
      this.textContent = '';
      this.children = [];
      this.style = {};
      this.width = 0;
      this.height = 0;
      this.hidden = false;
      this.attrs = {};
      this.parentElement = null;
      this.classList = { add() {}, toggle() {} };
    }
    append(...nodes) { for (const n of nodes) { n.parentElement = this; this.children.push(n); } }
    appendChild(n) { n.parentElement = this; this.children.push(n); return n; }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    addEventListener() {} removeEventListener() {}
    getBoundingClientRect() { return { width: 520, height: 220, left: 0, top: 0 }; }
    getContext() { return new StubCanvasCtx(); }
  }
  const collectText = (el) => {
    let out = el.textContent || '';
    for (const c of el.children || []) out += ' ' + collectText(c);
    return out;
  };
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const rafQueue = [];
  globalThis.document = { createElement: (tag) => new StubEl(tag) };
  globalThis.window = { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
  globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
  globalThis.cancelAnimationFrame = () => {};
  const flushRaf = () => { while (rafQueue.length > 0) rafQueue.shift()(performance.now()); };

  try {
    const { createViews } = await import('../../../static/js/sim/draw/index.js');
    const mapHost = new StubEl('div');
    const spaceHost = new StubEl('div');
    const chartsHost = new StubEl('div');
    const views = createViews({ map: mapHost, space: spaceHost, charts: chartsHost });

    const realRun = {
      ...exampleRun,
      reference: true,
      request: 1,
      signals: {
        t: exampleRun.signals.t,
        true_reason: 'unknown',
        ax: { ...exampleRun.signals.ax, true: null },
        ay: { ...exampleRun.signals.ay, true: null },
        gyro: { ...exampleRun.signals.gyro, true: null },
      },
      gps: {
        ...exampleRun.gps,
        // Even if wrong were accidentally present, reference:true must not draw wrong-reading marks
        wrong: exampleRun.gps.t.map((_, i) => i === 2),
      },
      offset: {
        true: null,
        est: { ax: -0.06, ay: 0.14, gyro: 0.001 },
        sigma: { ax: 0.01, ay: 0.01, gyro: 0.0002 },
      },
    };

    views.setRun(realRun, { pinned: [{ title: 'Cửa sổ 0 s', run: realRun }], keepTime: true });
    flushRaf();

    const mapText = collectText(mapHost);
    const spaceText = collectText(spaceHost);
    const grid = chartsHost.children[0];
    const chart7Panel = chartsHost.children[1];
    const c1Text = collectText(grid.children[0]);
    const c3Text = collectText(grid.children[2]);
    const c4Text = collectText(grid.children[3]);
    const c7Text = collectText(chart7Panel);

    // 1. Exact reference path label everywhere, never "Đường thật"
    assert.match(mapText, /Đường tham chiếu \(GPS chính xác\)/);
    assert.doesNotMatch(mapText, /Đường thật/);
    assert.doesNotMatch(mapText, /GPS báo sai/);
    assert.match(spaceText, /Đường tham chiếu \(GPS chính xác\)/);
    assert.doesNotMatch(spaceText, /Đường thật/);
    assert.doesNotMatch(spaceText, /GPS báo sai/);
    assert.match(c3Text, /Đường tham chiếu \(GPS chính xác\)/);
    assert.match(c4Text, /Đường tham chiếu \(GPS chính xác\)/);

    // 2. No true signals in Chart 1
    assert.doesNotMatch(c1Text, /Thật \(nét đứt\)/);

    // 3. Chart 6 (simulation-only noise sweep) is hidden under reference:true with no phantom sweep prompt;
    //    Chart 7 shows offsets found only, no "Giá trị thật"
    const c6Panel = grid.children[5];
    assert.equal(c6Panel.hidden, true, 'Chart 6 must be hidden in reference mode');
    assert.doesNotMatch(collectText(c6Panel), /Chưa chạy quét|Tính đường sai số/);
    assert.equal(chart7Panel.hidden, false);
    assert.match(c7Text, /Phần lệch không đổi mà thuật toán tìm ra/);
    assert.doesNotMatch(c7Text, /Giá trị thật/);
    assert.ok(!drawnTexts.some((t) => /• thật /.test(t)), 'Chart 7 canvas must not print true offset value');
    assert.equal(drawnRedRings.length, 0, 'No wrong-reading red rings in reference mode');

    // 4. Also verify coder-1's exact real_answer_synthetic.json fixture renders cleanly in reference mode
    const syntheticFixturePath = path.resolve(REPO_ROOT, 'data/tests/real_answer_synthetic.json');
    if (fs.existsSync(syntheticFixturePath)) {
      const realFixture = JSON.parse(fs.readFileSync(syntheticFixturePath, 'utf8'));
      drawnTexts.length = 0;
      drawnRedRings.length = 0;
      views.setRun(realFixture, { pinned: [], keepTime: false });
      flushRaf();
      assert.match(collectText(mapHost), /Đường tham chiếu \(GPS chính xác\)/);
      assert.doesNotMatch(collectText(mapHost), /Đường thật/);
      assert.equal(c6Panel.hidden, true, 'Chart 6 must stay hidden on real_answer_synthetic.json');
      assert.equal(chart7Panel.hidden, false);
      assert.doesNotMatch(collectText(chart7Panel), /Giá trị thật/);
      assert.equal(drawnRedRings.length, 0);
    }

    // 5. Switch back to normal simulated 2D run -> restores "Đường thật", "Thật (nét đứt)", and visible Chart 6
    views.setRun(exampleRun, { keepTime: true });
    flushRaf();
    assert.match(collectText(mapHost), /Đường thật/);
    assert.match(collectText(spaceHost), /Đường thật/);
    assert.match(collectText(grid.children[0]), /Thật \(nét đứt\)/);
    assert.equal(c6Panel.hidden, false, 'Chart 6 must be restored when leaving reference mode');
    assert.match(collectText(c6Panel), /Chưa chạy quét/);

    views.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});
