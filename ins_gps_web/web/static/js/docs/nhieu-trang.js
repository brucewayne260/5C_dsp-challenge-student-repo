// Interactive white noise figure (nhieu-trang) for Page 4: IMU và nhiễu trắng.
// Sliders for noise density & sampling rate; signal + histogram with Gaussian bell curve.

import { simulateWhiteNoise } from './lib/math.js';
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
    title: 'Mật độ nhiễu, tần số lấy mẫu và độ lệch chuẩn mỗi mẫu',
    sourceKind: 'browser',
  });

  let densityUg = 400; // MPU-6050 default
  let fs = 50;
  let seed = 42;

  const densSl = makeSlider('Mật độ nhiễu', {
    min: 100,
    max: 1600,
    step: 50,
    value: densityUg,
    unit: 'µg/√Hz',
    cleanup,
    onInput: (v) => {
      densityUg = v;
      render();
    },
  });

  const fsSl = makeSlider('Tần số lấy mẫu', {
    min: 10,
    max: 200,
    step: 10,
    value: fs,
    unit: 'Hz',
    cleanup,
    onInput: (v) => {
      fs = v;
      render();
    },
  });

  const reseedBtn = el('button', 'dc-btn', 'Tạo mẫu mới');
  reseedBtn.type = 'button';
  cleanup.on(reseedBtn, 'click', () => {
    seed += 1;
    render();
  });

  controls.append(densSl.wrap, fsSl.wrap, reseedBtn);

  const stFormula = makeStat('σ theo công thức (d·√fs)', '—', 'dc-stat-accent');
  const stMeasured = makeStat('σ đo từ các mẫu', '—', 'dc-stat-imu');
  const stCount = makeStat('Số mẫu trong 2 giây', '—', 'dc-stat-truth');
  side.append(stFormula.row, stMeasured.row, stCount.row);

  const W = 440;
  const svgSig = svgEl('svg', { viewBox: `0 0 ${W} 152`, class: 'dc-svg', role: 'img' });
  const svgHist = svgEl('svg', { viewBox: `0 0 ${W} 178`, class: 'dc-svg', role: 'img' });
  stage.append(svgSig, svgHist);

  const getW = watchSvgWidth(svgSig, cleanup, () => render());

  function render() {
    const sim = simulateWhiteNoise(densityUg, fs, 2, seed);
    const fTick = svgFontSize(W, getW(), 11.8, 12.5);
    const fHead = svgFontSize(W, getW(), 12.2, 13.5);

    // 1. Signal plot
    svgSig.replaceChildren();
    addTitleDesc(svgSig, 'Tín hiệu nhiễu trắng trong 2 giây', 'Các mẫu nhiễu trắng dao động quanh 0.');
    const L = 58, R = W - 12, T = 28, B = 128;
    const yLim = Math.max(sim.sigmaFormula * 4, 0.05);
    const xT = (tv) => L + (tv / 2) * (R - L);
    const yV = (v) => (T + B) / 2 - (v / yLim) * ((B - T) / 2);

    svgSig.appendChild(svgEl('text', { x: L, y: 18, fill: 'var(--ink, #1d2433)', 'font-size': fHead, 'font-weight': '700' }, '1. Nhiễu trắng quanh 0 (2 giây)'));
    svgSig.appendChild(svgEl('line', { x1: L, y1: yV(0), x2: R, y2: yV(0), stroke: 'var(--line, #e2e6ee)' }));
    svgSig.appendChild(svgEl('line', { x1: L, y1: yV(sim.sigmaFormula), x2: R, y2: yV(sim.sigmaFormula), stroke: 'var(--accent, #0b6e6e)', 'stroke-dasharray': '4 3', opacity: '0.6' }));
    svgSig.appendChild(svgEl('line', { x1: L, y1: yV(-sim.sigmaFormula), x2: R, y2: yV(-sim.sigmaFormula), stroke: 'var(--accent, #0b6e6e)', 'stroke-dasharray': '4 3', opacity: '0.6' }));
    svgSig.appendChild(svgEl('text', { x: L - 6, y: T + 6, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `+${formatNum(yLim, 2)}`));
    svgSig.appendChild(svgEl('text', { x: L - 6, y: B + 2, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `-${formatNum(yLim, 2)}`));

    const pts = sim.samples.map((v, i) => `${xT(sim.t[i]).toFixed(1)},${yV(v).toFixed(1)}`).join(' ');
    svgSig.appendChild(svgEl('polyline', { points: pts, fill: 'none', stroke: 'var(--c-imu, #7b4fc9)', 'stroke-width': '1.3' }));

    // 2. Histogram + Gaussian bell curve
    svgHist.replaceChildren();
    addTitleDesc(svgHist, 'Biểu đồ tần suất và đường hình chuông Gauss', 'So sánh phân bố mẫu đo được với đường cong lý thuyết.');
    const HB = 148, HT = 28;
    const xRange = Math.max(0.22, sim.sigmaFormula * 3.8);
    const xH = (v) => L + ((v + xRange) / (2 * xRange)) * (R - L);
    const peakGauss = 1 / (Math.sqrt(2 * Math.PI) * Math.max(sim.sigmaFormula, 1e-6));
    const maxY = Math.max(peakGauss, ...sim.densities) * 1.15;
    const yH = (d) => HB - (d / Math.max(maxY, 1e-6)) * (HB - HT);

    svgHist.appendChild(svgEl('text', { x: L, y: 18, fill: 'var(--ink, #1d2433)', 'font-size': fHead, 'font-weight': '700' }, '2. Cột tần suất và đường Gauss'));
    svgHist.appendChild(svgEl('line', { x1: L, y1: HB, x2: R, y2: HB, stroke: 'var(--line, #e2e6ee)' }));

    const nBins = sim.densities.length;
    for (let i = 0; i < nBins; i++) {
      const x0 = -sim.halfRange + i * sim.binW;
      const x1 = x0 + sim.binW;
      const px0 = xH(x0);
      const px1 = xH(x1);
      const py = yH(sim.densities[i]);
      if (px1 >= L && px0 <= R) {
        svgHist.appendChild(svgEl('rect', {
          x: Math.max(L, px0).toFixed(1),
          y: py.toFixed(1),
          width: Math.max(1, Math.min(R, px1) - Math.max(L, px0) - 1).toFixed(1),
          height: Math.max(0, HB - py).toFixed(1),
          fill: 'rgba(123, 79, 201, 0.25)',
          stroke: 'var(--c-imu, #7b4fc9)',
          'stroke-width': '1',
        }));
      }
    }

    const bellPts = [];
    for (let k = 0; k <= 80; k++) {
      const v = -xRange + (k / 80) * (2 * xRange);
      const pdf =
        (1 / (Math.sqrt(2 * Math.PI) * sim.sigmaFormula)) *
        Math.exp(-0.5 * Math.pow(v / sim.sigmaFormula, 2));
      bellPts.push(`${xH(v).toFixed(1)},${yH(pdf).toFixed(1)}`);
    }
    svgHist.appendChild(svgEl('polyline', {
      points: bellPts.join(' '),
      fill: 'none',
      stroke: 'var(--accent, #0b6e6e)',
      'stroke-width': '2.3',
    }));
    svgHist.appendChild(svgEl('text', { x: L, y: 170, fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `-${formatNum(xRange, 2)} m/s²`));
    svgHist.appendChild(svgEl('text', { x: (L + R) / 2, y: 170, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, '0'));
    svgHist.appendChild(svgEl('text', { x: R, y: 170, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `+${formatNum(xRange, 2)} m/s²`));

    stFormula.val.textContent = `${formatNum(sim.sigmaFormula, 4)} m/s²`;
    stMeasured.val.textContent = `${formatNum(sim.sigmaMeasured, 4)} m/s²`;
    stCount.val.textContent = `${sim.N} mẫu`;
  }

  note.textContent = 'Tăng mật độ nhiễu lên gấp đôi sẽ làm σ tăng gấp đôi; tăng tần số lấy mẫu lên gấp 4 (ví dụ 50 → 200 Hz) cũng làm σ mỗi mẫu tăng gấp đôi.';
  render();
  return () => cleanup.run();
}
