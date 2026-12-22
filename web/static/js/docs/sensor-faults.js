// Interactive Documentation Figure 12: loi-cam-bien
// Two tabs:
//   1. "Độ lệch cố định": slider for b (mg), curve ½·b·t² beside white-noise spread σ·√(dt/3)·t¹·⁵,
//      crossing point named and marked.
//   2. "GPS báo sai": five readings on a line, #5 draggable away; squares mean vs Huber estimate,
//      weights shown as numbers, slider for Huber limit c.

import { computeOffsetVsNoise, solveHuber1D } from './lib/math.js';
import {
  svgEl,
  el,
  addTitleDesc,
  createFigureShell,
  createCleanup,
  makeSlider,
  makeStat,
  formatNum,
  svgFontSize,
  watchSvgWidth,
} from './lib/svg.js';

const BASE_GPS_SIGMA = 2.1233226; // baseline CEP 2.5 m -> sigma 2.123 m
const BASE_READINGS_4 = [-0.8, -0.2, 0.3, 0.7];

export function mount(root) {
  const cleanup = createCleanup();
  const { stage, side, note } = createFigureShell(root, {
    title: 'Khi cảm biến có lỗi: độ lệch cố định và GPS báo sai',
    sourceKind: 'browser',
  });

  let activeTab = 'offset'; // 'offset' | 'huber'
  let bMg = 0.25;           // mg (small default so crossing point t* is clearly visible in 0..60 s)
  let outlierM = 25.0;      // m for 5th GPS reading
  let huberC = 2.5;         // Huber limit c

  // Tab switch bar
  const tabBar = el('div', 'dc-btn-row');
  const btnOffset = el('button', 'dc-btn dc-btn-primary', 'Độ lệch cố định');
  const btnHuber = el('button', 'dc-btn', 'GPS báo sai');
  btnOffset.type = 'button';
  btnHuber.type = 'button';
  tabBar.append(btnOffset, btnHuber);

  const legend = el('div', 'dc-legend');
  const W = 440;
  const H = 255;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dc-svg', role: 'img' });
  addTitleDesc(svg, 'Minh họa độ lệch cố định và GPS báo sai với Huber', 'Hai thẻ: so sánh độ lệch cố định với nhiễu trắng, và so sánh bình phương thường với Huber khi một điểm GPS báo sai.');

  stage.append(tabBar, legend, svg);

  // Side controls for Tab 1 (Offset)
  const ctrlOffset = el('div', 'dc-side-group');
  const bSlider = makeSlider('Độ lệch gia tốc b', {
    min: 0.05,
    max: 15,
    step: 0.05,
    value: bMg,
    unit: 'mg',
    cleanup,
    onInput: (v) => {
      bMg = v;
      render();
    },
  });
  const presetRow = el('div', 'dc-btn-row');
  for (const [val, lbl] of [
    [0.25, '0.25 mg'],
    [1.0, '1 mg'],
    [15.0, '15 mg (IMU rẻ)'],
  ]) {
    const b = el('button', 'dc-btn', lbl);
    b.type = 'button';
    cleanup.on(b, 'click', () => {
      bMg = val;
      bSlider.input.value = String(val);
      bSlider.updateLabel(formatNum(val, 2));
      render();
    });
    presetRow.appendChild(b);
  }
  const stCross = makeStat('Điểm cắt (độ lệch vượt nhiễu trắng)', '—', 'dc-stat-accent');
  const stEndOff = makeStat('Sai do độ lệch ở 60 s (½·b·t²)', '—', 'dc-stat-fused');
  const stEndNoise = makeStat('Nhiễu trắng ở 60 s (1σ)', '—', 'dc-stat-imu');
  ctrlOffset.append(bSlider.wrap, presetRow, stCross.row, stEndOff.row, stEndNoise.row);

  // Side controls for Tab 2 (Huber)
  const ctrlHuber = el('div', 'dc-side-group');
  const outSlider = makeSlider('Vị trí số đo GPS 5 (kéo đi xa)', {
    min: 0,
    max: 40,
    step: 0.5,
    value: outlierM,
    unit: 'm',
    cleanup,
    onInput: (v) => {
      outlierM = v;
      render();
    },
  });
  const cSlider = makeSlider('Ngưỡng Huber c', {
    min: 1.0,
    max: 5.0,
    step: 0.1,
    value: huberC,
    unit: 'σ',
    cleanup,
    onInput: (v) => {
      huberC = v;
      render();
    },
  });
  const stSq = makeStat('Bình phương thường (trung bình)', '—', 'dc-stat-gps');
  const stHub = makeStat('Ước lượng Huber', '—', 'dc-stat-fused');
  const stW5 = makeStat('Trọng số của số đo 5 (w₅)', '—', 'dc-stat-accent');
  ctrlHuber.append(outSlider.wrap, cSlider.wrap, stSq.row, stHub.row, stW5.row);

  side.append(ctrlOffset, ctrlHuber);

  function setTab(tab) {
    activeTab = tab;
    btnOffset.classList.toggle('dc-btn-primary', tab === 'offset');
    btnHuber.classList.toggle('dc-btn-primary', tab === 'huber');
    btnOffset.setAttribute('aria-pressed', String(tab === 'offset'));
    btnHuber.setAttribute('aria-pressed', String(tab === 'huber'));
    ctrlOffset.hidden = tab !== 'offset';
    ctrlHuber.hidden = tab !== 'huber';
    ctrlOffset.style.display = tab === 'offset' ? '' : 'none';
    ctrlHuber.style.display = tab === 'huber' ? '' : 'none';
    render();
  }
  cleanup.on(btnOffset, 'click', () => setTab('offset'));
  cleanup.on(btnHuber, 'click', () => setTab('huber'));

  // Dragging reading #5 directly on the SVG in Huber tab
  let dragging5 = false;
  const lineL = 44;
  const lineR = W - 24;
  const xToVal = (svgX) => Math.max(0, Math.min(40, ((svgX - lineL) / (lineR - lineL)) * 45 - 5));

  cleanup.on(svg, 'pointermove', (ev) => {
    if (!dragging5 || activeTab !== 'huber') return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((ev.clientX - rect.left) / rect.width) * W;
    outlierM = Math.round(xToVal(svgX) * 2) / 2;
    outSlider.input.value = String(outlierM);
    outSlider.updateLabel(formatNum(outlierM, 1));
    render();
  });
  const stopDrag = () => { dragging5 = false; };
  cleanup.on(svg, 'pointerup', stopDrag);
  cleanup.on(svg, 'pointerleave', stopDrag);
  cleanup.on(svg, 'pointercancel', stopDrag);

  function makeLegendChip(color, text, dashed = false) {
    const item = el('span', 'dc-legend-item');
    const sw = el('span', 'dc-swatch');
    sw.style.background = dashed
      ? `repeating-linear-gradient(90deg, ${color} 0 5px, transparent 5px 8px)`
      : color;
    item.append(sw, el('span', '', text));
    return item;
  }

  let getSvgW = () => W;

  function renderOffset(fTick, fLbl) {
    legend.replaceChildren(
      makeLegendChip('var(--c-fused, #d9660a)', 'Độ lệch cố định ½·b·t²'),
      makeLegendChip('var(--c-imu, #7b4fc9)', 'Nhiễu trắng σ·√(dt/3)·t¹·⁵', true),
    );
    const data = computeOffsetVsNoise(bMg);
    const padL = 56, padR = 16, padT = 20, padB = 34;
    const pW = W - padL - padR;
    const pH = H - padT - padB;
    const yMax = Math.max(1.2, data.offsetAtEnd, data.noiseAtEnd) * 1.12;
    const sx = (tv) => padL + (tv / 60) * pW;
    const sy = (yv) => padT + pH - (yv / yMax) * pH;

    // Grid & axes
    for (let i = 0; i <= 4; i++) {
      const yv = (yMax * i) / 4;
      const py = sy(yv);
      svg.appendChild(svgEl('line', { x1: padL, y1: py.toFixed(1), x2: W - padR, y2: py.toFixed(1), stroke: 'var(--line, #e2e6ee)', 'stroke-width': '1' }));
      svg.appendChild(svgEl('text', { x: padL - 6, y: (py + 4).toFixed(1), 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `${formatNum(yv, yMax < 5 ? 1 : 0)} m`));
    }
    for (const tv of [0, 15, 30, 45, 60]) {
      const px = sx(tv);
      svg.appendChild(svgEl('text', { x: px.toFixed(1), y: H - 10, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `${tv} s`));
    }

    // White noise curve (dashed purple)
    const ptsNoise = data.t.map((tv, i) => `${sx(tv).toFixed(1)},${sy(data.noiseStd[i]).toFixed(1)}`).join(' ');
    svg.appendChild(svgEl('polyline', {
      points: ptsNoise,
      fill: 'none',
      stroke: 'var(--c-imu, #7b4fc9)',
      'stroke-width': '2.2',
      'stroke-dasharray': '5 4',
    }));

    // Constant offset curve (solid orange)
    const ptsOff = data.t.map((tv, i) => `${sx(tv).toFixed(1)},${sy(data.offsetErr[i]).toFixed(1)}`).join(' ');
    svg.appendChild(svgEl('polyline', {
      points: ptsOff,
      fill: 'none',
      stroke: 'var(--c-fused, #d9660a)',
      'stroke-width': '2.6',
    }));

    // Crossing point marker if inside (0.1, 60) s
    if (Number.isFinite(data.crossT) && data.crossT > 0.1 && data.crossT <= 60) {
      const cx = sx(data.crossT);
      const cy = sy(data.crossErr);
      svg.appendChild(svgEl('line', {
        x1: cx.toFixed(1), y1: padT, x2: cx.toFixed(1), y2: padT + pH,
        stroke: 'var(--accent, #0b6e6e)', 'stroke-width': '1.2', 'stroke-dasharray': '3 3',
      }));
      svg.appendChild(svgEl('circle', {
        cx: cx.toFixed(1), cy: cy.toFixed(1), r: '5',
        fill: 'var(--accent, #0b6e6e)', stroke: '#ffffff', 'stroke-width': '1.5',
      }));
      const lblX = cx > W - 150 ? cx - 8 : cx + 8;
      const anchor = cx > W - 150 ? 'end' : 'start';
      // Place crossing label near the top of the dashed guide line so it stays clear of both curves
      svg.appendChild(svgEl('text', {
        x: lblX.toFixed(1), y: (padT + 14).toFixed(1),
        'text-anchor': anchor, fill: 'var(--accent, #0b6e6e)', 'font-size': fLbl, 'font-weight': '700',
      }, `Cắt tại t* = ${formatNum(data.crossT, 1)} s`));
    }

    stCross.val.textContent = data.crossT < 0.1 ? `< 0.1 s (vượt ngay)` : data.crossT <= 60 ? `t* = ${formatNum(data.crossT, 1)} s` : `> 60 s`;
    stEndOff.val.textContent = `${formatNum(data.offsetAtEnd, 2)} m`;
    stEndNoise.val.textContent = `${formatNum(data.noiseAtEnd, 2)} m`;
    note.textContent = `Với b = ${formatNum(bMg, 2)} mg (${formatNum(data.bMps2, 4)} m/s²), sai số do độ lệch tăng theo t² và vượt nhiễu trắng (tăng theo t¹·⁵) từ t* = ${data.crossT < 0.1 ? '< 0.1' : formatNum(data.crossT, 1)} s.`;
  }

  function renderHuber(fTick, fLbl) {
    legend.replaceChildren(
      makeLegendChip('var(--c-gps, #2a78d6)', '5 số đo GPS (kéo số 5)'),
      makeLegendChip('var(--c-truth, #2f3b4c)', 'Bình phương thường', true),
      makeLegendChip('var(--c-fused, #d9660a)', 'Ước lượng Huber'),
    );
    const readings = [...BASE_READINGS_4, outlierM];
    const res = solveHuber1D(readings, BASE_GPS_SIGMA, huberC);

    const sx = (v) => lineL + ((v + 5) / 45) * (lineR - lineL);
    const yAxis = 128;

    // Axis line & ticks
    svg.appendChild(svgEl('line', { x1: lineL, y1: yAxis, x2: lineR, y2: yAxis, stroke: 'var(--line, #cbd5e1)', 'stroke-width': '2' }));
    for (const v of [0, 10, 20, 30, 40]) {
      const px = sx(v);
      svg.appendChild(svgEl('line', { x1: px.toFixed(1), y1: yAxis - 5, x2: px.toFixed(1), y2: yAxis + 5, stroke: 'var(--muted, #5b6577)', 'stroke-width': '1' }));
      svg.appendChild(svgEl('text', { x: px.toFixed(1), y: yAxis + 22, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `${v} m`));
    }

    // Ordinary squares mean marker (above axis)
    const xSq = sx(res.squaresMean);
    svg.appendChild(svgEl('line', {
      x1: xSq.toFixed(1), y1: 52, x2: xSq.toFixed(1), y2: yAxis,
      stroke: 'var(--c-truth, #2f3b4c)', 'stroke-width': '2', 'stroke-dasharray': '4 3',
    }));
    svg.appendChild(svgEl('text', {
      x: Math.min(W - 8, xSq + 4).toFixed(1), y: 46,
      'text-anchor': xSq > W - 120 ? 'end' : 'start',
      fill: 'var(--c-truth, #2f3b4c)', 'font-size': fLbl, 'font-weight': '700',
    }, `Thường: ${formatNum(res.squaresMean, 2)} m`));

    // Huber estimate marker (below axis)
    const xHub = sx(res.huberEst);
    svg.appendChild(svgEl('line', {
      x1: xHub.toFixed(1), y1: yAxis, x2: xHub.toFixed(1), y2: 186,
      stroke: 'var(--c-fused, #d9660a)', 'stroke-width': '2.6',
    }));
    svg.appendChild(svgEl('circle', {
      cx: xHub.toFixed(1), cy: yAxis, r: '5',
      fill: 'var(--c-fused, #d9660a)',
    }));
    svg.appendChild(svgEl('text', {
      x: Math.max(lineL, xHub + 4).toFixed(1), y: 204,
      'text-anchor': 'start',
      fill: 'var(--c-fused, #d9660a)', 'font-size': fLbl, 'font-weight': '700',
    }, `Huber: ${formatNum(res.huberEst, 2)} m`));

    // Draw the 5 GPS readings + their weights
    readings.forEach((v, i) => {
      const px = sx(v);
      const w = res.weights[i];
      const isOutlier = i === 4;
      const dot = svgEl('circle', {
        cx: px.toFixed(1),
        cy: yAxis,
        r: isOutlier ? '8' : '5.5',
        fill: isOutlier ? '#a12622' : 'var(--c-gps, #2a78d6)',
        opacity: (0.3 + 0.7 * w).toFixed(2),
        stroke: isOutlier ? '#ffffff' : 'none',
        'stroke-width': isOutlier ? '2' : '0',
        style: isOutlier ? 'cursor: ew-resize;' : '',
      });
      if (isOutlier) {
        dot.setAttribute('tabindex', '0');
        dot.setAttribute('role', 'slider');
        dot.setAttribute('aria-label', 'Kéo số đo GPS thứ 5');
        dot.setAttribute('aria-valuemin', '0');
        dot.setAttribute('aria-valuemax', '40');
        dot.setAttribute('aria-valuenow', String(outlierM));
        dot.addEventListener('pointerdown', (ev) => {
          dragging5 = true;
          if (svg.setPointerCapture) svg.setPointerCapture(ev.pointerId);
        });
        dot.addEventListener('keydown', (ev) => {
          if (ev.key === 'ArrowRight') outlierM = Math.min(40, outlierM + 1);
          else if (ev.key === 'ArrowLeft') outlierM = Math.max(0, outlierM - 1);
          else return;
          ev.preventDefault();
          outSlider.input.value = String(outlierM);
          outSlider.updateLabel(formatNum(outlierM, 1));
          render();
        });
      }
      svg.appendChild(dot);

      if (isOutlier) {
        svg.appendChild(svgEl('text', {
          x: Math.min(W - 8, px).toFixed(1), y: yAxis - 16,
          'text-anchor': px > W - 70 ? 'end' : 'middle',
          fill: '#a12622', 'font-size': fLbl, 'font-weight': '700',
        }, `Số 5: w=${formatNum(w, 2)}`));
      }
    });

    // Weight summary strip at bottom of SVG (clean, zero overlap)
    const wLine = res.weights.map((w, i) => `w${i + 1}=${formatNum(w, 2)}`).join('  •  ');
    svg.appendChild(svgEl('text', {
      x: (W / 2).toFixed(1), y: H - 12,
      'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fTick,
    }, wLine));

    stSq.val.textContent = `${formatNum(res.squaresMean, 2)} m`;
    stHub.val.textContent = `${formatNum(res.huberEst, 2)} m`;
    stW5.val.textContent = `${formatNum(res.weights[4], 2)} (u = ${formatNum(res.uValues[4], 1)})`;
    note.textContent = 'Kéo chấm đỏ số 5 (hoặc thanh trượt) ra xa để thấy bình phương thường bị kéo mạnh, còn Huber chỉ giảm trọng số w₅ chứ không bỏ hẳn.';
  }

  function render() {
    svg.replaceChildren();
    const rw = getSvgW();
    const fTick = svgFontSize(W, rw, 11.8, 11.8);
    const fLbl = svgFontSize(W, rw, 12.2, 12.2);
    if (activeTab === 'offset') renderOffset(fTick, fLbl);
    else renderHuber(fTick, fLbl);
  }

  getSvgW = watchSvgWidth(svg, cleanup, () => render());
  setTab('offset');

  return () => cleanup.run();
}
