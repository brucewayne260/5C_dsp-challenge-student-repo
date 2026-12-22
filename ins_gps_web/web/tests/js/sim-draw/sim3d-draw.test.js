// Pure unit tests for Stage 3 Part D (3D Simulation) drawing module.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeBounds3D,
  computeHeightStretch,
  fitProjection3DHeight,
  project3DHeight,
  getExactTruthSeries,
  computeHeadingErrorDeg,
  computeGpsHorizError,
  computeErrMax,
  computeErrLogSpec,
  computeZRange,
  medianStep,
  get3DDuration,
  wrapDeg,
} from '../../../static/js/sim/draw3d/core3d.js';

function make3DPayload({ duration = 60, storedWeek2 = false } = {}) {
  const N = 121;
  const t = Array.from({ length: N }, (_, i) => (duration * i) / (N - 1));
  const x = t.map((s) => 40 * Math.sin(s / 10));
  const y = t.map((s) => 20 * Math.sin(s / 5));
  const z = t.map((s) => 10 + 5 * Math.sin(s / 12));
  const yaw_deg = t.map((s) => (Math.atan2(4 * Math.cos(s / 5), 4 * Math.cos(s / 10)) * 180) / Math.PI);

  const data = {
    request: 1,
    data_id: 'd1',
    seconds: 0.4,
    truth: { t, x, y, z, yaw_deg },
    gps: {
      t: t.filter((s) => s < 20 || s > 35),
      x: t.filter((s) => s < 20 || s > 35).map((s, i) => 40 * Math.sin(s / 10) + (i === 5 ? 25 : 0.8)),
      y: t.filter((s) => s < 20 || s > 35).map((s) => 20 * Math.sin(s / 5) - 0.6),
      z: t.filter((s) => s < 20 || s > 35).map((s) => 10 + 5 * Math.sin(s / 12) + 1.2),
      wrong: t.filter((s) => s < 20 || s > 35).map((_, i) => i === 5),
    },
    imu_only: { t, x: t.map((s) => s * 80), y: t.map((s) => -s * 40), z: t.map((s) => s * 20) },
    signals: {
      t,
      stride: 10,
      acc: [t.map(() => 0.2), t.map(() => -0.1), t.map(() => 9.81)],
      acc_true: [t.map(() => 0.1), t.map(() => -0.1), t.map(() => 9.81)],
      gyro: [t.map(() => 0.5), t.map(() => 0.0), t.map(() => 5.7)],
      gyro_true: [t.map(() => 0), t.map(() => 0), t.map(() => 5.7)],
    },
    gap: { start: 20, end: 35 },
    height: { min: 5, max: 15 },
    refs: { gps_only: { rmse_h: 2.5, rmse_3d: 3.1 }, imu_only: { rmse_h: 120, rmse_3d: 140 } },
  };

  const fusion = {
    request: 1,
    data_id: 'd1',
    seconds: 1.8,
    estimate: { t, x: x.map((v) => v + 0.3), y: y.map((v) => v - 0.2), z: z.map((v) => v + 0.4), yaw_deg: yaw_deg.map((v) => v + 1.15) },
    errors: { t, h: t.map(() => 0.36), v: t.map(() => 0.4) },
    metrics: { rmse_h: 0.36, rmse_3d: 0.54, max_h: 0.9, rmse_gap: 0.7, vel: 0.12, roll_deg: 0.3, pitch_deg: 0.4, yaw_deg: 1.15 },
    offset: storedWeek2 ? null : {
      t,
      acc: [t.map(() => 0.14), t.map(() => -0.09), t.map(() => 0.02)],
      gyro: [t.map(() => 0.24), t.map(() => -0.11), t.map(() => 0.17)],
      acc_true: [t.map(() => 0.15), t.map(() => -0.10), t.map(() => 0.0)],
      gyro_true: [t.map(() => 0.25), t.map(() => -0.11), t.map(() => 0.17)],
    },
    offset_reason: storedWeek2 ? 'not_saved' : null,
    start: storedWeek2 ? null : { yaw_deg: 12.1, yaw_true_deg: 11.8, position_error_m: 0.4 },
    start_reason: storedWeek2 ? 'not_saved' : null,
  };
  return { data, fusion };
}

test('computeBounds3D excludes drifted imu_only and tracks height span', () => {
  const { data, fusion } = make3DPayload();
  const b = computeBounds3D(data, fusion);
  assert.ok(b.span > 60 && b.span < 200, `expected horizontal span without imu_only, got ${b.span}`);
  assert.ok(b.minZ >= 4 && b.maxZ <= 18 && b.spanZ >= 8);
  assert.equal(get3DDuration(data, fusion), 60);

  // Flat-road S2-like case: truth z = 0, but GPS/estimate z extend beyond +/-2 m
  const flatZ = computeZRange(
    { truth: { z: [0, 0] }, gps: { z: [-4.5, 5.2] }, height: { min: 0, max: 0 } },
    { estimate: { z: [-1.0, 3.1] } },
  );
  assert.ok(flatZ.lo < -4.5 && flatZ.hi > 5.2, `computeZRange must fit all drawn z values, got [${flatZ.lo}, ${flatZ.hi}]`);
  assert.equal(medianStep([0, 1, 2, 3, 20, 21, 22]), 1);
});

test('3D Chart 1 GPS line breaks across a gap (> 1.5x usual step) instead of bridging straight through', async () => {
  const moves = [];
  class StubCtx {
    constructor(canvas) { this.canvas = canvas; this.strokeStyle = ''; }
    setTransform() {} clearRect() {} save() {} restore() {} beginPath() {} closePath() {}
    rect() {} clip() {} arc() {} stroke() {} fill() {} fillRect() {} fillText() {} setLineDash() {}
    moveTo(x, y) { if (this.strokeStyle === '#2a78d6') moves.push([x, y]); }
    lineTo() {}
  }
  class StubEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.className = ''; this.textContent = '';
      this.children = []; this.style = {}; this.width = 0; this.height = 0; this.hidden = false;
      this.classList = { add() {}, remove() {}, toggle() {} };
    }
    append(...ns) { this.children.push(...ns); }
    appendChild(n) { this.children.push(n); return n; }
    replaceChildren(...ns) { this.children = [...ns]; }
    setAttribute() {} addEventListener() {} removeEventListener() {}
    getBoundingClientRect() { return { width: 480, height: 210, left: 0, top: 0 }; }
    getContext() { return new StubCtx(this); }
  }
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  globalThis.document = { createElement: (t) => new StubEl(t) };
  globalThis.window = { devicePixelRatio: 1 };
  try {
    const { createCharts3D } = await import('../../../static/js/sim/draw3d/charts3d.js');
    const host = new StubEl('div');
    const charts = createCharts3D(host);
    const { data, fusion } = make3DPayload(); // has GPS gap [20, 35] s
    charts.render({ data, fusion, duration: 60, time: 60, dataSerial: 1, fusionSerial: 1 });
    assert.equal(moves.length, 2, `GPS line must have 2 disconnected subpaths (before and after gap), got ${moves.length}`);
    charts.destroy();
  } finally {
    globalThis.document = prevDoc; globalThis.window = prevWin;
  }
});

test('computeHeightStretch follows section 7.6 ([1,2,5,10,20,50] >= 0.25*width) and 1x is equal-metric', () => {
  assert.equal(computeHeightStretch(100, 10, 1), 1);
  assert.equal(computeHeightStretch(100, 10, 2), 2);
  assert.equal(computeHeightStretch(100, 10, 5), 5);
  assert.equal(computeHeightStretch(100, 30, 'auto'), 1);
  assert.equal(computeHeightStretch(100, 15, 'auto'), 2);
  assert.equal(computeHeightStretch(100, 6, 'auto'), 5);
  assert.equal(computeHeightStretch(100, 3, 'auto'), 10);
  assert.equal(computeHeightStretch(100, 1.5, 'auto'), 20);
  assert.equal(computeHeightStretch(100, 0.2, 'auto'), 50);

  const view = fitProjection3DHeight(500, 320, 0, 0, 1);
  const p0 = project3DHeight(0, 0, 0, view);
  const px1 = project3DHeight(1, 0, 0, view);
  const pz1 = project3DHeight(0, 0, 1, view);
  assert.ok(Math.abs((px1.x - p0.x) - (p0.y - pz1.y)) < 1e-6, '1x must map 1 m sideways == 1 m upwards');
});

test('computeHeadingErrorDeg reads yaw_deg in degrees, wraps cleanly across +/-180, and computeGpsHorizError matches Euclidean distance', () => {
  assert.equal(wrapDeg(359), -1);
  assert.equal(wrapDeg(-359), 1);
  const truth = { t: [0, 1], x: [0, 10], y: [0, 0], yaw_deg: [179, 0] };
  const est = { t: [0, 1], yaw_deg: [-179, 2.5] };
  const errDeg = computeHeadingErrorDeg(truth, est);
  assert.ok(Math.abs(errDeg[0] - 2) < 1e-9);
  assert.ok(Math.abs(errDeg[1] - 2.5) < 1e-9);

  const gpsErr = computeGpsHorizError(truth, { t: [0, 1], x: [3, 10], y: [4, -2] });
  assert.ok(Math.abs(gpsErr[0] - 5) < 1e-9);
  assert.ok(Math.abs(gpsErr[1] - 2) < 1e-9);
});

test('3D Chart 1 fits errors > 60 m (47 m, 100 m, 300 m) in linear and log modes with clipping and uses exact nodes.truth', async () => {
  assert.ok(computeErrMax([5, 10], [47, 47]) > 47);
  assert.ok(computeErrMax([5, 10], [100, 100]) > 100, 'computeErrMax must not silently cap at 60 m');
  assert.ok(computeErrMax([300], [0.4]) > 300, 'computeErrMax must fit 300 m errors too');

  const logSpec = computeErrLogSpec([0.3, 300], [0.2, 47]);
  assert.ok(logSpec.eMax >= 3, `log axis eMax must cover 300 m (>= 10^3), got ${logSpec.eMax}`);
  assert.ok(logSpec.eMin <= -1, `log axis eMin must cover small errors, got ${logSpec.eMin}`);

  // Exact nodes.truth precision: reduced display truth differs from exact 1 s nodes.truth,
  // while estimate and GPS equal nodes.truth exactly -> derived errors must be exact 0.
  const exactFixture = {
    truth: { t: [0, 0.7, 2], x: [0, 99, 20], y: [0, -88, 0], z: [0, 0, 0], yaw_deg: [0, 45, 0] },
    nodes: {
      t: [0, 1, 2],
      truth: { x: [0, 10, 20], y: [0, 0, 0], z: [0, 0, 0], yaw_deg: [0, 5, 0] },
    },
    gps: { t: [0, 1, 2], x: [0, 10, 20], y: [0, 0, 0], z: [0, 0, 0], wrong: [false, false, false] },
  };
  const exactTruth = getExactTruthSeries(exactFixture);
  assert.deepEqual(computeGpsHorizError(exactTruth, exactFixture.gps), [0, 0, 0]);
  assert.deepEqual(
    computeHeadingErrorDeg(exactTruth, { t: [0, 1, 2], yaw_deg: [0, 5, 0] }),
    [0, 0, 0],
  );

  // Render Chart 1 on a 300 m horizontal-error series in both linear and log modes
  const fusionPts = [];
  const tickLabels = [];
  let chart1ClipRect = null;
  let nextCanvas = 0;
  const { COLORS } = await import('../../../static/js/sim/draw/canvas.js');
  class StubCtx {
    constructor(canvas) { this.canvas = canvas; this.strokeStyle = ''; this._lastRect = null; }
    setTransform() {} clearRect() {} save() {} restore() {} beginPath() {} closePath() {}
    rect(x, y, w, h) { this._lastRect = { x, y, w, h }; }
    clip() { if (this.canvas.index === 0 && this._lastRect) chart1ClipRect = this._lastRect; }
    arc() {} stroke() {} fill() {} fillRect() {} setLineDash() {}
    fillText(txt) { if (this.canvas.index === 0) tickLabels.push(txt); }
    moveTo(x, y) { if (this.canvas.index === 0 && this.strokeStyle === COLORS.fused) fusionPts.push({ x, y }); }
    lineTo(x, y) { if (this.canvas.index === 0 && this.strokeStyle === COLORS.fused) fusionPts.push({ x, y }); }
  }
  class StubEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.className = ''; this.textContent = '';
      this.children = []; this.style = {}; this.width = 0; this.height = 0; this.hidden = false;
      this._listeners = {};
      this.classList = { add() {}, remove() {}, toggle() {} };
      if (tag === 'canvas') this.index = nextCanvas++;
    }
    append(...ns) { this.children.push(...ns); }
    appendChild(n) { this.children.push(n); return n; }
    replaceChildren(...ns) { this.children = [...ns]; }
    setAttribute() {}
    addEventListener(ev, fn) { (this._listeners[ev] ||= []).push(fn); }
    removeEventListener() {}
    click() { for (const fn of this._listeners.click || []) fn(); }
    getBoundingClientRect() { return { width: 480, height: 210, left: 0, top: 0 }; }
    getContext() { return new StubCtx(this); }
  }
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  globalThis.document = { createElement: (t) => new StubEl(t) };
  globalThis.window = { devicePixelRatio: 1 };
  try {
    const { createCharts3D } = await import('../../../static/js/sim/draw3d/charts3d.js');
    const host = new StubEl('div');
    let dirtyCount = 0;
    const charts = createCharts3D(host, { onDirty: () => { dirtyCount++; } });
    const t = [0, 1, 2];
    const tr = { t, x: [0, 0, 0], y: [0, 0, 0], z: [0, 0, 0], yaw_deg: [0, 0, 0] };
    const data = {
      truth: tr,
      gps: { ...tr, x: [0.5, 0.5, 0.5], wrong: [false, false, false] },
      signals: { t, acc: [[0, 0, 0], [0, 0, 0], [9.8, 9.8, 9.8]], gyro: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] },
    };
    const fusion = {
      estimate: { ...tr, x: [300, 300, 300] },
      errors: { t, h: [300, 300, 300], v: [0, 0, 0] },
      metrics: { rmse_h: 300, yaw_deg: 0 },
      offset_reason: 'not_estimated',
    };
    // 1. Linear mode
    charts.render({ data, fusion, duration: 2, time: 2, dataSerial: 1, fusionSerial: 1 });
    assert.ok(chart1ClipRect, 'Chart 1 must clip drawing to the plot rectangle');
    assert.ok(fusionPts.length >= 3, `expected >= 3 fusion vertices, got ${fusionPts.length}`);
    for (const p of fusionPts) {
      assert.ok(
        p.y >= chart1ClipRect.y && p.y <= chart1ClipRect.y + chart1ClipRect.h,
        `300 m linear vertex y=${p.y} must stay inside plot [${chart1ClipRect.y}, ${chart1ClipRect.y + chart1ClipRect.h}]`,
      );
    }

    // 2. Switch to Log mode via the Log button in Chart 1 header
    const c1Head = host.children[0].children[0].children[0];
    const btnGroup = c1Head.children[2];
    const logBtn = btnGroup.children.find((b) => b.textContent === 'Log');
    assert.ok(logBtn, 'Chart 1 must offer a Log axis button');
    fusionPts.length = 0;
    tickLabels.length = 0;
    logBtn.click();
    assert.equal(dirtyCount, 1);
    charts.render({ data, fusion, duration: 2, time: 2, dataSerial: 1, fusionSerial: 1 });
    assert.ok(tickLabels.includes('m (log)'), 'Log mode must label axis as m (log)');
    assert.ok(fusionPts.length >= 3);
    for (const p of fusionPts) {
      assert.ok(
        p.y >= chart1ClipRect.y && p.y <= chart1ClipRect.y + chart1ClipRect.h,
        `300 m log vertex y=${p.y} must stay inside plot [${chart1ClipRect.y}, ${chart1ClipRect.y + chart1ClipRect.h}]`,
      );
    }
    charts.destroy();
  } finally {
    globalThis.document = prevDoc; globalThis.window = prevWin;
  }
});

test('createViews3d handles data_id pairing, fusionState, stale, pinned, offset_reason, and setHeightScale', async () => {
  class StubCtx {
    setTransform() {} clearRect() {} save() {} restore() {} beginPath() {} closePath() {}
    rect() {} clip() {} moveTo() {} lineTo() {} arc() {} stroke() {} fill() {} fillRect() {}
    fillText() {} setLineDash() {}
  }
  class StubEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.className = ''; this.textContent = '';
      this.children = []; this.style = {}; this.width = 0; this.height = 0; this.hidden = false;
      this.classList = { add() {}, remove() {}, toggle() {} };
    }
    append(...ns) { this.children.push(...ns); }
    appendChild(n) { this.children.push(n); return n; }
    replaceChildren(...ns) { this.children = [...ns]; }
    setAttribute() {} addEventListener() {} removeEventListener() {}
    getBoundingClientRect() { return { width: 480, height: 260, left: 0, top: 0 }; }
    getContext() { return new StubCtx(); }
  }
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame, prevCancel = globalThis.cancelAnimationFrame;
  const rafQ = [];
  globalThis.document = { createElement: (t) => new StubEl(t) };
  globalThis.window = { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
  globalThis.requestAnimationFrame = (fn) => { rafQ.push(fn); return rafQ.length; };
  globalThis.cancelAnimationFrame = () => {};
  const flush = () => { while (rafQ.length) rafQ.shift()(performance.now()); };

  try {
    const { createViews3d } = await import('../../../static/js/sim/draw3d/index.js');
    const space = new StubEl('div'), map = new StubEl('div'), charts = new StubEl('div');
    const views = createViews3d({ space, map, charts });
    const { data, fusion } = make3DPayload();
    const { data: w2Data, fusion: w2Fusion } = make3DPayload({ storedWeek2: true });
    const chartPanels = charts.children[0].children;
    const getChartReadout = (i) => chartPanels[i].children[0].children[1].textContent;
    const spaceReadout = space.children[0].children[0].children[1];
    const mapReadout = map.children[0].children[0].children[1];

    // 1. solving
    views.setRun(data, null, { stale: false, fusionState: 'solving', pinned: [], keepTime: true });
    flush();
    assert.equal(views.time, 60);
    assert.equal(chartPanels.length, 5);
    assert.match(getChartReadout(0), /đang kết hợp/);
    assert.match(getChartReadout(4), /1 trong 10 mẫu/);

    // 2. unavailable (no GTSAM)
    views.setRun(data, null, { stale: false, fusionState: 'unavailable', pinned: [], keepTime: true });
    flush();
    assert.match(spaceReadout.textContent, /không có GTSAM/);

    // 3. mismatched data_id rejected
    views.setRun({ ...data, data_id: 'd2' }, fusion, { stale: false, fusionState: 'solving', pinned: [], keepTime: true });
    flush();
    assert.match(getChartReadout(0), /đang kết hợp/);

    // 4. matching fusion + pinned + setHeightScale(2)
    views.setHeightScale(2);
    views.setRun(data, fusion, { stale: false, fusionState: 'none', pinned: [{ title: 'Mẫu 1', data, fusion }], keepTime: true });
    flush();
    assert.match(getChartReadout(0), /RMSE ngang=0\.36 m/);
    assert.match(getChartReadout(2), /RMSE hướng=1\.15°/);

    // 5. stale
    views.setRun(data, fusion, { stale: true, pinned: [], keepTime: true });
    flush();
    assert.match(spaceReadout.textContent, /giá trị cũ/);
    assert.match(mapReadout.textContent, /giá trị cũ/);

    // 6. offset_reason: not_saved vs not_estimated
    views.setRun(w2Data, w2Fusion, { stale: false, pinned: [], keepTime: true });
    flush();
    assert.match(getChartReadout(3), /Không có trong dữ liệu tuần 2/);

    views.setRun(data, { ...fusion, offset: null, offset_reason: 'not_estimated' }, { stale: false, pinned: [], keepTime: true });
    flush();
    assert.match(getChartReadout(3), /Không bật ước lượng độ lệch/);

    views.destroy();
  } finally {
    globalThis.document = prevDoc; globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf; globalThis.cancelAnimationFrame = prevCancel;
  }
});
