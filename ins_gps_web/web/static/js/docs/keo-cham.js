// Interactive 3-dot factor graph (keo-cham) for Page 9: Factor graph.
// Drag 3 dots (mouse/touch/keyboard), adjust GPS vs IMU trust, click "Để máy giải".

import { computeFactorGraphCost, solveFactorGraph3 } from './lib/math.js';
import {
  svgEl,
  el,
  addTitleDesc,
  formatNum,
  svgFontSize,
  watchSvgWidth,
  createFigureShell,
  createCleanup,
  makeSlider,
  makeStat,
} from './lib/svg.js';

export function mount(root) {
  const cleanup = createCleanup();
  const { controls, stage, side, note } = createFigureShell(root, {
    title: 'Kéo các chấm để thấy dây GPS và dây IMU kéo nhau',
    sourceKind: 'browser',
  });

  // World coordinates in metres: 3 GPS readings and 2 IMU relative displacements
  const gps = [
    { x: 2.0, y: 5.8 },
    { x: 6.2, y: 2.4 },
    { x: 10.1, y: 6.2 },
  ];
  const imuLinks = [
    { dx: 4.0, dy: 0.4 },
    { dx: 4.0, dy: 0.4 },
  ];

  let dots = gps.map((g) => ({ x: g.x, y: g.y }));
  let trust = 0; // -2 (tin IMU mạnh) to +2 (tin GPS mạnh)

  function getWeights() {
    // Smooth logarithmic ratio: wGps / wImu = 10^trust
    const wGps = Math.pow(10, trust * 0.6);
    const wImu = Math.pow(10, -trust * 0.6);
    return { wGps, wImu };
  }

  const trustSl = makeSlider('Cân bằng độ tin cậy (trái: tin IMU, phải: tin GPS)', {
    min: -2,
    max: 2,
    step: 0.1,
    value: 0,
    cleanup,
    onInput: (v) => {
      trust = v;
      updateTrustLabel();
      render();
    },
  });

  function updateTrustLabel() {
    if (trust < -0.3) trustSl.valEl.textContent = 'Tin IMU hơn';
    else if (trust > 0.3) trustSl.valEl.textContent = 'Tin GPS hơn';
    else trustSl.valEl.textContent = 'Cân bằng';
  }
  updateTrustLabel();

  const btnGroup = el('div', 'dc-btn-group');
  const solveBtn = el('button', 'dc-btn dc-btn-primary', 'Để máy giải');
  solveBtn.type = 'button';
  const resetBtn = el('button', 'dc-btn', 'Đặt lại tại GPS');
  resetBtn.type = 'button';
  btnGroup.append(solveBtn, resetBtn);

  cleanup.on(solveBtn, 'click', () => {
    const { wGps, wImu } = getWeights();
    dots = solveFactorGraph3(gps, imuLinks, wGps, wImu);
    render();
  });
  cleanup.on(resetBtn, 'click', () => {
    dots = gps.map((g) => ({ x: g.x, y: g.y }));
    render();
  });

  controls.append(trustSl.wrap, btnGroup);

  const stTotal = makeStat('Tổng độ lệch', '—', 'dc-stat-fused');
  const stImu = makeStat('Độ lệch dây IMU', '—', 'dc-stat-imu');
  const stGps = makeStat('Độ lệch dây GPS', '—', 'dc-stat-gps');
  const stMin = makeStat('Tổng độ lệch nhỏ nhất có thể', '—', 'dc-stat-accent');
  side.append(stTotal.row, stImu.row, stGps.row, stMin.row);

  const W = 460;
  const H = 270;
  const xMin = 0, xMax = 12, yMin = 0, yMax = 8.5;
  const toPxX = (x) => 24 + ((x - xMin) / (xMax - xMin)) * (W - 48);
  const toPxY = (y) => H - 24 - ((y - yMin) / (yMax - yMin)) * (H - 48);
  const toWorldX = (px) => xMin + ((px - 24) / (W - 48)) * (xMax - xMin);
  const toWorldY = (py) => yMin + ((H - 24 - py) / (H - 48)) * (yMax - yMin);

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dc-svg', role: 'img' });
  addTitleDesc(svg, 'Factor graph 3 chấm kéo thả được', 'Kéo ba chấm màu cam để xem độ lệch của hai dây IMU và ba dây GPS thay đổi trực tiếp.');
  stage.appendChild(svg);

  const getW = watchSvgWidth(svg, cleanup, () => render());

  let activeIdx = -1;

  function moveDotFromEvent(ev) {
    if (activeIdx < 0) return;
    const rect = svg.getBoundingClientRect();
    const px = ((ev.clientX - rect.left) / rect.width) * W;
    const py = ((ev.clientY - rect.top) / rect.height) * H;
    dots[activeIdx].x = Math.max(0.5, Math.min(11.5, toWorldX(px)));
    dots[activeIdx].y = Math.max(0.5, Math.min(8.0, toWorldY(py)));
    render();
  }

  cleanup.on(svg, 'pointermove', moveDotFromEvent);
  cleanup.on(svg, 'pointerup', () => { activeIdx = -1; });
  cleanup.on(svg, 'pointercancel', () => { activeIdx = -1; });

  function render() {
    const fLbl = svgFontSize(W, getW(), 11.8, 12.5);
    const dotR = Math.max(9.5, fLbl * 0.72);
    const { wGps, wImu } = getWeights();
    const cost = computeFactorGraphCost(dots, gps, imuLinks, wGps, wImu);
    const optDots = solveFactorGraph3(gps, imuLinks, wGps, wImu);
    const optCost = computeFactorGraphCost(optDots, gps, imuLinks, wGps, wImu);

    svg.replaceChildren();

    // Subtle grid
    for (let gx = 2; gx <= 10; gx += 2) {
      svg.appendChild(svgEl('line', { x1: toPxX(gx), y1: 18, x2: toPxX(gx), y2: H - 18, stroke: 'var(--line, #e2e6ee)' }));
    }
    for (let gy = 2; gy <= 8; gy += 2) {
      svg.appendChild(svgEl('line', { x1: 18, y1: toPxY(gy), x2: W - 18, y2: toPxY(gy), stroke: 'var(--line, #e2e6ee)' }));
    }

    // Ideal IMU ghost targets from dot k
    for (let k = 0; k < 2; k++) {
      const tx = dots[k].x + imuLinks[k].dx;
      const ty = dots[k].y + imuLinks[k].dy;
      svg.appendChild(svgEl('line', {
        x1: toPxX(dots[k].x), y1: toPxY(dots[k].y),
        x2: toPxX(tx), y2: toPxY(ty),
        stroke: 'var(--c-imu, #7b4fc9)', 'stroke-width': '1.4', 'stroke-dasharray': '4 3', opacity: '0.45',
      }));
      // Actual IMU link between dot k and dot k+1
      svg.appendChild(svgEl('line', {
        x1: toPxX(dots[k].x), y1: toPxY(dots[k].y),
        x2: toPxX(dots[k + 1].x), y2: toPxY(dots[k + 1].y),
        stroke: 'var(--c-imu, #7b4fc9)', 'stroke-width': '2.6',
      }));
    }

    // GPS links & fixed GPS points
    for (let i = 0; i < 3; i++) {
      svg.appendChild(svgEl('line', {
        x1: toPxX(dots[i].x), y1: toPxY(dots[i].y),
        x2: toPxX(gps[i].x), y2: toPxY(gps[i].y),
        stroke: 'var(--c-gps, #2a78d6)', 'stroke-width': '2', 'stroke-dasharray': '3 2',
      }));
      svg.appendChild(svgEl('circle', {
        cx: toPxX(gps[i].x), cy: toPxY(gps[i].y), r: 5.5,
        fill: 'var(--c-gps, #2a78d6)',
      }));
      svg.appendChild(svgEl('text', {
        x: toPxX(gps[i].x) + 12, y: toPxY(gps[i].y) - 10,
        fill: 'var(--c-gps, #2a78d6)', 'font-size': fLbl, 'font-weight': '600',
      }, `GPS ${i + 1}`));
    }

    // Draggable dots (orange) — accessible by pointer & keyboard arrows
    for (let i = 0; i < 3; i++) {
      const cx = toPxX(dots[i].x);
      const cy = toPxY(dots[i].y);
      const g = svgEl('g', {
        tabindex: '0',
        role: 'slider',
        'aria-label': `Chấm ${i + 1}, dùng phím mũi tên hoặc kéo để di chuyển`,
        style: 'cursor: grab;',
      });
      g.appendChild(svgEl('circle', { cx, cy, r: 16, fill: 'transparent' })); // touch hit area
      g.appendChild(svgEl('circle', {
        cx, cy, r: dotR.toFixed(1),
        fill: 'var(--c-fused, #d9660a)', stroke: '#ffffff', 'stroke-width': '2',
      }));
      g.appendChild(svgEl('text', {
        x: cx, y: (cy + fLbl * 0.34).toFixed(1), 'text-anchor': 'middle', fill: '#ffffff', 'font-size': fLbl, 'font-weight': '700',
      }, String(i + 1)));

      g.addEventListener('pointerdown', (ev) => {
        activeIdx = i;
        if (svg.setPointerCapture) svg.setPointerCapture(ev.pointerId);
        ev.preventDefault();
      });
      g.addEventListener('keydown', (ev) => {
        const step = 0.25;
        if (ev.key === 'ArrowLeft') dots[i].x = Math.max(0.5, dots[i].x - step);
        else if (ev.key === 'ArrowRight') dots[i].x = Math.min(11.5, dots[i].x + step);
        else if (ev.key === 'ArrowUp') dots[i].y = Math.min(8.0, dots[i].y + step);
        else if (ev.key === 'ArrowDown') dots[i].y = Math.max(0.5, dots[i].y - step);
        else return;
        ev.preventDefault();
        render();
      });
      svg.appendChild(g);
    }

    stTotal.val.textContent = formatNum(cost.total, 2);
    stImu.val.textContent = formatNum(cost.costImu, 2);
    stGps.val.textContent = formatNum(cost.costGps, 2);
    stMin.val.textContent = formatNum(optCost.total, 2);
  }

  note.textContent = 'Kéo bất kỳ chấm cam nào (hoặc bấm Tab vào chấm rồi dùng phím mũi tên). Đổi độ tin cậy rồi bấm "Để máy giải" để xem nghiệm tối ưu.';
  render();
  return () => cleanup.run();
}
