// Interactive solver figure (bo-giai) for Page 10: Bộ giải.
// Part 1: 1D Gauss-Newton (browser-computed; dynamic source badge; tight frame + -2 tick).
// Part 2: Iterations of the stored run (2D path + logarithmic total difference chart).

import { eval1DResidual, runGaussNewton1D } from './lib/math.js';
import {
  svgEl,
  el,
  addTitleDesc,
  formatNum,
  formatCost,
  toSuperscript,
  svgFontSize,
  watchSvgWidth,
  createFigureShell,
  createCleanup,
  makeSlider,
  makeStat,
} from './lib/svg.js';

export function mount(root, ctx) {
  const cleanup = createCleanup();
  const { head, controls, stage, side, note } = createFigureShell(root, {
    title: 'Bộ giải Gauss–Newton: ví dụ 1 ẩn và lần chạy thật',
    sourceKind: 'browser',
  });
  const sourceBadge = head.querySelector('.dc-source-badge');

  const run = ctx?.run;
  const iterations = Array.isArray(run?.iterations) ? run.iterations : [];

  let part = 'part1'; // 'part1' | 'part2'
  let x0 = -1.5;
  let iterIdx = 0;

  const tabs = el('div', 'dc-subtabs');
  const btnP1 = el('button', 'dc-btn dc-btn-active', 'Phần 1: Ví dụ 1 ẩn');
  btnP1.type = 'button';
  const btnP2 = el('button', 'dc-btn', 'Phần 2: Các vòng lặp lần chạy lưu sẵn');
  btnP2.type = 'button';
  tabs.append(btnP1, btnP2);

  const x0Sl = makeSlider('Điểm bắt đầu x0', {
    min: -3.0,
    max: 4.5,
    step: 0.1,
    value: x0,
    cleanup,
    onInput: (v) => {
      x0 = v;
      render();
    },
  });

  const itSl = makeSlider('Vòng lặp đang xem', {
    min: 0,
    max: Math.max(0, iterations.length - 1),
    step: 1,
    value: 0,
    cleanup,
    onInput: (v) => {
      iterIdx = Math.round(v);
      render();
    },
  });
  itSl.wrap.hidden = true;

  function setPart(next) {
    part = next;
    btnP1.classList.toggle('dc-btn-active', part === 'part1');
    btnP2.classList.toggle('dc-btn-active', part === 'part2');
    x0Sl.wrap.hidden = part !== 'part1';
    itSl.wrap.hidden = part !== 'part2';
    if (sourceBadge) {
      sourceBadge.textContent =
        part === 'part1'
          ? 'Hình minh họa, tính ngay trong trình duyệt'
          : 'Số liệu từ lần chạy đã lưu';
    }
    render();
  }

  cleanup.on(btnP1, 'click', () => setPart('part1'));
  cleanup.on(btnP2, 'click', () => setPart('part2'));

  controls.append(tabs, x0Sl.wrap, itSl.wrap);

  const st1 = makeStat('Số bước tới đáy', '—', 'dc-stat-accent');
  const st2 = makeStat('Nghiệm hiện tại', '—', 'dc-stat-fused');
  const st3 = makeStat('Tổng độ lệch', '—', 'dc-stat-imu');
  side.append(st1.row, st2.row, st3.row);

  const W = 440;
  const svgMain = svgEl('svg', { viewBox: `0 0 ${W} 218`, class: 'dc-svg', role: 'img' });
  const svgSub = svgEl('svg', { viewBox: `0 0 ${W} 156`, class: 'dc-svg', role: 'img' });
  stage.append(svgMain, svgSub);

  const getW = watchSvgWidth(svgMain, cleanup, () => render());

  function renderPart1() {
    const fTick = svgFontSize(W, getW(), 11.8, 12.5);
    const fHead = svgFontSize(W, getW(), 12.0, 13);
    svgSub.hidden = true;
    svgSub.style.display = 'none';
    svgMain.setAttribute('viewBox', `0 0 ${W} 218`);
    const hist = runGaussNewton1D(x0, 12);
    const L = 44, R = W - 14, T = 28, B = 184;
    const xMin = -3.4, xMax = 4.8;
    const maxCost = Math.max(8, ...hist.map((h) => h.cost)) * 1.1;
    const xP = (x) => L + ((x - xMin) / (xMax - xMin)) * (R - L);
    const yP = (y) => B - (Math.min(maxCost, y) / maxCost) * (B - T);

    svgMain.replaceChildren();
    addTitleDesc(svgMain, 'Các bước Gauss-Newton trên đường cong 1 ẩn', 'Từ điểm xuất phát x0, mỗi bước trượt nhanh về đáy hàm tổng độ lệch.');
    svgMain.appendChild(svgEl('text', { x: L, y: 18, fill: 'var(--ink, #1d2433)', 'font-size': fHead, 'font-weight': '700' }, '½·r(x)² và các bước Gauss–Newton'));
    svgMain.appendChild(svgEl('line', { x1: L, y1: B, x2: R, y2: B, stroke: 'var(--line, #e2e6ee)' }));
    svgMain.appendChild(svgEl('line', { x1: L, y1: T, x2: L, y2: B, stroke: 'var(--line, #e2e6ee)' }));
    svgMain.appendChild(svgEl('text', { x: L - 6, y: T + 6, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, formatNum(maxCost, 0)));
    svgMain.appendChild(svgEl('text', { x: L - 6, y: B + 4, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, '0'));

    const curvePts = [];
    for (let k = 0; k <= 120; k++) {
      const xv = xMin + (k / 120) * (xMax - xMin);
      const { cost } = eval1DResidual(xv);
      if (cost <= maxCost * 1.04) {
        curvePts.push(`${xP(xv).toFixed(1)},${yP(cost).toFixed(1)}`);
      }
    }
    svgMain.appendChild(svgEl('polyline', { points: curvePts.join(' '), fill: 'none', stroke: 'var(--c-truth, #2f3b4c)', 'stroke-width': '2.3' }));

    for (let i = 0; i < hist.length; i++) {
      const cur = hist[i];
      const cx = xP(cur.x);
      const cy = yP(cur.cost);
      if (i < hist.length - 1) {
        const nxt = hist[i + 1];
        svgMain.appendChild(svgEl('line', {
          x1: cx.toFixed(1), y1: cy.toFixed(1),
          x2: xP(nxt.x).toFixed(1), y2: yP(nxt.cost).toFixed(1),
          stroke: 'var(--c-fused, #d9660a)', 'stroke-width': '1.9', 'stroke-dasharray': '4 2',
        }));
      }
      svgMain.appendChild(svgEl('circle', {
        cx: cx.toFixed(1), cy: cy.toFixed(1), r: i === 0 || i === hist.length - 1 ? 5.2 : 3.6,
        fill: i === 0 ? 'var(--c-gps, #2a78d6)' : i === hist.length - 1 ? 'var(--accent, #0b6e6e)' : 'var(--c-fused, #d9660a)',
        stroke: '#ffffff', 'stroke-width': '1.2',
      }));
    }

    for (const xv of [-3, -2, -1, 0, 1, 2, 3, 4]) {
      svgMain.appendChild(svgEl('text', { x: xP(xv).toFixed(1), y: 206, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, String(xv)));
    }

    const last = hist[hist.length - 1];
    st1.row.querySelector('.dc-stat-label').textContent = 'Số bước tới đáy';
    st2.row.querySelector('.dc-stat-label').textContent = 'Điểm cuối x';
    st3.row.querySelector('.dc-stat-label').textContent = 'Độ lệch cuối ½·r(x)²';
    st1.val.textContent = `${hist.length - 1} bước`;
    st2.val.textContent = formatNum(last.x, 4);
    st3.val.textContent = formatCost(last.cost);
    note.textContent = 'Đổi điểm bắt đầu x0 để xem Gauss–Newton hội tụ về đáy x = 2.0000 trong bao nhiêu bước.';
  }

  function renderPart2() {
    const fTick = svgFontSize(W, getW(), 11.8, 12.5);
    const fHead = svgFontSize(W, getW(), 12.0, 13);
    if (iterations.length === 0) {
      svgSub.hidden = true;
      svgSub.style.display = 'none';
      svgMain.replaceChildren(svgEl('text', { x: 20, y: 100, fill: 'var(--muted, #5b6577)', 'font-size': fHead }, 'Chưa có dữ liệu lần chạy đã lưu.'));
      return;
    }
    svgSub.hidden = false;
    svgSub.style.display = '';
    svgMain.setAttribute('viewBox', `0 0 ${W} 218`);
    const cur = iterations[iterIdx];
    const gpsX = run.gps?.x || [];
    const gpsY = run.gps?.y || [];

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < gpsX.length; i++) {
      if (gpsX[i] < minX) minX = gpsX[i];
      if (gpsX[i] > maxX) maxX = gpsX[i];
      if (gpsY[i] < minY) minY = gpsY[i];
      if (gpsY[i] > maxY) maxY = gpsY[i];
    }
    const pad = Math.max(maxX - minX, maxY - minY) * 0.1;
    minX -= pad; maxX += pad; minY -= pad; maxY += pad;
    const scale = Math.min((W - 32) / (maxX - minX), 170 / (maxY - minY));
    const cxW = (minX + maxX) / 2, cyW = (minY + maxY) / 2;
    const px = (wx) => W / 2 + (wx - cxW) * scale;
    const py = (wy) => 120 - (wy - cyW) * scale;

    svgMain.replaceChildren();
    addTitleDesc(svgMain, 'Quỹ đạo qua từng vòng lặp', 'Các chấm dịch dần từ điểm GPS về đường đi mượt.');
    svgMain.appendChild(svgEl('text', { x: 14, y: 18, fill: 'var(--ink, #1d2433)', 'font-size': fHead, 'font-weight': '700' }, `Quỹ đạo ở vòng lặp ${iterIdx} / ${iterations.length - 1}`));

    for (let i = 0; i < gpsX.length; i++) {
      svgMain.appendChild(svgEl('circle', { cx: px(gpsX[i]).toFixed(1), cy: py(gpsY[i]).toFixed(1), r: 2.2, fill: 'var(--c-gps, #2a78d6)', opacity: '0.45' }));
    }
    const pts = cur.x.map((x, i) => `${px(x).toFixed(1)},${py(cur.y[i]).toFixed(1)}`).join(' ');
    svgMain.appendChild(svgEl('polyline', { points: pts, fill: 'none', stroke: 'var(--c-fused, #d9660a)', 'stroke-width': '2.4' }));

    svgSub.replaceChildren();
    addTitleDesc(svgSub, 'Biểu đồ tổng độ lệch theo thang log', 'Trục tung chia theo lũy thừa của 10.');
    const costs = iterations.map((it) => Math.max(it.cost || 1e-3, 1e-3));
    const logs = costs.map((c) => Math.log10(c));
    const expMin = Math.floor(Math.min(...logs));
    const expMax = Math.max(expMin + 1, Math.ceil(Math.max(...logs)));
    const L = 58, R = W - 14, T = 26, B = 124;
    const xI = (i) => (iterations.length <= 1 ? (L + R) / 2 : L + (i / (iterations.length - 1)) * (R - L));
    const yL = (lv) => B - ((lv - expMin) / Math.max(1, expMax - expMin)) * (B - T);

    svgSub.appendChild(svgEl('text', { x: L, y: 18, fill: 'var(--ink, #1d2433)', 'font-size': fHead, 'font-weight': '700' }, 'Tổng độ lệch (trục log₁₀)'));
    const step = expMax - expMin > 8 ? 3 : expMax - expMin > 4 ? 2 : 1;
    for (let e = expMin; e <= expMax; e += step) {
      const pyE = yL(e);
      svgSub.appendChild(svgEl('line', { x1: L, y1: pyE.toFixed(1), x2: R, y2: pyE.toFixed(1), stroke: 'var(--line, #e2e6ee)' }));
      svgSub.appendChild(svgEl('text', { x: L - 6, y: (pyE + 4).toFixed(1), 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `10${toSuperscript(e)}`));
    }
    svgSub.appendChild(svgEl('polyline', {
      points: logs.map((lv, i) => `${xI(i).toFixed(1)},${yL(lv).toFixed(1)}`).join(' '),
      fill: 'none', stroke: 'var(--c-fused, #d9660a)', 'stroke-width': '2.3',
    }));
    for (let i = 0; i < logs.length; i++) {
      svgSub.appendChild(svgEl('circle', {
        cx: xI(i).toFixed(1), cy: yL(logs[i]).toFixed(1), r: i === iterIdx ? 5.2 : 3.2,
        fill: i === iterIdx ? 'var(--accent, #0b6e6e)' : 'var(--c-fused, #d9660a)',
      }));
      svgSub.appendChild(svgEl('text', { x: xI(i).toFixed(1), y: 146, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, String(i)));
    }

    st1.row.querySelector('.dc-stat-label').textContent = 'Vòng lặp';
    st2.row.querySelector('.dc-stat-label').textContent = 'Tổng độ lệch';
    st3.row.querySelector('.dc-stat-label').textContent = 'IMU / GPS';
    st1.val.textContent = `${iterIdx} / ${iterations.length - 1}`;
    st2.val.textContent = formatCost(cur.cost);
    st3.val.textContent = `${formatCost(cur.cost_imu)} / ${formatCost(cur.cost_gps)}`;
    note.textContent = 'Kéo thanh vòng lặp để xem quỹ đạo mượt dần khi tổng độ lệch rơi mạnh trên trục log₁₀.';
  }

  function render() {
    if (part === 'part1') renderPart1();
    else renderPart2();
  }

  render();
  return () => cleanup.run();
}
