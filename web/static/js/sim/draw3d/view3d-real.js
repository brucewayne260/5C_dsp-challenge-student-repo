// 3D Canvas renderer with REAL height (z up, metres) and height stretch factor (1x, 2x, 5x, auto).
// Reuses ../draw/canvas.js helpers without modifying 2D behaviour.

import {
  VIEW_PRESETS_3D,
  project3DHeight,
  fitProjection3DHeight,
  computeHeightStretch,
  fusionStateLabel,
  niceLinearTicks,
  findIndexAtTime,
  interpolateAtTime,
  isInGap,
  formatNum,
} from './core3d.js';
import { COLORS, el, makeLegendItem, prepareCanvas } from '../draw/canvas.js';

export function createView3DReal(host, { onDirty } = {}) {
  host.replaceChildren();
  const panel = el('section', 'sd-panel');
  const head = el('div', 'sd-head');
  head.appendChild(el('h3', 'sd-title', 'Hình 3D (độ cao thật)'));

  let yaw = VIEW_PRESETS_3D.tilt.yaw;
  let pitch = VIEW_PRESETS_3D.tilt.pitch;
  let activePreset = 'tilt';
  let stretchMode = 'auto'; // 1 | 2 | 5 | 'auto'

  const readout = el('span', 'sd-readout', '');
  head.appendChild(readout);

  const controls = el('div', 'sd-btn-group');
  const presetBtns = new Map();
  for (const [key, label] of [['top', 'Từ trên'], ['side', 'Từ bên'], ['tilt', 'Nghiêng']]) {
    const b = el('button', `sd-btn${key === activePreset ? ' sd-btn-active' : ''}`, label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(key === activePreset));
    b.addEventListener('click', () => {
      yaw = VIEW_PRESETS_3D[key].yaw;
      pitch = VIEW_PRESETS_3D[key].pitch;
      activePreset = key;
      for (const [k, btn] of presetBtns.entries()) {
        btn.classList.toggle('sd-btn-active', k === activePreset);
        btn.setAttribute('aria-pressed', String(k === activePreset));
      }
      if (onDirty) onDirty();
    });
    presetBtns.set(key, b);
    controls.appendChild(b);
  }

  const stretchBtns = new Map();
  function syncStretchBtns() {
    for (const [k, btn] of stretchBtns.entries()) {
      const on = k === stretchMode;
      btn.classList.toggle('sd-btn-active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
  }
  for (const [key, label] of [[1, '1×'], [2, '2×'], [5, '5×'], ['auto', 'Tự động']]) {
    const b = el('button', `sd-btn${key === stretchMode ? ' sd-btn-active' : ''}`, label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(key === stretchMode));
    b.addEventListener('click', () => {
      stretchMode = key;
      syncStretchBtns();
      if (onDirty) onDirty();
    });
    stretchBtns.set(key, b);
    controls.appendChild(b);
  }
  head.appendChild(controls);

  const legend = el('div', 'sd-legend');
  const baseLegend = [
    makeLegendItem(COLORS.truthLight, 'Đường thật', 'line'),
    makeLegendItem(COLORS.fused, 'Kết hợp 3D', 'line'),
    makeLegendItem(COLORS.gps, 'GPS', 'dot'),
  ];
  legend.append(...baseLegend);

  const wrap = el('div', 'sd-canvas-wrap');
  const canvas = el('canvas', 'sd-canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Hình 3D với độ cao thật; kéo hoặc dùng phím mũi tên để xoay');
  wrap.appendChild(canvas);

  const srText = el('p', 'sd-sr-only', '');
  const note = el('p', 'sd-note', 'Trục đứng là độ cao thật (m) có hệ số giãn. Kéo chuột/chạm hoặc bấm phím mũi tên để xoay.');
  panel.append(head, legend, wrap, srText, note);
  host.appendChild(panel);

  let lastLegendSerial = -1;
  let lastSrSerial = -1;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  const onPointerDown = (ev) => {
    dragging = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
    activePreset = null;
    for (const btn of presetBtns.values()) {
      btn.classList.remove('sd-btn-active');
      btn.setAttribute('aria-pressed', 'false');
    }
    if (canvas.setPointerCapture) canvas.setPointerCapture(ev.pointerId);
  };
  const onPointerMove = (ev) => {
    if (!dragging) return;
    yaw += (ev.clientX - lastX) * 0.01;
    pitch = Math.max(0.04, Math.min(Math.PI / 2 - 0.01, pitch + (ev.clientY - lastY) * 0.008));
    lastX = ev.clientX;
    lastY = ev.clientY;
    if (onDirty) onDirty();
  };
  const onPointerUp = () => { dragging = false; };
  const onKeyDown = (ev) => {
    const step = 0.12;
    if (ev.key === 'ArrowLeft') yaw -= step;
    else if (ev.key === 'ArrowRight') yaw += step;
    else if (ev.key === 'ArrowUp') pitch = Math.min(Math.PI / 2 - 0.01, pitch + step);
    else if (ev.key === 'ArrowDown') pitch = Math.max(0.04, pitch - step);
    else return;
    ev.preventDefault();
    activePreset = null;
    if (onDirty) onDirty();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('keydown', onKeyDown);

  function render({ data, fusion, stale = false, fusionState = 'none', bounds, dataSerial = 0, fusionSerial = 0, time }) {
    const info = prepareCanvas(canvas);
    if (!info || !data || !bounds) return;
    const { width: W, height: H, ctx } = info;
    const allAlpha = stale ? 0.45 : 1;
    readout.textContent = stale ? 'giá trị cũ' : !fusion ? fusionStateLabel(fusionState) : '';

    if (dataSerial !== lastLegendSerial) {
      lastLegendSerial = dataSerial;
      const extras = [];
      if (data.gap && data.gap.end > data.gap.start) extras.push(makeLegendItem(COLORS.danger, 'Đoạn mất GPS', 'dashed'));
      if (Array.isArray(data.gps?.wrong) && data.gps.wrong.some(Boolean)) extras.push(makeLegendItem(COLORS.danger, 'GPS báo sai', 'ring'));
      legend.replaceChildren(...baseLegend, ...extras);
    }

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, W, H);

    // Section 7.6: 1x means 1 m up equals 1 m sideways (1 horizontal unit = halfH metres)
    const halfH = Math.max(bounds.span / 2, 1);
    const stretch = computeHeightStretch(bounds.span, bounds.spanZ, stretchMode);
    const zTop = Math.max(0.05, (bounds.spanZ * stretch) / halfH);
    const view = fitProjection3DHeight(W, H, yaw, pitch, zTop, { left: 56, right: 18, top: 22, bottom: 16 });
    const proj = (wx, wy, wz) =>
      project3DHeight((wx - bounds.cx) / halfH, (wy - bounds.cy) / halfH, ((wz - bounds.minZ) * stretch) / halfH, view);

    // 1. Floor grid at z = minZ
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 1;
    for (let g = -1; g <= 1; g += 0.5) {
      const a = project3DHeight(g, -1, 0, view), b = project3DHeight(g, 1, 0, view);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      const c = project3DHeight(-1, g, 0, view), d = project3DHeight(1, g, 0, view);
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
    }

    // 2. Ground shadow of truth path
    if (data.truth?.x?.length > 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(47, 59, 76, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < data.truth.x.length; i++) {
        const p = proj(data.truth.x[i], data.truth.y[i], bounds.minZ);
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. Vertical height axis with exact stretch factor written
    const axisBot = project3DHeight(-1, -1, 0, view);
    const axisTop = project3DHeight(-1, -1, zTop, view);
    ctx.strokeStyle = COLORS.muted;
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(axisBot.x, axisBot.y); ctx.lineTo(axisTop.x, axisTop.y); ctx.stroke();
    ctx.fillStyle = COLORS.muted;
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    for (const zv of niceLinearTicks(bounds.minZ, bounds.maxZ, 5)) {
      const nz = ((zv - bounds.minZ) * stretch) / halfH;
      const pt = project3DHeight(-1, -1, nz, view);
      ctx.beginPath(); ctx.moveTo(pt.x - 4, pt.y); ctx.lineTo(pt.x + 2, pt.y); ctx.stroke();
      ctx.fillText(`${formatNum(zv, 0)} m`, pt.x - 6, pt.y + 4);
    }
    ctx.textAlign = 'left';
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`Độ cao z (m, giãn ${stretch}×)`, axisTop.x + 6, axisTop.y + 4);

    const drawCurve = (src, color, width, cutIdx, alphaScale = 1) => {
      const n = Math.min(src.t.length, src.x.length, src.y.length, src.z.length);
      if (n < 2) return;
      const cut = Math.max(0, Math.min(n - 1, cutIdx));
      if (cut < n - 1) {
        ctx.save();
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = 0.2 * alphaScale;
        ctx.beginPath();
        for (let i = cut; i < n; i++) {
          const p = proj(src.x[i], src.y[i], src.z[i]);
          if (i === cut) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke(); ctx.restore();
      }
      if (cut >= 1) {
        ctx.save();
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = alphaScale;
        ctx.beginPath();
        for (let i = 0; i <= cut; i++) {
          const p = proj(src.x[i], src.y[i], src.z[i]);
          if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke(); ctx.restore();
      }
    };

    if (data.truth) drawCurve(data.truth, COLORS.truthLight, 3, findIndexAtTime(data.truth.t, time), allAlpha);

    if (data.gps) {
      const cutG = findIndexAtTime(data.gps.t, time);
      const wrongArr = Array.isArray(data.gps.wrong) ? data.gps.wrong : null;
      for (let i = 0; i < data.gps.t.length; i++) {
        const p = proj(data.gps.x[i], data.gps.y[i], data.gps.z[i]);
        const isPast = i <= cutG;
        ctx.fillStyle = COLORS.gps;
        ctx.globalAlpha = (isPast ? 0.78 : 0.16) * allAlpha;
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2); ctx.fill();
        if (wrongArr && wrongArr[i]) {
          ctx.strokeStyle = COLORS.danger; ctx.lineWidth = 1.4; ctx.globalAlpha = (isPast ? 0.92 : 0.22) * allAlpha;
          ctx.beginPath(); ctx.arc(p.x, p.y, 4.6, 0, Math.PI * 2); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    // Fusion 3D curve (paler if stale) + crimson dashed gap segment + vertical drop-line at current time
    if (fusion?.estimate) {
      const est = fusion.estimate;
      const cutE = findIndexAtTime(est.t, time);
      drawCurve(est, COLORS.fused, 2.3, cutE, allAlpha);
      if (data.gap && data.gap.end > data.gap.start) {
        ctx.save();
        ctx.strokeStyle = COLORS.danger; ctx.lineWidth = 2.7; ctx.globalAlpha = allAlpha; ctx.setLineDash([6, 3]);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= cutE; i++) {
          if (!isInGap(est.t[i], data.gap)) { started = false; continue; }
          const p = proj(est.x[i], est.y[i], est.z[i]);
          if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke(); ctx.restore();
      }
      const vx = interpolateAtTime(est.t, est.x, time);
      const vy = interpolateAtTime(est.t, est.y, time);
      const vz = interpolateAtTime(est.t, est.z, time);
      if (Number.isFinite(vx) && Number.isFinite(vy) && Number.isFinite(vz)) {
        const pNow = proj(vx, vy, vz);
        const pFloor = proj(vx, vy, bounds.minZ);
        ctx.save();
        ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1.2; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(pFloor.x, pFloor.y); ctx.lineTo(pNow.x, pNow.y); ctx.stroke();
        ctx.restore();
        ctx.fillStyle = COLORS.accent;
        ctx.beginPath(); ctx.arc(pNow.x, pNow.y, 4.4, 0, Math.PI * 2); ctx.fill();
      }
    }

    const srKey = `${dataSerial}|${fusionSerial}`;
    if (srKey !== lastSrSerial) {
      lastSrSerial = srKey;
      const rh = fusion?.metrics?.rmse_h;
      const r3 = fusion?.metrics?.rmse_3d;
      srText.textContent = `Hình 3D độ cao thật (${formatNum(bounds.minZ, 0)} đến ${formatNum(bounds.maxZ, 0)} m, giãn ${stretch}×)${Number.isFinite(rh) ? `, RMSE ngang ${formatNum(rh, 2)} m, 3D ${formatNum(r3, 2)} m` : ''}.`;
    }
  }

  return {
    panel,
    canvas,
    setHeightScale(mode) {
      const norm = mode === '1x' ? 1 : mode === '2x' ? 2 : mode === '5x' ? 5 : mode;
      if (norm === 1 || norm === 2 || norm === 5 || norm === 'auto') {
        stretchMode = norm;
        syncStretchBtns();
        if (onDirty) onDirty();
      }
    },
    render,
    destroy() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('keydown', onKeyDown);
      host.replaceChildren();
    },
  };
}
