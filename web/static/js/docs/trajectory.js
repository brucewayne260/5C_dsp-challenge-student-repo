// Interactive reference trajectory figure (quy-dao) for Page 3: Quỹ đạo chuẩn.
// Vehicle on the stored path with time slider, play/pause, velocity & acceleration arrows.

import { computeTrajectoryKinematics } from './lib/math.js';
import {
  svgEl,
  el,
  addTitleDesc,
  addArrowMarker,
  formatNum,
  prefersReducedMotion,
  createFigureShell,
  createCleanup,
  makeSlider,
  makeStat,
} from './lib/svg.js';

export function mount(root, ctx) {
  const cleanup = createCleanup();
  const { controls, stage, side, note } = createFigureShell(root, {
    title: 'Vận tốc, gia tốc và tốc độ quay dọc quỹ đạo chuẩn',
    sourceKind: 'stored',
  });

  const kin = computeTrajectoryKinematics(ctx?.run);
  if (!kin) {
    stage.appendChild(el('p', 'dc-note', 'Chưa có dữ liệu lần chạy đã lưu để hiển thị quỹ đạo chuẩn.'));
    return () => cleanup.run();
  }

  const N = kin.t.length;
  let idx = 0;
  let timer = null;

  function stopPlay() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    playBtn.textContent = 'Phát';
  }
  cleanup.add(stopPlay);

  const timeSl = makeSlider('Thời điểm t', {
    min: 0,
    max: N - 1,
    step: 1,
    value: 0,
    cleanup,
    onInput: (v) => {
      stopPlay();
      idx = Math.round(v);
      render();
    },
  });

  const playBtn = el('button', 'dc-btn dc-btn-primary', 'Phát');
  playBtn.type = 'button';
  cleanup.on(playBtn, 'click', () => {
    if (timer !== null) {
      stopPlay();
      return;
    }
    playBtn.textContent = 'Dừng';
    timer = setInterval(() => {
      idx = (idx + 1) % N;
      timeSl.input.value = String(idx);
      render();
    }, 80);
  });
  controls.append(timeSl.wrap, playBtn);

  const stSpeed = makeStat('Tốc độ |v|', '—', 'dc-stat-accent');
  const stHeading = makeStat('Góc hướng θ', '—', 'dc-stat-truth');
  const stOmega = makeStat('Tốc độ quay ω', '—', 'dc-stat-imu');
  const stAccel = makeStat('Độ lớn gia tốc |a|', '—', 'dc-stat-fused');
  side.append(stSpeed.row, stHeading.row, stOmega.row, stAccel.row);

  // Equal-scale bounds
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < N; i++) {
    if (kin.x[i] < minX) minX = kin.x[i];
    if (kin.x[i] > maxX) maxX = kin.x[i];
    if (kin.y[i] < minY) minY = kin.y[i];
    if (kin.y[i] > maxY) maxY = kin.y[i];
  }
  const pad = Math.max(maxX - minX, maxY - minY) * 0.14;
  minX -= pad; maxX += pad; minY -= pad; maxY += pad;

  const W = 480;
  const H = 290;
  const scale = Math.min((W - 40) / (maxX - minX), (H - 40) / (maxY - minY));
  const cxW = (minX + maxX) / 2;
  const cyW = (minY + maxY) / 2;
  const px = (wx) => W / 2 + (wx - cxW) * scale;
  const py = (wy) => H / 2 - (wy - cyW) * scale;

  const pathPts = kin.x.map((x, i) => `${px(x).toFixed(1)},${py(kin.y[i]).toFixed(1)}`).join(' ');
  const maxSpeed = Math.max(...kin.speed, 1);
  const maxAcc = Math.max(...kin.ax.map((a, i) => Math.hypot(a, kin.ay[i])), 0.1);

  const legend = el('div', 'dc-legend', 'Mũi tên xanh: vận tốc v  •  Mũi tên cam: gia tốc a (hướng vào trong cua)');
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dc-svg', role: 'img' });
  addTitleDesc(svg, 'Quỹ đạo chuẩn hình số 8', 'Xe chuyển động với mũi tên vận tốc màu xanh và mũi tên gia tốc màu cam.');
  stage.append(legend, svg);

  function render() {
    timeSl.valEl.textContent = `${formatNum(kin.t[idx], 1)} s`;

    svg.replaceChildren();
    const defs = svgEl('defs');
    addArrowMarker(defs, 'dc-qd-v', '#0b6e6e');
    addArrowMarker(defs, 'dc-qd-a', '#d9660a');
    svg.appendChild(defs);

    // Full path
    svg.appendChild(svgEl('polyline', {
      points: pathPts,
      fill: 'none',
      stroke: '#9aa6b8',
      'stroke-width': '4',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      opacity: '0.7',
    }));

    const vx = kin.vx[idx], vy = kin.vy[idx];
    const ax = kin.ax[idx], ay = kin.ay[idx];
    const x0 = px(kin.x[idx]), y0 = py(kin.y[idx]);

    // Velocity arrow (scaled cleanly)
    const vScale = 52 / maxSpeed;
    const vx2 = x0 + vx * vScale;
    const vy2 = y0 - vy * vScale;
    svg.appendChild(svgEl('line', {
      x1: x0.toFixed(1), y1: y0.toFixed(1), x2: vx2.toFixed(1), y2: vy2.toFixed(1),
      stroke: 'var(--accent, #0b6e6e)', 'stroke-width': '2.6', 'marker-end': 'url(#dc-qd-v)',
    }));

    // Acceleration arrow (points inward on curves)
    const aScale = 44 / maxAcc;
    const ax2 = x0 + ax * aScale;
    const ay2 = y0 - ay * aScale;
    if (Math.hypot(ax2 - x0, ay2 - y0) > 2) {
      svg.appendChild(svgEl('line', {
        x1: x0.toFixed(1), y1: y0.toFixed(1), x2: ax2.toFixed(1), y2: ay2.toFixed(1),
        stroke: 'var(--c-fused, #d9660a)', 'stroke-width': '2.4', 'marker-end': 'url(#dc-qd-a)',
      }));
    }

    // Vehicle dot
    svg.appendChild(svgEl('circle', {
      cx: x0.toFixed(1), cy: y0.toFixed(1), r: 6,
      fill: 'var(--c-truth, #2f3b4c)', stroke: '#ffffff', 'stroke-width': '2',
    }));

    const deg = (((kin.theta[idx] * 180) / Math.PI) % 360 + 360) % 360;
    stSpeed.val.textContent = `${formatNum(kin.speed[idx], 2)} m/s`;
    stHeading.val.textContent = `${formatNum(deg, 1)}°`;
    stOmega.val.textContent = `${formatNum(kin.omega[idx], 3)} rad/s`;
    stAccel.val.textContent = `${formatNum(Math.hypot(ax, ay), 2)} m/s²`;
  }

  if (prefersReducedMotion()) stopPlay();
  note.textContent = 'Kéo thanh thời gian tới giữa vòng cua để thấy gia tốc hướng vào tâm cua; qua điểm cắt giữa hình số 8 để thấy tốc độ đạt cực đại và ω đổi dấu.';
  render();
  return () => cleanup.run();
}
