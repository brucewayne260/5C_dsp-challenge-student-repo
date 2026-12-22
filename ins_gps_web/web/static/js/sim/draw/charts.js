// Six HiDPI Canvas charts for Stage 3 Simulation (section 3 & A5 of plan-simulation.md):
// 1. Acceleration & turn rate (raw low..high band, used filtered, true dashed)
// 2. IMU spectrum before/after filter (log10 Y-axis, cutoff line)
// 3. Position error over time (GPS, IMU alone, fusion)
// 4. Fusion error with 3-sigma expected band
// 5. Total difference per iteration (log10 Y-axis: total, IMU, GPS)
// 6. Error against noise level (log-log axes, 10-90% band + mean)

import {
  niceLinearTicks,
  niceLogTicks,
  makeScaleLinear,
  makeScaleLog,
  findIndexAtTime,
  computeSignalRange,
  computeErrorCap,
  convertOffsetsToDisplay,
  formatNum,
  formatFilterLabel,
} from './core.js';
import { COLORS, el, makeLegendItem, prepareCanvas } from './canvas.js';

const PAD = { left: 54, right: 14, top: 16, bottom: 26 };

function createChartCard(title, legendItems, extraNote = '') {
  const panel = el('section', 'sd-panel');
  const head = el('div', 'sd-head');
  const titleEl = el('h3', 'sd-title', title);
  head.appendChild(titleEl);
  const readout = el('span', 'sd-readout', '');
  head.appendChild(readout);

  const legend = el('div', 'sd-legend');
  legend.append(...legendItems);

  const wrap = el('div', 'sd-canvas-wrap sd-canvas-wrap-chart');
  const canvas = el('canvas', 'sd-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', title);
  wrap.appendChild(canvas);

  const sr = el('p', 'sd-sr-only', '');
  panel.append(head, legend, wrap, sr);
  const noteEl = extraNote ? el('p', 'sd-note', extraNote) : null;
  if (noteEl) panel.appendChild(noteEl);
  return { panel, head, titleEl, legend, readout, canvas, sr, noteEl };
}

function drawAxesLinear(ctx, W, H, xTicks, yTicks, xScale, yScale, xUnit, yUnit) {
  const L = PAD.left, R = W - PAD.right, T = PAD.top, B = H - PAD.bottom;
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 1;
  ctx.fillStyle = COLORS.muted;
  ctx.font = '11px "Segoe UI", system-ui, sans-serif';

  ctx.textAlign = 'right';
  for (const yv of yTicks) {
    const py = yScale(yv);
    if (py < T - 2 || py > B + 2) continue;
    ctx.beginPath(); ctx.moveTo(L, py); ctx.lineTo(R, py); ctx.stroke();
    ctx.fillText(formatNum(yv, Math.abs(yv) < 1 && yv !== 0 ? 2 : 1), L - 6, py + 4);
  }

  ctx.textAlign = 'center';
  for (const xv of xTicks) {
    const px = xScale(xv);
    if (px < L - 2 || px > R + 2) continue;
    ctx.beginPath(); ctx.moveTo(px, B); ctx.lineTo(px, B + 4); ctx.stroke();
    ctx.fillText(`${formatNum(xv, 0)}${xUnit ? ' ' + xUnit : ''}`, px, H - 7);
  }

  ctx.strokeStyle = COLORS.line;
  ctx.beginPath(); ctx.moveTo(L, T); ctx.lineTo(L, B); ctx.lineTo(R, B); ctx.stroke();

  if (yUnit) {
    ctx.save();
    ctx.fillStyle = COLORS.muted;
    ctx.textAlign = 'left';
    ctx.fillText(yUnit, L + 4, T + 10);
    ctx.restore();
  }
}

function drawTimeLine(ctx, H, xScale, time, hoverTime) {
  const T = PAD.top, B = H - PAD.bottom;
  if (Number.isFinite(time)) {
    const px = xScale(time);
    ctx.save();
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(px, T); ctx.lineTo(px, B); ctx.stroke();
    ctx.restore();
  }
  if (Number.isFinite(hoverTime)) {
    const hx = xScale(hoverTime);
    ctx.save();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(hx, T); ctx.lineTo(hx, B); ctx.stroke();
    ctx.restore();
  }
}

function drawGapBand(ctx, H, xScale, tStart, tEnd, gap) {
  if (!gap || !Number.isFinite(gap.start) || !Number.isFinite(gap.end) || gap.end <= gap.start) return;
  const g0 = Math.max(tStart, gap.start);
  const g1 = Math.min(tEnd, gap.end);
  if (g1 <= g0) return;
  const x0 = xScale(g0);
  const x1 = xScale(g1);
  const T = PAD.top;
  const B = H - PAD.bottom;
  ctx.save();
  ctx.fillStyle = COLORS.bandGap;
  ctx.fillRect(x0, T, Math.max(2, x1 - x0), B - T);
  ctx.strokeStyle = 'rgba(161, 38, 34, 0.45)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(x0, T); ctx.lineTo(x0, B);
  ctx.moveTo(x1, T); ctx.lineTo(x1, B);
  ctx.stroke();
  if (x1 - x0 >= 44) {
    ctx.fillStyle = COLORS.danger;
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Mất GPS', (x0 + x1) / 2, T + 11);
  }
  ctx.restore();
}

function drawSplitLine(ctx, xs, ys, cutIdx, xScale, yScale, color, width, dash = null) {
  if (!xs || !ys || typeof xs.length !== 'number' || typeof ys.length !== 'number') return;
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return;
  const cut = Math.max(0, Math.min(n - 1, cutIdx));

  const traceRange = (iStart, iEnd) => {
    ctx.beginPath();
    let drawing = false;
    for (let i = iStart; i <= iEnd; i++) {
      const yv = ys[i];
      if (!Number.isFinite(yv) || !Number.isFinite(xs[i])) {
        drawing = false;
        continue;
      }
      const px = xScale(xs[i]), py = yScale(yv);
      if (!drawing) { ctx.moveTo(px, py); drawing = true; }
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };

  if (cut < n - 1) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = 0.2;
    if (dash) ctx.setLineDash(dash);
    traceRange(cut, n - 1);
    ctx.restore();
  }

  if (cut >= 1) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash);
    traceRange(0, cut);
    ctx.restore();
  }
}

export function createCharts(host, { onDirty }) {
  host.replaceChildren();
  const grid = el('div', 'sd-charts-grid');
  host.appendChild(grid);

  let signalChan = 'ax'; // 'ax' | 'ay' | 'gyro'
  let signalWindow = '5s'; // '5s' | 'full' (default 5s so raw noise band is clearly visible)
  let specChan = 'ax';   // 'ax' | 'gyro'
  let hoverTime = null;
  let hoverFreqFrac = null;
  let hoverIterFrac = null;
  let hoverNoiseFrac = null;
  let lastDuration = 60;
  let lastC1Start = 0;
  let lastC1End = 5;

  // Single-slot per-runSerial cache so 60 fps playback never rescans arrays,
  // while every new runSerial recomputes all axis ranges cleanly.
  let cachedRunSerial = -1;
  let cachedRunData = null;
  function getRunCache(run, runSerial) {
    if (cachedRunData && cachedRunSerial === runSerial) return cachedRunData;
    const signals = {
      ax: computeSignalRange(run?.signals?.ax),
      ay: computeSignalRange(run?.signals?.ay),
      gyro: computeSignalRange(run?.signals?.gyro),
    };
    const errorCap = computeErrorCap(run?.errors);
    const t = run?.errors?.t || [];
    const fused = run?.errors?.fused || [];
    const sx = run?.estimate?.sigma_x || [];
    const sy = run?.estimate?.sigma_y || [];
    const band3 = new Float64Array(t.length);
    let maxBandY = 0.5;
    for (let i = 0; i < t.length; i++) {
      const b = 3 * Math.hypot(sx[i] || 0, sy[i] || 0);
      band3[i] = b;
      if (Number.isFinite(b) && b > maxBandY) maxBandY = b;
      if (Number.isFinite(fused[i]) && fused[i] > maxBandY) maxBandY = fused[i];
    }
    cachedRunSerial = runSerial;
    cachedRunData = { signals, errorCap, band3, maxBandY: maxBandY * 1.15 };
    return cachedRunData;
  }

  // Static-chart dirty keys keyed strictly by internal runSerial / noiseSerial (never run.request)
  let c2Key = '';
  let c5Key = '';
  let c6Key = '';
  let c7Key = '';
  let lastSrSerial = -1;
  let lastRefMode = null;

  // Chart 1: IMU signals (raw low..high band, used, true)
  const c1SimLegend = [
    makeLegendItem(COLORS.bandRaw, 'Thô (dải min–max)', 'band'),
    makeLegendItem(COLORS.imu, 'Sau lọc (nét liền)', 'line'),
    makeLegendItem(COLORS.truth, 'Thật (nét đứt)', 'dashed'),
  ];
  const c1RefLegend = [
    makeLegendItem(COLORS.bandRaw, 'Thô (dải min–max)', 'band'),
    makeLegendItem(COLORS.imu, 'Sau lọc (nét liền)', 'line'),
  ];
  const c1 = createChartCard('1. Gia tốc và tốc độ quay (IMU)', c1SimLegend);
  const chanBtns = el('div', 'sd-btn-group');
  const winBtnMap = new Map();
  for (const [wk, wlbl] of [['5s', '5 giây'], ['full', 'Cả đường chạy']]) {
    const b = el('button', `sd-btn${wk === signalWindow ? ' sd-btn-active' : ''}`, wlbl);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(wk === signalWindow));
    b.addEventListener('click', () => {
      signalWindow = wk;
      for (const [k, wb] of winBtnMap.entries()) {
        wb.classList.toggle('sd-btn-active', k === wk);
        wb.setAttribute('aria-pressed', String(k === wk));
      }
      if (onDirty) onDirty();
    });
    winBtnMap.set(wk, b);
    chanBtns.appendChild(b);
  }
  const chanBtnMap = new Map();
  for (const [k, lbl] of [['ax', 'ax'], ['ay', 'ay'], ['gyro', 'gyro']]) {
    const b = el('button', `sd-btn${k === signalChan ? ' sd-btn-active' : ''}`, lbl);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(k === signalChan));
    b.addEventListener('click', () => {
      signalChan = k;
      for (const [ck, cb] of chanBtnMap.entries()) {
        cb.classList.toggle('sd-btn-active', ck === k);
        cb.setAttribute('aria-pressed', String(ck === k));
      }
      if (onDirty) onDirty();
    });
    chanBtnMap.set(k, b);
    chanBtns.appendChild(b);
  }
  c1.head.appendChild(chanBtns);

  // Chart 2: Spectrum (log10 Y-axis)
  const c2 = createChartCard(
    '2. Phổ mật độ công suất IMU (trục log₁₀)',
    [
      makeLegendItem('#7a8494', 'Trước lọc (nét mảnh)', 'line'),
      makeLegendItem(COLORS.imu, 'Sau lọc (nét đậm)', 'line'),
      makeLegendItem(COLORS.accent, 'Tần số cắt (nét đứt)', 'dashed'),
    ],
    'Với quy ước σ = N·√fs, mật độ công suất một phía của nhiễu trắng phẳng quanh mức 2·N².',
  );
  const specBtns = el('div', 'sd-btn-group');
  const specBtnMap = new Map();
  for (const [k, lbl] of [['ax', 'ax'], ['gyro', 'gyro']]) {
    const b = el('button', `sd-btn${k === specChan ? ' sd-btn-active' : ''}`, lbl);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(k === specChan));
    b.addEventListener('click', () => {
      specChan = k;
      c2Key = '';
      for (const [sk, sb] of specBtnMap.entries()) {
        sb.classList.toggle('sd-btn-active', sk === k);
        sb.setAttribute('aria-pressed', String(sk === k));
      }
      if (onDirty) onDirty();
    });
    specBtnMap.set(k, b);
    specBtns.appendChild(b);
  }
  c2.head.appendChild(specBtns);

  // Chart 3: Position error over time
  const c3 = createChartCard(
    '3. Sai số vị trí theo thời gian',
    [
      makeLegendItem(COLORS.fused, 'Kết hợp (nét đậm)', 'line'),
      makeLegendItem(COLORS.gps, 'Chỉ GPS (nét liền)', 'line'),
      makeLegendItem(COLORS.imu, 'Chỉ IMU (nét đứt)', 'dashed'),
    ],
  );

  // Chart 4: Fusion error with 3-sigma band
  const c4SimLegend = [
    makeLegendItem(COLORS.fused, 'Sai số kết hợp (nét liền)', 'line'),
    makeLegendItem(COLORS.bandSigma, 'Dải 3σ kỳ vọng (vùng tô)', 'band'),
  ];
  const c4RefLegend = [
    makeLegendItem(COLORS.fused, 'Độ lệch so với Đường tham chiếu (GPS chính xác)', 'line'),
    makeLegendItem(COLORS.bandSigma, 'Dải 3σ kỳ vọng (vùng tô)', 'band'),
  ];
  const c4 = createChartCard('4. Sai số kết hợp và dải 3σ dự đoán', c4SimLegend);

  // Chart 5: Cost per iteration (log10)
  const c5 = createChartCard(
    '5. Tổng độ lệch qua từng vòng lặp (trục log₁₀)',
    [
      makeLegendItem(COLORS.fused, 'Tổng độ lệch (nét liền)', 'line'),
      makeLegendItem(COLORS.imu, 'Phần IMU (nét đứt)', 'dashed'),
      makeLegendItem(COLORS.gps, 'Phần GPS (nét chấm)', 'dotted'),
    ],
  );

  // Chart 6: Error vs noise level (log-log)
  const c6 = createChartCard(
    '6. Sai số theo mức nhiễu (trục log–log)',
    [
      makeLegendItem(COLORS.fused, 'Kết hợp (trung bình + 10–90%)', 'line'),
      makeLegendItem(COLORS.gps, 'Chỉ GPS (trung bình + 10–90%)', 'dashed'),
    ],
  );

  // Chart 7: Estimated IMU offsets with 3-sigma bars vs true value (hidden unless estimating offsets)
  // Appended directly after .sd-charts-grid so Chart 6 stays the last child of .sd-charts-grid.
  const c7SimLegend = [
    makeLegendItem(COLORS.fused, 'Ước lượng ± 3σ (chấm + thanh cam)', 'line'),
    makeLegendItem(COLORS.truth, 'Giá trị thật (vạch đứng)', 'dashed'),
  ];
  const c7RefLegend = [
    makeLegendItem(COLORS.fused, 'Ước lượng ± 3σ (chấm + thanh cam)', 'line'),
  ];
  const c7 = createChartCard('7. Độ lệch IMU ước lượng (dải 3σ so với giá trị thật)', c7SimLegend);
  c7.panel.classList.add('sd-chart7');
  c7.panel.hidden = true;
  const c7Wrap = c7.canvas.parentElement;
  if (c7Wrap && c7Wrap.classList) c7Wrap.classList.add('sd-canvas-wrap-offset');

  grid.append(c1.panel, c2.panel, c3.panel, c4.panel, c5.panel, c6.panel);
  host.appendChild(c7.panel);

  // Shared pointer hover across all time-axis charts (c1, c3, c4)
  const hoverListeners = [];
  function attachHover(cv, onFrac, onLeaveCb) {
    const onMove = (ev) => {
      const rect = cv.getBoundingClientRect();
      const x = ev.clientX - rect.left;
      const plotW = Math.max(1, rect.width - PAD.left - PAD.right);
      const frac = Math.max(0, Math.min(1, (x - PAD.left) / plotW));
      onFrac(frac);
      if (onDirty) onDirty();
    };
    const onLeave = () => {
      onLeaveCb();
      if (onDirty) onDirty();
    };
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerleave', onLeave);
    hoverListeners.push(() => {
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerleave', onLeave);
    });
  }

  attachHover(
    c1.canvas,
    (frac) => { hoverTime = lastC1Start + frac * Math.max(0.01, lastC1End - lastC1Start); },
    () => { hoverTime = null; },
  );
  for (const cv of [c3.canvas, c4.canvas]) {
    attachHover(
      cv,
      (frac) => { hoverTime = frac * lastDuration; },
      () => { hoverTime = null; },
    );
  }
  attachHover(
    c2.canvas,
    (frac) => { hoverFreqFrac = frac; c2Key = ''; },
    () => { hoverFreqFrac = null; c2Key = ''; },
  );
  attachHover(
    c5.canvas,
    (frac) => { hoverIterFrac = frac; c5Key = ''; },
    () => { hoverIterFrac = null; c5Key = ''; },
  );
  attachHover(
    c6.canvas,
    (frac) => { hoverNoiseFrac = frac; c6Key = ''; },
    () => { hoverNoiseFrac = null; c6Key = ''; },
  );

  function renderChart1(run, cache, duration, time) {
    const info = prepareCanvas(c1.canvas);
    if (!info || !run?.signals) return;
    const { width: W, height: H, ctx } = info;
    ctx.clearRect(0, 0, W, H);

    const t = run.signals.t || [];
    const ch = run.signals[signalChan];
    if (!ch || t.length < 2) return;

    let tStart = 0;
    let tEnd = duration;
    let range = cache.signals[signalChan];
    if (signalWindow === '5s' && duration > 5) {
      const win = 5;
      tStart = Math.max(0, Math.min(duration - win, time - win / 2));
      tEnd = tStart + win;
      range = computeSignalRange(ch, t, tStart, tEnd);
    }
    lastC1Start = tStart;
    lastC1End = tEnd;

    const { yMin, yMax } = range;
    const xScale = makeScaleLinear(tStart, tEnd, PAD.left, W - PAD.right);
    const yScale = makeScaleLinear(yMin, yMax, H - PAD.bottom, PAD.top);
    const unit = signalChan === 'gyro' ? 'rad/s' : 'm/s²';
    drawGapBand(ctx, H, xScale, tStart, tEnd, run.gap);
    drawAxesLinear(ctx, W, H, niceLinearTicks(tStart, tEnd, 5), niceLinearTicks(yMin, yMax, 4), xScale, yScale, 's', unit);

    const i0 = Math.max(0, findIndexAtTime(t, tStart));
    const i1 = Math.min(t.length - 1, findIndexAtTime(t, tEnd) + 1);
    const cut = findIndexAtTime(t, time);

    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD.left, PAD.top, W - PAD.left - PAD.right, H - PAD.top - PAD.bottom);
    ctx.clip();

    // Faint future raw band (after current time)
    if (cut < i1 && i1 > i0) {
      const s = Math.max(i0, cut);
      ctx.save();
      ctx.fillStyle = 'rgba(123, 79, 201, 0.08)';
      ctx.beginPath();
      for (let i = s; i <= i1; i++) {
        const px = xScale(t[i]), py = yScale(ch.high[i]);
        if (i === s) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      for (let i = i1; i >= s; i--) ctx.lineTo(xScale(t[i]), yScale(ch.low[i]));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Full raw min..max band up to current time
    const bandEnd = Math.min(i1, cut);
    if (bandEnd > i0) {
      ctx.save();
      ctx.fillStyle = 'rgba(123, 79, 201, 0.24)';
      ctx.strokeStyle = 'rgba(123, 79, 201, 0.45)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = i0; i <= bandEnd; i++) {
        const px = xScale(t[i]), py = yScale(ch.high[i]);
        if (i === i0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      for (let i = bandEnd; i >= i0; i--) ctx.lineTo(xScale(t[i]), yScale(ch.low[i]));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Slice views for windowed lines so drawing stays O(window)
    const subT = t.slice(i0, i1 + 1);
    const subUsed = ch.used.slice(i0, i1 + 1);
    const subCut = Math.max(0, Math.min(subT.length - 1, cut - i0));
    drawSplitLine(ctx, subT, subUsed, subCut, xScale, yScale, COLORS.imu, 1.8);
    if (!run.reference && Array.isArray(ch.true)) {
      drawSplitLine(ctx, subT, ch.true.slice(i0, i1 + 1), subCut, xScale, yScale, COLORS.truth, 1.3, [4, 3]);
    }
    ctx.restore();

    const visTime = time >= tStart && time <= tEnd ? time : NaN;
    const visHover = hoverTime !== null && hoverTime >= tStart && hoverTime <= tEnd ? hoverTime : NaN;
    drawTimeLine(ctx, H, xScale, visTime, visHover);

    const inspectT = hoverTime !== null ? hoverTime : time;
    const idx = findIndexAtTime(t, inspectT);
    if (idx >= 0) {
      c1.readout.textContent = `t=${formatNum(t[idx], 1)} s • lọc=${formatNum(ch.used[idx], 3)} • thô=[${formatNum(ch.low[idx], 2)}, ${formatNum(ch.high[idx], 2)}] ${unit}`;
    }
  }

  function renderChart2(run, runSerial) {
    const info = prepareCanvas(c2.canvas);
    if (!info || !run?.spectrum) return;
    const { width: W, height: H, ctx, resized } = info;
    const key = `${runSerial}|${specChan}|${W}|${H}|${hoverFreqFrac ?? ''}`;
    if (!resized && key === c2Key) return;
    c2Key = key;

    ctx.clearRect(0, 0, W, H);
    const f = run.spectrum.f || [];
    const raw = run.spectrum[`${specChan}_raw`] || [];
    const used = run.spectrum[`${specChan}_used`] || [];
    if (f.length < 2) return;

    const fMax = f[f.length - 1] || 25;
    let lo = Infinity, hi = -Infinity;
    for (let i = 1; i < f.length; i++) {
      if (raw[i] > 0 && raw[i] < lo) lo = raw[i];
      if (used[i] > 0 && used[i] < lo) lo = used[i];
      if (raw[i] > hi) hi = raw[i];
      if (used[i] > hi) hi = used[i];
    }
    if (!Number.isFinite(lo)) { lo = 1e-6; hi = 1; }
    const logInfo = niceLogTicks(lo, hi);
    const xScale = makeScaleLinear(0, fMax, PAD.left, W - PAD.right);
    const yScale = makeScaleLog(logInfo.eMin, logInfo.eMax, H - PAD.bottom, PAD.top);
    const psdUnit = specChan === 'gyro' ? '(rad/s)²/Hz' : '(m/s²)²/Hz';

    ctx.strokeStyle = COLORS.line;
    ctx.fillStyle = COLORS.muted;
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    for (const tk of logInfo.ticks) {
      const py = yScale(tk.value);
      ctx.beginPath(); ctx.moveTo(PAD.left, py); ctx.lineTo(W - PAD.right, py); ctx.stroke();
      ctx.fillText(tk.label, PAD.left - 6, py + 4);
    }
    ctx.textAlign = 'center';
    for (const fv of niceLinearTicks(0, fMax, 5)) {
      ctx.fillText(`${formatNum(fv, 0)} Hz`, xScale(fv), H - 7);
    }
    ctx.textAlign = 'left';
    ctx.fillText(psdUnit, PAD.left + 4, PAD.top + 10);

    const fc = run.params?.filter_cutoff_hz;
    const ft = run.params?.filter_type;
    if ((ft === 'butterworth' || ft === 'fir') && Number.isFinite(fc) && fc > 0 && fc < fMax) {
      const cx = xScale(fc);
      ctx.save();
      ctx.strokeStyle = COLORS.accent;
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(cx, PAD.top); ctx.lineTo(cx, H - PAD.bottom); ctx.stroke();
      ctx.restore();
    }

    const drawSpec = (arr, color, width) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 1; i < f.length; i++) {
        const px = xScale(f[i]), py = yScale(arr[i]);
        if (i === 1) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    };
    drawSpec(raw, '#7a8494', 1.4);
    drawSpec(used, COLORS.imu, 2);

    if (hoverFreqFrac !== null) {
      const hf = hoverFreqFrac * fMax;
      const idx = Math.max(1, findIndexAtTime(f, hf));
      const hx = xScale(f[idx]);
      ctx.save();
      ctx.strokeStyle = COLORS.ink;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(hx, PAD.top); ctx.lineTo(hx, H - PAD.bottom); ctx.stroke();
      ctx.restore();
      c2.readout.textContent = `f=${formatNum(f[idx], 2)} Hz • thô=${raw[idx]?.toExponential(1)} • lọc=${used[idx]?.toExponential(1)}`;
    } else {
      c2.readout.textContent = formatFilterLabel(run.params);
    }
  }

  function renderChart3(run, cache, duration, time) {
    const info = prepareCanvas(c3.canvas);
    if (!info || !run?.errors) return;
    const { width: W, height: H, ctx } = info;
    ctx.clearRect(0, 0, W, H);

    const e = run.errors;
    const t = e.t || [];
    if (t.length < 2) return;

    const yMax = cache.errorCap;
    const xScale = makeScaleLinear(0, duration, PAD.left, W - PAD.right);
    const yScale = makeScaleLinear(0, yMax, H - PAD.bottom, PAD.top);
    drawGapBand(ctx, H, xScale, 0, duration, run.gap);
    drawAxesLinear(ctx, W, H, niceLinearTicks(0, duration, 5), niceLinearTicks(0, yMax, 4), xScale, yScale, 's', 'm');

    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD.left, PAD.top, W - PAD.left - PAD.right, H - PAD.top - PAD.bottom);
    ctx.clip();
    const cut = findIndexAtTime(t, time);
    drawSplitLine(ctx, t, e.imu_only, cut, xScale, yScale, COLORS.imu, 1.5, [5, 3]);
    drawSplitLine(ctx, t, e.gps_only, cut, xScale, yScale, COLORS.gps, 1.6);
    drawSplitLine(ctx, t, e.fused, cut, xScale, yScale, COLORS.fused, 2.2);
    ctx.restore();
    drawTimeLine(ctx, H, xScale, time, hoverTime);

    const inspectT = hoverTime !== null ? hoverTime : time;
    const idx = findIndexAtTime(t, inspectT);
    if (idx >= 0) {
      const gpsText = Number.isFinite(e.gps_only[idx]) ? `${formatNum(e.gps_only[idx], 2)} m` : 'mất';
      c3.readout.textContent = `t=${formatNum(t[idx], 1)} s • hợp=${formatNum(e.fused[idx], 2)} m • GPS=${gpsText} • IMU=${formatNum(e.imu_only[idx], 1)} m`;
    }
  }

  function renderChart4(run, cache, duration, time) {
    const info = prepareCanvas(c4.canvas);
    if (!info || !run?.errors || !run?.estimate) return;
    const { width: W, height: H, ctx } = info;
    ctx.clearRect(0, 0, W, H);

    const t = run.errors.t || [];
    const fused = run.errors.fused || [];
    const band3 = cache.band3;
    if (t.length < 2) return;

    const xScale = makeScaleLinear(0, duration, PAD.left, W - PAD.right);
    const yScale = makeScaleLinear(0, cache.maxBandY, H - PAD.bottom, PAD.top);
    drawGapBand(ctx, H, xScale, 0, duration, run.gap);
    drawAxesLinear(ctx, W, H, niceLinearTicks(0, duration, 5), niceLinearTicks(0, cache.maxBandY, 4), xScale, yScale, 's', 'm');

    const cut = findIndexAtTime(t, time);
    if (cut >= 1) {
      ctx.save();
      ctx.fillStyle = COLORS.bandSigma;
      ctx.beginPath();
      ctx.moveTo(xScale(t[0]), yScale(0));
      for (let i = 0; i <= cut; i++) ctx.lineTo(xScale(t[i]), yScale(band3[i]));
      ctx.lineTo(xScale(t[cut]), yScale(0));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    drawSplitLine(ctx, t, band3, cut, xScale, yScale, COLORS.fused, 1.3, [4, 3]);
    drawSplitLine(ctx, t, fused, cut, xScale, yScale, COLORS.fused, 2.2);
    drawTimeLine(ctx, H, xScale, time, hoverTime);

    const inspectT = hoverTime !== null ? hoverTime : time;
    const idx = findIndexAtTime(t, inspectT);
    if (idx >= 0) {
      c4.readout.textContent = `t=${formatNum(t[idx], 1)} s • sai số=${formatNum(fused[idx], 2)} m • dải 3σ=${formatNum(band3[idx], 2)} m`;
    }
  }

  function renderChart5(run, runSerial) {
    const info = prepareCanvas(c5.canvas);
    if (!info || !Array.isArray(run?.iterations) || run.iterations.length === 0) return;
    const { width: W, height: H, ctx, resized } = info;
    const key = `${runSerial}|${W}|${H}|${hoverIterFrac ?? ''}`;
    if (!resized && key === c5Key) return;
    c5Key = key;

    ctx.clearRect(0, 0, W, H);
    const its = run.iterations;
    let lo = Infinity, hi = -Infinity;
    for (const it of its) {
      for (const v of [it.cost, it.cost_imu, it.cost_gps]) {
        if (Number.isFinite(v) && v > 1e-3) {
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
    }
    if (!Number.isFinite(lo)) { lo = 1; hi = 100; }
    const logInfo = niceLogTicks(lo, hi);
    const maxI = Math.max(1, its.length - 1);
    const xScale = makeScaleLinear(0, maxI, PAD.left, W - PAD.right);
    const yScale = makeScaleLog(logInfo.eMin, logInfo.eMax, H - PAD.bottom, PAD.top);

    ctx.strokeStyle = COLORS.line;
    ctx.fillStyle = COLORS.muted;
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    for (const tk of logInfo.ticks) {
      const py = yScale(tk.value);
      ctx.beginPath(); ctx.moveTo(PAD.left, py); ctx.lineTo(W - PAD.right, py); ctx.stroke();
      ctx.fillText(tk.label, PAD.left - 6, py + 4);
    }
    const xStep = Math.max(1, Math.ceil(its.length / 8));
    for (let i = 0; i < its.length; i += xStep) {
      const lbl = its.length <= 8 ? `Vòng ${i}` : String(i);
      ctx.textAlign = i === 0 ? 'left' : i >= its.length - xStep ? 'right' : 'center';
      ctx.fillText(lbl, xScale(i), H - 7);
    }

    const drawIterSeries = (getter, color, width, dash = null) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < its.length; i++) {
        const v = getter(its[i]);
        if (!Number.isFinite(v) || v <= 0) continue;
        const px = xScale(i), py = yScale(v);
        if (!started) { ctx.moveTo(px, py); started = true; }
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    };

    drawIterSeries((it) => it.cost_imu, COLORS.imu, 1.5, [5, 3]);
    drawIterSeries((it) => it.cost_gps, COLORS.gps, 1.5, [2, 3]);
    drawIterSeries((it) => it.cost, COLORS.fused, 2.2);

    ctx.fillStyle = COLORS.fused;
    for (let i = 0; i < its.length; i++) {
      ctx.beginPath();
      ctx.arc(xScale(i), yScale(Math.max(its[i].cost || 1e-3, 1e-3)), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (hoverIterFrac !== null) {
      const hiIdx = Math.max(0, Math.min(its.length - 1, Math.round(hoverIterFrac * maxI)));
      const hx = xScale(hiIdx);
      ctx.save();
      ctx.strokeStyle = COLORS.ink;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(hx, PAD.top); ctx.lineTo(hx, H - PAD.bottom); ctx.stroke();
      ctx.restore();
      const it = its[hiIdx];
      c5.readout.textContent = `vòng ${hiIdx} • tổng=${formatNum(it.cost, 1)} • IMU=${formatNum(it.cost_imu, 1)} • GPS=${formatNum(it.cost_gps, 1)}`;
    } else {
      c5.readout.textContent = `${its.length - 1} vòng • cuối=${formatNum(its[its.length - 1].cost, 1)}`;
    }
  }

  function renderChart6(noiseLevels, vary, noiseSerial) {
    if (c6.panel.hidden) return;
    const info = prepareCanvas(c6.canvas);
    if (!info) return;
    const { width: W, height: H, ctx, resized } = info;
    const valid = Array.isArray(noiseLevels)
      ? noiseLevels.filter((lv) => lv && lv.factor > 0 && lv.fused?.mean > 0 && lv.gps_only?.mean > 0)
      : [];
    const key = `${noiseSerial}|${W}|${H}|${hoverNoiseFrac ?? ''}`;
    if (!resized && key === c6Key) return;
    c6Key = key;

    ctx.clearRect(0, 0, W, H);
    if (valid.length === 0) {
      ctx.fillStyle = COLORS.muted;
      ctx.font = '12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Bấm nút "Tính đường sai số" để vẽ đường cong sai số theo mức nhiễu.', W / 2, H / 2);
      c6.readout.textContent = 'Chưa chạy quét';
      c6.sr.textContent = 'Chưa có dữ liệu đường sai số theo mức nhiễu.';
      return;
    }

    const xs = valid.map((lv) => Math.max(lv.factor, 1e-4));
    const allY = [];
    for (const lv of valid) {
      allY.push(lv.fused.p10, lv.fused.mean, lv.fused.p90, lv.gps_only.p10, lv.gps_only.mean, lv.gps_only.p90);
    }
    const validY = allY.filter((v) => Number.isFinite(v) && v > 0);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs, minX * 2);
    const xLog = niceLogTicks(minX, maxX);
    const yLog = niceLogTicks(Math.min(...validY, 0.1), Math.max(...validY, 10));
    const xScale = makeScaleLog(xLog.eMin, xLog.eMax, PAD.left, W - PAD.right);
    const yScale = makeScaleLog(yLog.eMin, yLog.eMax, H - PAD.bottom, PAD.top);

    ctx.strokeStyle = COLORS.line;
    ctx.fillStyle = COLORS.muted;
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    for (const tk of yLog.ticks) {
      const py = yScale(tk.value);
      ctx.beginPath(); ctx.moveTo(PAD.left, py); ctx.lineTo(W - PAD.right, py); ctx.stroke();
      ctx.fillText(`${tk.label} m`, PAD.left - 6, py + 4);
    }
    ctx.textAlign = 'center';
    for (const lv of valid) {
      ctx.fillText(`${lv.factor}×`, xScale(lv.factor), H - 7);
    }

    const drawSeries = (seriesKey, color, bandColor, dash = null) => {
      if (valid.length >= 2) {
        ctx.save();
        ctx.fillStyle = bandColor;
        ctx.beginPath();
        for (let i = 0; i < valid.length; i++) {
          const px = xScale(xs[i]), py = yScale(valid[i][seriesKey].p90);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        for (let i = valid.length - 1; i >= 0; i--) {
          ctx.lineTo(xScale(xs[i]), yScale(valid[i][seriesKey].p10));
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        if (dash) ctx.setLineDash(dash);
        ctx.beginPath();
        for (let i = 0; i < valid.length; i++) {
          const px = xScale(xs[i]), py = yScale(valid[i][seriesKey].mean);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = color;
      for (let i = 0; i < valid.length; i++) {
        ctx.beginPath();
        ctx.arc(xScale(xs[i]), yScale(valid[i][seriesKey].mean), 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    drawSeries('gps_only', COLORS.gps, COLORS.bandGps, [5, 3]);
    drawSeries('fused', COLORS.fused, COLORS.bandSigma);

    if (hoverNoiseFrac !== null) {
      const targetX = PAD.left + hoverNoiseFrac * (W - PAD.left - PAD.right);
      let bestI = 0, bestD = Infinity;
      for (let i = 0; i < valid.length; i++) {
        const d = Math.abs(xScale(xs[i]) - targetX);
        if (d < bestD) { bestD = d; bestI = i; }
      }
      const lv = valid[bestI];
      const hx = xScale(xs[bestI]);
      ctx.save();
      ctx.strokeStyle = COLORS.ink;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(hx, PAD.top); ctx.lineTo(hx, H - PAD.bottom); ctx.stroke();
      ctx.restore();
      c6.readout.textContent = `${lv.factor}× • hợp=${formatNum(lv.fused.mean, 2)} m • GPS=${formatNum(lv.gps_only.mean, 2)} m`;
    } else {
      c6.readout.textContent = `Biến thiên: ${vary === 'imu' ? 'nhiễu IMU' : 'nhiễu GPS'} (${valid.length} mức)`;
    }
    const last = valid[valid.length - 1];
    c6.sr.textContent = `Đường sai số theo mức nhiễu ${vary === 'imu' ? 'IMU' : 'GPS'}: ${valid.length} mức, ở mức ${last.factor}× kết hợp trung bình ${formatNum(last.fused.mean, 2)} m, GPS ${formatNum(last.gps_only.mean, 2)} m.`;
  }

  function syncRefMode(run) {
    const isRef = Boolean(run?.reference);
    if (isRef === lastRefMode) return;
    lastRefMode = isRef;
    c1.legend.replaceChildren(...(isRef ? c1RefLegend : c1SimLegend));
    if (c2.noteEl) {
      c2.noteEl.textContent = isRef
        ? 'Phổ mật độ công suất một phía của tín hiệu IMU thực trước và sau lọc.'
        : 'Với quy ước σ = N·√fs, mật độ công suất một phía của nhiễu trắng phẳng quanh mức 2·N².';
    }
    const c3Title = isRef
      ? '3. Độ lệch vị trí so với Đường tham chiếu (GPS chính xác)'
      : '3. Sai số vị trí theo thời gian';
    c3.titleEl.textContent = c3Title;
    c3.canvas.setAttribute('aria-label', c3Title);

    const c4Title = isRef
      ? '4. Độ lệch kết hợp so với Đường tham chiếu (GPS chính xác) và dải 3σ'
      : '4. Sai số kết hợp và dải 3σ dự đoán';
    c4.titleEl.textContent = c4Title;
    c4.canvas.setAttribute('aria-label', c4Title);
    c4.legend.replaceChildren(...(isRef ? c4RefLegend : c4SimLegend));

    const c7Title = isRef
      ? '7. Phần lệch không đổi mà thuật toán tìm ra (dải 3σ)'
      : '7. Độ lệch IMU ước lượng (dải 3σ so với giá trị thật)';
    c7.titleEl.textContent = c7Title;
    c7.canvas.setAttribute('aria-label', c7Title);
    c7.legend.replaceChildren(...(isRef ? c7RefLegend : c7SimLegend));

    // Chart 6 (noise sweep) is simulation-only: hide under reference mode, restore on 2D
    c6.panel.hidden = isRef;
    c6Key = '';
    if (isRef) {
      c6.readout.textContent = '';
      c6.sr.textContent = '';
    }
  }

  function updateSrForRun(run, runSerial) {
    if (runSerial === lastSrSerial) return;
    lastSrSerial = runSerial;
    const isRef = Boolean(run?.reference);
    const m = run?.metrics;
    const filterDesc = formatFilterLabel(run?.params);
    c1.sr.textContent = isRef
      ? `Tín hiệu IMU thực (${run?.signals?.t?.length || 0} mốc thời gian, không có tín hiệu thật), ${filterDesc}.`
      : `Tín hiệu IMU (${run?.signals?.t?.length || 0} mốc thời gian), ${filterDesc}.`;
    c2.sr.textContent = `Phổ mật độ công suất IMU trước và sau lọc (${filterDesc}).`;
    if (m?.fused) {
      c3.sr.textContent = isRef
        ? `Độ lệch vị trí so với Đường tham chiếu (GPS chính xác): RMSE kết hợp ${formatNum(m.fused.rmse, 2)} m, chỉ GPS ${formatNum(m.gps_only?.rmse, 2)} m, chỉ IMU ${formatNum(m.imu_only?.rmse, 2)} m.`
        : `Sai số vị trí: RMSE kết hợp ${formatNum(m.fused.rmse, 2)} m, chỉ GPS ${formatNum(m.gps_only?.rmse, 2)} m, chỉ IMU ${formatNum(m.imu_only?.rmse, 2)} m.`;
      c4.sr.textContent = isRef
        ? `Độ lệch kết hợp so với Đường tham chiếu (GPS chính xác) (RMSE ${formatNum(m.fused.rmse, 2)} m) so với dải 3σ dự đoán của thuật toán.`
        : `Sai số kết hợp (RMSE ${formatNum(m.fused.rmse, 2)} m) so với dải 3σ dự đoán của thuật toán.`;
    }
    if (Array.isArray(run?.iterations) && run.iterations.length > 0) {
      const it0 = run.iterations[0].cost;
      const itEnd = run.iterations[run.iterations.length - 1].cost;
      c5.sr.textContent = `Tổng độ lệch giảm từ ${formatNum(it0, 1)} xuống ${formatNum(itEnd, 1)} sau ${run.iterations.length - 1} vòng lặp.`;
    }
  }

  function renderChart7(run, runSerial) {
    const rows = convertOffsetsToDisplay(run?.offset);
    if (!rows) {
      c7.panel.hidden = true;
      c7Key = '';
      return;
    }
    c7.panel.hidden = false;
    const info = prepareCanvas(c7.canvas);
    if (!info) return;
    const { width: W, height: H, ctx, resized } = info;
    const key = `${runSerial}|${W}|${H}`;
    if (!resized && key === c7Key) return;
    c7Key = key;

    ctx.clearRect(0, 0, W, H);
    const trackL = 14;
    const trackR = W - 14;
    const laneH = H / 3;

    const isRef = Boolean(run?.reference);
    const summaryParts = [];
    rows.forEach((row, idx) => {
      const yTop = idx * laneH;
      const yLabel = yTop + 15;
      const yBar = yTop + 38;
      const yTick = yTop + 58;
      if (idx > 0) {
        ctx.strokeStyle = COLORS.line;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, yTop); ctx.lineTo(W, yTop); ctx.stroke();
      }

      const est = row.estVal ?? 0;
      const sig3 = 3 * (row.sigmaVal ?? 0);
      const tru = isRef ? null : row.trueVal;
      const vals = [0, est - sig3, est + sig3];
      if (Number.isFinite(tru)) vals.push(tru);
      let lo = Math.min(...vals);
      let hi = Math.max(...vals);
      const span = Math.max(hi - lo, row.unit === 'mg' ? 4 : 0.08);
      lo -= span * 0.16;
      hi += span * 0.16;
      const xScale = makeScaleLinear(lo, hi, trackL, trackR);

      // Top row of lane: title left, value right (full width, zero overlap at 390 px)
      const dec = row.unit === 'mg' ? 1 : 3;
      ctx.fillStyle = COLORS.ink;
      ctx.font = '600 11.5px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${row.label} (${row.unit})`, trackL, yLabel);

      ctx.fillStyle = COLORS.muted;
      ctx.font = '11px Consolas, ui-monospace, monospace';
      ctx.textAlign = 'right';
      const truTxt = Number.isFinite(tru) ? ` • thật ${formatNum(tru, dec)}` : '';
      ctx.fillText(`${formatNum(est, dec)} ± ${formatNum(sig3, dec)}${truTxt}`, trackR, yLabel);

      // Horizontal track + zero tick
      ctx.strokeStyle = COLORS.line;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(trackL, yBar); ctx.lineTo(trackR, yBar); ctx.stroke();

      const x0 = xScale(0);
      if (x0 >= trackL && x0 <= trackR) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.beginPath(); ctx.moveTo(x0, yBar - 9); ctx.lineTo(x0, yBar + 9); ctx.stroke();
      }

      // Min/max tick labels
      ctx.fillStyle = COLORS.muted;
      ctx.font = '10.5px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(formatNum(lo, dec), trackL, yTick);
      ctx.textAlign = 'right';
      ctx.fillText(formatNum(hi, dec), trackR, yTick);

      // 3-sigma bar
      const xLo = xScale(est - sig3);
      const xHi = xScale(est + sig3);
      ctx.save();
      ctx.strokeStyle = COLORS.fused;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(xLo, yBar); ctx.lineTo(xHi, yBar);
      ctx.moveTo(xLo, yBar - 6); ctx.lineTo(xLo, yBar + 6);
      ctx.moveTo(xHi, yBar - 6); ctx.lineTo(xHi, yBar + 6);
      ctx.stroke();

      // Estimated value dot
      ctx.fillStyle = COLORS.fused;
      ctx.beginPath();
      ctx.arc(xScale(est), yBar, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // True value dashed vertical tick
      if (Number.isFinite(tru)) {
        const xt = xScale(tru);
        ctx.strokeStyle = COLORS.truth;
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(xt, yBar - 11);
        ctx.lineTo(xt, yBar + 11);
        ctx.stroke();
      }
      ctx.restore();

      summaryParts.push(`${row.key}: ước lượng ${formatNum(est, dec)} ± ${formatNum(sig3, dec)} ${row.unit}${Number.isFinite(tru) ? ` (thật ${formatNum(tru, dec)} ${row.unit})` : ''}`);
    });

    c7.readout.textContent = isRef
      ? 'Phần lệch không đổi mà thuật toán tìm ra (dải 3σ)'
      : 'Ước lượng độ lệch IMU (dải 3σ)';
    c7.sr.textContent = isRef
      ? `Phần lệch không đổi mà thuật toán tìm ra (không có giá trị thật): ${summaryParts.join('; ')}.`
      : `Độ lệch IMU ước lượng: ${summaryParts.join('; ')}.`;
  }

  return {
    render({ run, runSerial = 0, duration, time, noiseLevels, noiseVary, noiseSerial = 0 }) {
      lastDuration = Math.max(duration || 60, 0.1);
      if (hoverTime !== null && hoverTime > lastDuration) hoverTime = lastDuration;
      syncRefMode(run);
      const cache = getRunCache(run, runSerial);
      updateSrForRun(run, runSerial);
      renderChart1(run, cache, lastDuration, time);
      renderChart2(run, runSerial);
      renderChart3(run, cache, lastDuration, time);
      renderChart4(run, cache, lastDuration, time);
      renderChart5(run, runSerial);
      renderChart6(noiseLevels, noiseVary, noiseSerial);
      renderChart7(run, runSerial);
    },
    destroy() {
      for (const off of hoverListeners) off();
      host.replaceChildren();
    },
  };
}
