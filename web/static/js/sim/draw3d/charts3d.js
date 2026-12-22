// Five HiDPI Canvas charts for Stage 3 Part D (3D Simulation):
// 1. Horizontal error over time (GPS vs fusion)
// 2. Height z over time (truth, GPS with wrong ringed, fusion)
// 3. Heading (yaw) error over time (deg)
// 4. Offsets over time (acc in mg / gyro in deg/s, estimated vs true dashed)
// 5. 3-axis IMU signals in vehicle axes (acc incl. gravity / gyro in deg/s, 5 s or full window)

import {
  niceLinearTicks,
  makeScaleLinear,
  makeScaleLog,
  findIndexAtTime,
  getExactTruthSeries,
  computeHeadingErrorDeg,
  computeGpsHorizError,
  computeErrMax,
  computeErrLogSpec,
  computeZRange,
  medianStep,
  fusionStateLabel,
  offsetReasonLabel,
  formatNum,
  MPS2_TO_MG,
} from './core3d.js';
import { COLORS, el, makeLegendItem, prepareCanvas } from '../draw/canvas.js';

const PAD = { left: 54, right: 14, top: 16, bottom: 26 };
const AXIS_COLORS = ['#d9660a', '#0b6e6e', '#7b4fc9']; // X, Y, Z

function createCard(title, legendItems) {
  const panel = el('section', 'sd-panel');
  const head = el('div', 'sd-head');
  head.appendChild(el('h3', 'sd-title', title));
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
  return { panel, head, readout, canvas, sr };
}

function drawGapBand(ctx, H, xScale, t0, t1, gap) {
  if (!gap || !Number.isFinite(gap.start) || !Number.isFinite(gap.end) || gap.end <= gap.start) return;
  const g0 = Math.max(t0, gap.start), g1 = Math.min(t1, gap.end);
  if (g1 <= g0) return;
  const x0 = xScale(g0), x1 = xScale(g1);
  ctx.save();
  ctx.fillStyle = COLORS.bandGap;
  ctx.fillRect(x0, PAD.top, Math.max(2, x1 - x0), H - PAD.top - PAD.bottom);
  ctx.strokeStyle = 'rgba(161, 38, 34, 0.45)';
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(x0, PAD.top); ctx.lineTo(x0, H - PAD.bottom);
  ctx.moveTo(x1, PAD.top); ctx.lineTo(x1, H - PAD.bottom);
  ctx.stroke();
  if (x1 - x0 >= 44) {
    ctx.fillStyle = COLORS.danger;
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Mất GPS', (x0 + x1) / 2, PAD.top + 11);
  }
  ctx.restore();
}

function drawTimeLine(ctx, H, xScale, time, hoverTime, t0, t1) {
  const T = PAD.top, B = H - PAD.bottom;
  if (Number.isFinite(time) && time >= t0 && time <= t1) {
    const px = xScale(time);
    ctx.save();
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px, T); ctx.lineTo(px, B); ctx.stroke();
    ctx.restore();
  }
  if (Number.isFinite(hoverTime) && hoverTime >= t0 && hoverTime <= t1) {
    const hx = xScale(hoverTime);
    ctx.save();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(hx, T); ctx.lineTo(hx, B); ctx.stroke();
    ctx.restore();
  }
}

function drawAxes(ctx, W, H, xTicks, yTicks, xScale, yScale, xUnit, yUnit) {
  const L = PAD.left, R = W - PAD.right, T = PAD.top, B = H - PAD.bottom;
  ctx.strokeStyle = COLORS.line; ctx.lineWidth = 1;
  ctx.fillStyle = COLORS.muted; ctx.font = '11px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'right';
  for (const yv of yTicks) {
    const py = yScale(yv);
    if (py < T - 2 || py > B + 2) continue;
    ctx.beginPath(); ctx.moveTo(L, py); ctx.lineTo(R, py); ctx.stroke();
    const dec = Math.abs(yv) >= 100 ? 0 : Math.abs(yv) < 1 && yv !== 0 ? 2 : 1;
    ctx.fillText(formatNum(yv, dec), L - 6, py + 4);
  }
  ctx.textAlign = 'center';
  for (const xv of xTicks) {
    const px = xScale(xv);
    if (px < L - 2 || px > R + 2) continue;
    ctx.fillText(`${formatNum(xv, 0)} ${xUnit}`, px, H - 7);
  }
  if (yUnit) { ctx.textAlign = 'left'; ctx.fillText(yUnit, L + 4, T + 10); }
}

function drawLine(ctx, xs, ys, cutIdx, xScale, yScale, color, width, dash = null, alpha = 1, maxGapDt = Infinity) {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return;
  const cut = Math.max(0, Math.min(n - 1, cutIdx));
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = alpha;
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  let drawing = false;
  let prevX = -Infinity;
  for (let i = 0; i <= cut; i++) {
    if (!Number.isFinite(ys[i]) || !Number.isFinite(xs[i])) { drawing = false; continue; }
    if (drawing && Number.isFinite(maxGapDt) && xs[i] - prevX > maxGapDt) {
      drawing = false;
    }
    const px = xScale(xs[i]), py = yScale(ys[i]);
    if (!drawing) { ctx.moveTo(px, py); drawing = true; } else ctx.lineTo(px, py);
    prevX = xs[i];
  }
  ctx.stroke();
  ctx.restore();
}

export function createCharts3D(host, { onDirty } = {}) {
  host.replaceChildren();
  const grid = el('div', 'sd-charts-grid');
  host.appendChild(grid);

  let errScale = 'linear'; // 'linear' | 'log'
  let offsetMode = 'acc'; // 'acc' (mg) | 'gyro' (deg/s)
  let sigMode = 'acc';    // 'acc' | 'gyro'
  let sigWin = '5s';      // '5s' | 'full'
  let hoverTime = null;
  let lastDuration = 60;
  let lastC5Start = 0;
  let lastC5End = 5;

  const c1 = createCard('1. Sai số ngang theo thời gian', [
    makeLegendItem(COLORS.fused, 'Kết hợp 3D (nét đậm)', 'line'),
    makeLegendItem(COLORS.gps, 'Chỉ GPS (nét mảnh)', 'line'),
  ]);
  const errScaleBtns = el('div', 'sd-btn-group');
  for (const [k, lbl] of [['linear', 'Tuyến tính'], ['log', 'Log']]) {
    const b = el('button', `sd-btn${k === errScale ? ' sd-btn-active' : ''}`, lbl);
    b.type = 'button';
    b.addEventListener('click', () => {
      errScale = k;
      for (const ch of errScaleBtns.children) ch.classList.toggle('sd-btn-active', ch === b);
      if (onDirty) onDirty();
    });
    errScaleBtns.appendChild(b);
  }
  c1.head.appendChild(errScaleBtns);
  const c2 = createCard('2. Độ cao z theo thời gian', [
    makeLegendItem(COLORS.truthLight, 'Đường thật', 'line'),
    makeLegendItem(COLORS.fused, 'Kết hợp 3D', 'line'),
    makeLegendItem(COLORS.gps, 'GPS', 'dot'),
  ]);
  const c3 = createCard('3. Sai số hướng (yaw) theo thời gian', [
    makeLegendItem(COLORS.fused, 'Lệch hướng kết hợp (°)', 'line'),
  ]);
  const c4 = createCard('4. Độ lệch cảm biến theo thời gian', [
    makeLegendItem(AXIS_COLORS[0], 'Trục X (liền: ước lượng, đứt: thật)', 'line'),
    makeLegendItem(AXIS_COLORS[1], 'Trục Y', 'line'),
    makeLegendItem(AXIS_COLORS[2], 'Trục Z', 'line'),
  ]);
  const offBtns = el('div', 'sd-btn-group');
  for (const [k, lbl] of [['acc', 'Gia tốc (mg)'], ['gyro', 'Con quay (°/s)']]) {
    const b = el('button', `sd-btn${k === offsetMode ? ' sd-btn-active' : ''}`, lbl);
    b.type = 'button';
    b.addEventListener('click', () => {
      offsetMode = k;
      for (const ch of offBtns.children) ch.classList.toggle('sd-btn-active', ch === b);
      if (onDirty) onDirty();
    });
    offBtns.appendChild(b);
  }
  c4.head.appendChild(offBtns);

  const c5 = createCard('5. Tín hiệu IMU 3 trục (hệ trục xe)', [
    makeLegendItem(AXIS_COLORS[0], 'X', 'line'),
    makeLegendItem(AXIS_COLORS[1], 'Y', 'line'),
    makeLegendItem(AXIS_COLORS[2], 'Z', 'line'),
  ]);
  const c5Note = el('p', 'sd-note', 'Hệ trục xe; gia tốc đã gồm trọng lực g.');
  c5.panel.appendChild(c5Note);

  const sigBtns = el('div', 'sd-btn-group');
  const sigWinBtns = new Map();
  const sigModeBtns = new Map();
  for (const [k, lbl] of [['5s', '5 giây'], ['full', 'Cả đường chạy'], ['acc', 'Gia tốc'], ['gyro', 'Con quay']]) {
    const b = el('button', `sd-btn${k === sigWin || k === sigMode ? ' sd-btn-active' : ''}`, lbl);
    b.type = 'button';
    b.addEventListener('click', () => {
      if (k === '5s' || k === 'full') {
        sigWin = k;
        for (const [wk, wb] of sigWinBtns.entries()) wb.classList.toggle('sd-btn-active', wk === k);
      } else {
        sigMode = k;
        for (const [mk, mb] of sigModeBtns.entries()) mb.classList.toggle('sd-btn-active', mk === k);
      }
      if (onDirty) onDirty();
    });
    if (k === '5s' || k === 'full') sigWinBtns.set(k, b); else sigModeBtns.set(k, b);
    sigBtns.appendChild(b);
  }
  c5.head.appendChild(sigBtns);

  grid.append(c1.panel, c2.panel, c3.panel, c4.panel, c5.panel);

  // Shared pointer hover across all 5 time charts
  const hoverOff = [];
  for (const [cv, isC5] of [[c1.canvas, false], [c2.canvas, false], [c3.canvas, false], [c4.canvas, false], [c5.canvas, true]]) {
    const onMove = (ev) => {
      const rect = cv.getBoundingClientRect();
      const plotW = Math.max(1, rect.width - PAD.left - PAD.right);
      const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left - PAD.left) / plotW));
      hoverTime = isC5 ? lastC5Start + frac * Math.max(0.01, lastC5End - lastC5Start) : frac * lastDuration;
      if (onDirty) onDirty();
    };
    const onLeave = () => { hoverTime = null; if (onDirty) onDirty(); };
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerleave', onLeave);
    hoverOff.push(() => { cv.removeEventListener('pointermove', onMove); cv.removeEventListener('pointerleave', onLeave); });
  }

  let cachedKey = '';
  let cachedGpsH = [];
  let cachedGpsMaxGap = Infinity;
  let cachedYawErr = [];
  let cachedErrMax = 1;
  let cachedErrLog = computeErrLogSpec([], []);
  let cachedYawMax = 2;
  let cachedZRange = { lo: -2, hi: 12 };

  function render({ data, fusion, stale = false, fusionState = 'none', duration, time, dataSerial = 0, fusionSerial = 0 }) {
    if (!data) return;
    const dur = Math.max(duration || 60, 0.1);
    lastDuration = dur;
    if (hoverTime !== null && hoverTime > dur) hoverTime = dur;

    const ck = `${dataSerial}|${fusionSerial}`;
    if (ck !== cachedKey) {
      cachedKey = ck;
      const exactTruth = getExactTruthSeries(data);
      cachedGpsH = computeGpsHorizError(exactTruth, data.gps);
      const gpsStep = medianStep(data.gps?.t);
      cachedGpsMaxGap = Number.isFinite(gpsStep) ? 1.5 * gpsStep : Infinity;
      cachedYawErr = fusion?.estimate ? computeHeadingErrorDeg(exactTruth, fusion.estimate) : [];
      cachedZRange = computeZRange(data, fusion);
      cachedErrMax = computeErrMax(cachedGpsH, fusion?.errors?.h);
      cachedErrLog = computeErrLogSpec(cachedGpsH, fusion?.errors?.h);
      let ym = 2;
      for (const v of cachedYawErr) if (Number.isFinite(v)) ym = Math.max(ym, Math.abs(v));
      cachedYawMax = ym * 1.15;
    }

    const allAlpha = stale ? 0.45 : 1;
    const stalePrefix = stale ? 'giá trị cũ • ' : '';
    const waitLabel = fusionStateLabel(fusionState);

    // Chart 1: Horizontal error (GPS vs fusion) — fitted to full range (linear or log) and clipped to plot box
    {
      const info = prepareCanvas(c1.canvas);
      if (info) {
        const { width: W, height: H, ctx } = info;
        ctx.clearRect(0, 0, W, H);
        const xs = makeScaleLinear(0, dur, PAD.left, W - PAD.right);
        const isLog = errScale === 'log';
        const ys = isLog
          ? makeScaleLog(cachedErrLog.eMin, cachedErrLog.eMax, H - PAD.bottom, PAD.top)
          : makeScaleLinear(0, cachedErrMax, H - PAD.bottom, PAD.top);
        drawGapBand(ctx, H, xs, 0, dur, data.gap);
        if (isLog) {
          const L = PAD.left, R = W - PAD.right, T = PAD.top, B = H - PAD.bottom;
          ctx.strokeStyle = COLORS.line; ctx.lineWidth = 1;
          ctx.fillStyle = COLORS.muted; ctx.font = '11px "Segoe UI", system-ui, sans-serif';
          ctx.textAlign = 'right';
          for (const tk of cachedErrLog.ticks) {
            const py = ys(tk.value);
            if (py < T - 2 || py > B + 2) continue;
            ctx.beginPath(); ctx.moveTo(L, py); ctx.lineTo(R, py); ctx.stroke();
            ctx.fillText(tk.label, L - 6, py + 4);
          }
          ctx.textAlign = 'center';
          for (const xv of niceLinearTicks(0, dur, 5)) {
            const px = xs(xv);
            if (px < L - 2 || px > R + 2) continue;
            ctx.fillText(`${formatNum(xv, 0)} s`, px, H - 7);
          }
          ctx.textAlign = 'left'; ctx.fillText('m (log)', L + 4, T + 10);
        } else {
          drawAxes(ctx, W, H, niceLinearTicks(0, dur, 5), niceLinearTicks(0, cachedErrMax, 4), xs, ys, 's', 'm');
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(PAD.left, PAD.top, W - PAD.left - PAD.right, H - PAD.top - PAD.bottom);
        ctx.clip();
        if (data.gps?.t) drawLine(ctx, data.gps.t, cachedGpsH, findIndexAtTime(data.gps.t, time), xs, ys, COLORS.gps, 1.4, null, allAlpha, cachedGpsMaxGap);
        if (fusion?.errors?.t) drawLine(ctx, fusion.errors.t, fusion.errors.h, findIndexAtTime(fusion.errors.t, time), xs, ys, COLORS.fused, 2.2, null, allAlpha);
        ctx.restore();
        drawTimeLine(ctx, H, xs, time, hoverTime, 0, dur);
        c1.readout.textContent = fusion?.metrics ? `${stalePrefix}RMSE ngang=${formatNum(fusion.metrics.rmse_h, 2)} m` : `${stalePrefix}${waitLabel}`;
      }
    }

    // Chart 2: Height z (fitted to all drawn values: truth.z, gps.z, estimate.z)
    {
      const info = prepareCanvas(c2.canvas);
      if (info && data.truth?.z) {
        const { width: W, height: H, ctx } = info;
        ctx.clearRect(0, 0, W, H);
        const { lo, hi } = cachedZRange;
        const xs = makeScaleLinear(0, dur, PAD.left, W - PAD.right);
        const ys = makeScaleLinear(lo, hi, H - PAD.bottom, PAD.top);
        drawGapBand(ctx, H, xs, 0, dur, data.gap);
        drawAxes(ctx, W, H, niceLinearTicks(0, dur, 5), niceLinearTicks(lo, hi, 4), xs, ys, 's', 'm');
        ctx.save();
        ctx.beginPath();
        ctx.rect(PAD.left, PAD.top, W - PAD.left - PAD.right, H - PAD.top - PAD.bottom);
        ctx.clip();
        drawLine(ctx, data.truth.t, data.truth.z, findIndexAtTime(data.truth.t, time), xs, ys, COLORS.truthLight, 2.8, null, allAlpha);
        if (data.gps?.z) {
          const cutG = findIndexAtTime(data.gps.t, time);
          const wrongArr = Array.isArray(data.gps.wrong) ? data.gps.wrong : null;
          ctx.globalAlpha = allAlpha;
          for (let i = 0; i <= cutG; i++) {
            const gx = xs(data.gps.t[i]), gy = ys(data.gps.z[i]);
            ctx.fillStyle = COLORS.gps; ctx.beginPath(); ctx.arc(gx, gy, 2, 0, Math.PI * 2); ctx.fill();
            if (wrongArr && wrongArr[i]) {
              ctx.strokeStyle = COLORS.danger; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(gx, gy, 4.5, 0, Math.PI * 2); ctx.stroke();
            }
          }
          ctx.globalAlpha = 1;
        }
        if (fusion?.estimate?.z) {
          drawLine(ctx, fusion.estimate.t, fusion.estimate.z, findIndexAtTime(fusion.estimate.t, time), xs, ys, COLORS.fused, 2.1, null, allAlpha);
        }
        ctx.restore();
        drawTimeLine(ctx, H, xs, time, hoverTime, 0, dur);
        c2.readout.textContent = stale ? 'giá trị cũ' : '';
      }
    }

    // Chart 3: Heading (yaw) error
    {
      const info = prepareCanvas(c3.canvas);
      if (info) {
        const { width: W, height: H, ctx } = info;
        ctx.clearRect(0, 0, W, H);
        if (fusion?.estimate?.t && cachedYawErr.length > 1) {
          const xs = makeScaleLinear(0, dur, PAD.left, W - PAD.right);
          const ys = makeScaleLinear(-cachedYawMax, cachedYawMax, H - PAD.bottom, PAD.top);
          drawGapBand(ctx, H, xs, 0, dur, data.gap);
          drawAxes(ctx, W, H, niceLinearTicks(0, dur, 5), niceLinearTicks(-cachedYawMax, cachedYawMax, 4), xs, ys, 's', '°');
          ctx.save();
          ctx.beginPath();
          ctx.rect(PAD.left, PAD.top, W - PAD.left - PAD.right, H - PAD.top - PAD.bottom);
          ctx.clip();
          drawLine(ctx, fusion.estimate.t, cachedYawErr, findIndexAtTime(fusion.estimate.t, time), xs, ys, COLORS.fused, 2, null, allAlpha);
          ctx.restore();
          drawTimeLine(ctx, H, xs, time, hoverTime, 0, dur);
          c3.readout.textContent = fusion.metrics ? `${stalePrefix}RMSE hướng=${formatNum(fusion.metrics.yaw_deg, 2)}°` : stale ? 'giá trị cũ' : '';
        } else {
          ctx.fillStyle = COLORS.muted; ctx.font = '12px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(waitLabel, W / 2, H / 2);
          c3.readout.textContent = `${stalePrefix}${waitLabel}`;
        }
      }
    }

    // Chart 4: Offsets over time
    {
      const info = prepareCanvas(c4.canvas);
      if (info) {
        const { width: W, height: H, ctx } = info;
        ctx.clearRect(0, 0, W, H);
        const off = fusion?.offset;
        if (!fusion) {
          ctx.fillStyle = COLORS.muted; ctx.font = '12px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(waitLabel, W / 2, H / 2);
          c4.readout.textContent = `${stalePrefix}${waitLabel}`;
        } else if (!off || !Array.isArray(off.t) || off.t.length < 2) {
          const reasonTxt = offsetReasonLabel(fusion.offset_reason);
          ctx.fillStyle = COLORS.muted; ctx.font = '12px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(reasonTxt, W / 2, H / 2);
          c4.readout.textContent = `${stalePrefix}${reasonTxt}`;
        } else {
          // Section 5: acc offsets are in m/s^2 (convert to mg), gyro offsets are already in deg/s
          const factor = offsetMode === 'acc' ? MPS2_TO_MG : 1;
          const unit = offsetMode === 'acc' ? 'mg' : '°/s';
          const estLists = (off[offsetMode] || []).map((a) => a.map((v) => v * factor));
          const truLists = (off[`${offsetMode}_true`] || []).map((a) => a.map((v) => v * factor));
          let lo = -1, hi = 1;
          for (const arr of [...estLists, ...truLists]) {
            for (const v of arr) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
          }
          const pad = Math.max(0.5, (hi - lo) * 0.15);
          const xs = makeScaleLinear(0, dur, PAD.left, W - PAD.right);
          const ys = makeScaleLinear(lo - pad, hi + pad, H - PAD.bottom, PAD.top);
          drawGapBand(ctx, H, xs, 0, dur, data.gap);
          drawAxes(ctx, W, H, niceLinearTicks(0, dur, 5), niceLinearTicks(lo - pad, hi + pad, 4), xs, ys, 's', unit);
          ctx.save();
          ctx.beginPath();
          ctx.rect(PAD.left, PAD.top, W - PAD.left - PAD.right, H - PAD.top - PAD.bottom);
          ctx.clip();
          const cut = findIndexAtTime(off.t, time);
          for (let k = 0; k < 3; k++) {
            if (truLists[k]) drawLine(ctx, off.t, truLists[k], cut, xs, ys, AXIS_COLORS[k], 1.3, [4, 3], 0.7 * allAlpha);
            if (estLists[k]) drawLine(ctx, off.t, estLists[k], cut, xs, ys, AXIS_COLORS[k], 2.0, null, allAlpha);
          }
          ctx.restore();
          drawTimeLine(ctx, H, xs, time, hoverTime, 0, dur);
          c4.readout.textContent = `${stalePrefix}${offsetMode === 'acc' ? 'Gia tốc (mg)' : 'Con quay (°/s)'}`;
        }
      }
    }

    // Chart 5: 3-axis IMU signals
    {
      const info = prepareCanvas(c5.canvas);
      if (info && data.signals?.t?.length > 1) {
        const { width: W, height: H, ctx } = info;
        ctx.clearRect(0, 0, W, H);
        const t = data.signals.t;
        const lists = data.signals[sigMode] || [];
        const unit = sigMode === 'acc' ? 'm/s²' : '°/s';
        const win = sigWin === '5s' && dur > 5 ? 5 : dur;
        const t0 = Math.max(0, Math.min(dur - win, time - win / 2));
        const t1 = t0 + win;
        lastC5Start = t0;
        lastC5End = t1;
        const i0 = Math.max(0, findIndexAtTime(t, t0));
        const i1 = Math.min(t.length - 1, findIndexAtTime(t, t1) + 1);
        let lo = Infinity, hi = -Infinity;
        for (const arr of lists) {
          for (let i = i0; i <= i1; i++) {
            if (Number.isFinite(arr[i])) { if (arr[i] < lo) lo = arr[i]; if (arr[i] > hi) hi = arr[i]; }
          }
        }
        if (!Number.isFinite(lo)) { lo = -1; hi = 1; }
        const pad = Math.max(0.1, (hi - lo) * 0.12);
        const xs = makeScaleLinear(t0, t1, PAD.left, W - PAD.right);
        const ys = makeScaleLinear(lo - pad, hi + pad, H - PAD.bottom, PAD.top);
        drawGapBand(ctx, H, xs, t0, t1, data.gap);
        drawAxes(ctx, W, H, niceLinearTicks(t0, t1, 5), niceLinearTicks(lo - pad, hi + pad, 4), xs, ys, 's', unit);
        ctx.save();
        ctx.beginPath();
        ctx.rect(PAD.left, PAD.top, W - PAD.left - PAD.right, H - PAD.top - PAD.bottom);
        ctx.clip();
        const subT = t.slice(i0, i1 + 1);
        const subCut = Math.max(0, Math.min(subT.length - 1, findIndexAtTime(t, time) - i0));
        for (let k = 0; k < Math.min(3, lists.length); k++) {
          drawLine(ctx, subT, lists[k].slice(i0, i1 + 1), subCut, xs, ys, AXIS_COLORS[k], 1.6, null, allAlpha);
        }
        ctx.restore();
        drawTimeLine(ctx, H, xs, time, hoverTime, t0, t1);
        const stride = Number.isInteger(data.signals.stride) && data.signals.stride > 1 ? ` • 1 trong ${data.signals.stride} mẫu` : '';
        c5.readout.textContent = `${stalePrefix}${sigMode === 'acc' ? 'Gia tốc' : 'Con quay'} (${sigWin === '5s' ? '5 s' : 'cả đường'})${stride}`;
        c5Note.textContent = `Hệ trục xe; gia tốc đã gồm trọng lực g${stride ? ` (${stride.slice(3)})` : ''}.`;
      }
    }
  }

  return {
    render,
    destroy() {
      for (const off of hoverOff) off();
      host.replaceChildren();
    },
  };
}
