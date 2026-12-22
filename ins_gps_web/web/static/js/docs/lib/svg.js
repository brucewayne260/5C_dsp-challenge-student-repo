// Shared DOM & inline SVG utilities for interactive Documentation figures.
// All classes use the `dc-` prefix; all text inserted via textContent.

export const SVG_NS = 'http://www.w3.org/2000/svg';

const SUPERSCRIPTS = {
  '-': '⁻',
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
};

export function toSuperscript(n) {
  return String(n)
    .split('')
    .map((ch) => SUPERSCRIPTS[ch] || ch)
    .join('');
}

export function formatNum(value, decimals = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toFixed(decimals);
}

export function formatCost(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1e5) {
    const exp = Math.floor(Math.log10(abs));
    const mant = value / Math.pow(10, exp);
    return `${mant.toFixed(2)} × 10${toSuperscript(exp)}`;
  }
  return value.toFixed(2);
}

export function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

export function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = String(text);
  return node;
}

export function addTitleDesc(svg, title, desc) {
  svg.appendChild(svgEl('title', {}, title));
  svg.appendChild(svgEl('desc', {}, desc));
}

export function addArrowMarker(defs, id, color) {
  const marker = svgEl('marker', {
    id,
    viewBox: '0 0 10 10',
    refX: '8',
    refY: '5',
    markerWidth: '6',
    markerHeight: '6',
    orient: 'auto-start-reverse',
  });
  marker.appendChild(svgEl('path', { d: 'M 0 1.5 L 9 5 L 0 8.5 z', fill: color }));
  defs.appendChild(marker);
}

export function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Compute an SVG font-size (in viewBox units) so text renders at least `minScreenPx`
 * CSS pixels on screen, given the SVG's viewBox width and actual rendered CSS width.
 */
export function svgFontSize(viewBoxWidth, renderedWidthPx, minScreenPx = 11.8, baseSvgSize = 11.8) {
  const vb = Number.isFinite(viewBoxWidth) && viewBoxWidth > 0 ? viewBoxWidth : 440;
  const rw = Number.isFinite(renderedWidthPx) && renderedWidthPx > 60 ? renderedWidthPx : vb;
  const needed = (minScreenPx * vb) / rw;
  return Math.round(Math.max(baseSvgSize, needed) * 10) / 10;
}

/**
 * Return the current rendered CSS width of an SVG (or its container), and attach
 * a ResizeObserver (removed via cleanup) to trigger `onResize` when the width changes.
 */
export function watchSvgWidth(svg, cleanup, onResize) {
  const measure = () => {
    const r = svg.getBoundingClientRect ? svg.getBoundingClientRect() : null;
    if (r && r.width > 60) return r.width;
    const pr = svg.parentElement?.getBoundingClientRect ? svg.parentElement.getBoundingClientRect() : null;
    if (pr && pr.width > 60) return pr.width;
    if (typeof window !== 'undefined' && window.innerWidth > 0) {
      return Math.min(window.innerWidth - 64, 480);
    }
    return 440;
  };
  let lastW = Math.round(measure());
  if (typeof ResizeObserver === 'function' && cleanup) {
    const ro = new ResizeObserver(() => {
      const nextW = Math.round(measure());
      if (nextW > 60 && Math.abs(nextW - lastW) >= 4) {
        lastW = nextW;
        onResize();
      }
    });
    ro.observe(svg);
    cleanup.add(() => ro.disconnect());
  }
  return measure;
}

/**
 * Create a standard interactive figure container with:
 * - source badge ("Hình minh họa, tính ngay trong trình duyệt" or "Số liệu từ lần chạy đã lưu")
 * - main layout (visual canvas + side numbers/readout)
 * - controls bar
 */
export function createFigureShell(root, { title, sourceKind = 'browser' }) {
  root.replaceChildren();
  const box = el('div', 'dc-fig');
  const head = el('div', 'dc-head');
  if (title) head.appendChild(el('strong', 'dc-title', title));
  const badgeText =
    sourceKind === 'stored'
      ? 'Số liệu từ lần chạy đã lưu'
      : 'Hình minh họa, tính ngay trong trình duyệt';
  head.appendChild(el('span', 'dc-source-badge', badgeText));

  const controls = el('div', 'dc-controls');
  const body = el('div', 'dc-body');
  const stage = el('div', 'dc-stage');
  const side = el('div', 'dc-side');
  body.append(stage, side);

  const note = el('div', 'dc-note');
  note.setAttribute('aria-live', 'polite');

  box.append(head, controls, body, note);
  root.appendChild(box);
  return { box, head, controls, body, stage, side, note };
}

export function createCleanup() {
  const fns = [];
  return {
    add(fn) {
      fns.push(fn);
    },
    on(target, type, handler, opts) {
      target.addEventListener(type, handler, opts);
      fns.push(() => target.removeEventListener(type, handler, opts));
    },
    run() {
      while (fns.length) {
        const fn = fns.pop();
        try {
          fn();
        } catch {
          // ignore
        }
      }
    },
  };
}

let sliderCounter = 1;
export function makeSlider(labelText, { min, max, step, value, unit = '', onInput, cleanup = null }) {
  const id = `dc-sl-${sliderCounter++}`;
  const wrap = el('label', 'dc-control');
  wrap.htmlFor = id;
  const top = el('span', 'dc-control-top');
  const nameEl = el('span', 'dc-control-name', labelText);
  const valEl = el('span', 'dc-control-val', `${value}${unit ? ' ' + unit : ''}`);
  top.append(nameEl, valEl);

  const input = el('input', 'dc-range');
  input.id = id;
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);

  const updateLabel = (v) => {
    valEl.textContent = `${v}${unit ? ' ' + unit : ''}`;
  };

  const handler = () => {
    const num = parseFloat(input.value);
    updateLabel(input.value);
    if (onInput) onInput(num, updateLabel);
  };
  if (cleanup) cleanup.on(input, 'input', handler);
  else input.addEventListener('input', handler);

  wrap.append(top, input);
  return { wrap, input, valEl, updateLabel };
}

export function makeStat(label, initialValue = '—', accentClass = '') {
  const row = el('div', `dc-stat ${accentClass}`.trim());
  const lbl = el('span', 'dc-stat-label', label);
  const val = el('strong', 'dc-stat-val', initialValue);
  row.append(lbl, val);
  return { row, val };
}
