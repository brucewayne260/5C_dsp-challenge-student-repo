// Interactive coordinate rotation figure (quay-truc) for Page 2: Hệ trục và trạng thái của xe.
// Turn the vehicle with a slider or by dragging; arrow is attached to vehicle axes.

import { rotateVehicleToMap } from './lib/math.js';
import {
  svgEl,
  el,
  addTitleDesc,
  addArrowMarker,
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
    title: 'Quay xe để so sánh trục xe và trục bản đồ',
    sourceKind: 'browser',
  });

  // Acceleration vector attached to vehicle axes (m/s^2)
  const axVeh = 3.0;
  const ayVeh = 1.0;
  let thetaDeg = 0;

  const angleSlider = makeSlider('Góc hướng θ của xe', {
    min: 0,
    max: 360,
    step: 1,
    value: 0,
    unit: '°',
    cleanup,
    onInput: (v) => {
      thetaDeg = ((v % 360) + 360) % 360;
      render();
    },
  });

  const presets = el('div', 'dc-btn-group');
  for (const deg of [0, 90, 180, 270]) {
    const b = el('button', 'dc-btn', `${deg}°`);
    b.type = 'button';
    cleanup.on(b, 'click', () => {
      thetaDeg = deg;
      angleSlider.input.value = String(deg);
      angleSlider.updateLabel(deg);
      render();
    });
    presets.appendChild(b);
  }
  controls.append(angleSlider.wrap, presets);

  const stVeh = makeStat('Theo trục xe (gắn với xe)', '', 'dc-stat-imu');
  const stMap = makeStat('Theo trục bản đồ (Đông, Bắc)', '', 'dc-stat-accent');
  const formulaBox = el('div', 'dc-formula-box');
  side.append(stVeh.row, stMap.row, formulaBox);

  const W = 420;
  const H = 310;
  const cx = W / 2;
  const cy = H / 2;
  const pxPerUnit = 34;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'dc-svg',
    role: 'img',
  });
  addTitleDesc(
    svg,
    'Xoay xe giữa trục xe và trục bản đồ',
    'Minh họa mũi tên gia tốc gắn trên thân xe khi góc hướng theta thay đổi.',
  );
  stage.appendChild(svg);
  const getW = watchSvgWidth(svg, cleanup, () => render());

  // Drag directly on SVG to rotate the vehicle
  let dragging = false;
  function updateFromPointer(ev) {
    const rect = svg.getBoundingClientRect();
    const px = ((ev.clientX - rect.left) / rect.width) * W;
    const py = ((ev.clientY - rect.top) / rect.height) * H;
    const rad = Math.atan2(-(py - cy), px - cx);
    let deg = Math.round(((rad * 180) / Math.PI + 360) % 360);
    thetaDeg = deg;
    angleSlider.input.value = String(deg);
    angleSlider.updateLabel(deg);
    render();
  }

  cleanup.on(svg, 'pointerdown', (ev) => {
    dragging = true;
    if (svg.setPointerCapture) svg.setPointerCapture(ev.pointerId);
    updateFromPointer(ev);
  });
  cleanup.on(svg, 'pointermove', (ev) => {
    if (dragging) updateFromPointer(ev);
  });
  cleanup.on(svg, 'pointerup', () => {
    dragging = false;
  });
  cleanup.on(svg, 'pointercancel', () => {
    dragging = false;
  });

  function render() {
    const fLbl = svgFontSize(W, getW(), 11.8, 12.5);
    const rad = (thetaDeg * Math.PI) / 180;
    const rot = rotateVehicleToMap(axVeh, ayVeh, rad);

    svg.replaceChildren();
    const defs = svgEl('defs');
    addArrowMarker(defs, 'dc-qt-map', '#94a3b8');
    addArrowMarker(defs, 'dc-qt-veh', '#0b6e6e');
    addArrowMarker(defs, 'dc-qt-acc', '#d9660a');
    svg.appendChild(defs);

    // Map axes (East = +x, North = +y)
    svg.appendChild(svgEl('line', { x1: 30, y1: cy, x2: W - 26, y2: cy, stroke: '#cbd5e1', 'stroke-width': '1.6', 'marker-end': 'url(#dc-qt-map)' }));
    svg.appendChild(svgEl('line', { x1: cx, y1: H - 24, x2: cx, y2: 24, stroke: '#cbd5e1', 'stroke-width': '1.6', 'marker-end': 'url(#dc-qt-map)' }));
    svg.appendChild(svgEl('text', { x: W - 18, y: cy - 8, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': fLbl }, 'x bản đồ (Đông)'));
    svg.appendChild(svgEl('text', { x: cx + 8, y: 26, fill: 'var(--muted, #5b6577)', 'font-size': fLbl }, 'y bản đồ (Bắc)'));

    // Reference circle
    svg.appendChild(svgEl('circle', { cx, cy, r: Math.hypot(axVeh, ayVeh) * pxPerUnit, fill: 'none', stroke: 'var(--line, #e2e6ee)', 'stroke-dasharray': '4 4' }));

    // Rotated vehicle body + vehicle axes
    const vehG = svgEl('g', { transform: `translate(${cx},${cy}) rotate(${-thetaDeg})` });
    vehG.appendChild(svgEl('rect', { x: -34, y: -18, width: 68, height: 36, rx: 8, fill: '#edf7f7', stroke: 'var(--accent, #0b6e6e)', 'stroke-width': '2' }));
    vehG.appendChild(svgEl('polygon', { points: '34,-12 46,0 34,12', fill: 'var(--accent, #0b6e6e)' }));
    // Vehicle x (forward) and y (left = up in rotated local coords since y is flipped)
    vehG.appendChild(svgEl('line', { x1: 0, y1: 0, x2: 78, y2: 0, stroke: 'var(--accent, #0b6e6e)', 'stroke-width': '1.8', 'marker-end': 'url(#dc-qt-veh)' }));
    vehG.appendChild(svgEl('line', { x1: 0, y1: 0, x2: 0, y2: -62, stroke: 'var(--accent, #0b6e6e)', 'stroke-width': '1.8', 'marker-end': 'url(#dc-qt-veh)' }));
    vehG.appendChild(svgEl('text', { x: 82, y: 4, fill: 'var(--accent, #0b6e6e)', 'font-size': fLbl, 'font-weight': '700' }, 'x xe'));
    vehG.appendChild(svgEl('text', { x: 6, y: -58, fill: 'var(--accent, #0b6e6e)', 'font-size': fLbl, 'font-weight': '700' }, 'y xe'));
    svg.appendChild(vehG);

    // Acceleration arrow (in map coords) + projections onto map axes
    const tipX = cx + rot.axMap * pxPerUnit;
    const tipY = cy - rot.ayMap * pxPerUnit;
    svg.appendChild(svgEl('line', { x1: tipX, y1: cy, x2: tipX, y2: tipY, stroke: '#d9660a', 'stroke-width': '1.2', 'stroke-dasharray': '3 3', opacity: '0.65' }));
    svg.appendChild(svgEl('line', { x1: cx, y1: tipY, x2: tipX, y2: tipY, stroke: '#d9660a', 'stroke-width': '1.2', 'stroke-dasharray': '3 3', opacity: '0.65' }));
    svg.appendChild(svgEl('line', { x1: cx, y1: cy, x2: tipX, y2: tipY, stroke: 'var(--c-fused, #d9660a)', 'stroke-width': '3', 'marker-end': 'url(#dc-qt-acc)' }));
    svg.appendChild(svgEl('circle', { cx: tipX, cy: tipY, r: 4, fill: 'var(--c-fused, #d9660a)' }));

    stVeh.val.textContent = `ax = ${formatNum(axVeh, 2)}, ay = ${formatNum(ayVeh, 2)} m/s²`;
    stMap.val.textContent = `aE = ${formatNum(rot.axMap, 2)}, aN = ${formatNum(rot.ayMap, 2)} m/s²`;
    formulaBox.textContent =
      `θ = ${thetaDeg}° (cos=${formatNum(rot.cos, 2)}, sin=${formatNum(rot.sin, 2)})\n` +
      `aE = cos(θ)·ax − sin(θ)·ay\n` +
      `   = ${formatNum(rot.cos, 2)}·${formatNum(axVeh, 1)} − ${formatNum(rot.sin, 2)}·${formatNum(ayVeh, 1)} = ${formatNum(rot.axMap, 2)}\n` +
      `aN = sin(θ)·ax + cos(θ)·ay\n` +
      `   = ${formatNum(rot.sin, 2)}·${formatNum(axVeh, 1)} + ${formatNum(rot.cos, 2)}·${formatNum(ayVeh, 1)} = ${formatNum(rot.ayMap, 2)}`;
  }

  note.textContent = 'Kéo trực tiếp trên hình hoặc kéo thanh trượt để quay xe. Mũi tên gia tốc gắn liền với thân xe nên số theo trục xe luôn giữ nguyên.';
  render();
  return () => cleanup.run();
}
