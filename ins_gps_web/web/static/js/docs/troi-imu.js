// Interactive 1D IMU drift figure (troi-imu) for Page 6: Chỉ dùng IMU.
// Mode: wrong starting speed (v0*t) vs white acceleration noise (sigma*sqrt(dt/3)*t^1.5).

import { simulateImuDrift1D } from './lib/math.js';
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
    title: 'Độ trôi 1 chiều khi chỉ dùng IMU (30 đường ngẫu nhiên)',
    sourceKind: 'browser',
  });

  let mode = 'initial_speed'; // 'initial_speed' | 'accel_noise'
  let v0Error = 0.5; // m/s
  let sigmaA = 0.0277; // m/s^2 (MPU-6050 at 50 Hz)
  let seed = 42;

  const modeGroup = el('div', 'dc-btn-group');
  const btnSpeed = el('button', 'dc-btn dc-btn-active', 'Sai vận tốc đầu');
  btnSpeed.type = 'button';
  const btnAccel = el('button', 'dc-btn', 'Nhiễu gia tốc');
  btnAccel.type = 'button';
  const reseedBtn = el('button', 'dc-btn', 'Tạo lại 30 đường');
  reseedBtn.type = 'button';
  modeGroup.append(btnSpeed, btnAccel, reseedBtn);

  const v0Sl = makeSlider('Độ lệch chuẩn vận tốc đầu v0', {
    min: 0.1,
    max: 3.0,
    step: 0.1,
    value: v0Error,
    unit: 'm/s',
    cleanup,
    onInput: (v) => {
      v0Error = v;
      render();
    },
  });

  const sigSl = makeSlider('Nhiễu gia tốc mỗi mẫu σ', {
    min: 0.01,
    max: 0.15,
    step: 0.005,
    value: sigmaA,
    unit: 'm/s²',
    cleanup,
    onInput: (v) => {
      sigmaA = v;
      render();
    },
  });
  sigSl.wrap.hidden = true;

  function setMode(next) {
    mode = next;
    btnSpeed.classList.toggle('dc-btn-active', mode === 'initial_speed');
    btnAccel.classList.toggle('dc-btn-active', mode === 'accel_noise');
    v0Sl.wrap.hidden = mode !== 'initial_speed';
    sigSl.wrap.hidden = mode !== 'accel_noise';
    render();
  }

  cleanup.on(btnSpeed, 'click', () => setMode('initial_speed'));
  cleanup.on(btnAccel, 'click', () => setMode('accel_noise'));
  cleanup.on(reseedBtn, 'click', () => {
    seed += 1;
    render();
  });

  controls.append(modeGroup, v0Sl.wrap, sigSl.wrap);

  const stTheory = makeStat('Độ xòe lý thuyết tại t = 60 s', '—', 'dc-stat-accent');
  const stMeasured = makeStat('Độ xòe đo được (30 đường)', '—', 'dc-stat-imu');
  const stFormula = makeStat('Công thức lý thuyết', '—', 'dc-stat-truth');
  side.append(stTheory.row, stMeasured.row, stFormula.row);

  const legend = el('div', 'dc-legend');
  legend.textContent = 'Tím mảnh: 30 đường ngẫu nhiên  •  Xanh đậm: ±1σ lý thuyết  •  Cam nét đứt: ±1σ đo được';

  const W = 440;
  const H = 246;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dc-svg', role: 'img' });
  addTitleDesc(svg, '30 đường trôi 1D của IMU', 'So sánh độ xòe đo được với đường lý thuyết theo thời gian 60 giây.');
  stage.append(legend, svg);

  const getW = watchSvgWidth(svg, cleanup, () => render());

  function render() {
    const fTick = svgFontSize(W, getW(), 11.8, 13);
    const sim = simulateImuDrift1D({
      mode,
      v0Error,
      sigmaA,
      durationS: 60,
      dt: 0.02,
      numPaths: 30,
      seed,
    });

    let maxAbs = sim.finalTheory * 2.4;
    for (const p of sim.paths) {
      for (const v of p) {
        if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
      }
    }
    maxAbs = Math.max(maxAbs * 1.08, 1);

    const L = 64, R = W - 16, T = 18, B = 212;
    const xT = (t) => L + (t / 60) * (R - L);
    const yV = (v) => (T + B) / 2 - (v / maxAbs) * ((B - T) / 2);

    svg.replaceChildren();

    // Axes
    svg.appendChild(svgEl('line', { x1: L, y1: yV(0), x2: R, y2: yV(0), stroke: 'var(--line, #e2e6ee)' }));
    svg.appendChild(svgEl('line', { x1: L, y1: T, x2: L, y2: B, stroke: 'var(--line, #e2e6ee)' }));
    svg.appendChild(svgEl('text', { x: L - 6, y: T + 8, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `+${formatNum(maxAbs, 0)}`));
    svg.appendChild(svgEl('text', { x: L - 6, y: yV(0) + 5, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, '0 m'));
    svg.appendChild(svgEl('text', { x: L - 6, y: B + 3, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `-${formatNum(maxAbs, 0)}`));

    // 30 thin random paths
    for (const path of sim.paths) {
      const pts = path.map((v, i) => `${xT(sim.times[i]).toFixed(1)},${yV(v).toFixed(1)}`).join(' ');
      svg.appendChild(svgEl('polyline', {
        points: pts,
        fill: 'none',
        stroke: 'var(--c-imu, #7b4fc9)',
        'stroke-width': '1',
        opacity: '0.32',
      }));
    }

    // +/- 1 sigma measured (dashed orange)
    for (const sign of [1, -1]) {
      const pts = sim.measuredStd.map((s, i) => `${xT(sim.times[i]).toFixed(1)},${yV(sign * s).toFixed(1)}`).join(' ');
      svg.appendChild(svgEl('polyline', {
        points: pts,
        fill: 'none',
        stroke: 'var(--c-fused, #d9660a)',
        'stroke-width': '2.1',
        'stroke-dasharray': '5 3',
      }));
    }

    // +/- 1 sigma theory (solid teal)
    for (const sign of [1, -1]) {
      const pts = sim.theoryStd.map((s, i) => `${xT(sim.times[i]).toFixed(1)},${yV(sign * s).toFixed(1)}`).join(' ');
      svg.appendChild(svgEl('polyline', {
        points: pts,
        fill: 'none',
        stroke: 'var(--accent, #0b6e6e)',
        'stroke-width': '2.5',
      }));
    }

    for (const tk of [0, 15, 30, 45, 60]) {
      svg.appendChild(svgEl('text', { x: xT(tk).toFixed(1), y: 236, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `${tk} s`));
    }

    stTheory.val.textContent = `${formatNum(sim.finalTheory, 2)} m`;
    stMeasured.val.textContent = `${formatNum(sim.finalMeasured, 2)} m`;
    stFormula.val.textContent =
      mode === 'initial_speed' ? 'v0 · t (tăng thẳng)' : 'σ·√(dt/3)·t¹·⁵ (Woodman 2007)';
  }

  note.textContent = 'So sánh hai chế độ: sai vận tốc đầu làm các đường tách thẳng đều (v0·t), còn nhiễu trắng gia tốc làm độ xòe cong lên theo t¹·⁵.';
  render();
  return () => cleanup.run();
}
