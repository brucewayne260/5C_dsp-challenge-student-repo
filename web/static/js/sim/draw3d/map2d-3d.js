// 2D top-view map for Stage 3 Part D (3D data + fusion).

import {
  niceStep,
  findIndexAtTime,
  interpolateAtTime,
  isInGap,
  fusionStateLabel,
  formatNum,
} from './core3d.js';
import { COLORS, PIN_STYLES, el, makeLegendItem, prepareCanvas, drawArrow2D } from '../draw/canvas.js';

export function createMap2DFor3D(host) {
  host.replaceChildren();
  const panel = el('section', 'sd-panel');
  const head = el('div', 'sd-head');
  head.appendChild(el('h3', 'sd-title', 'Bản đồ 2D (nhìn từ trên)'));
  const readout = el('span', 'sd-readout', '');
  head.appendChild(readout);

  const legend = el('div', 'sd-legend');
  const baseLegend = [
    makeLegendItem(COLORS.truthLight, 'Đường thật', 'line'),
    makeLegendItem(COLORS.fused, 'Kết hợp 3D', 'line'),
    makeLegendItem(COLORS.gps, 'GPS', 'dot'),
    makeLegendItem(COLORS.imu, 'Chỉ dùng IMU, bắt đầu từ trạng thái đúng', 'dashed'),
  ];
  legend.append(...baseLegend);

  const wrap = el('div', 'sd-canvas-wrap');
  const canvas = el('canvas', 'sd-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Bản đồ 2D nhìn từ trên xuống của quỹ đạo 3D');
  wrap.appendChild(canvas);

  const srText = el('p', 'sd-sr-only', '');
  panel.append(head, legend, wrap, srText);
  host.appendChild(panel);

  let lastLegendSerial = -1;

  function render({ data, fusion, stale = false, fusionState = 'none', pinned = [], bounds, dataSerial = 0, time }) {
    const info = prepareCanvas(canvas);
    if (!info || !data || !bounds) return;
    const { width: W, height: H, ctx } = info;
    const allAlpha = stale ? 0.45 : 1;

    if (dataSerial !== lastLegendSerial) {
      lastLegendSerial = dataSerial;
      const extras = [];
      if (data.gap && data.gap.end > data.gap.start) extras.push(makeLegendItem(COLORS.danger, 'Đoạn mất GPS', 'dashed'));
      if (Array.isArray(data.gps?.wrong) && data.gps.wrong.some(Boolean)) extras.push(makeLegendItem(COLORS.danger, 'GPS báo sai', 'ring'));
      for (let i = 0; i < Math.min(3, pinned.length); i++) {
        const st = PIN_STYLES[i % PIN_STYLES.length];
        extras.push(makeLegendItem(st.color, `Ghim: ${pinned[i]?.title || `#${i + 1}`}`, i === 1 ? 'dotted' : 'dashed'));
      }
      legend.replaceChildren(...baseLegend, ...extras);
    }

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, W, H);

    const padL = 16, padR = 16, padT = 18, padB = 26;
    const plotW = Math.max(10, W - padL - padR);
    const plotH = Math.max(10, H - padT - padB);
    const scale = Math.min(plotW / Math.max(1e-6, bounds.maxX - bounds.minX), plotH / Math.max(1e-6, bounds.maxY - bounds.minY));
    const cxPx = padL + plotW / 2;
    const cyPx = padT + plotH / 2;
    const px = (wx) => cxPx + (wx - bounds.cx) * scale;
    const py = (wy) => cyPx - (wy - bounds.cy) * scale;

    ctx.save();
    ctx.beginPath(); ctx.rect(padL, padT, plotW, plotH); ctx.clip();

    const drawPath = (src, color, width, dash = null, alpha = 1) => {
      if (!src?.x || src.x.length < 2) return;
      const cut = findIndexAtTime(src.t, time);
      ctx.save();
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = alpha;
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath();
      for (let i = 0; i <= cut; i++) {
        const x = px(src.x[i]), y = py(src.y[i]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    drawPath(data.truth, COLORS.truthLight, 5.5, null, 0.72 * allAlpha);
    pinned.slice(0, 3).forEach((p, idx) => {
      const src = p?.fusion?.estimate || p?.data?.truth;
      if (!src) return;
      const st = PIN_STYLES[idx % PIN_STYLES.length];
      drawPath(src, st.color, 1.6, st.dash, 0.85 * allAlpha);
    });
    drawPath(data.imu_only, COLORS.imu, 1.6, [6, 4], 0.8 * allAlpha);

    if (data.gps) {
      const cutG = findIndexAtTime(data.gps.t, time);
      const wrongArr = Array.isArray(data.gps.wrong) ? data.gps.wrong : null;
      for (let i = 0; i < data.gps.t.length; i++) {
        const gx = px(data.gps.x[i]), gy = py(data.gps.y[i]);
        const isPast = i <= cutG;
        ctx.fillStyle = COLORS.gps; ctx.globalAlpha = (isPast ? 0.8 : 0.16) * allAlpha;
        ctx.beginPath(); ctx.arc(gx, gy, 2.5, 0, Math.PI * 2); ctx.fill();
        if (wrongArr && wrongArr[i]) {
          ctx.strokeStyle = COLORS.danger; ctx.lineWidth = 1.5; ctx.globalAlpha = (isPast ? 0.92 : 0.22) * allAlpha;
          ctx.beginPath(); ctx.arc(gx, gy, 5.4, 0, Math.PI * 2); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    if (fusion?.estimate) {
      const est = fusion.estimate;
      drawPath(est, COLORS.fused, 2.4, null, allAlpha);
      if (data.gap && data.gap.end > data.gap.start) {
        const cutE = findIndexAtTime(est.t, time);
        ctx.save();
        ctx.strokeStyle = COLORS.danger; ctx.lineWidth = 2.8; ctx.globalAlpha = allAlpha; ctx.setLineDash([6, 3]);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= cutE; i++) {
          if (!isInGap(est.t[i], data.gap)) { started = false; continue; }
          const x = px(est.x[i]), y = py(est.y[i]);
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke(); ctx.restore();
      }
      const vx = interpolateAtTime(est.t, est.x, time);
      const vy = interpolateAtTime(est.t, est.y, time);
      const vz = interpolateAtTime(est.t, est.z, time);
      const yawDeg = Array.isArray(est.yaw_deg)
        ? interpolateAtTime(est.t, est.yaw_deg, time)
        : Array.isArray(data.truth?.yaw_deg)
          ? interpolateAtTime(data.truth.t, data.truth.yaw_deg, time)
          : 0;
      const yawRad = ((Number.isFinite(yawDeg) ? yawDeg : 0) * Math.PI) / 180;
      if (Number.isFinite(vx) && Number.isFinite(vy)) {
        const cxV = px(vx), cyV = py(vy);
        drawArrow2D(ctx, cxV, cyV, cxV + 16 * Math.cos(yawRad), cyV - 16 * Math.sin(yawRad), COLORS.accent, 2.2, 6);
        ctx.fillStyle = COLORS.ink;
        ctx.beginPath(); ctx.arc(cxV, cyV, 3.4, 0, Math.PI * 2); ctx.fill();
        readout.textContent = `${stale ? 'giá trị cũ • ' : ''}t=${formatNum(time, 1)} s • (${formatNum(vx, 1)}, ${formatNum(vy, 1)}, z=${formatNum(vz, 1)}) m`;
      }
    } else {
      readout.textContent = stale ? 'giá trị cũ' : fusionStateLabel(fusionState);
    }
    ctx.restore();

    // Scale bar
    const barM = niceStep(70 / scale);
    const barPx = barM * scale;
    const bx = padL + 8, by = H - 10;
    ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by); ctx.lineTo(bx + barPx, by);
    ctx.moveTo(bx, by - 4); ctx.lineTo(bx, by + 4);
    ctx.moveTo(bx + barPx, by - 4); ctx.lineTo(bx + barPx, by + 4);
    ctx.stroke();
    ctx.fillStyle = COLORS.ink; ctx.font = '600 11px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${barM} m`, bx + barPx / 2, by - 6);
  }

  return {
    panel,
    canvas,
    render,
    destroy() { host.replaceChildren(); },
  };
}
