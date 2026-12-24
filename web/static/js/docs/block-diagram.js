// Interactive block diagram (so-do-khoi) for Documentation page 1: Bức tranh chung.
// Draws explicit directional arrows (horizontal on desktop, downward on phone <= 560 px).
// Hovering or focusing a block highlights its incoming/outgoing arrows; clicking opens its page.

import {
  svgEl,
  el,
  addTitleDesc,
  addArrowMarker,
  svgFontSize,
  createFigureShell,
  createCleanup,
} from './lib/svg.js';
import { toUrl } from '../site.js';

const BLOCKS = [
  {
    id: 'duong-that',
    group: 0,
    name: 'Đường thật',
    sub: 'ground_truth.csv',
    href: '/documentation/quy-dao-chuan',
    readsTruth: false,
    input: 'Tham số hình số 8 (kích thước, thời gian 60 s)',
    output: 'Đường thật: vị trí, vận tốc, hướng, tốc độ quay',
    note: 'Tạo ra đáp án chuẩn cho mô phỏng cảm biến và bước chấm điểm.',
  },
  {
    id: 'imu',
    group: 0,
    name: 'Mô phỏng IMU',
    sub: 'imu.csv • 50 Hz',
    href: '/documentation/imu-va-nhieu-trang',
    readsTruth: true,
    input: 'Đường thật + nhiễu trắng MPU-6050',
    output: 'Số đo ax, ay (trục xe) và gyro ở 50 Hz',
    note: 'Tạo số đo gia tốc kế và con quay hồi chuyển kèm nhiễu trắng.',
  },
  {
    id: 'gps',
    group: 0,
    name: 'Mô phỏng GPS',
    sub: 'gps.csv • 2 Hz',
    href: '/documentation/gps-va-nhieu',
    readsTruth: true,
    input: 'Đường thật + CEP 2.5 m (u-blox NEO-M8)',
    output: 'Tọa độ x, y có nhiễu ở 2 Hz',
    note: 'Tạo vị trí GPS rời rạc kèm nhiễu trắng.',
  },
  {
    id: 'loc',
    group: 1,
    name: 'Lọc nhiễu',
    sub: 'filter_imu_2d.m',
    href: '/documentation/loc-nhieu',
    readsTruth: false,
    input: 'imu.csv (ax, ay, gyro) + loại bộ lọc, tần số cắt',
    output: 'Tín hiệu ax, ay, gyro đã lọc không trễ pha',
    note: 'Làm sạch dao động nhanh nhưng ít đổi vị trí cuối.',
  },
  {
    id: 'gop-imu',
    group: 1,
    name: 'Gộp số đo IMU',
    sub: 'preintegrate_2d.m',
    href: '/documentation/gop-so-do-imu',
    readsTruth: false,
    input: '25 bước IMU giữa hai mốc GPS + độ lệch chuẩn nhiễu',
    output: 'Một dây IMU (dθ, dvx, dvy, dx, dy) và hiệp phương sai 5×5',
    note: 'Gộp 25 bước 0.02 s thành một dây nối gọn.',
  },
  {
    id: 'khoi-tao',
    group: 1,
    name: 'Đoán ban đầu',
    sub: 'initial_state_2d.m',
    href: '/documentation/chi-dung-imu',
    readsTruth: false,
    input: '9 điểm GPS đầu tiên',
    output: 'Vị trí, vận tốc và hướng ban đầu (x0, y0, vx0, vy0, θ0)',
    note: 'Dùng chung cho cả kết hợp và đường "Chỉ dùng IMU".',
  },
  {
    id: 'graph',
    group: 1,
    name: 'Factor graph',
    sub: 'linearize_2d.m',
    href: '/documentation/factor-graph',
    readsTruth: false,
    input: 'Trạng thái ban đầu, dây IMU và điểm đo GPS',
    output: 'Độ lệch có trọng số r và đạo hàm J',
    note: 'Biểu diễn bài toán thành các chấm và dây lò xo.',
  },
  {
    id: 'giai',
    group: 1,
    name: 'Bộ giải',
    sub: 'fuse_2d.m',
    href: '/documentation/bo-giai',
    readsTruth: false,
    input: 'Factor graph (r, J) từ linearize_2d.m',
    output: 'Quỹ đạo ước lượng (estimate.csv)',
    note: 'Lặp Gauss–Newton kéo mọi chấm về chỗ tổng độ lệch nhỏ nhất.',
  },
  {
    id: 'cham-diem',
    group: 2,
    name: 'Chấm điểm',
    sub: 'evaluate_2d.m',
    href: '/documentation/cham-diem',
    readsTruth: true,
    input: 'Quỹ đạo ước lượng và đường thật (chỉ để chấm điểm)',
    output: 'RMSE, sai số trung bình và sai số lớn nhất (m)',
    note: 'Khối duy nhất ngoài hai khối mô phỏng cảm biến được phép đọc đường thật.',
  },
];

// Directed edges (and one bidirectional edge: graph <-> giai)
const EDGES = [
  { from: 'duong-that', to: 'imu' },
  { from: 'duong-that', to: 'gps' },
  { from: 'imu', to: 'loc' },
  { from: 'loc', to: 'gop-imu' },
  { from: 'gop-imu', to: 'graph' },
  { from: 'gps', to: 'khoi-tao' },
  { from: 'khoi-tao', to: 'graph' },
  { from: 'gps', to: 'graph', curve: 'low' },
  { from: 'graph', to: 'giai', bi: true },
  { from: 'giai', to: 'cham-diem' },
  { from: 'duong-that', to: 'cham-diem', dashed: true, label: 'chỉ để chấm điểm' },
];

// Desktop horizontal coordinates (viewBox 0 0 680 320)
const DESKTOP_POS = {
  'duong-that': { x: 14, y: 120, w: 108, h: 46 },
  imu: { x: 146, y: 54, w: 112, h: 46 },
  gps: { x: 146, y: 186, w: 112, h: 46 },
  loc: { x: 282, y: 54, w: 104, h: 46 },
  'gop-imu': { x: 408, y: 54, w: 112, h: 46 },
  'khoi-tao': { x: 282, y: 148, w: 112, h: 46 },
  graph: { x: 416, y: 148, w: 110, h: 46 },
  giai: { x: 550, y: 148, w: 112, h: 46 },
  'cham-diem': { x: 550, y: 244, w: 112, h: 46 },
};

// Mobile vertical coordinates (viewBox 0 0 340 610, arrows run downwards)
const MOBILE_POS = {
  'duong-that': { x: 95, y: 24, w: 150, h: 44 },
  imu: { x: 16, y: 98, w: 142, h: 44 },
  gps: { x: 182, y: 98, w: 142, h: 44 },
  loc: { x: 16, y: 174, w: 142, h: 44 },
  'khoi-tao': { x: 182, y: 174, w: 142, h: 44 },
  'gop-imu': { x: 16, y: 250, w: 142, h: 44 },
  graph: { x: 95, y: 332, w: 150, h: 44 },
  giai: { x: 95, y: 418, w: 150, h: 44 },
  'cham-diem': { x: 95, y: 514, w: 150, h: 46 },
};

export function mount(root) {
  const cleanup = createCleanup();
  const { body, stage, side, note } = createFigureShell(root, {
    title: 'Sơ đồ khối và luồng dữ liệu của hệ thống 2D',
    sourceKind: 'browser',
  });
  body.classList.add('dc-body-single');
  side.remove();

  const blockById = Object.fromEntries(BLOCKS.map((b) => [b.id, b]));
  let selectedId = 'gop-imu';
  let isMobile = typeof window !== 'undefined' ? window.innerWidth <= 560 : false;

  const svgHost = el('div', 'dc-flow-svg-host');
  const ioCard = el('div', 'dc-io-card');
  ioCard.setAttribute('aria-live', 'polite');
  stage.append(svgHost, ioCard);

  function updateIoCard() {
    const b = blockById[selectedId] || BLOCKS[0];
    ioCard.replaceChildren(
      el('strong', '', `${b.name} (${b.sub})`),
      el('div', '', `Đầu vào: ${b.input}.`),
      el('div', '', `Đầu ra: ${b.output}.`),
      el('div', '', `Đọc đường thật: ${b.readsTruth ? 'Có' : 'Không'}. ${b.note}`),
    );
  }

  function edgePathDesktop(e, pos) {
    const a = pos[e.from];
    const b = pos[e.to];
    if (e.dashed) {
      // duong-that -> cham-diem along bottom border so it stays clear of processing blocks
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const x2 = b.x;
      const y2 = b.y + b.h / 2;
      return { d: `M ${x1} ${y1} L ${x1} 288 L ${x2 - 22} 288 L ${x2 - 22} ${y2} L ${x2} ${y2}`, lx: 295, ly: 304 };
    }
    if (e.curve === 'low') {
      // gps -> graph routed cleanly underneath khoi-tao
      const x1 = a.x + a.w;
      const y1 = a.y + a.h * 0.72;
      const x2 = b.x + b.w / 2;
      const y2 = b.y + b.h;
      return { d: `M ${x1} ${y1} L ${x2} ${y1} L ${x2} ${y2}` };
    }
    if (e.from === 'gop-imu' && e.to === 'graph') {
      return { d: `M ${a.x + a.w / 2} ${a.y + a.h} L ${b.x + b.w / 2} ${b.y}` };
    }
    if (e.from === 'giai' && e.to === 'cham-diem') {
      return { d: `M ${a.x + a.w / 2} ${a.y + a.h} L ${b.x + b.w / 2} ${b.y}` };
    }
    // Default left-to-right
    return { d: `M ${a.x + a.w} ${a.y + a.h / 2} L ${b.x} ${b.y + b.h / 2}` };
  }

  function edgePathMobile(e, pos) {
    const a = pos[e.from];
    const b = pos[e.to];
    if (e.dashed) {
      // duong-that -> cham-diem along right edge
      const x1 = a.x + a.w;
      const y1 = a.y + a.h / 2;
      const x2 = b.x + b.w;
      const y2 = b.y + b.h / 2;
      return { d: `M ${x1} ${y1} L 332 ${y1} L 332 ${y2} L ${x2} ${y2}`, lx: 256, ly: 582 };
    }
    if (e.curve === 'low') {
      // gps -> graph directly down right side
      return { d: `M ${a.x + a.w * 0.78} ${a.y + a.h} L 314 ${a.y + a.h + 14} L 314 ${b.y + b.h / 2} L ${b.x + b.w} ${b.y + b.h / 2}` };
    }
    return { d: `M ${a.x + a.w / 2} ${a.y + a.h} L ${b.x + b.w / 2} ${b.y}` };
  }

  function render() {
    const pos = isMobile ? MOBILE_POS : DESKTOP_POS;
    const W = isMobile ? 340 : 680;
    const H = isMobile ? 600 : 318;
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dc-svg', role: 'img' });
    addTitleDesc(svg, 'Sơ đồ khối có mũi tên luồng dữ liệu', 'Sơ đồ gồm 3 nhóm Nguồn tín hiệu, Xử lý tín hiệu và Chấm điểm cùng các mũi tên dữ liệu.');

    const defs = svgEl('defs');
    addArrowMarker(defs, 'dc-sd-norm', '#7a8494');
    addArrowMarker(defs, 'dc-sd-hi', '#0b6e6e');
    addArrowMarker(defs, 'dc-sd-truth', '#2f3b4c');
    svg.appendChild(defs);

    // Group labels on desktop (3. CHẤM ĐIỂM placed below the scoring box, clear of all arrows)
    const hostW = svgHost.getBoundingClientRect ? svgHost.getBoundingClientRect().width : W;
    const fTitle = svgFontSize(W, hostW, 11.6, 12);
    const fSub = svgFontSize(W, hostW, 11.5, 11.5);
    if (!isMobile) {
      const grpLabels = [
        { x: 14, y: 20, text: '1. NGUỒN TÍN HIỆU' },
        { x: 274, y: 20, text: '2. XỬ LÝ TÍN HIỆU' },
      ];
      for (const g of grpLabels) {
        svg.appendChild(svgEl('text', { x: g.x, y: g.y, fill: 'var(--muted, #5b6577)', 'font-size': fSub, 'font-weight': '700' }, g.text));
      }
      svg.appendChild(svgEl('text', { x: 606, y: 308, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': fSub, 'font-weight': '700' }, '3. CHẤM ĐIỂM'));
    }

    // Draw edges first
    for (const e of EDGES) {
      const isLit = e.from === selectedId || e.to === selectedId;
      const geom = isMobile ? edgePathMobile(e, pos) : edgePathDesktop(e, pos);
      const stroke = isLit ? 'var(--accent, #0b6e6e)' : e.dashed ? '#2f3b4c' : '#8b95a5';
      const markerEnd = isLit ? 'url(#dc-sd-hi)' : e.dashed ? 'url(#dc-sd-truth)' : 'url(#dc-sd-norm)';
      const attrs = {
        d: geom.d,
        fill: 'none',
        stroke,
        'stroke-width': isLit ? '2.6' : '1.6',
        'marker-end': markerEnd,
        opacity: isLit ? '1' : '0.72',
      };
      if (e.dashed) attrs['stroke-dasharray'] = '6 4';
      if (e.bi) attrs['marker-start'] = markerEnd;
      svg.appendChild(svgEl('path', attrs));
      if (e.label && geom.lx) {
        svg.appendChild(svgEl('text', {
          x: geom.lx, y: geom.ly, 'text-anchor': 'middle',
          fill: isLit ? 'var(--accent, #0b6e6e)' : 'var(--muted, #5b6577)',
          'font-size': fSub,
          'font-weight': isLit ? '700' : '600',
        }, e.label));
      }
    }

    // Draw clickable/focusable block nodes
    for (const b of BLOCKS) {
      const p = pos[b.id];
      const isSel = b.id === selectedId;
      const a = svgEl('a', {
        href: toUrl(b.href),
        tabindex: '0',
        'aria-label': `${b.name}: ${b.sub}`,
      });
      a.appendChild(svgEl('rect', {
        x: p.x,
        y: p.y,
        width: p.w,
        height: p.h,
        rx: 7,
        fill: isSel ? '#e3f3f3' : '#ffffff',
        stroke: isSel ? 'var(--accent, #0b6e6e)' : b.readsTruth ? 'var(--c-truth, #2f3b4c)' : 'var(--line, #cbd5e1)',
        'stroke-width': isSel ? '2.2' : '1.4',
      }));
      a.appendChild(svgEl('text', {
        x: p.x + p.w / 2,
        y: p.y + 19,
        'text-anchor': 'middle',
        fill: isSel ? 'var(--accent, #0b6e6e)' : 'var(--ink, #1d2433)',
        'font-size': fTitle,
        'font-weight': '700',
      }, b.name));
      a.appendChild(svgEl('text', {
        x: p.x + p.w / 2,
        y: p.y + 35,
        'text-anchor': 'middle',
        fill: 'var(--muted, #5b6577)',
        'font-size': fSub,
      }, b.sub));

      a.addEventListener('pointerenter', () => {
        if (selectedId !== b.id) {
          selectedId = b.id;
          updateIoCard();
          render();
        }
      });
      a.addEventListener('focus', () => {
        if (selectedId !== b.id) {
          selectedId = b.id;
          updateIoCard();
          render();
        }
      });
      svg.appendChild(a);
    }

    svgHost.replaceChildren(svg);
  }

  if (typeof window !== 'undefined') {
    cleanup.on(window, 'resize', () => {
      const next = window.innerWidth <= 560;
      if (next !== isMobile) {
        isMobile = next;
        render();
      }
    });
  }

  updateIoCard();
  render();
  note.textContent = 'Di chuột hoặc bấm Tab vào một khối để làm nổi bật các mũi tên vào/ra; bấm vào khối để mở trang giải thích chi tiết.';

  return () => cleanup.run();
}
