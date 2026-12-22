// 2D Top-View Canvas renderer for Stage 3 Simulation.
// Equal-scale axes, scale bar, wide light truth, GPS dots, IMU-only dashed,
// fusion solid+dots, pinned runs with distinct dash styles, vehicle heading & 3-sigma ellipse.

import {
  niceStep,
  findIndexAtTime,
  interpolateAtTime,
  interpolateAngleAtTime,
  isInGap,
  findNearestGpsReading,
  formatNum,
} from './core.js';
import { COLORS, PIN_STYLES, el, makeLegendItem, prepareCanvas, drawArrow2D } from './canvas.js';

export function createMap2D(host, { onDirty } = {}) {
  host.replaceChildren();
  const panel = el('section', 'sd-panel');
  const head = el('div', 'sd-head');
  head.appendChild(el('h3', 'sd-title', 'Bản đồ 2D (nhìn từ trên)'));
  const readout = el('span', 'sd-readout', '');
  head.appendChild(readout);

  const legend = el('div', 'sd-legend');
  const baseLegendItems = [
    makeLegendItem(COLORS.truthLight, 'Đường thật (dày)', 'line'),
    makeLegendItem(COLORS.fused, 'Kết hợp IMU + GPS (nét liền)', 'line'),
    makeLegendItem(COLORS.gps, 'GPS (chấm)', 'dot'),
    makeLegendItem(COLORS.imu, 'Chỉ dùng IMU (nét đứt, có thể ra ngoài khung)', 'dashed'),
  ];
  const refLegendItems = [
    makeLegendItem(COLORS.truthLight, 'Đường tham chiếu (GPS chính xác)', 'line'),
    makeLegendItem(COLORS.fused, 'Kết hợp IMU + GPS (nét liền)', 'line'),
    makeLegendItem(COLORS.gps, 'GPS (chấm)', 'dot'),
    makeLegendItem(COLORS.imu, 'Chỉ dùng IMU (nét đứt, có thể ra ngoài khung)', 'dashed'),
  ];
  legend.append(...baseLegendItems);

  const wrap = el('div', 'sd-canvas-wrap');
  const canvas = el('canvas', 'sd-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Bản đồ 2D quỹ đạo từ trên xuống');
  wrap.appendChild(canvas);

  const srText = el('p', 'sd-sr-only', '');
  panel.append(head, legend, wrap, srText);
  host.appendChild(panel);

  let lastSrSerial = -1;
  let lastLegendSerial = -1;
  let hoverPt = null; // { x, y } in CSS canvas pixels
  let lastHoverGpsIdx = -1;

  const onPointerMove = (ev) => {
    const rect = canvas.getBoundingClientRect();
    hoverPt = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    if (onDirty) onDirty();
  };
  const onPointerLeave = () => {
    hoverPt = null;
    if (lastHoverGpsIdx !== -1) {
      lastHoverGpsIdx = -1;
      if (onDirty) onDirty();
    }
  };
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);

  function syncLegend(run, pinned, runSerial) {
    if (runSerial !== undefined && runSerial === lastLegendSerial) return;
    lastLegendSerial = runSerial;
    const isRef = Boolean(run?.reference);
    const extras = [];
    if (run?.gap && run.gap.end > run.gap.start) {
      extras.push(makeLegendItem(COLORS.danger, 'Đoạn mất GPS (nét đứt đỏ)', 'dashed'));
    }
    if (!isRef && Array.isArray(run?.gps?.wrong) && run.gps.wrong.some(Boolean)) {
      extras.push(makeLegendItem(COLORS.danger, 'GPS báo sai (vòng đỏ)', 'ring'));
    }
    if (Array.isArray(run?.gps?.weight) && run.gps.weight.some((w) => Number.isFinite(w) && w < 0.999)) {
      extras.push(makeLegendItem('rgba(42, 120, 214, 0.35)', 'GPS giảm trọng số (nhạt)', 'dot'));
    }
    const pinItems = (pinned || []).slice(0, 3).map((p, idx) => {
      const st = PIN_STYLES[idx % PIN_STYLES.length];
      return makeLegendItem(st.color, `Ghim: ${p?.title || `#${idx + 1}`}`, idx === 1 ? 'dotted' : 'dashed');
    });
    legend.replaceChildren(...(isRef ? refLegendItems : baseLegendItems), ...extras, ...pinItems);
  }

  function drawPolylineSplit(ctx, xs, ys, splitIdx, px, py, styleFull, styleFaint) {
    const n = Math.min(xs.length, ys.length);
    if (n < 2) return;
    const cut = Math.max(0, Math.min(n - 1, splitIdx));

    if (cut < n - 1) {
      ctx.save();
      ctx.strokeStyle = styleFaint.color;
      ctx.lineWidth = styleFaint.width;
      ctx.globalAlpha = styleFaint.alpha ?? 0.22;
      if (styleFaint.dash) ctx.setLineDash(styleFaint.dash);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(px(xs[cut]), py(ys[cut]));
      for (let i = cut + 1; i < n; i++) ctx.lineTo(px(xs[i]), py(ys[i]));
      ctx.stroke();
      ctx.restore();
    }

    if (cut >= 1) {
      ctx.save();
      ctx.strokeStyle = styleFull.color;
      ctx.lineWidth = styleFull.width;
      ctx.globalAlpha = styleFull.alpha ?? 1;
      if (styleFull.dash) ctx.setLineDash(styleFull.dash);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(px(xs[0]), py(ys[0]));
      for (let i = 1; i <= cut; i++) ctx.lineTo(px(xs[i]), py(ys[i]));
      ctx.stroke();
      ctx.restore();
    }
  }

  function render({ run, runSerial = 0, pinned = [], bounds, time }) {
    const info = prepareCanvas(canvas);
    if (!info || !run || !bounds) return;
    const { width: W, height: H, ctx } = info;

    syncLegend(run, pinned, runSerial);

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, W, H);

    const padL = 16, padR = 16, padT = 18, padB = 26;
    const plotW = Math.max(10, W - padL - padR);
    const plotH = Math.max(10, H - padT - padB);
    const worldW = Math.max(1e-6, bounds.maxX - bounds.minX);
    const worldH = Math.max(1e-6, bounds.maxY - bounds.minY);
    const scale = Math.min(plotW / worldW, plotH / worldH);
    const cxPx = padL + plotW / 2;
    const cyPx = padT + plotH / 2;
    const px = (wx) => cxPx + (wx - bounds.cx) * scale;
    const py = (wy) => cyPx - (wy - bounds.cy) * scale;

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    // Equal-scale grid
    const stepM = niceStep(bounds.span / 5);
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 1;
    const x0 = Math.ceil(bounds.minX / stepM) * stepM;
    for (let wx = x0; wx <= bounds.maxX; wx += stepM) {
      const gx = px(wx);
      ctx.beginPath(); ctx.moveTo(gx, padT); ctx.lineTo(gx, padT + plotH); ctx.stroke();
    }
    const y0 = Math.ceil(bounds.minY / stepM) * stepM;
    for (let wy = y0; wy <= bounds.maxY; wy += stepM) {
      const gy = py(wy);
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + plotW, gy); ctx.stroke();
    }

    // 1. Ground truth: wide & light underneath
    if (run.truth) {
      const cutT = findIndexAtTime(run.truth.t, time);
      drawPolylineSplit(
        ctx, run.truth.x, run.truth.y, cutT, px, py,
        { color: COLORS.truthLight, width: 6, alpha: 0.72 },
        { color: COLORS.truthLight, width: 6, alpha: 0.2 },
      );
    }

    // 2. Pinned runs: thin, each with distinct line dash style
    pinned.slice(0, 3).forEach((p, idx) => {
      const est = p?.run?.estimate;
      if (!est) return;
      const st = PIN_STYLES[idx % PIN_STYLES.length];
      const cutP = findIndexAtTime(est.t, time);
      drawPolylineSplit(
        ctx, est.x, est.y, cutP, px, py,
        { color: st.color, width: 1.6, dash: st.dash, alpha: 0.85 },
        { color: st.color, width: 1.4, dash: st.dash, alpha: 0.2 },
      );
    });

    // 3. IMU only: dashed (clipped cleanly to frame)
    if (run.imu_only) {
      const cutI = findIndexAtTime(run.imu_only.t, time);
      drawPolylineSplit(
        ctx, run.imu_only.x, run.imu_only.y, cutI, px, py,
        { color: COLORS.imu, width: 1.8, dash: [6, 4], alpha: 0.9 },
        { color: COLORS.imu, width: 1.5, dash: [6, 4], alpha: 0.18 },
      );
    }

    // 4. GPS dots (full up to current time, faint after; wrong readings ringed; weakened paler)
    const isRef = Boolean(run.reference);
    let hoveredGps = null;
    if (run.gps) {
      const cutG = findIndexAtTime(run.gps.t, time);
      const K = Math.min(run.gps.x.length, run.gps.y.length);
      const wrongArr = !isRef && Array.isArray(run.gps.wrong) ? run.gps.wrong : null;
      const weightArr = Array.isArray(run.gps.weight) ? run.gps.weight : null;
      for (let i = 0; i < K; i++) {
        const gx = px(run.gps.x[i]);
        const gy = py(run.gps.y[i]);
        const isPast = i <= cutG;
        const w = weightArr && Number.isFinite(weightArr[i]) ? Math.max(0, Math.min(1, weightArr[i])) : 1;
        const weakened = w < 0.999;
        const baseAlpha = weakened ? 0.22 + 0.62 * w : 0.84;
        ctx.fillStyle = COLORS.gps;
        ctx.globalAlpha = isPast ? baseAlpha : Math.min(0.18, baseAlpha * 0.35);
        ctx.beginPath();
        ctx.arc(gx, gy, weakened ? 2.4 : 2.6, 0, Math.PI * 2);
        ctx.fill();

        if (weakened && isPast) {
          ctx.strokeStyle = COLORS.gps;
          ctx.lineWidth = 1;
          ctx.globalAlpha = 0.55;
          ctx.beginPath();
          ctx.arc(gx, gy, 4.0, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (wrongArr && wrongArr[i]) {
          ctx.strokeStyle = COLORS.danger;
          ctx.lineWidth = 1.6;
          ctx.globalAlpha = isPast ? 0.95 : 0.25;
          ctx.beginPath();
          ctx.arc(gx, gy, 5.6, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;

      if (hoverPt) {
        hoveredGps = findNearestGpsReading(run.gps, px, py, hoverPt.x, hoverPt.y, 14);
        lastHoverGpsIdx = hoveredGps ? hoveredGps.index : -1;
        if (hoveredGps) {
          ctx.save();
          ctx.strokeStyle = COLORS.ink;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(px(hoveredGps.x), py(hoveredGps.y), 7.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 5. Fusion solid line with dots (+ distinct dashed crimson style inside GPS gap)
    if (run.estimate) {
      const cutE = findIndexAtTime(run.estimate.t, time);
      drawPolylineSplit(
        ctx, run.estimate.x, run.estimate.y, cutE, px, py,
        { color: COLORS.fused, width: 2.4, alpha: 1 },
        { color: COLORS.fused, width: 2.0, alpha: 0.22 },
      );

      // Highlight gap segment in distinct dashed crimson style
      if (run.gap && run.gap.end > run.gap.start && Array.isArray(run.estimate.t)) {
        const estT = run.estimate.t;
        const drawGapSeg = (iStart, iEnd, alpha) => {
          if (iEnd <= iStart) return;
          ctx.save();
          ctx.strokeStyle = COLORS.danger;
          ctx.lineWidth = 2.9;
          ctx.globalAlpha = alpha;
          ctx.setLineDash([6, 3]);
          ctx.lineCap = 'round';
          ctx.beginPath();
          let started = false;
          for (let i = iStart; i <= iEnd; i++) {
            if (!isInGap(estT[i], run.gap)) {
              started = false;
              continue;
            }
            const gx = px(run.estimate.x[i]);
            const gy = py(run.estimate.y[i]);
            if (!started) { ctx.moveTo(gx, gy); started = true; }
            else ctx.lineTo(gx, gy);
          }
          ctx.stroke();
          ctx.restore();
        };
        drawGapSeg(0, cutE, 1);
        if (cutE < estT.length - 1) drawGapSeg(cutE, estT.length - 1, 0.25);
      }

      const stride = Math.max(1, Math.floor(run.estimate.x.length / 45));
      ctx.fillStyle = COLORS.fused;
      for (let i = 0; i <= cutE; i += stride) {
        ctx.beginPath();
        ctx.arc(px(run.estimate.x[i]), py(run.estimate.y[i]), 2.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Vehicle at current time with heading & 3-sigma fusion ellipse
      const vx = interpolateAtTime(run.estimate.t, run.estimate.x, time);
      const vy = interpolateAtTime(run.estimate.t, run.estimate.y, time);
      const sx = interpolateAtTime(run.estimate.t, run.estimate.sigma_x, time) || 0;
      const sy = interpolateAtTime(run.estimate.t, run.estimate.sigma_y, time) || 0;
      const th = Array.isArray(run.estimate.theta)
        ? interpolateAngleAtTime(run.estimate.t, run.estimate.theta, time)
        : run.truth
          ? interpolateAngleAtTime(run.truth.t, run.truth.theta, time)
          : 0;

      if (Number.isFinite(vx) && Number.isFinite(vy)) {
        const cxV = px(vx);
        const cyV = py(vy);
        const rx = Math.max(2, 3 * sx * scale);
        const ry = Math.max(2, 3 * sy * scale);
        ctx.save();
        ctx.fillStyle = COLORS.bandSigma;
        ctx.strokeStyle = COLORS.fused;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(cxV, cyV, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        const arrowPx = 18;
        drawArrow2D(
          ctx,
          cxV,
          cyV,
          cxV + arrowPx * Math.cos(th),
          cyV - arrowPx * Math.sin(th),
          COLORS.accent,
          2.4,
          7,
        );
        ctx.fillStyle = COLORS.ink;
        ctx.beginPath();
        ctx.arc(cxV, cyV, 3.6, 0, Math.PI * 2);
        ctx.fill();

        if (hoveredGps) {
          const flags = [];
          if (!isRef && hoveredGps.wrong) flags.push('báo sai');
          if (hoveredGps.weight < 0.999) flags.push(`trọng số w=${formatNum(hoveredGps.weight, 2)}`);
          else flags.push('trọng số w=1.00');
          readout.textContent = `GPS t=${formatNum(hoveredGps.t, 1)} s • (${formatNum(hoveredGps.x, 1)}, ${formatNum(hoveredGps.y, 1)}) m • ${flags.join(', ')}`;
        } else {
          readout.textContent = `t=${formatNum(time, 1)} s • (${formatNum(vx, 1)}, ${formatNum(vy, 1)}) m • 3σ=(${formatNum(3 * sx, 2)}, ${formatNum(3 * sy, 2)}) m`;
        }
      }
    }

    ctx.restore(); // end clip

    // Scale bar bottom-left
    const barM = niceStep(70 / scale);
    const barPx = barM * scale;
    const bx = padL + 8;
    const by = H - 10;
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + barPx, by);
    ctx.moveTo(bx, by - 4);
    ctx.lineTo(bx, by + 4);
    ctx.moveTo(bx + barPx, by - 4);
    ctx.lineTo(bx + barPx, by + 4);
    ctx.stroke();

    ctx.fillStyle = COLORS.ink;
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${barM} m`, bx + barPx / 2, by - 6);

    ctx.fillStyle = COLORS.muted;
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('x: Đông, y: Bắc (1:1)', W - padR, 14);

    if (runSerial !== lastSrSerial && run.metrics?.fused) {
      lastSrSerial = runSerial;
      const prefix = isRef ? 'Bản đồ 2D so với Đường tham chiếu (GPS chính xác)' : 'Bản đồ 2D';
      srText.textContent = `${prefix}: RMSE kết hợp ${formatNum(run.metrics.fused.rmse, 2)} m, GPS ${formatNum(run.metrics.gps_only?.rmse, 2)} m, chỉ IMU ${formatNum(run.metrics.imu_only?.rmse, 2)} m.`;
    }
  }

  return {
    panel,
    canvas,
    render,
    destroy() {
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      host.replaceChildren();
    },
  };
}
