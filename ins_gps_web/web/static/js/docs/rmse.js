// Interactive RMSE vs mean error figure (rmse) for Page 11: Chấm điểm.
// Five draggable error bars + "Sai đều" and "Một lần sai to" presets with identical mean.

import { computeRmseAndMean } from './lib/math.js';
import {
  svgEl,
  el,
  addTitleDesc,
  formatNum,
  svgFontSize,
  watchSvgWidth,
  createFigureShell,
  createCleanup,
  makeStat,
} from './lib/svg.js';

export function mount(root) {
  const cleanup = createCleanup();
  const { controls, stage, side, note } = createFigureShell(root, {
    title: 'So sánh RMSE và sai số trung bình qua 5 lần đo',
    sourceKind: 'browser',
  });

  let errors = [2, 2, 2, 2, 2]; // mean = 2.00 m, RMSE = 2.00 m
  const maxErr = 10;

  const btnGroup = el('div', 'dc-btn-group');
  const btnEven = el('button', 'dc-btn dc-btn-primary', 'Sai đều');
  btnEven.type = 'button';
  const btnSpike = el('button', 'dc-btn', 'Một lần sai to');
  btnSpike.type = 'button';
  btnGroup.append(btnEven, btnSpike);

  cleanup.on(btnEven, 'click', () => {
    errors = [2, 2, 2, 2, 2];
    render();
  });
  cleanup.on(btnSpike, 'click', () => {
    errors = [0, 0, 0, 0, 10]; // exact same mean (2.00 m), much higher RMSE (4.47 m)!
    render();
  });

  controls.appendChild(btnGroup);

  const stRmse = makeStat('RMSE', '—', 'dc-stat-fused');
  const stMean = makeStat('Sai số trung bình', '—', 'dc-stat-accent');
  const stDiff = makeStat('Chênh lệch (RMSE − Trung bình)', '—', 'dc-stat-truth');
  side.append(stRmse.row, stMean.row, stDiff.row);

  const W = 460;
  const H = 262;
  const L = 58, R = 446, T = 30, B = 220;
  const yOfE = (e) => B - (Math.max(0, Math.min(maxErr, e)) / maxErr) * (B - T);
  const eOfY = (py) => Math.max(0, Math.min(maxErr, ((B - py) / (B - T)) * maxErr));

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dc-svg', role: 'img' });
  addTitleDesc(svg, 'Năm thanh sai số kéo thả được', 'Kéo từng thanh để thấy RMSE tăng nhanh hơn sai số trung bình khi có một điểm lệch lớn.');
  stage.appendChild(svg);

  const getW = watchSvgWidth(svg, cleanup, () => render());

  let draggingBar = -1;
  function updateBarFromPointer(ev) {
    if (draggingBar < 0) return;
    const rect = svg.getBoundingClientRect();
    const py = ((ev.clientY - rect.top) / rect.height) * H;
    errors[draggingBar] = Math.round(eOfY(py) * 10) / 10;
    render();
  }

  cleanup.on(svg, 'pointermove', updateBarFromPointer);
  cleanup.on(svg, 'pointerup', () => { draggingBar = -1; });
  cleanup.on(svg, 'pointercancel', () => { draggingBar = -1; });

  function render() {
    const fTick = svgFontSize(W, getW(), 11.8, 12.5);
    const stats = computeRmseAndMean(errors);
    svg.replaceChildren();

    // Grid & Y ticks
    for (const v of [0, 2, 4, 6, 8, 10]) {
      const py = yOfE(v);
      svg.appendChild(svgEl('line', { x1: L, y1: py.toFixed(1), x2: R, y2: py.toFixed(1), stroke: 'var(--line, #e2e6ee)' }));
      svg.appendChild(svgEl('text', { x: L - 6, y: (py + 5).toFixed(1), 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `${v} m`));
    }

    // Bars
    const slotW = (R - L) / 5;
    const barW = slotW * 0.52;
    for (let i = 0; i < 5; i++) {
      const cx = L + (i + 0.5) * slotW;
      const topY = yOfE(errors[i]);
      const g = svgEl('g', {
        tabindex: '0',
        role: 'slider',
        'aria-label': `Lần đo ${i + 1}: ${formatNum(errors[i], 1)} m`,
        'aria-valuemin': '0',
        'aria-valuemax': String(maxErr),
        'aria-valuenow': String(errors[i]),
        style: 'cursor: ns-resize;',
      });

      g.appendChild(svgEl('rect', {
        x: (cx - barW / 2).toFixed(1),
        y: topY.toFixed(1),
        width: barW.toFixed(1),
        height: Math.max(2, B - topY).toFixed(1),
        rx: 4,
        fill: 'rgba(11, 110, 110, 0.22)',
        stroke: 'var(--accent, #0b6e6e)',
        'stroke-width': '1.8',
      }));
      // Drag handle cap
      g.appendChild(svgEl('rect', {
        x: (cx - barW / 2 - 2).toFixed(1),
        y: (topY - 5).toFixed(1),
        width: (barW + 4).toFixed(1),
        height: 10,
        rx: 4,
        fill: 'var(--accent, #0b6e6e)',
      }));
      g.appendChild(svgEl('text', {
        x: cx.toFixed(1), y: Math.max(18, topY - 10).toFixed(1),
        'text-anchor': 'middle', fill: 'var(--ink, #1d2433)', 'font-size': fTick, 'font-weight': '700',
      }, `${formatNum(errors[i], 1)}`));
      g.appendChild(svgEl('text', {
        x: cx.toFixed(1), y: 244,
        'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fTick,
      }, `Đo ${i + 1}`));

      g.addEventListener('pointerdown', (ev) => {
        draggingBar = i;
        if (svg.setPointerCapture) svg.setPointerCapture(ev.pointerId);
        updateBarFromPointer(ev);
        ev.preventDefault();
      });
      g.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') {
          errors[i] = Math.min(maxErr, Math.round((errors[i] + 0.5) * 10) / 10);
        } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') {
          errors[i] = Math.max(0, Math.round((errors[i] - 0.5) * 10) / 10);
        } else return;
        ev.preventDefault();
        render();
      });
      svg.appendChild(g);
    }

    // Horizontal reference lines for Mean (teal dashed) and RMSE (orange solid)
    const yMean = yOfE(stats.mean);
    const yRmse = yOfE(stats.rmse);
    svg.appendChild(svgEl('line', { x1: L, y1: yMean.toFixed(1), x2: R, y2: yMean.toFixed(1), stroke: 'var(--accent, #0b6e6e)', 'stroke-width': '2', 'stroke-dasharray': '5 3' }));
    svg.appendChild(svgEl('line', { x1: L, y1: yRmse.toFixed(1), x2: R, y2: yRmse.toFixed(1), stroke: 'var(--c-fused, #d9660a)', 'stroke-width': '2.4' }));

    stRmse.val.textContent = `${formatNum(stats.rmse, 2)} m`;
    stMean.val.textContent = `${formatNum(stats.mean, 2)} m`;
    stDiff.val.textContent = `+${formatNum(stats.rmse - stats.mean, 2)} m`;
  }

  note.textContent = 'Bấm "Sai đều" rồi "Một lần sai to": sai số trung bình giữ nguyên 2.00 m nhưng RMSE vọt từ 2.00 m lên 4.47 m vì RMSE phạt nặng các điểm lệch lớn.';
  render();
  return () => cleanup.run();
}
