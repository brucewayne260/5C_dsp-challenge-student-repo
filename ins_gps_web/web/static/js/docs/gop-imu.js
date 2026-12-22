// Interactive IMU preintegration figure (gop-imu) for Page 8: Gộp số đo IMU.
// Steps through the 25 IMU steps of a chosen interval from the stored run,
// showing the running sum arrow and the growing (enlarged) uncertainty ellipse.

import { preintegrateIntervalSteps } from './lib/math.js';
import {
  svgEl,
  el,
  addTitleDesc,
  addArrowMarker,
  formatNum,
  prefersReducedMotion,
  svgFontSize,
  watchSvgWidth,
  createFigureShell,
  createCleanup,
  makeSlider,
  makeStat,
} from './lib/svg.js';

export function mount(root, ctx) {
  const cleanup = createCleanup();
  const { controls, stage, side, note } = createFigureShell(root, {
    title: 'Cộng dồn 25 bước IMU và hình elip độ không chắc lớn dần',
    sourceKind: 'stored',
  });

  const run = ctx?.run;
  if (!run || !Array.isArray(run.intervals) || run.intervals.length === 0) {
    stage.appendChild(el('p', 'dc-note', 'Chưa có dữ liệu lần chạy đã lưu để minh họa gộp IMU.'));
    return () => cleanup.run();
  }

  const numIntervals = run.intervals.length;
  const sigmaA = run.meta?.noise?.accel_sigma || 0.0277;
  const sigmaG = run.meta?.noise?.gyro_sigma || 0.00062;

  // Pick a straight interval (minimum |dtheta|) and a curved interval (maximum |dtheta|)
  let straightIdx = 0;
  let curvedIdx = 0;
  let minTurn = Infinity;
  let maxTurn = -1;
  run.intervals.forEach((iv, idx) => {
    const a = Math.abs(iv.dtheta || 0);
    if (a < minTurn) { minTurn = a; straightIdx = idx; }
    if (a > maxTurn) { maxTurn = a; curvedIdx = idx; }
  });

  let intervalIdx = curvedIdx;
  let stepIdx = 25;
  let playTimer = null;
  let cached = null;

  function recomputeInterval() {
    const iv = run.intervals[intervalIdx];
    const s = iv.start;
    const e = iv.end;
    // Use unfiltered ax, ay, gyro to match preintegrate_2d / covariance contract
    const tSlice = run.imu.t.slice(s, e + 1);
    const axSlice = (run.imu.ax_used || run.imu.ax).slice(s, e + 1);
    const aySlice = (run.imu.ay_used || run.imu.ay).slice(s, e + 1);
    const gSlice = (run.imu.gyro_used || run.imu.gyro).slice(s, e + 1);
    cached = preintegrateIntervalSteps(tSlice, axSlice, aySlice, gSlice, sigmaA, sigmaG);
    stepIdx = Math.min(stepIdx, cached.steps.length - 1);
    stepSl.input.max = String(cached.steps.length - 1);
    stepSl.input.value = String(stepIdx);
    stepSl.updateLabel(stepIdx);
  }

  function stopPlay() {
    if (playTimer !== null) {
      clearInterval(playTimer);
      playTimer = null;
    }
    playBtn.textContent = 'Phát';
  }
  cleanup.add(stopPlay);

  const ivSl = makeSlider('Chọn đoạn giữa hai mốc GPS', {
    min: 1,
    max: numIntervals,
    step: 1,
    value: intervalIdx + 1,
    cleanup,
    onInput: (v) => {
      stopPlay();
      intervalIdx = Math.max(0, Math.min(numIntervals - 1, Math.round(v) - 1));
      recomputeInterval();
      render();
    },
  });

  const stepSl = makeSlider('Bước IMU đang cộng', {
    min: 0,
    max: 25,
    step: 1,
    value: 25,
    unit: '/ 25',
    cleanup,
    onInput: (v) => {
      stopPlay();
      stepIdx = Math.round(v);
      render();
    },
  });

  const btnGroup = el('div', 'dc-btn-group');
  const straightBtn = el('button', 'dc-btn', `Đoạn thẳng (đoạn ${straightIdx + 1})`);
  straightBtn.type = 'button';
  const curvedBtn = el('button', 'dc-btn', `Đoạn cua (đoạn ${curvedIdx + 1})`);
  curvedBtn.type = 'button';
  const playBtn = el('button', 'dc-btn dc-btn-primary', 'Phát');
  playBtn.type = 'button';
  btnGroup.append(straightBtn, curvedBtn, playBtn);

  cleanup.on(straightBtn, 'click', () => {
    stopPlay();
    intervalIdx = straightIdx;
    ivSl.input.value = String(intervalIdx + 1);
    ivSl.updateLabel(intervalIdx + 1);
    stepIdx = 0;
    recomputeInterval();
    render();
  });
  cleanup.on(curvedBtn, 'click', () => {
    stopPlay();
    intervalIdx = curvedIdx;
    ivSl.input.value = String(intervalIdx + 1);
    ivSl.updateLabel(intervalIdx + 1);
    stepIdx = 0;
    recomputeInterval();
    render();
  });
  cleanup.on(playBtn, 'click', () => {
    if (playTimer !== null) {
      stopPlay();
      return;
    }
    if (stepIdx >= cached.steps.length - 1) stepIdx = 0;
    playBtn.textContent = 'Dừng';
    playTimer = setInterval(() => {
      if (stepIdx < cached.steps.length - 1) {
        stepIdx += 1;
        stepSl.input.value = String(stepIdx);
        stepSl.updateLabel(stepIdx);
        render();
      } else {
        stopPlay();
      }
    }, 180);
  });

  controls.append(ivSl.wrap, stepSl.wrap, btnGroup);

  const stTurn = makeStat('Góc quay cộng dồn dθ', '—', 'dc-stat-imu');
  const stDv = makeStat('Vận tốc đổi (dvx, dvy)', '—', 'dc-stat-accent');
  const stDp = makeStat('Lệch thêm (dx, dy)', '—', 'dc-stat-fused');
  const stSigma = makeStat('Độ không chắc vị trí (σx, σy)', '—', 'dc-stat-truth');
  side.append(stTurn.row, stDv.row, stDp.row, stSigma.row);

  const W = 460;
  const H = 280;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dc-svg', role: 'img' });
  addTitleDesc(svg, 'Cộng dồn 25 bước IMU', 'Mũi tên tổng độ lệch thêm theo trục xe và hình elip độ không chắc phóng đại.');
  const magNote = el('div', 'dc-legend', '');
  stage.append(svg, magNote);

  const getW = watchSvgWidth(svg, cleanup, () => render());
  recomputeInterval();

  function render() {
    const fAxis = svgFontSize(W, getW(), 11.8, 12.5);
    const cur = cached.steps[stepIdx];
    const fin = cached.steps[cached.steps.length - 1];
    const maxCoord = Math.max(
      0.08,
      ...cached.steps.map((s) => Math.max(Math.abs(s.dx), Math.abs(s.dy))),
    );
    const finalSig = Math.max(fin.ellipse.rx, fin.ellipse.ry, 1e-4);
    const ellipseMag = Math.max(1, Math.round((maxCoord * 0.28) / finalSig));

    const span = maxCoord * 1.45;
    const cx = W / 2;
    const cy = H / 2;
    const scale = Math.min((W - 80) / (2 * span), (H - 64) / (2 * span));
    const px = (x) => cx + x * scale;
    const py = (y) => cy - y * scale;

    svg.replaceChildren();
    const defs = svgEl('defs');
    addArrowMarker(defs, 'dc-gi-arrow', '#7b4fc9');
    svg.appendChild(defs);

    // Axes in vehicle frame at start of interval
    svg.appendChild(svgEl('line', { x1: 24, y1: cy, x2: W - 24, y2: cy, stroke: 'var(--line, #e2e6ee)' }));
    svg.appendChild(svgEl('line', { x1: cx, y1: 24, x2: cx, y2: H - 24, stroke: 'var(--line, #e2e6ee)' }));
    svg.appendChild(svgEl('text', { x: W - 18, y: cy - 8, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fAxis }, 'x xe (tiến)'));
    svg.appendChild(svgEl('text', { x: cx + 8, y: 26, fill: 'var(--muted, #5b6577)', 'font-size': fAxis }, 'y xe (trái)'));

    // Running path of dp up to stepIdx
    const pathPts = cached.steps
      .slice(0, stepIdx + 1)
      .map((s) => `${px(s.dx).toFixed(1)},${py(s.dy).toFixed(1)}`)
      .join(' ');
    svg.appendChild(svgEl('polyline', {
      points: pathPts,
      fill: 'none',
      stroke: 'var(--c-imu, #7b4fc9)',
      'stroke-width': '1.6',
      'stroke-dasharray': '3 2',
    }));

    // Growing uncertainty ellipse at tip (enlarged by ellipseMag)
    const tipX = px(cur.dx);
    const tipY = py(cur.dy);
    const rxPx = cur.ellipse.rx * ellipseMag * scale;
    const ryPx = cur.ellipse.ry * ellipseMag * scale;
    const angDeg = -(cur.ellipse.angleRad * 180) / Math.PI;
    if (rxPx > 0.5 || ryPx > 0.5) {
      svg.appendChild(svgEl('ellipse', {
        cx: tipX.toFixed(1),
        cy: tipY.toFixed(1),
        rx: Math.max(1, rxPx).toFixed(1),
        ry: Math.max(1, ryPx).toFixed(1),
        transform: `rotate(${angDeg.toFixed(1)} ${tipX.toFixed(1)} ${tipY.toFixed(1)})`,
        fill: 'rgba(217, 102, 10, 0.16)',
        stroke: 'var(--c-fused, #d9660a)',
        'stroke-width': '1.6',
      }));
    }

    // Running sum arrow from origin to (cur.dx, cur.dy)
    if (Math.hypot(tipX - cx, tipY - cy) > 2) {
      svg.appendChild(svgEl('line', {
        x1: cx, y1: cy, x2: tipX.toFixed(1), y2: tipY.toFixed(1),
        stroke: 'var(--c-imu, #7b4fc9)', 'stroke-width': '2.8', 'marker-end': 'url(#dc-gi-arrow)',
      }));
    }
    svg.appendChild(svgEl('circle', { cx, cy, r: 4, fill: 'var(--ink, #1d2433)' }));

    magNote.textContent = `Hình elip 1σ phóng đại ${ellipseMag}× để dễ quan sát`;

    stTurn.val.textContent = `${formatNum((cur.dtheta * 180) / Math.PI, 2)}°`;
    stDv.val.textContent = `(${formatNum(cur.dvx, 3)}, ${formatNum(cur.dvy, 3)}) m/s`;
    stDp.val.textContent = `(${formatNum(cur.dx, 4)}, ${formatNum(cur.dy, 4)}) m`;
    stSigma.val.textContent = `(${formatNum(cur.sigmaX * 1000, 2)}, ${formatNum(cur.sigmaY * 1000, 2)}) mm`;
  }

  if (prefersReducedMotion()) stopPlay();
  note.textContent = 'Đoạn thẳng và đoạn cua lấy trực tiếp từ lần chạy đã lưu. Bấm "Phát" hoặc kéo thanh bước để xem mũi tên cộng dồn và elip độ không chắc lớn dần qua 25 bước.';
  render();
  return () => cleanup.run();
}
