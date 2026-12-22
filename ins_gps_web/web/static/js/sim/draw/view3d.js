// 3D (x, y, time upwards) Canvas renderer for Stage 3 Simulation — zero libraries.
// Turn by pointer drag, keyboard arrow keys, and three buttons (Từ trên, Từ bên, Nghiêng).

import {
  VIEW_PRESETS_3D,
  project3D,
  fitProjection3D,
  niceLinearTicks,
  findIndexAtTime,
  interpolateAtTime,
  isInGap,
  formatNum,
} from './core.js';
import { COLORS, el, makeLegendItem, prepareCanvas } from './canvas.js';

export function createView3D(host, { onDirty }) {
  host.replaceChildren();
  const panel = el('section', 'sd-panel');
  const head = el('div', 'sd-head');
  head.appendChild(el('h3', 'sd-title', 'Hình 3D (trục đứng là thời gian)'));

  let yaw = VIEW_PRESETS_3D.tilt.yaw;
  let pitch = VIEW_PRESETS_3D.tilt.pitch;
  let activePreset = 'tilt';

  const btnGroup = el('div', 'sd-btn-group');
  const presetBtns = new Map();
  for (const [key, label] of [
    ['top', 'Từ trên'],
    ['side', 'Từ bên'],
    ['tilt', 'Nghiêng'],
  ]) {
    const b = el('button', `sd-btn${key === activePreset ? ' sd-btn-active' : ''}`, label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(key === activePreset));
    b.addEventListener('click', () => {
      yaw = VIEW_PRESETS_3D[key].yaw;
      pitch = VIEW_PRESETS_3D[key].pitch;
      activePreset = key;
      updatePresetBtns();
      if (onDirty) onDirty();
    });
    presetBtns.set(key, b);
    btnGroup.appendChild(b);
  }
  head.appendChild(btnGroup);

  function updatePresetBtns() {
    for (const [k, b] of presetBtns.entries()) {
      const on = k === activePreset;
      b.classList.toggle('sd-btn-active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  const legend = el('div', 'sd-legend');
  const baseLegendItems = [
    makeLegendItem(COLORS.truthLight, 'Đường thật', 'line'),
    makeLegendItem(COLORS.fused, 'Kết hợp', 'line'),
    makeLegendItem(COLORS.gps, 'GPS', 'dot'),
  ];
  const refLegendItems = [
    makeLegendItem(COLORS.truthLight, 'Đường tham chiếu (GPS chính xác)', 'line'),
    makeLegendItem(COLORS.fused, 'Kết hợp', 'line'),
    makeLegendItem(COLORS.gps, 'GPS', 'dot'),
  ];
  legend.append(...baseLegendItems);

  const wrap = el('div', 'sd-canvas-wrap');
  const canvas = el('canvas', 'sd-canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Hình 3D quỹ đạo x, y theo thời gian hướng lên trên; kéo hoặc dùng phím mũi tên để xoay');
  wrap.appendChild(canvas);

  const srText = el('p', 'sd-sr-only', '');
  const note = el('p', 'sd-note', 'Trục đứng là thời gian (s). Kéo chuột/chạm hoặc bấm phím mũi tên để xoay góc nhìn 3D.');
  panel.append(head, legend, wrap, srText, note);
  host.appendChild(panel);

  let lastSrSerial = -1;
  let lastLegendSerial = -1;

  function syncLegend(run, runSerial) {
    if (runSerial !== undefined && runSerial === lastLegendSerial) return;
    lastLegendSerial = runSerial;
    const isRef = Boolean(run?.reference);
    const extras = [];
    if (run?.gap && run.gap.end > run.gap.start) {
      extras.push(makeLegendItem(COLORS.danger, 'Đoạn mất GPS', 'dashed'));
    }
    if (!isRef && Array.isArray(run?.gps?.wrong) && run.gps.wrong.some(Boolean)) {
      extras.push(makeLegendItem(COLORS.danger, 'GPS báo sai', 'ring'));
    }
    legend.replaceChildren(...(isRef ? refLegendItems : baseLegendItems), ...extras);
  }

  // Pointer drag rotation
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const onPointerDown = (ev) => {
    dragging = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
    activePreset = null;
    updatePresetBtns();
    if (canvas.setPointerCapture) canvas.setPointerCapture(ev.pointerId);
  };
  const onPointerMove = (ev) => {
    if (!dragging) return;
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    yaw += dx * 0.01;
    pitch = Math.max(0.04, Math.min(Math.PI / 2 - 0.01, pitch + dy * 0.008));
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
    updatePresetBtns();
    if (onDirty) onDirty();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('keydown', onKeyDown);

  function render({ run, runSerial = 0, bounds, duration, time }) {
    const info = prepareCanvas(canvas);
    if (!info || !run || !bounds) return;
    const { width: W, height: H, ctx } = info;
    syncLegend(run, runSerial);

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, W, H);

    const halfSpan = Math.max(bounds.span / 2, 1);
    const dur = Math.max(duration || 60, 0.1);
    const view = fitProjection3D(W, H, yaw, pitch, { left: 48, right: 18, top: 22, bottom: 16 });
    const proj = (wx, wy, wt) =>
      project3D((wx - bounds.cx) / halfSpan, (wy - bounds.cy) / halfSpan, wt / dur, view);

    // 1. Floor grid at t = 0
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 1;
    for (let g = -1; g <= 1; g += 0.5) {
      const a = project3D(g, -1, 0, view);
      const b = project3D(g, 1, 0, view);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();

      const c = project3D(-1, g, 0, view);
      const d = project3D(1, g, 0, view);
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
    }

    // 2. Shadow of the path on floor (t = 0)
    const shadowSrc = run.truth || run.estimate;
    if (shadowSrc && shadowSrc.x.length > 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(47, 59, 76, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < shadowSrc.x.length; i++) {
        const p = proj(shadowSrc.x[i], shadowSrc.y[i], 0);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. Vertical time axis at corner (-1, -1) with readable time marks
    const axisBot = project3D(-1, -1, 0, view);
    const axisTop = project3D(-1, -1, 1, view);
    ctx.strokeStyle = COLORS.muted;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(axisBot.x, axisBot.y);
    ctx.lineTo(axisTop.x, axisTop.y);
    ctx.stroke();

    ctx.fillStyle = COLORS.muted;
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    for (const tv of niceLinearTicks(0, dur, 5)) {
      const pt = project3D(-1, -1, tv / dur, view);
      ctx.beginPath();
      ctx.moveTo(pt.x - 4, pt.y);
      ctx.lineTo(pt.x + 2, pt.y);
      ctx.stroke();
      ctx.fillText(`${formatNum(tv, 0)} s`, pt.x - 6, pt.y + 4);
    }
    ctx.textAlign = 'left';
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Thời gian (s)', axisTop.x + 6, axisTop.y + 4);

    // Helper for 3D polyline split at current time
    const drawCurve3D = (src, color, width, cutIdx) => {
      const n = Math.min(src.t.length, src.x.length, src.y.length);
      if (n < 2) return;
      const cut = Math.max(0, Math.min(n - 1, cutIdx));
      if (cut < n - 1) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.globalAlpha = 0.2;
        ctx.beginPath();
        for (let i = cut; i < n; i++) {
          const p = proj(src.x[i], src.y[i], src.t[i]);
          if (i === cut) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.restore();
      }
      if (cut >= 1) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let i = 0; i <= cut; i++) {
          const p = proj(src.x[i], src.y[i], src.t[i]);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.restore();
      }
    };

    // 4. Ground truth 3D curve
    if (run.truth) {
      drawCurve3D(run.truth, COLORS.truthLight, 3.2, findIndexAtTime(run.truth.t, time));
    }

    // 5. GPS dots rising with time (wrong readings ringed, weakened paler)
    const isRef = Boolean(run.reference);
    if (run.gps) {
      const cutG = findIndexAtTime(run.gps.t, time);
      const wrongArr = !isRef && Array.isArray(run.gps.wrong) ? run.gps.wrong : null;
      const weightArr = Array.isArray(run.gps.weight) ? run.gps.weight : null;
      for (let i = 0; i < run.gps.t.length; i++) {
        const p = proj(run.gps.x[i], run.gps.y[i], run.gps.t[i]);
        const isPast = i <= cutG;
        const w = weightArr && Number.isFinite(weightArr[i]) ? Math.max(0, Math.min(1, weightArr[i])) : 1;
        const baseAlpha = w < 0.999 ? 0.22 + 0.58 * w : 0.8;
        ctx.fillStyle = COLORS.gps;
        ctx.globalAlpha = isPast ? baseAlpha : Math.min(0.16, baseAlpha * 0.3);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        if (wrongArr && wrongArr[i]) {
          ctx.strokeStyle = COLORS.danger;
          ctx.lineWidth = 1.4;
          ctx.globalAlpha = isPast ? 0.92 : 0.22;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4.6, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    // 6. Fusion 3D curve (+ dashed crimson segment inside GPS gap) + current vehicle dot
    if (run.estimate) {
      const cutE = findIndexAtTime(run.estimate.t, time);
      drawCurve3D(run.estimate, COLORS.fused, 2.3, cutE);

      if (run.gap && run.gap.end > run.gap.start && Array.isArray(run.estimate.t)) {
        const est = run.estimate;
        const drawGap3D = (iStart, iEnd, alpha) => {
          if (iEnd <= iStart) return;
          ctx.save();
          ctx.strokeStyle = COLORS.danger;
          ctx.lineWidth = 2.8;
          ctx.globalAlpha = alpha;
          ctx.setLineDash([6, 3]);
          ctx.beginPath();
          let started = false;
          for (let i = iStart; i <= iEnd; i++) {
            if (!isInGap(est.t[i], run.gap)) { started = false; continue; }
            const p = proj(est.x[i], est.y[i], est.t[i]);
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
          }
          ctx.stroke();
          ctx.restore();
        };
        drawGap3D(0, cutE, 1);
        if (cutE < est.t.length - 1) drawGap3D(cutE, est.t.length - 1, 0.25);
      }
      const vx = interpolateAtTime(run.estimate.t, run.estimate.x, time);
      const vy = interpolateAtTime(run.estimate.t, run.estimate.y, time);
      if (Number.isFinite(vx) && Number.isFinite(vy)) {
        const pNow = proj(vx, vy, time);
        const pFloor = proj(vx, vy, 0);
        ctx.save();
        ctx.strokeStyle = COLORS.accent;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(pFloor.x, pFloor.y);
        ctx.lineTo(pNow.x, pNow.y);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = COLORS.accent;
        ctx.beginPath();
        ctx.arc(pNow.x, pNow.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (runSerial !== lastSrSerial) {
      lastSrSerial = runSerial;
      const rmse = run.metrics?.fused?.rmse;
      const prefix = isRef
        ? `Hình 3D quỹ đạo so với Đường tham chiếu (GPS chính xác) từ 0 đến ${formatNum(dur, 0)} giây`
        : `Hình 3D quỹ đạo theo thời gian 0 đến ${formatNum(dur, 0)} giây`;
      srText.textContent = `${prefix}${Number.isFinite(rmse) ? `, RMSE kết hợp ${formatNum(rmse, 2)} m` : ''}.`;
    }
  }

  return {
    panel,
    canvas,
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
