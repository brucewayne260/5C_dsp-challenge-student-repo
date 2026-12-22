// Interactive GPS CEP circle figure (vong-cep) for Page 5: GPS và nhiễu.
// Points inside CEP: solid blue; points outside CEP: hollow blue (never orange).

import { simulateCepCloud } from './lib/math.js';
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
    title: 'Đám điểm GPS và vòng tròn CEP (50% điểm nằm trong)',
    sourceKind: 'browser',
  });

  let cep = 2.5;
  let seed = 42;
  const count = 300;

  const cepSl = makeSlider('Bán kính CEP', {
    min: 0.5,
    max: 8.0,
    step: 0.1,
    value: cep,
    unit: 'm',
    cleanup,
    onInput: (v) => {
      cep = v;
      render();
    },
  });

  const reseedBtn = el('button', 'dc-btn', 'Tạo đám điểm mới');
  reseedBtn.type = 'button';
  cleanup.on(reseedBtn, 'click', () => {
    seed += 1;
    render();
  });

  controls.append(cepSl.wrap, reseedBtn);

  const stSigma = makeStat('Độ lệch chuẩn σ = CEP / 1.1774', '—', 'dc-stat-gps');
  const stInside = makeStat('Tỉ lệ điểm nằm trong vòng CEP', '—', 'dc-stat-accent');
  const stOutside = makeStat('Số điểm nằm ngoài vòng CEP', '—', 'dc-stat-truth');
  side.append(stSigma.row, stInside.row, stOutside.row);

  const legend = el('div', 'dc-legend');
  legend.textContent = 'Chấm xanh đặc: trong vòng CEP  •  Chấm xanh rỗng: ngoài vòng CEP';

  const W = 380;
  const H = 300;
  const cx = W / 2;
  const cy = H / 2;
  const maxWorld = 14;
  const pxPerM = (Math.min(W, H) / 2 - 22) / maxWorld;

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dc-svg', role: 'img' });
  addTitleDesc(svg, 'Đám điểm GPS quanh vị trí thật và vòng tròn CEP', 'Khoảng một nửa số điểm nằm trong vòng tròn bán kính CEP.');
  stage.append(legend, svg);

  const getW = watchSvgWidth(svg, cleanup, () => render());

  function render() {
    const fLbl = svgFontSize(W, getW(), 11.8, 12.5);
    const sim = simulateCepCloud(cep, count, seed);

    svg.replaceChildren();
    svg.appendChild(svgEl('line', { x1: 18, y1: cy, x2: W - 18, y2: cy, stroke: 'var(--line, #e2e6ee)' }));
    svg.appendChild(svgEl('line', { x1: cx, y1: 18, x2: cx, y2: H - 18, stroke: 'var(--line, #e2e6ee)' }));
    for (const rM of [5, 10]) {
      svg.appendChild(svgEl('circle', {
        cx, cy, r: (rM * pxPerM).toFixed(1),
        fill: 'none', stroke: 'var(--line, #e2e6ee)', 'stroke-dasharray': '3 3',
      }));
      svg.appendChild(svgEl('text', {
        x: (cx + rM * pxPerM + 4).toFixed(1), y: cy - 4, fill: 'var(--muted, #5b6577)', 'font-size': fLbl,
      }, `${rM} m`));
    }

    // Points: solid blue inside, hollow blue outside (no orange)
    for (const p of sim.points) {
      const x = cx + p.x * pxPerM;
      const y = cy - p.y * pxPerM;
      if (x < 8 || x > W - 8 || y < 8 || y > H - 8) continue;
      if (p.inside) {
        svg.appendChild(svgEl('circle', {
          cx: x.toFixed(1),
          cy: y.toFixed(1),
          r: 2.5,
          fill: 'var(--c-gps, #2a78d6)',
          opacity: '0.88',
        }));
      } else {
        svg.appendChild(svgEl('circle', {
          cx: x.toFixed(1),
          cy: y.toFixed(1),
          r: 2.5,
          fill: '#ffffff',
          stroke: 'var(--c-gps, #2a78d6)',
          'stroke-width': '1.2',
          opacity: '0.8',
        }));
      }
    }

    // CEP circle
    svg.appendChild(svgEl('circle', {
      cx, cy, r: (cep * pxPerM).toFixed(1),
      fill: 'rgba(42, 120, 214, 0.08)',
      stroke: 'var(--accent, #0b6e6e)',
      'stroke-width': '2.2',
    }));
    svg.appendChild(svgEl('circle', { cx, cy, r: 4, fill: 'var(--c-truth, #2f3b4c)', stroke: '#ffffff', 'stroke-width': '1.5' }));

    const pct = sim.insideRatio * 100;
    stSigma.val.textContent = `${formatNum(sim.sigma, 2)} m`;
    stInside.val.textContent = `${formatNum(pct, 1)}% (${sim.insideCount}/${sim.count})`;
    stOutside.val.textContent = `${sim.count - sim.insideCount} điểm`;
  }

  note.textContent = 'CEP 2.5 m không có nghĩa là mọi điểm đều lệch dưới 2.5 m: luôn có khoảng một nửa số điểm nằm ngoài vòng tròn.';
  render();
  return () => cleanup.run();
}
