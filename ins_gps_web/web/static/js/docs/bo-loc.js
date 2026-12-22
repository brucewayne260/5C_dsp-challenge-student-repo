// Interactive digital filter figure (bo-loc) for Page 7: Lọc nhiễu bằng bộ lọc số.
// Uses stored run, exact filter_imu_2d.m implementation, exact gain at cutoff (0.50 for Butterworth),
// 3-second movable time window, and logarithmic amplitude spectrum.

import {
  designFilter,
  filterSignalZeroPhase,
  evalFreqResponseAt,
  computeFreqResponse,
  computeSpectrum,
} from './lib/math.js';
import {
  svgEl,
  el,
  addTitleDesc,
  formatNum,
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
  const { controls, stage, side, note } = createFigureShell(root, {
    title: 'Thử các bộ lọc số trên tín hiệu IMU của lần chạy đã lưu',
    sourceKind: 'stored',
  });

  const run = ctx?.run;
  if (!run || !run.imu || !Array.isArray(run.imu.ax)) {
    stage.appendChild(el('p', 'dc-note', 'Chưa có dữ liệu lần chạy đã lưu để minh họa bộ lọc.'));
    return () => cleanup.run();
  }

  const fs = run.meta?.sampling_rate?.imu_hz || 50;
  const t = run.imu.t;
  const maxT = t[t.length - 1] || 60;
  const rawAx = run.imu.ax;
  const trueAx = run.imu.ax_true;
  const rawSpec = computeSpectrum(rawAx, fs, 80);

  let filterType = 'butterworth';
  let cutoffHz = 5;
  let windowSize = 5;
  let winStart = Math.min(2, Math.max(0, maxT - 3));

  const typeWrap = el('label', 'dc-control');
  typeWrap.appendChild(el('span', 'dc-control-top', 'Loại bộ lọc'));
  const typeSel = el('select', 'dc-select');
  for (const [val, lbl] of [
    ['butterworth', 'Butterworth bậc 2'],
    ['fir', 'FIR (cửa sổ Hamming)'],
    ['moving_average', 'Trung bình trượt'],
    ['none', 'Không lọc'],
  ]) {
    const o = el('option', '', lbl);
    o.value = val;
    typeSel.appendChild(o);
  }
  typeWrap.appendChild(typeSel);

  const cutoffSl = makeSlider('Tần số cắt', {
    min: 1,
    max: 20,
    step: 0.5,
    value: cutoffHz,
    unit: 'Hz',
    cleanup,
    onInput: (v) => {
      cutoffHz = v;
      render();
    },
  });

  const winSl = makeSlider('Cửa sổ (mẫu lẻ)', {
    min: 3,
    max: 25,
    step: 2,
    value: windowSize,
    unit: 'mẫu',
    cleanup,
    onInput: (v) => {
      windowSize = Math.round(v);
      render();
    },
  });
  winSl.wrap.hidden = true;

  const startSl = makeSlider('Bắt đầu cửa sổ 3 giây', {
    min: 0,
    max: Math.max(0, Math.floor(maxT - 3)),
    step: 1,
    value: winStart,
    unit: 's',
    cleanup,
    onInput: (v) => {
      winStart = v;
      render();
    },
  });

  cleanup.on(typeSel, 'change', () => {
    filterType = typeSel.value;
    cutoffSl.wrap.hidden = filterType === 'none' || filterType === 'moving_average';
    winSl.wrap.hidden = filterType !== 'moving_average';
    render();
  });

  controls.append(typeWrap, cutoffSl.wrap, winSl.wrap, startSl.wrap);

  const stNoiseBefore = makeStat('Độ rung trước lọc (RMS lệch đường thật)', '—', 'dc-stat-truth');
  const stNoiseAfter = makeStat('Độ rung sau lọc (RMS lệch đường thật)', '—', 'dc-stat-imu');
  const stGain = makeStat('Đáp ứng 2 chiều tại tần số cắt', '—', 'dc-stat-accent');
  side.append(stNoiseBefore.row, stNoiseAfter.row, stGain.row);

  const W = 440;
  const svgTime = svgEl('svg', { viewBox: `0 0 ${W} 192`, class: 'dc-svg', role: 'img' });
  const svgFreq = svgEl('svg', { viewBox: `0 0 ${W} 162`, class: 'dc-svg', role: 'img' });
  const svgSpec = svgEl('svg', { viewBox: `0 0 ${W} 168`, class: 'dc-svg', role: 'img' });
  stage.append(svgTime, svgFreq, svgSpec);

  const getW = watchSvgWidth(svgTime, cleanup, () => render());

  function rmsDiff(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return null;
    const n = Math.min(a.length, b.length);
    let s = 0;
    for (let i = 0; i < n; i++) {
      const d = a[i] - b[i];
      s += d * d;
    }
    return Math.sqrt(s / Math.max(1, n));
  }

  function render() {
    const fTick = svgFontSize(W, getW(), 11.8, 12.5);
    const fHead = svgFontSize(W, getW(), 12.0, 13);
    const filt = { type: filterType, cutoff_hz: cutoffHz, window: windowSize };
    const { b, a } = designFilter(filt, fs);
    const filtered = filterSignalZeroPhase(rawAx, filt, fs);
    const resp = computeFreqResponse(b, a, fs, 120);
    const filtSpec = computeSpectrum(filtered, fs, 80);

    // 1. Time domain: 3-second movable window
    svgTime.replaceChildren();
    addTitleDesc(svgTime, 'Tín hiệu ax trong cửa sổ 3 giây', 'Đường xám là ax thô, đường tím là sau lọc, nét đứt là đường thật.');
    const winEnd = Math.min(maxT, winStart + 3);
    let i0 = t.findIndex((tv) => tv >= winStart);
    if (i0 < 0) i0 = 0;
    let i1 = t.findIndex((tv) => tv >= winEnd);
    if (i1 < 0) i1 = t.length - 1;

    let vMin = Infinity, vMax = -Infinity;
    for (let i = i0; i <= i1; i++) {
      for (const arr of [rawAx, filtered, trueAx]) {
        if (Array.isArray(arr) && Number.isFinite(arr[i])) {
          if (arr[i] < vMin) vMin = arr[i];
          if (arr[i] > vMax) vMax = arr[i];
        }
      }
    }
    const pad = Math.max(0.03, (vMax - vMin) * 0.14);
    vMin -= pad;
    vMax += pad;

    const L = 58, R = W - 12, T = 28, B = 160;
    const xT = (tv) => L + ((tv - winStart) / Math.max(1e-6, winEnd - winStart)) * (R - L);
    const yV = (v) => B - ((v - vMin) / Math.max(1e-6, vMax - vMin)) * (B - T);

    svgTime.appendChild(svgEl('text', { x: L, y: 18, fill: 'var(--ink, #1d2433)', 'font-size': fHead, 'font-weight': '700' }, `1. ax (${formatNum(winStart, 0)}–${formatNum(winEnd, 0)} s): xám thô, tím lọc`));
    svgTime.appendChild(svgEl('line', { x1: L, y1: B, x2: R, y2: B, stroke: 'var(--line, #e2e6ee)' }));
    svgTime.appendChild(svgEl('line', { x1: L, y1: T, x2: L, y2: B, stroke: 'var(--line, #e2e6ee)' }));
    svgTime.appendChild(svgEl('text', { x: L - 6, y: T + 6, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, formatNum(vMax, 2)));
    svgTime.appendChild(svgEl('text', { x: L - 6, y: B + 3, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, formatNum(vMin, 2)));

    const pts = (arr) => {
      const out = [];
      for (let i = i0; i <= i1; i++) {
        out.push(`${xT(t[i]).toFixed(1)},${yV(arr[i]).toFixed(1)}`);
      }
      return out.join(' ');
    };
    svgTime.appendChild(svgEl('polyline', { points: pts(rawAx), fill: 'none', stroke: '#7a8494', 'stroke-width': '1.2', opacity: '0.85' }));
    svgTime.appendChild(svgEl('polyline', { points: pts(filtered), fill: 'none', stroke: 'var(--c-imu, #7b4fc9)', 'stroke-width': '2.4' }));
    if (Array.isArray(trueAx)) {
      svgTime.appendChild(svgEl('polyline', { points: pts(trueAx), fill: 'none', stroke: 'var(--c-truth, #2f3b4c)', 'stroke-width': '1.5', 'stroke-dasharray': '5 3' }));
    }
    svgTime.appendChild(svgEl('text', { x: L, y: 184, fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `${formatNum(winStart, 0)} s`));
    svgTime.appendChild(svgEl('text', { x: R, y: 184, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `${formatNum(winEnd, 0)} s`));

    // 2. Frequency response |H(f)| and |H(f)|^2
    svgFreq.replaceChildren();
    addTitleDesc(svgFreq, 'Đáp ứng tần số của bộ lọc', 'Biên độ truyền qua theo tần số từ 0 đến 25 Hz.');
    const fMax = fs / 2;
    const FB = 132, FT = 28;
    const xF = (f) => L + (f / fMax) * (R - L);
    const yH = (h) => FB - (Math.max(0, Math.min(1.08, h)) / 1.08) * (FB - FT);

    svgFreq.appendChild(svgEl('text', { x: L, y: 18, fill: 'var(--ink, #1d2433)', 'font-size': fHead, 'font-weight': '700' }, '2. Đáp ứng tần số (Hz): |H|², |H|'));
    svgFreq.appendChild(svgEl('line', { x1: L, y1: FB, x2: R, y2: FB, stroke: 'var(--line, #e2e6ee)' }));
    svgFreq.appendChild(svgEl('line', { x1: L, y1: FT, x2: L, y2: FB, stroke: 'var(--line, #e2e6ee)' }));
    svgFreq.appendChild(svgEl('text', { x: L - 6, y: yH(1) + 4, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, '1.0'));
    svgFreq.appendChild(svgEl('text', { x: L - 6, y: yH(0.5) + 4, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, '0.5'));
    svgFreq.appendChild(svgEl('text', { x: L - 6, y: FB + 4, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, '0'));

    if (filterType === 'butterworth' || filterType === 'fir') {
      const cx = xF(cutoffHz);
      svgFreq.appendChild(svgEl('line', { x1: cx.toFixed(1), y1: FT, x2: cx.toFixed(1), y2: FB, stroke: 'var(--accent, #0b6e6e)', 'stroke-dasharray': '3 3' }));
    }
    svgFreq.appendChild(svgEl('polyline', {
      points: resp.freqs.map((f, i) => `${xF(f).toFixed(1)},${yH(resp.mag[i]).toFixed(1)}`).join(' '),
      fill: 'none', stroke: '#94a3b8', 'stroke-width': '1.5', 'stroke-dasharray': '4 3',
    }));
    svgFreq.appendChild(svgEl('polyline', {
      points: resp.freqs.map((f, i) => `${xF(f).toFixed(1)},${yH(resp.magZeroPhase[i]).toFixed(1)}`).join(' '),
      fill: 'none', stroke: 'var(--accent, #0b6e6e)', 'stroke-width': '2.3',
    }));
    for (const f of [0, 5, 10, 15, 20, 25]) {
      svgFreq.appendChild(svgEl('text', { x: xF(f).toFixed(1), y: 154, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `${f}`));
    }

    // 3. Amplitude spectrum on a logarithmic Y-axis
    svgSpec.replaceChildren();
    addTitleDesc(svgSpec, 'Phổ biên độ trước và sau lọc theo trục log', 'So sánh năng lượng các tần số của ax trước và sau lọc theo thang log10.');
    const SB = 136, ST = 28;
    const minExp = -5;
    const maxExp = 0;
    const yLog = (amp) => {
      const lv = Math.max(minExp, Math.min(maxExp, Math.log10(Math.max(amp, 1e-6))));
      return SB - ((lv - minExp) / (maxExp - minExp)) * (SB - ST);
    };

    svgSpec.appendChild(svgEl('text', { x: L, y: 18, fill: 'var(--ink, #1d2433)', 'font-size': fHead, 'font-weight': '700' }, '3. Phổ biên độ ax (trục log₁₀)'));
    for (const e of [-5, -3, -1]) {
      const py = yLog(Math.pow(10, e));
      svgSpec.appendChild(svgEl('line', { x1: L, y1: py.toFixed(1), x2: R, y2: py.toFixed(1), stroke: 'var(--line, #e2e6ee)' }));
      svgSpec.appendChild(svgEl('text', { x: L - 6, y: (py + 4).toFixed(1), 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `10${toSuperscript(e)}`));
    }
    svgSpec.appendChild(svgEl('line', { x1: L, y1: ST, x2: L, y2: SB, stroke: 'var(--line, #e2e6ee)' }));

    svgSpec.appendChild(svgEl('polyline', {
      points: rawSpec.freqs.map((f, i) => `${xF(f).toFixed(1)},${yLog(rawSpec.amps[i]).toFixed(1)}`).join(' '),
      fill: 'none', stroke: '#7a8494', 'stroke-width': '1.4',
    }));
    svgSpec.appendChild(svgEl('polyline', {
      points: filtSpec.freqs.map((f, i) => `${xF(f).toFixed(1)},${yLog(filtSpec.amps[i]).toFixed(1)}`).join(' '),
      fill: 'none', stroke: 'var(--c-imu, #7b4fc9)', 'stroke-width': '2.2',
    }));
    for (const f of [0, 5, 10, 15, 20, 25]) {
      svgSpec.appendChild(svgEl('text', { x: xF(f).toFixed(1), y: 158, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fTick }, `${f}`));
    }

    // Exact gain evaluated directly at cutoffHz (gives exact 0.50 for Butterworth!)
    const beforeRms = rmsDiff(rawAx, trueAx);
    const afterRms = rmsDiff(filtered, trueAx);
    stNoiseBefore.val.textContent = beforeRms !== null ? `${formatNum(beforeRms, 4)} m/s²` : '—';
    stNoiseAfter.val.textContent = afterRms !== null ? `${formatNum(afterRms, 4)} m/s²` : '—';
    if (filterType === 'none') {
      stGain.val.textContent = '1.00 (không lọc)';
    } else if (filterType === 'moving_average') {
      const ev = evalFreqResponseAt(b, a, fs, 5);
      stGain.val.textContent = `${formatNum(ev.magZeroPhase, 2)} tại 5.0 Hz`;
    } else {
      const ev = evalFreqResponseAt(b, a, fs, cutoffHz);
      stGain.val.textContent = `${formatNum(ev.magZeroPhase, 2)} tại ${formatNum(cutoffHz, 1)} Hz`;
    }
  }

  note.textContent = 'Dịch cửa sổ 3 giây để soi rõ từng đoạn, hạ tần số cắt để xem nhiễu cao tần tụt sâu trên phổ log₁₀ nhưng khúc cua bị tù đi.';
  render();
  return () => cleanup.run();
}
