// HiDPI canvas helpers, legend swatch builders, and contract color palette for Stage 3 Simulation views.

export const COLORS = {
  fused: '#d9660a',
  gps: '#2a78d6',
  imu: '#7b4fc9',
  truth: '#2f3b4c',
  truthLight: '#9aa6b8',
  ink: '#1d2433',
  muted: '#5b6577',
  line: '#e2e6ee',
  panel: '#f6f7fa',
  bg: '#ffffff',
  accent: '#0b6e6e',
  danger: '#a12622',
  bandRaw: 'rgba(123, 79, 201, 0.16)',
  bandSigma: 'rgba(217, 102, 10, 0.16)',
  bandGps: 'rgba(42, 120, 214, 0.15)',
  bandGap: 'rgba(161, 38, 34, 0.09)',
};

export const PIN_STYLES = [
  { color: '#0b6e6e', dash: [8, 4] },
  { color: '#6b4704', dash: [3, 3] },
  { color: '#9c2c6b', dash: [10, 3, 2, 3] },
];

export function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

/**
 * Legend item that does not rely on colour alone: supports solid line, dashed line,
 * dotted line, dot marker, and shaded band swatches.
 */
export function makeLegendItem(color, label, kind = 'line') {
  const item = el('span', 'sd-legend-item');
  let cls = 'sd-swatch';
  if (kind === 'dot') cls = 'sd-swatch sd-swatch-dot';
  else if (kind === 'ring') cls = 'sd-swatch sd-swatch-ring';
  else if (kind === 'band') cls = 'sd-swatch sd-swatch-band';
  const sw = el('span', cls);
  if (kind === 'dashed') {
    sw.style.background = `repeating-linear-gradient(90deg, ${color} 0 5px, transparent 5px 8px)`;
  } else if (kind === 'dotted') {
    sw.style.background = `repeating-linear-gradient(90deg, ${color} 0 2.5px, transparent 2.5px 5.5px)`;
  } else if (kind === 'ring') {
    sw.style.borderColor = color;
    sw.style.background = 'transparent';
  } else if (kind === 'band') {
    sw.style.background = color;
    sw.style.borderColor = 'rgba(29, 36, 51, 0.25)';
  } else {
    sw.style.background = color;
  }
  item.append(sw, el('span', '', label));
  return item;
}

export function isElementVisible(node) {
  if (!node) return false;
  if (node.hidden) return false;
  const rect = node.getBoundingClientRect();
  return rect.width > 4 && rect.height > 4;
}

/**
 * Resize canvas backing store for sharp HiDPI rendering only when CSS size or DPR changes.
 * Returns { width, height, dpr, ctx, resized } or null if hidden/zero-size.
 */
export function prepareCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const w = Math.floor(rect.width);
  const h = Math.floor(rect.height);
  if (w < 4 || h < 4) return null;

  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  let resized = false;
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
    resized = true;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { width: w, height: h, dpr, ctx, resized };
}

export function drawArrow2D(ctx, x1, y1, x2, y2, color, width = 2, headLen = 7) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ang = Math.atan2(dy, dx);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(ang - 0.45), y2 - headLen * Math.sin(ang - 0.45));
  ctx.lineTo(x2 - headLen * Math.cos(ang + 0.45), y2 - headLen * Math.sin(ang + 0.45));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
