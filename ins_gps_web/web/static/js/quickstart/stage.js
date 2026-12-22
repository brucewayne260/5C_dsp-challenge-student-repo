// Inline SVG renderer for the Quickstart stage (map / filter view + IMU/cost strip)
// and the output trajectory comparison chart. Zero external dependencies.

import {
  formatNum,
  formatCost,
  toSuperscript,
  computeIntervalPrediction,
  chooseDominantResiduals,
  computeStepArrows,
  findWorstErrorPoint,
} from './frames.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) {
      el.setAttribute(k, String(v));
    }
  }
  if (text !== null) {
    el.textContent = String(text);
  }
  return el;
}

function addTitleDesc(svg, titleText, descText) {
  svg.appendChild(svgEl('title', {}, titleText));
  svg.appendChild(svgEl('desc', {}, descText));
}

function niceRound(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = Math.pow(10, exp);
  const f = value / base;
  if (f < 1.5) return 1 * base;
  if (f < 3.5) return 2 * base;
  if (f < 7.5) return 5 * base;
  return 10 * base;
}

/**
 * Compute equal-scale map projection bounds from world (x, y).
 */
export function computeMapBounds(run) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const pushArr = (xs, ys) => {
    if (!Array.isArray(xs) || !Array.isArray(ys)) return;
    const n = Math.min(xs.length, ys.length);
    for (let i = 0; i < n; i++) {
      const x = xs[i];
      const y = ys[i];
      if (Number.isFinite(x) && Number.isFinite(y)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  };

  pushArr(run?.gps?.x, run?.gps?.y);
  pushArr(run?.estimate?.x, run?.estimate?.y);
  if (run?.truth) pushArr(run.truth.x, run.truth.y);
  if (Array.isArray(run?.iterations) && run.iterations.length > 0) {
    pushArr(run.iterations[0].x, run.iterations[0].y);
  }

  if (!Number.isFinite(minX)) {
    minX = -10;
    maxX = 10;
    minY = -10;
    maxY = 10;
  }

  const dx = Math.max(maxX - minX, 2);
  const dy = Math.max(maxY - minY, 2);
  const pad = Math.max(dx, dy) * 0.1;

  return {
    minX: minX - pad,
    maxX: maxX + pad,
    minY: minY - pad,
    maxY: maxY + pad,
    span: Math.max(dx, dy),
  };
}

function makeProjector(bounds, width, height, margin = { top: 24, right: 20, bottom: 32, left: 20 }) {
  const plotW = Math.max(10, width - margin.left - margin.right);
  const plotH = Math.max(10, height - margin.top - margin.bottom);
  const worldW = Math.max(1e-6, bounds.maxX - bounds.minX);
  const worldH = Math.max(1e-6, bounds.maxY - bounds.minY);
  const scale = Math.min(plotW / worldW, plotH / worldH);

  const cxWorld = (bounds.minX + bounds.maxX) / 2;
  const cyWorld = (bounds.minY + bounds.maxY) / 2;
  const cxPx = margin.left + plotW / 2;
  const cyPx = margin.top + plotH / 2;

  return {
    scale, // px per metre (equal on both axes)
    x: (wx) => cxPx + (wx - cxWorld) * scale,
    y: (wy) => cyPx - (wy - cyWorld) * scale,
    plotLeft: margin.left,
    plotTop: margin.top,
    plotW,
    plotH,
  };
}

function buildPolylinePoints(xs, ys, proj, count = null) {
  if (!Array.isArray(xs) || !Array.isArray(ys)) return '';
  const n = Math.min(xs.length, ys.length, count === null ? Infinity : count);
  const parts = [];
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) {
      parts.push(`${proj.x(xs[i]).toFixed(1)},${proj.y(ys[i]).toFixed(1)}`);
    }
  }
  return parts.join(' ');
}

function addArrowMarker(defs, id, color) {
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

function drawGridAndScaleBar(svg, bounds, proj, width, height) {
  const gridGroup = svgEl('g', { class: 'qs-svg-grid' });
  const stepM = niceRound(bounds.span / 5);

  const xStart = Math.ceil(bounds.minX / stepM) * stepM;
  for (let wx = xStart; wx <= bounds.maxX; wx += stepM) {
    const px = proj.x(wx);
    if (px >= proj.plotLeft && px <= proj.plotLeft + proj.plotW) {
      gridGroup.appendChild(
        svgEl('line', {
          x1: px.toFixed(1),
          y1: proj.plotTop,
          x2: px.toFixed(1),
          y2: proj.plotTop + proj.plotH,
          stroke: 'var(--line, #e2e6ee)',
          'stroke-width': '1',
        }),
      );
    }
  }

  const yStart = Math.ceil(bounds.minY / stepM) * stepM;
  for (let wy = yStart; wy <= bounds.maxY; wy += stepM) {
    const py = proj.y(wy);
    if (py >= proj.plotTop && py <= proj.plotTop + proj.plotH) {
      gridGroup.appendChild(
        svgEl('line', {
          x1: proj.plotLeft,
          y1: py.toFixed(1),
          x2: proj.plotLeft + proj.plotW,
          y2: py.toFixed(1),
          stroke: 'var(--line, #e2e6ee)',
          'stroke-width': '1',
        }),
      );
    }
  }
  svg.appendChild(gridGroup);

  // Scale bar in bottom-left
  const barMetres = niceRound(80 / proj.scale);
  const barPx = barMetres * proj.scale;
  const bx = 22;
  const by = height - 14;
  const barG = svgEl('g', { class: 'qs-scale-bar' });
  barG.appendChild(
    svgEl('line', {
      x1: bx,
      y1: by,
      x2: (bx + barPx).toFixed(1),
      y2: by,
      stroke: 'var(--ink, #1d2433)',
      'stroke-width': '2.5',
    }),
  );
  barG.appendChild(
    svgEl('line', {
      x1: bx,
      y1: by - 4,
      x2: bx,
      y2: by + 4,
      stroke: 'var(--ink, #1d2433)',
      'stroke-width': '1.5',
    }),
  );
  barG.appendChild(
    svgEl('line', {
      x1: (bx + barPx).toFixed(1),
      y1: by - 4,
      x2: (bx + barPx).toFixed(1),
      y2: by + 4,
      stroke: 'var(--ink, #1d2433)',
      'stroke-width': '1.5',
    }),
  );
  barG.appendChild(
    svgEl(
      'text',
      {
        x: (bx + barPx / 2).toFixed(1),
        y: by - 6,
        'text-anchor': 'middle',
        fill: 'var(--ink, #1d2433)',
        'font-size': '11',
        'font-weight': '600',
      },
      `${barMetres} m`,
    ),
  );
  svg.appendChild(barG);

  svg.appendChild(
    svgEl(
      'text',
      {
        x: width - 16,
        y: 16,
        'text-anchor': 'end',
        fill: 'var(--muted, #5b6577)',
        'font-size': '11',
      },
      'x: Đông, y: Bắc (tỉ lệ 1:1)',
    ),
  );
}

function residualColor(ratio) {
  if (ratio < 0.35) return '#2a78d6';
  if (ratio < 0.7) return '#d98a0a';
  return '#c83220';
}

function findNearestTruth(truth, targetT) {
  if (!truth || !Array.isArray(truth.t) || truth.t.length === 0) return null;
  let lo = 0;
  let hi = truth.t.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (truth.t[mid] < targetT) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(truth.t[lo - 1] - targetT) < Math.abs(truth.t[lo] - targetT)) {
    lo -= 1;
  }
  return { x: truth.x[lo], y: truth.y[lo] };
}

function getFilterWindow(t) {
  const N = t.length;
  const tMinAll = t[0];
  const tMaxAll = t[N - 1] > tMinAll ? t[N - 1] : tMinAll + 1;
  let winStart = tMinAll;
  let winEnd = tMaxAll;
  const span = tMaxAll - tMinAll;
  if (span > 2.2) {
    winStart = tMinAll + Math.min(2, Math.max(0, span - 2));
    winEnd = winStart + 2;
  }
  let idxStart = 0;
  while (idxStart < N - 1 && t[idxStart] < winStart) idxStart++;
  let idxEnd = idxStart;
  while (idxEnd < N - 1 && t[idxEnd] < winEnd) idxEnd++;
  return { winStart, winEnd, idxStart, idxEnd };
}

/**
 * Draw the main 2-second `ax` filter chart inside the large stage area for `loc-nhieu`.
 */
function renderFilterMainAxSvg(container, run) {
  const width = 640;
  const height = 310;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'qs-map-svg',
    role: 'img',
  });
  addTitleDesc(
    svg,
    'Biểu đồ lọc nhiễu kênh ax trong cửa sổ 2 giây',
    'So sánh tín hiệu ax thô (xám mảnh kèm chấm), tín hiệu sau lọc (tím đậm) và tín hiệu thật (nét đứt nếu có).',
  );

  const t = run.imu?.t || [];
  const raw = run.imu?.ax || [];
  const used = run.imu?.ax_used || raw;
  const truth = run.imu?.ax_true;
  if (t.length === 0) {
    svg.appendChild(svgEl('text', { x: 24, y: 150, fill: 'var(--muted, #5b6577)', 'font-size': '13' }, 'Không có dữ liệu IMU.'));
    container.replaceChildren(svg);
    return;
  }

  const { winStart, winEnd, idxStart, idxEnd } = getFilterWindow(t);
  const filterType = run.options?.filter?.type || 'none';
  const isNone = filterType === 'none';

  const left = 56;
  const right = width - 18;
  const top = isNone ? 58 : 40;
  const bottom = height - 30;
  const plotW = right - left;
  const plotH = bottom - top;

  // Local vertical range over raw, used, and truth in the 2 s window
  let vMin = Infinity;
  let vMax = -Infinity;
  for (let i = idxStart; i <= idxEnd; i++) {
    for (const arr of [raw, used, truth]) {
      if (Array.isArray(arr) && Number.isFinite(arr[i])) {
        if (arr[i] < vMin) vMin = arr[i];
        if (arr[i] > vMax) vMax = arr[i];
      }
    }
  }
  if (!Number.isFinite(vMin) || vMax - vMin < 1e-4) {
    vMin = -0.5;
    vMax = 0.5;
  }
  const pad = (vMax - vMin) * 0.14;
  vMin -= pad;
  vMax += pad;

  const xOfT = (tv) => left + ((tv - winStart) / Math.max(1e-6, winEnd - winStart)) * plotW;
  const yOfV = (v) => bottom - ((v - vMin) / Math.max(1e-6, vMax - vMin)) * plotH;

  // Header & legend
  svg.appendChild(
    svgEl(
      'text',
      { x: left, y: 18, fill: 'var(--ink, #1d2433)', 'font-size': '12.5', 'font-weight': '700' },
      `Kênh gia tốc ax — cửa sổ 2 giây (${formatNum(winStart, 1)}–${formatNum(winEnd, 1)} s)`,
    ),
  );
  svg.appendChild(
    svgEl(
      'text',
      { x: left, y: 33, fill: 'var(--muted, #5b6577)', 'font-size': '10.8' },
      `Xám mảnh + chấm: thô  •  Tím đậm: sau lọc${Array.isArray(truth) ? '  •  Nét đứt: thật' : ''}`,
    ),
  );

  if (isNone) {
    svg.appendChild(
      svgEl('rect', {
        x: left,
        y: 38,
        width: plotW,
        height: 17,
        rx: 4,
        fill: '#fdf6e7',
        stroke: '#f0d7a8',
      }),
    );
    svg.appendChild(
      svgEl(
        'text',
        { x: left + 8, y: 50, fill: '#6b4704', 'font-size': '10.5', 'font-weight': '600' },
        'Bộ lọc đang tắt (không lọc): tín hiệu dùng để tính trùng hoàn toàn với tín hiệu thô.',
      ),
    );
  }

  // Horizontal grid & Y labels (4 ticks)
  for (let s = 0; s <= 4; s++) {
    const frac = s / 4;
    const val = vMin + frac * (vMax - vMin);
    const py = yOfV(val);
    svg.appendChild(
      svgEl('line', {
        x1: left,
        y1: py.toFixed(1),
        x2: right,
        y2: py.toFixed(1),
        stroke: 'var(--line, #e2e6ee)',
        'stroke-width': '1',
      }),
    );
    svg.appendChild(
      svgEl(
        'text',
        { x: left - 6, y: (py + 3.5).toFixed(1), 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': '10' },
        formatNum(val, 2),
      ),
    );
  }
  svg.appendChild(
    svgEl('text', { x: 10, y: (top + bottom) / 2, fill: 'var(--muted, #5b6577)', 'font-size': '10', transform: `rotate(-90 10 ${(top + bottom) / 2})`, 'text-anchor': 'middle' }, 'm/s²'),
  );

  // Build polylines
  const makePts = (arr) => {
    const pts = [];
    for (let i = idxStart; i <= idxEnd; i++) {
      if (Number.isFinite(arr[i])) {
        pts.push(`${xOfT(t[i]).toFixed(1)},${yOfV(arr[i]).toFixed(1)}`);
      }
    }
    return pts.join(' ');
  };

  // Raw: thin clearly visible grey line + dots
  svg.appendChild(
    svgEl('polyline', {
      points: makePts(raw),
      fill: 'none',
      stroke: '#7a8494',
      'stroke-width': '1.2',
      opacity: '0.88',
    }),
  );
  const dotStride = Math.max(1, Math.floor((idxEnd - idxStart + 1) / 110));
  for (let i = idxStart; i <= idxEnd; i += dotStride) {
    if (Number.isFinite(raw[i])) {
      svg.appendChild(
        svgEl('circle', {
          cx: xOfT(t[i]).toFixed(1),
          cy: yOfV(raw[i]).toFixed(1),
          r: 2.1,
          fill: '#6b7485',
          opacity: '0.85',
        }),
      );
    }
  }

  // Filtered: thick IMU purple line
  svg.appendChild(
    svgEl('polyline', {
      points: makePts(used),
      fill: 'none',
      stroke: 'var(--c-imu, #7b4fc9)',
      'stroke-width': '2.6',
    }),
  );

  // Truth: dashed dark line when present
  if (Array.isArray(truth)) {
    svg.appendChild(
      svgEl('polyline', {
        points: makePts(truth),
        fill: 'none',
        stroke: 'var(--c-truth, #2f3b4c)',
        'stroke-width': '1.8',
        'stroke-dasharray': '5 3',
      }),
    );
  }

  // X-axis time ticks
  for (let s = 0; s <= 4; s++) {
    const tv = winStart + (s / 4) * (winEnd - winStart);
    const px = xOfT(tv);
    svg.appendChild(
      svgEl('text', { x: px.toFixed(1), y: height - 10, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': '10' }, `${formatNum(tv, 1)} s`),
    );
  }

  container.replaceChildren(svg);
}

/**
 * Draw the local ~25 m zoomed map with overview locator and dual arrows for the first 5 intervals of `gop-imu`.
 */
function renderGopImuLocalMap(svg, defs, run, frame, fullBounds, width, height) {
  const k = frame.interval;
  const pred = computeIntervalPrediction(run, k);
  if (!pred) return;

  const gpsX = run.gps?.x || [];
  const gpsY = run.gps?.y || [];
  const K = Math.min(gpsX.length, gpsY.length);

  // Center local ~25 m window on the interval
  const nextGpsX = k + 1 < K ? gpsX[k + 1] : pred.totalEndX;
  const nextGpsY = k + 1 < K ? gpsY[k + 1] : pred.totalEndY;
  const midX = (pred.startX + pred.totalEndX) / 2;
  const midY = (pred.startY + pred.totalEndY) / 2;
  const needed = Math.max(
    12.5,
    Math.hypot(pred.totalEndX - midX, pred.totalEndY - midY) * 1.5,
    Math.hypot(nextGpsX - midX, nextGpsY - midY) * 1.4,
    Math.hypot(pred.constEndX - midX, pred.constEndY - midY) * 1.5,
  );
  const localBounds = {
    minX: midX - needed,
    maxX: midX + needed,
    minY: midY - needed,
    maxY: midY + needed,
    span: needed * 2,
  };

  const proj = makeProjector(localBounds, width, height);
  drawGridAndScaleBar(svg, localBounds, proj, width, height);

  // Clip plot elements to main plot area
  const clip = svgEl('clipPath', { id: 'qs-local-clip' });
  clip.appendChild(svgEl('rect', { x: proj.plotLeft, y: proj.plotTop, width: proj.plotW, height: proj.plotH }));
  defs.appendChild(clip);
  const plotG = svgEl('g', { 'clip-path': 'url(#qs-local-clip)' });

  const sx = proj.x(pred.startX);
  const sy = proj.y(pred.startY);
  const cx = proj.x(pred.constEndX);
  const cy = proj.y(pred.constEndY);
  const tx = proj.x(pred.totalEndX);
  const ty = proj.y(pred.totalEndY);

  // Unit vector along the arrow and perpendicular normal (in SVG px)
  const adx = tx - sx;
  const ady = ty - sy;
  const alen = Math.hypot(adx, ady) || 1;
  const ux = adx / alen;
  const uy = ady / alen;
  // Perpendicular offset (4.5 px) so the dashed constant-speed arrow is clearly visible beside the solid IMU arrow
  const offPx = 4.5;
  const nx = -uy * offPx;
  const ny = ux * offPx;

  // Draw nearby GPS dots; place start label opposite the arrow so it never lies on the arrow
  for (let i = Math.max(0, k - 3); i <= Math.min(K - 1, k + 4); i++) {
    const isStart = i === k;
    const isNext = i === k + 1;
    const px = proj.x(gpsX[i]);
    const py = proj.y(gpsY[i]);
    plotG.appendChild(
      svgEl('circle', {
        cx: px.toFixed(1),
        cy: py.toFixed(1),
        r: isStart || isNext ? 5 : 3.2,
        fill: 'var(--c-gps, #2a78d6)',
        opacity: isStart || isNext ? '1' : '0.45',
        stroke: isStart ? 'var(--ink, #1d2433)' : '#ffffff',
        'stroke-width': isStart ? '1.8' : '1',
      }),
    );
    if (isStart) {
      // Place start label behind the arrow tail so it never crosses either arrow
      const lx = px - ux * 22;
      const ly = py - uy * 18 + 4;
      plotG.appendChild(
        svgEl(
          'text',
          {
            x: lx.toFixed(1),
            y: ly.toFixed(1),
            'text-anchor': 'middle',
            fill: 'var(--ink, #1d2433)',
            'font-size': '11',
            'font-weight': '700',
          },
          `GPS ${i + 1}`,
        ),
      );
    } else if (isNext) {
      plotG.appendChild(
        svgEl(
          'text',
          {
            x: (px + 8).toFixed(1),
            y: (py - 8).toFixed(1),
            fill: 'var(--ink, #1d2433)',
            'font-size': '11',
            'font-weight': '700',
          },
          `GPS ${i + 1}`,
        ),
      );
    }
  }

  // 1. Dashed arrow: constant-speed straight motion (v_k * T), shifted slightly to the side so both arrows are visible
  plotG.appendChild(
    svgEl('line', {
      x1: (sx + nx).toFixed(1),
      y1: (sy + ny).toFixed(1),
      x2: (cx + nx).toFixed(1),
      y2: (cy + ny).toFixed(1),
      stroke: '#5b6577',
      'stroke-width': '2.6',
      'stroke-dasharray': '6 4',
      'marker-end': 'url(#qs-arrow-muted)',
    }),
  );

  // 2. Solid arrow: full IMU prediction (v_k * T + R(theta_k) * [dx, dy])
  plotG.appendChild(
    svgEl('line', {
      x1: sx.toFixed(1),
      y1: sy.toFixed(1),
      x2: tx.toFixed(1),
      y2: ty.toFixed(1),
      stroke: 'var(--c-imu, #7b4fc9)',
      'stroke-width': '2.8',
      'marker-end': 'url(#qs-arrow-imu)',
    }),
  );

  svg.appendChild(plotG);

  // Small overview locator inset (top-left)
  const ovX = 16;
  const ovY = 26;
  const ovW = 114;
  const ovH = 74;
  const ovG = svgEl('g', { class: 'qs-overview-inset' });
  ovG.appendChild(
    svgEl('rect', {
      x: ovX,
      y: ovY,
      width: ovW,
      height: ovH,
      rx: 5,
      fill: '#ffffff',
      stroke: 'var(--line, #e2e6ee)',
      'stroke-width': '1.2',
    }),
  );
  const ovProj = makeProjector(fullBounds, ovW, ovH, { top: 8, right: 8, bottom: 8, left: 8 });
  ovG.appendChild(
    svgEl('polyline', {
      points: buildPolylinePoints(gpsX, gpsY, {
        x: (wx) => ovX + ovProj.x(wx),
        y: (wy) => ovY + ovProj.y(wy),
      }),
      fill: 'none',
      stroke: '#b7c2d4',
      'stroke-width': '1.3',
    }),
  );
  const rx1 = ovX + ovProj.x(localBounds.minX);
  const rx2 = ovX + ovProj.x(localBounds.maxX);
  const ry1 = ovY + ovProj.y(localBounds.maxY);
  const ry2 = ovY + ovProj.y(localBounds.minY);
  ovG.appendChild(
    svgEl('rect', {
      x: Math.max(ovX + 2, Math.min(rx1, rx2)).toFixed(1),
      y: Math.max(ovY + 2, Math.min(ry1, ry2)).toFixed(1),
      width: Math.max(8, Math.abs(rx2 - rx1)).toFixed(1),
      height: Math.max(8, Math.abs(ry2 - ry1)).toFixed(1),
      fill: 'rgba(11, 110, 110, 0.16)',
      stroke: 'var(--accent, #0b6e6e)',
      'stroke-width': '1.4',
    }),
  );
  ovG.appendChild(
    svgEl('text', { x: ovX + 6, y: ovY + ovH - 4, fill: 'var(--muted, #5b6577)', 'font-size': '9' }, 'Vị trí trên toàn bản đồ'),
  );
  svg.appendChild(ovG);

  // Compact dual-arrow legend box (bottom-right)
  const legW = 205;
  const legH = 44;
  const legX = width - legW - 14;
  const legY = height - legH - 10;
  const legG = svgEl('g');
  legG.appendChild(
    svgEl('rect', {
      x: legX,
      y: legY,
      width: legW,
      height: legH,
      rx: 5,
      fill: 'rgba(255,255,255,0.94)',
      stroke: 'var(--line, #e2e6ee)',
    }),
  );
  legG.appendChild(
    svgEl('line', { x1: legX + 10, y1: legY + 15, x2: legX + 34, y2: legY + 15, stroke: '#5b6577', 'stroke-width': '2.2', 'stroke-dasharray': '5 3' }),
  );
  legG.appendChild(
    svgEl('text', { x: legX + 40, y: legY + 19, fill: 'var(--ink, #1d2433)', 'font-size': '10.8' }, `chạy thẳng đều (${formatNum(pred.constDist, 2)} m)`),
  );
  legG.appendChild(
    svgEl('line', { x1: legX + 10, y1: legY + 32, x2: legX + 34, y2: legY + 32, stroke: 'var(--c-imu, #7b4fc9)', 'stroke-width': '2.6' }),
  );
  legG.appendChild(
    svgEl('text', { x: legX + 40, y: legY + 36, fill: 'var(--ink, #1d2433)', 'font-size': '10.8', 'font-weight': '600' }, `theo IMU (${formatNum(pred.totalDist, 2)} m)`),
  );
  svg.appendChild(legG);
}

/**
 * Draw the main stage SVG (map, or 2-second ax filter chart during `loc-nhieu`).
 */
export function renderMapSvg(container, run, frame, bounds) {
  if (frame.step === 'loc-nhieu') {
    renderFilterMainAxSvg(container, run);
    return;
  }

  const width = 640;
  const height = 340;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'qs-map-svg',
    role: 'img',
  });

  addTitleDesc(
    svg,
    `Bản đồ bước ${frame.step}`,
    'Minh họa trực quan trạng thái thuật toán kết hợp IMU và GPS trên mặt phẳng 2D theo đúng tỉ lệ hai trục.',
  );

  const defs = svgEl('defs');
  addArrowMarker(defs, 'qs-arrow-accent', '#0b6e6e');
  addArrowMarker(defs, 'qs-arrow-imu', '#7b4fc9');
  addArrowMarker(defs, 'qs-arrow-fused', '#d9660a');
  addArrowMarker(defs, 'qs-arrow-muted', '#5b6577');
  svg.appendChild(defs);

  // Special local 25 m zoom view for the first 5 individual intervals of gop-imu
  if (
    frame.step === 'gop-imu' &&
    Number.isFinite(frame.interval) &&
    frame.interval < 5 &&
    frame.interval === frame.intervalEnd
  ) {
    renderGopImuLocalMap(svg, defs, run, frame, bounds, width, height);
    container.replaceChildren(svg);
    return;
  }

  const proj = makeProjector(bounds, width, height);
  drawGridAndScaleBar(svg, bounds, proj, width, height);

  const gpsX = run.gps?.x || [];
  const gpsY = run.gps?.y || [];
  const K = Math.min(gpsX.length, gpsY.length);
  const iterations = Array.isArray(run.iterations) ? run.iterations : [];
  const iter0 = iterations[0] || { x: gpsX, y: gpsY, theta: new Array(K).fill(0) };

  const drawGpsDots = (count, opacity = 0.85, r = 3.2) => {
    const g = svgEl('g', { opacity });
    for (let i = 0; i < Math.min(count, K); i++) {
      g.appendChild(
        svgEl('circle', {
          cx: proj.x(gpsX[i]).toFixed(1),
          cy: proj.y(gpsY[i]).toFixed(1),
          r,
          fill: 'var(--c-gps, #2a78d6)',
        }),
      );
    }
    svg.appendChild(g);
  };

  switch (frame.step) {
    case 'doc-du-lieu': {
      const count = Number.isFinite(frame.gpsCount) ? frame.gpsCount : K;
      drawGpsDots(count, 0.9, 3.4);
      if (count > 0 && count <= K) {
        const lastIdx = count - 1;
        svg.appendChild(
          svgEl('circle', {
            cx: proj.x(gpsX[lastIdx]).toFixed(1),
            cy: proj.y(gpsY[lastIdx]).toFixed(1),
            r: 7,
            fill: 'none',
            stroke: 'var(--accent, #0b6e6e)',
            'stroke-width': '2',
          }),
        );
      }
      break;
    }

    case 'khoi-tao': {
      drawGpsDots(K, 0.35, 2.8);
      const init = run.initial || {};
      const used = Math.min(K, Number.isFinite(init.gps_used) ? init.gps_used : 9);
      for (let i = 0; i < used; i++) {
        svg.appendChild(
          svgEl('circle', {
            cx: proj.x(gpsX[i]).toFixed(1),
            cy: proj.y(gpsY[i]).toFixed(1),
            r: 5.5,
            fill: 'rgba(11, 110, 110, 0.14)',
            stroke: 'var(--accent, #0b6e6e)',
            'stroke-width': '1.8',
          }),
        );
      }
      if (Number.isFinite(init.x) && Number.isFinite(init.y)) {
        const theta = Number.isFinite(init.theta) ? init.theta : 0;
        const speed = Math.hypot(init.vx || 0, init.vy || 0);
        const arrowMetres = Math.max(bounds.span * 0.14, Math.min(bounds.span * 0.28, speed * 2.5));
        const x1 = proj.x(init.x);
        const y1 = proj.y(init.y);
        const x2 = proj.x(init.x + arrowMetres * Math.cos(theta));
        const y2 = proj.y(init.y + arrowMetres * Math.sin(theta));
        svg.appendChild(
          svgEl('line', {
            x1: x1.toFixed(1),
            y1: y1.toFixed(1),
            x2: x2.toFixed(1),
            y2: y2.toFixed(1),
            stroke: 'var(--accent, #0b6e6e)',
            'stroke-width': '3',
            'marker-end': 'url(#qs-arrow-accent)',
          }),
        );
        svg.appendChild(
          svgEl('circle', {
            cx: x1.toFixed(1),
            cy: y1.toFixed(1),
            r: 4.5,
            fill: 'var(--c-fused, #d9660a)',
          }),
        );
      }
      break;
    }

    case 'gop-imu': {
      // Grouped intervals (k >= 5) on full map: draw full IMU-predicted arrows (including v_k * T)
      drawGpsDots(K, 0.35, 2.5);
      const intervals = Array.isArray(run.intervals) ? run.intervals : [];
      const kStart = frame.interval;
      const kEnd = Number.isFinite(frame.intervalEnd) ? frame.intervalEnd : kStart;

      if (Number.isFinite(kStart)) {
        for (let k = 0; k < Math.min(kEnd + 1, intervals.length); k++) {
          const pred = computeIntervalPrediction(run, k);
          if (!pred) continue;
          const isCurrent = k >= kStart && k <= kEnd;
          const x1 = proj.x(pred.startX);
          const y1 = proj.y(pred.startY);
          const x2 = proj.x(pred.totalEndX);
          const y2 = proj.y(pred.totalEndY);

          svg.appendChild(
            svgEl('line', {
              x1: x1.toFixed(1),
              y1: y1.toFixed(1),
              x2: x2.toFixed(1),
              y2: y2.toFixed(1),
              stroke: 'var(--c-imu, #7b4fc9)',
              'stroke-width': isCurrent ? '2.5' : '1.1',
              opacity: isCurrent ? '1' : '0.32',
              'marker-end': isCurrent ? 'url(#qs-arrow-imu)' : null,
            }),
          );
          if (isCurrent) {
            svg.appendChild(
              svgEl('circle', {
                cx: x1.toFixed(1),
                cy: y1.toFixed(1),
                r: 3.6,
                fill: 'var(--c-gps, #2a78d6)',
                stroke: '#ffffff',
                'stroke-width': '1',
              }),
            );
          }
        }
      }
      break;
    }

    case 'dat-cham': {
      svg.appendChild(
        svgEl('polyline', {
          points: buildPolylinePoints(iter0.x, iter0.y, proj),
          fill: 'none',
          stroke: 'var(--c-imu, #7b4fc9)',
          'stroke-width': '1.8',
          'stroke-dasharray': '4 3',
        }),
      );
      const gpsNode = Array.isArray(run.gps?.node) ? run.gps.node : null;
      const gpsCount = Math.min(gpsX.length, gpsY.length);
      for (let i = 0; i < gpsCount; i++) {
        const dotIdx = gpsNode && Number.isInteger(gpsNode[i]) ? gpsNode[i] : i;
        if (dotIdx < 0 || dotIdx >= iter0.x.length) continue;
        svg.appendChild(
          svgEl('line', {
            x1: proj.x(iter0.x[dotIdx]).toFixed(1),
            y1: proj.y(iter0.y[dotIdx]).toFixed(1),
            x2: proj.x(gpsX[i]).toFixed(1),
            y2: proj.y(gpsY[i]).toFixed(1),
            stroke: 'var(--c-gps, #2a78d6)',
            'stroke-width': '1.2',
            opacity: '0.65',
          }),
        );
      }
      drawGpsDots(gpsCount, 0.75, 2.6);
      for (let i = 0; i < iter0.x.length; i++) {
        svg.appendChild(
          svgEl('circle', {
            cx: proj.x(iter0.x[i]).toFixed(1),
            cy: proj.y(iter0.y[i]).toFixed(1),
            r: 3.3,
            fill: 'var(--c-fused, #d9660a)',
          }),
        );
      }
      // If solver restarted from another heading, draw the heading that was used
      if (run.restart && Number.isFinite(run.restart.theta) && K > 0) {
        const th = run.restart.theta;
        const arrowLen = bounds.span * 0.18;
        const x1 = proj.x(iter0.x[0]);
        const y1 = proj.y(iter0.y[0]);
        const x2 = proj.x(iter0.x[0] + arrowLen * Math.cos(th));
        const y2 = proj.y(iter0.y[0] + arrowLen * Math.sin(th));
        svg.appendChild(
          svgEl('line', {
            x1: x1.toFixed(1),
            y1: y1.toFixed(1),
            x2: x2.toFixed(1),
            y2: y2.toFixed(1),
            stroke: 'var(--accent, #0b6e6e)',
            'stroke-width': '3',
            'marker-end': 'url(#qs-arrow-accent)',
          }),
        );
        const deg = (th * 180) / Math.PI;
        svg.appendChild(
          svgEl(
            'text',
            {
              x: (x2 + 6).toFixed(1),
              y: (y2 - 6).toFixed(1),
              fill: 'var(--accent, #0b6e6e)',
              'font-size': '11',
              'font-weight': '700',
            },
            `Hướng chọn lại: ${formatNum(deg, 1)}°`,
          ),
        );
      }
      break;
    }

    case 'tinh-do-lech': {
      const prevIdx = Number.isFinite(frame.prevIteration) ? frame.prevIteration : 0;
      const state = iterations[prevIdx] || iter0;
      const analysis = chooseDominantResiduals(state, run);
      const imuTopSet = new Set(analysis.imu.top3.map((item) => item.index));
      const gpsTopSet = new Set(analysis.gps.top3.map((item) => item.index));

      // 1. Draw all IMU links coloured and widened by IMU positional residual
      const M = analysis.imu.lengths.length;
      for (let k = 0; k < M; k++) {
        const dist = analysis.imu.lengths[k] || 0;
        const ratio = analysis.imu.maxDist > 1e-6 ? dist / analysis.imu.maxDist : 0;
        const isTopImu = analysis.dominant === 'imu' && imuTopSet.has(k);
        const w = 1.2 + ratio * 3.8;
        const col = residualColor(ratio);
        const x1 = proj.x(state.x[k]);
        const y1 = proj.y(state.y[k]);
        const x2 = proj.x(state.x[k + 1]);
        const y2 = proj.y(state.y[k + 1]);

        svg.appendChild(
          svgEl('line', {
            x1: x1.toFixed(1),
            y1: y1.toFixed(1),
            x2: x2.toFixed(1),
            y2: y2.toFixed(1),
            stroke: col,
            'stroke-width': (isTopImu ? w + 1.2 : w).toFixed(1),
            opacity: isTopImu ? '1' : analysis.dominant === 'imu' ? '0.82' : '0.45',
          }),
        );
        if (isTopImu) {
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          svg.appendChild(
            svgEl('circle', {
              cx: mx.toFixed(1),
              cy: my.toFixed(1),
              r: 6.5,
              fill: 'none',
              stroke: '#c83220',
              'stroke-width': '1.8',
            }),
          );
        }
      }

      // 2. Draw all GPS links coloured and widened by GPS residual (when non-zero)
      const gpsNode = Array.isArray(run.gps?.node) ? run.gps.node : null;
      const gpsCount = Math.min(gpsX.length, gpsY.length);
      for (let i = 0; i < gpsCount; i++) {
        const dotIdx = gpsNode && Number.isInteger(gpsNode[i]) ? gpsNode[i] : i;
        if (dotIdx < 0 || dotIdx >= state.x.length) continue;
        const dist = analysis.gps.lengths[i] || 0;
        const ratio = analysis.gps.maxDist > 1e-6 ? dist / analysis.gps.maxDist : 0;
        const isTopGps = analysis.dominant === 'gps' && !analysis.allGpsZero && gpsTopSet.has(i);
        if (dist > 1e-5) {
          const w = 1.2 + ratio * 3.6;
          const col = residualColor(ratio);
          svg.appendChild(
            svgEl('line', {
              x1: proj.x(state.x[dotIdx]).toFixed(1),
              y1: proj.y(state.y[dotIdx]).toFixed(1),
              x2: proj.x(gpsX[i]).toFixed(1),
              y2: proj.y(gpsY[i]).toFixed(1),
              stroke: col,
              'stroke-width': w.toFixed(1),
              opacity: isTopGps ? '1' : '0.78',
            }),
          );
        }
        if (isTopGps) {
          svg.appendChild(
            svgEl('circle', {
              cx: proj.x(gpsX[i]).toFixed(1),
              cy: proj.y(gpsY[i]).toFixed(1),
              r: 6.5,
              fill: 'none',
              stroke: '#c83220',
              'stroke-width': '1.8',
            }),
          );
        }
      }
      drawGpsDots(K, 0.72, 2.3);
      break;
    }

    case 'giai-he': {
      const prevIdx = Number.isFinite(frame.prevIteration) ? frame.prevIteration : 0;
      const nextIdx = Number.isFinite(frame.iteration) ? frame.iteration : prevIdx;
      const prevState = iterations[prevIdx] || iter0;
      const nextState = iterations[nextIdx] || prevState;
      const arrowInfo = computeStepArrows(prevState, nextState, bounds.span);

      drawGpsDots(K, 0.25, 2.2);
      svg.appendChild(
        svgEl('polyline', {
          points: buildPolylinePoints(prevState.x, prevState.y, proj),
          fill: 'none',
          stroke: 'var(--muted, #5b6577)',
          'stroke-width': '1.4',
          'stroke-dasharray': '3 3',
        }),
      );

      for (const a of arrowInfo.arrows) {
        const x1 = proj.x(a.x);
        const y1 = proj.y(a.y);
        const x2 = proj.x(a.x + a.dx * arrowInfo.scale);
        const y2 = proj.y(a.y + a.dy * arrowInfo.scale);
        svg.appendChild(
          svgEl('circle', {
            cx: x1.toFixed(1),
            cy: y1.toFixed(1),
            r: 2.3,
            fill: 'var(--muted, #5b6577)',
          }),
        );
        if (Math.hypot(x2 - x1, y2 - y1) > 1.5) {
          svg.appendChild(
            svgEl('line', {
              x1: x1.toFixed(1),
              y1: y1.toFixed(1),
              x2: x2.toFixed(1),
              y2: y2.toFixed(1),
              stroke: 'var(--c-fused, #d9660a)',
              'stroke-width': '2',
              'marker-end': 'url(#qs-arrow-fused)',
            }),
          );
        }
      }

      if (arrowInfo.scale > 1) {
        svg.appendChild(
          svgEl('rect', {
            x: 16,
            y: 26,
            width: 215,
            height: 24,
            rx: 5,
            fill: 'var(--panel, #f6f7fa)',
            stroke: 'var(--c-fused, #d9660a)',
          }),
        );
        svg.appendChild(
          svgEl(
            'text',
            {
              x: 24,
              y: 42,
              fill: 'var(--ink, #1d2433)',
              'font-size': '11.5',
              'font-weight': '600',
            },
            `Mũi tên sửa phóng đại ${arrowInfo.scale} lần`,
          ),
        );
      }
      break;
    }

    case 'cap-nhat': {
      const prevIdx = Number.isFinite(frame.prevIteration) ? frame.prevIteration : 0;
      const nextIdx = Number.isFinite(frame.iteration) ? frame.iteration : prevIdx;
      const prevState = iterations[prevIdx] || iter0;
      const nextState = iterations[nextIdx] || prevState;

      drawGpsDots(K, 0.3, 2.2);
      svg.appendChild(
        svgEl('polyline', {
          points: buildPolylinePoints(prevState.x, prevState.y, proj),
          fill: 'none',
          stroke: 'var(--muted, #5b6577)',
          'stroke-width': '1.2',
          'stroke-dasharray': '3 3',
          opacity: '0.55',
        }),
      );
      svg.appendChild(
        svgEl('polyline', {
          points: buildPolylinePoints(nextState.x, nextState.y, proj),
          fill: 'none',
          stroke: 'var(--c-fused, #d9660a)',
          'stroke-width': '2.4',
        }),
      );
      for (let i = 0; i < K; i++) {
        svg.appendChild(
          svgEl('circle', {
            cx: proj.x(nextState.x[i]).toFixed(1),
            cy: proj.y(nextState.y[i]).toFixed(1),
            r: 2.6,
            fill: 'var(--c-fused, #d9660a)',
          }),
        );
      }
      break;
    }

    case 'cham-diem': {
      drawGpsDots(K, 0.3, 2.2);
      const estX = run.estimate?.x || [];
      const estY = run.estimate?.y || [];
      const estT = run.estimate?.t || [];

      if (run.truth) {
        // Broad, light truth path underneath so fusion never hides it
        svg.appendChild(
          svgEl('polyline', {
            points: buildPolylinePoints(run.truth.x, run.truth.y, proj),
            fill: 'none',
            stroke: '#9aa6b8',
            'stroke-width': '7',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            opacity: '0.68',
          }),
        );
        // Short error lines between estimate[i] and truth at estT[i]
        for (let i = 0; i < Math.min(estX.length, estY.length); i++) {
          const pt = findNearestTruth(run.truth, estT[i]);
          if (pt) {
            svg.appendChild(
              svgEl('line', {
                x1: proj.x(estX[i]).toFixed(1),
                y1: proj.y(estY[i]).toFixed(1),
                x2: proj.x(pt.x).toFixed(1),
                y2: proj.y(pt.y).toFixed(1),
                stroke: '#c83220',
                'stroke-width': '1.4',
                opacity: '0.85',
              }),
            );
          }
        }
      }

      svg.appendChild(
        svgEl('polyline', {
          points: buildPolylinePoints(estX, estY, proj),
          fill: 'none',
          stroke: 'var(--c-fused, #d9660a)',
          'stroke-width': '2.2',
        }),
      );
      for (let i = 0; i < Math.min(estX.length, estY.length); i++) {
        svg.appendChild(
          svgEl('circle', {
            cx: proj.x(estX[i]).toFixed(1),
            cy: proj.y(estY[i]).toFixed(1),
            r: 2.1,
            fill: 'var(--c-fused, #d9660a)',
          }),
        );
      }

      // ~10x magnified inset around the point with the largest error
      const worst = findWorstErrorPoint(run);
      if (worst) {
        const wPx = proj.x(worst.estX);
        const wPy = proj.y(worst.estY);

        // Choose the corner that covers the fewest trajectory points (and avoids the worst point & scale bar)
        const inW = 196;
        const inH = 156;
        const candidates = [
          { x: 16, y: 24 },
          { x: width - inW - 14, y: 24 },
          { x: width - inW - 14, y: height - inH - 14 },
          { x: 110, y: height - inH - 14 },
        ];
        const pathPts = [];
        for (let i = 0; i < Math.min(estX.length, estY.length); i++) {
          pathPts.push([proj.x(estX[i]), proj.y(estY[i])]);
        }
        let bestCorner = candidates[1];
        let bestScore = Infinity;
        for (const c of candidates) {
          let score = 0;
          for (const [px, py] of pathPts) {
            if (px >= c.x - 6 && px <= c.x + inW + 6 && py >= c.y - 6 && py <= c.y + inH + 6) {
              score += 1;
            }
          }
          if (wPx >= c.x - 16 && wPx <= c.x + inW + 16 && wPy >= c.y - 16 && wPy <= c.y + inH + 16) {
            score += 1000;
          }
          if (score < bestScore) {
            bestScore = score;
            bestCorner = c;
          }
        }
        const inX = bestCorner.x;
        const inY = bestCorner.y;

        // Dedicated header (22 px) and footer (24 px) bands so text never overlaps the magnified path
        const headerH = 22;
        const footerH = 24;
        const plotInnerH = inH - headerH - footerH;

        const targetZoom = 10;
        const worldSpanFor10x = Math.min(inW - 20, plotInnerH - 12) / (proj.scale * targetZoom);
        const minSpanForError = Math.max(worst.err * 3.2, 0.8);
        const halfM = Math.max(worldSpanFor10x / 2, minSpanForError / 2);
        const midX = (worst.estX + worst.truthX) / 2;
        const midY = (worst.estY + worst.truthY) / 2;
        const insetBounds = {
          minX: midX - halfM,
          maxX: midX + halfM,
          minY: midY - halfM,
          maxY: midY + halfM,
          span: halfM * 2,
        };
        const insetProj = makeProjector(insetBounds, inW, inH, {
          top: headerH + 6,
          right: 10,
          bottom: footerH + 6,
          left: 10,
        });
        const actualZoom = Math.max(1, Math.round(insetProj.scale / proj.scale));

        // Dashed zoom indicator around worst point on main map
        svg.appendChild(
          svgEl('circle', {
            cx: wPx.toFixed(1),
            cy: wPy.toFixed(1),
            r: 10,
            fill: 'rgba(200, 50, 32, 0.1)',
            stroke: '#c83220',
            'stroke-width': '1.6',
            'stroke-dasharray': '3 2',
          }),
        );

        const inClip = svgEl('clipPath', { id: 'qs-worst-clip' });
        inClip.appendChild(
          svgEl('rect', {
            x: inX + 2,
            y: inY + headerH,
            width: inW - 4,
            height: plotInnerH,
          }),
        );
        defs.appendChild(inClip);

        const inG = svgEl('g', { class: 'qs-worst-inset' });
        inG.appendChild(
          svgEl('rect', {
            x: inX,
            y: inY,
            width: inW,
            height: inH,
            rx: 6,
            fill: '#ffffff',
            stroke: '#c83220',
            'stroke-width': '1.4',
          }),
        );
        inG.appendChild(
          svgEl(
            'text',
            { x: inX + 8, y: inY + 15, fill: 'var(--ink, #1d2433)', 'font-size': '10.5', 'font-weight': '700' },
            `Phóng đại ${actualZoom}× • Chấm ${worst.label}`,
          ),
        );

        const inPlot = svgEl('g', { 'clip-path': 'url(#qs-worst-clip)' });
        const shiftedProj = {
          x: (wx) => inX + insetProj.x(wx),
          y: (wy) => inY + insetProj.y(wy),
        };

        // Wide light truth path in inset
        inPlot.appendChild(
          svgEl('polyline', {
            points: buildPolylinePoints(run.truth.x, run.truth.y, shiftedProj),
            fill: 'none',
            stroke: '#9aa6b8',
            'stroke-width': '8',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            opacity: '0.72',
          }),
        );
        // Fusion path in inset
        inPlot.appendChild(
          svgEl('polyline', {
            points: buildPolylinePoints(estX, estY, shiftedProj),
            fill: 'none',
            stroke: 'var(--c-fused, #d9660a)',
            'stroke-width': '2.4',
          }),
        );
        // Error segment between truth and estimate
        const ex1 = shiftedProj.x(worst.estX);
        const ey1 = shiftedProj.y(worst.estY);
        const tx1 = shiftedProj.x(worst.truthX);
        const ty1 = shiftedProj.y(worst.truthY);
        inPlot.appendChild(
          svgEl('line', {
            x1: ex1.toFixed(1),
            y1: ey1.toFixed(1),
            x2: tx1.toFixed(1),
            y2: ty1.toFixed(1),
            stroke: '#c83220',
            'stroke-width': '2.6',
          }),
        );
        inPlot.appendChild(svgEl('circle', { cx: tx1.toFixed(1), cy: ty1.toFixed(1), r: 3.5, fill: 'var(--c-truth, #2f3b4c)' }));
        inPlot.appendChild(svgEl('circle', { cx: ex1.toFixed(1), cy: ey1.toFixed(1), r: 3.8, fill: 'var(--c-fused, #d9660a)' }));
        inG.appendChild(inPlot);

        // Dedicated footer bar below plot so "Sai số lớn nhất" never lies on the path
        const footY = inY + inH - footerH;
        inG.appendChild(
          svgEl('line', {
            x1: inX + 1,
            y1: footY,
            x2: inX + inW - 1,
            y2: footY,
            stroke: 'var(--line, #e2e6ee)',
            'stroke-width': '1',
          }),
        );
        inG.appendChild(
          svgEl(
            'text',
            { x: inX + 8, y: footY + 16, fill: '#c83220', 'font-size': '10.5', 'font-weight': '600' },
            `Sai số lớn nhất: ${formatNum(worst.err, 2)} m`,
          ),
        );
        svg.appendChild(inG);
      }
      break;
    }

    default:
      drawGpsDots(K, 0.7, 3);
      break;
  }

  container.replaceChildren(svg);
}

/**
 * Draw the bottom strip:
 * - During solver steps (tinh-do-lech, giai-he, cap-nhat): log-scale cost-per-iteration chart.
 * - During loc-nhieu: smaller ay and gyro charts over the same 2-second window.
 * - Otherwise: IMU signals (ax, ay, gyro) in single IMU colour.
 */
export function renderStripSvg(container, run, frame) {
  const isSolver =
    frame.step === 'tinh-do-lech' ||
    frame.step === 'giai-he' ||
    frame.step === 'cap-nhat';

  if (isSolver) {
    renderCostChart(container, run, frame);
  } else if (frame.step === 'loc-nhieu') {
    renderFilterSubStrip(container, run);
  } else {
    renderImuStrip(container, run, frame);
  }
}

function renderFilterSubStrip(container, run) {
  const width = 640;
  const height = 148;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'qs-strip-svg',
    role: 'img',
  });
  addTitleDesc(
    svg,
    'Biểu đồ lọc nhiễu kênh ay và gyro trong cửa sổ 2 giây',
    'So sánh tín hiệu thô (xám mảnh kèm chấm), sau lọc (tím đậm) và thật (nét đứt) của ay và gyro.',
  );

  const t = run.imu?.t || [];
  if (t.length === 0) {
    container.replaceChildren(svg);
    return;
  }
  const { winStart, winEnd, idxStart, idxEnd } = getFilterWindow(t);
  const left = 56;
  const right = width - 18;
  const plotW = right - left;
  const xOfT = (tv) => left + ((tv - winStart) / Math.max(1e-6, winEnd - winStart)) * plotW;

  const rows = [
    { key: 'ay', used: 'ay_used', trueKey: 'ay_true', label: 'ay' },
    { key: 'gyro', used: 'gyro_used', trueKey: 'gyro_true', label: 'gyro' },
  ];

  svg.appendChild(
    svgEl(
      'text',
      { x: left, y: 12, fill: 'var(--muted, #5b6577)', 'font-size': '10.5', 'font-weight': '600' },
      `Kênh ay và gyro trong cùng cửa sổ 2 giây (${formatNum(winStart, 1)}–${formatNum(winEnd, 1)} s)`,
    ),
  );

  const topPad = 18;
  const rowH = (height - topPad - 18) / 2;
  const dotStride = Math.max(1, Math.floor((idxEnd - idxStart + 1) / 90));

  rows.forEach((row, rIdx) => {
    const yTop = topPad + rIdx * rowH;
    const yMid = yTop + rowH / 2;
    const raw = run.imu[row.key] || [];
    const used = run.imu[row.used] || raw;
    const truth = run.imu[row.trueKey];

    svg.appendChild(
      svgEl('line', {
        x1: left,
        y1: (yTop + rowH).toFixed(1),
        x2: right,
        y2: (yTop + rowH).toFixed(1),
        stroke: 'var(--line, #e2e6ee)',
        'stroke-width': '1',
      }),
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: left - 6,
          y: (yMid + 3.5).toFixed(1),
          'text-anchor': 'end',
          fill: 'var(--ink, #1d2433)',
          'font-size': '11',
          'font-family': 'Consolas, ui-monospace, monospace',
        },
        row.label,
      ),
    );

    let vMin = Infinity;
    let vMax = -Infinity;
    for (let i = idxStart; i <= idxEnd; i++) {
      for (const arr of [raw, used, truth]) {
        if (Array.isArray(arr) && Number.isFinite(arr[i])) {
          if (arr[i] < vMin) vMin = arr[i];
          if (arr[i] > vMax) vMax = arr[i];
        }
      }
    }
    if (!Number.isFinite(vMin) || vMax - vMin < 1e-6) {
      vMin = -1;
      vMax = 1;
    }
    const yOfV = (v) => yTop + 5 + ((vMax - v) / (vMax - vMin)) * (rowH - 10);

    const buildLine = (arr) => {
      const pts = [];
      for (let i = idxStart; i <= idxEnd; i++) {
        if (Number.isFinite(arr[i])) {
          pts.push(`${xOfT(t[i]).toFixed(1)},${yOfV(arr[i]).toFixed(1)}`);
        }
      }
      return pts.join(' ');
    };

    svg.appendChild(
      svgEl('polyline', {
        points: buildLine(raw),
        fill: 'none',
        stroke: '#7a8494',
        'stroke-width': '1.1',
        opacity: '0.85',
      }),
    );
    for (let i = idxStart; i <= idxEnd; i += dotStride) {
      if (Number.isFinite(raw[i])) {
        svg.appendChild(
          svgEl('circle', {
            cx: xOfT(t[i]).toFixed(1),
            cy: yOfV(raw[i]).toFixed(1),
            r: 1.6,
            fill: '#6b7485',
            opacity: '0.8',
          }),
        );
      }
    }
    svg.appendChild(
      svgEl('polyline', {
        points: buildLine(used),
        fill: 'none',
        stroke: 'var(--c-imu, #7b4fc9)',
        'stroke-width': '2.2',
      }),
    );
    if (Array.isArray(truth)) {
      svg.appendChild(
        svgEl('polyline', {
          points: buildLine(truth),
          fill: 'none',
          stroke: 'var(--c-truth, #2f3b4c)',
          'stroke-width': '1.4',
          'stroke-dasharray': '4 3',
        }),
      );
    }
  });

  svg.appendChild(svgEl('text', { x: left, y: height - 4, fill: 'var(--muted, #5b6577)', 'font-size': '10' }, `${formatNum(winStart, 1)} s`));
  svg.appendChild(svgEl('text', { x: right, y: height - 4, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': '10' }, `${formatNum(winEnd, 1)} s`));

  container.replaceChildren(svg);
}

function renderImuStrip(container, run, frame) {
  const width = 640;
  const height = 148;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'qs-strip-svg',
    role: 'img',
  });
  addTitleDesc(
    svg,
    'Dải tín hiệu IMU (ax, ay, gyro)',
    'Biểu đồ tín hiệu gia tốc ax, ay và tốc độ góc gyro theo thời gian.',
  );

  const t = run.imu?.t || [];
  const N = t.length;
  if (N === 0) {
    svg.appendChild(
      svgEl('text', { x: 20, y: 74, fill: 'var(--muted, #5b6577)', 'font-size': '12' }, 'Không có mẫu IMU.'),
    );
    container.replaceChildren(svg);
    return;
  }

  const tMinAll = t[0];
  const tMaxAll = t[N - 1] > tMinAll ? t[N - 1] : tMinAll + 1;
  const visibleFraction = frame.step === 'doc-du-lieu' ? frame.progress || 1 : 1;

  const left = 54;
  const right = width - 14;
  const plotW = right - left;
  const imuColor = 'var(--c-imu, #7b4fc9)';
  const rows = [
    { key: 'ax', used: 'ax_used', label: 'ax', color: imuColor },
    { key: 'ay', used: 'ay_used', label: 'ay', color: imuColor },
    { key: 'gyro', used: 'gyro_used', label: 'gyro', color: imuColor },
  ];

  const idxStart = 0;
  const idxEnd =
    frame.step === 'doc-du-lieu'
      ? Math.max(0, Math.min(N - 1, Math.round((N - 1) * visibleFraction)))
      : N - 1;

  const xOfT = (tv) => left + ((tv - tMinAll) / Math.max(1e-6, tMaxAll - tMinAll)) * plotW;

  // Interval shading during gop-imu
  if (frame.step === 'gop-imu' && Number.isFinite(frame.interval) && Array.isArray(run.intervals)) {
    const ivStart = run.intervals[frame.interval];
    const ivEnd = run.intervals[Number.isFinite(frame.intervalEnd) ? frame.intervalEnd : frame.interval];
    if (ivStart && ivEnd) {
      const sIdx = Math.max(0, Math.min(N - 1, ivStart.start));
      const eIdx = Math.max(0, Math.min(N - 1, ivEnd.end));
      const bx1 = xOfT(t[sIdx]);
      const bx2 = xOfT(t[eIdx]);
      svg.appendChild(
        svgEl('rect', {
          x: bx1.toFixed(1),
          y: 16,
          width: Math.max(3, bx2 - bx1).toFixed(1),
          height: height - 34,
          fill: 'rgba(123, 79, 201, 0.2)',
          stroke: 'var(--c-imu, #7b4fc9)',
          'stroke-width': '1',
        }),
      );
    }
  }

  svg.appendChild(
    svgEl(
      'text',
      { x: left, y: 12, fill: 'var(--muted, #5b6577)', 'font-size': '10.5', 'font-weight': '600' },
      `Tín hiệu IMU (${formatNum(tMinAll, 1)}–${formatNum(tMaxAll, 1)} s)`,
    ),
  );

  const topPad = 18;
  const rowH = (height - topPad - 18) / 3;
  const stride = Math.max(1, Math.floor((idxEnd - idxStart + 1) / 320));

  rows.forEach((row, rIdx) => {
    const yTop = topPad + rIdx * rowH;
    const yMid = yTop + rowH / 2;
    const raw = run.imu[row.key] || [];
    const used = run.imu[row.used] || raw;

    svg.appendChild(
      svgEl('line', {
        x1: left,
        y1: (yTop + rowH).toFixed(1),
        x2: right,
        y2: (yTop + rowH).toFixed(1),
        stroke: 'var(--line, #e2e6ee)',
        'stroke-width': '1',
      }),
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: left - 6,
          y: (yMid + 3.5).toFixed(1),
          'text-anchor': 'end',
          fill: 'var(--ink, #1d2433)',
          'font-size': '11',
          'font-family': 'Consolas, ui-monospace, monospace',
        },
        row.label,
      ),
    );

    let vMin = Infinity;
    let vMax = -Infinity;
    for (let i = idxStart; i <= idxEnd; i += stride) {
      const b = used[i];
      if (Number.isFinite(b)) {
        if (b < vMin) vMin = b;
        if (b > vMax) vMax = b;
      }
    }
    if (!Number.isFinite(vMin) || vMax - vMin < 1e-6) {
      vMin = -1;
      vMax = 1;
    }
    const yOfV = (v) => yTop + 4 + ((vMax - v) / (vMax - vMin)) * (rowH - 8);

    const pts = [];
    for (let i = idxStart; i <= idxEnd; i += stride) {
      if (Number.isFinite(used[i])) {
        pts.push(`${xOfT(t[i]).toFixed(1)},${yOfV(used[i]).toFixed(1)}`);
      }
    }
    svg.appendChild(
      svgEl('polyline', {
        points: pts.join(' '),
        fill: 'none',
        stroke: row.color,
        'stroke-width': '1.4',
      }),
    );
  });

  svg.appendChild(svgEl('text', { x: left, y: height - 4, fill: 'var(--muted, #5b6577)', 'font-size': '10' }, `${formatNum(tMinAll, 1)} s`));
  svg.appendChild(svgEl('text', { x: right, y: height - 4, 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': '10' }, `${formatNum(tMaxAll, 1)} s`));

  container.replaceChildren(svg);
}

function renderCostChart(container, run, frame) {
  const width = 640;
  const height = 156;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'qs-strip-svg',
    role: 'img',
  });
  addTitleDesc(
    svg,
    'Biểu đồ tổng độ lệch theo từng vòng lặp (trục log)',
    'Tổng độ lệch giảm dần theo thang logarit sau mỗi vòng lặp của bộ giải tối ưu.',
  );

  const iterations = Array.isArray(run.iterations) ? run.iterations : [];
  if (iterations.length === 0) {
    container.replaceChildren(svg);
    return;
  }

  const left = 62;
  const right = width - 18;
  const top = 24;
  const bottom = height - 24;
  const plotW = right - left;
  const plotH = bottom - top;

  const costs = iterations.map((it) => (Number.isFinite(it.cost) && it.cost > 0 ? it.cost : 1e-3));
  const logCosts = costs.map((c) => Math.log10(Math.max(c, 1e-3)));
  const minLogRaw = Math.min(...logCosts);
  const maxLogRaw = Math.max(...logCosts);
  const expMin = Math.floor(minLogRaw);
  const expMax = Math.max(expMin + 1, Math.ceil(maxLogRaw));
  const count = iterations.length;

  const xOfIdx = (i) => (count <= 1 ? left + plotW / 2 : left + (i / (count - 1)) * plotW);
  const yOfLog = (lv) => bottom - ((lv - expMin) / Math.max(1, expMax - expMin)) * plotH;

  const currentIdx =
    frame.step === 'cap-nhat'
      ? Math.min(count - 1, Number.isFinite(frame.iteration) ? frame.iteration : 0)
      : Math.min(count - 1, Number.isFinite(frame.prevIteration) ? frame.prevIteration : 0);

  svg.appendChild(
    svgEl(
      'text',
      { x: left, y: 14, fill: 'var(--muted, #5b6577)', 'font-size': '11', 'font-weight': '600' },
      `Tổng độ lệch theo vòng lặp (trục log • vòng ${currentIdx}: ${formatCost(iterations[currentIdx]?.cost)})`,
    ),
  );

  const decadeSpan = expMax - expMin;
  const tickStep = decadeSpan > 8 ? 3 : decadeSpan > 4 ? 2 : 1;
  for (let e = expMin; e <= expMax; e += tickStep) {
    const py = yOfLog(e);
    svg.appendChild(
      svgEl('line', {
        x1: left,
        y1: py.toFixed(1),
        x2: right,
        y2: py.toFixed(1),
        stroke: 'var(--line, #e2e6ee)',
        'stroke-width': '1',
      }),
    );
    svg.appendChild(
      svgEl(
        'text',
        { x: left - 6, y: (py + 3.5).toFixed(1), 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': '10' },
        `10${toSuperscript(e)}`,
      ),
    );
  }
  if ((expMax - expMin) % tickStep !== 0) {
    const pyTop = yOfLog(expMax);
    svg.appendChild(
      svgEl(
        'text',
        { x: left - 6, y: (pyTop + 3.5).toFixed(1), 'text-anchor': 'end', fill: 'var(--muted, #5b6577)', 'font-size': '10' },
        `10${toSuperscript(expMax)}`,
      ),
    );
  }

  svg.appendChild(svgEl('line', { x1: left, y1: top, x2: left, y2: bottom, stroke: 'var(--line, #e2e6ee)', 'stroke-width': '1.2' }));
  svg.appendChild(svgEl('line', { x1: left, y1: bottom, x2: right, y2: bottom, stroke: 'var(--line, #e2e6ee)', 'stroke-width': '1.2' }));

  const allPts = logCosts.map((lv, i) => `${xOfIdx(i).toFixed(1)},${yOfLog(lv).toFixed(1)}`).join(' ');
  svg.appendChild(
    svgEl('polyline', {
      points: allPts,
      fill: 'none',
      stroke: 'var(--line, #e2e6ee)',
      'stroke-width': '1.8',
      'stroke-dasharray': '3 3',
    }),
  );

  const shownPts = logCosts
    .slice(0, currentIdx + 1)
    .map((lv, i) => `${xOfIdx(i).toFixed(1)},${yOfLog(lv).toFixed(1)}`)
    .join(' ');
  svg.appendChild(
    svgEl('polyline', {
      points: shownPts,
      fill: 'none',
      stroke: 'var(--c-fused, #d9660a)',
      'stroke-width': '2.4',
    }),
  );

  for (let i = 0; i < count; i++) {
    const cx = xOfIdx(i);
    const cy = yOfLog(logCosts[i]);
    const isReached = i <= currentIdx;
    const isNow = i === currentIdx;
    svg.appendChild(
      svgEl('circle', {
        cx: cx.toFixed(1),
        cy: cy.toFixed(1),
        r: isNow ? 5 : 3.2,
        fill: isNow ? 'var(--accent, #0b6e6e)' : isReached ? 'var(--c-fused, #d9660a)' : '#ffffff',
        stroke: isReached ? 'var(--c-fused, #d9660a)' : 'var(--line, #e2e6ee)',
        'stroke-width': '1.5',
      }),
    );
    svg.appendChild(
      svgEl(
        'text',
        { x: cx.toFixed(1), y: bottom + 14, 'text-anchor': 'middle', fill: 'var(--muted, #5b6577)', 'font-size': '10' },
        String(i),
      ),
    );
  }

  container.replaceChildren(svg);
}

/**
 * Draw the output trajectory comparison SVG in Section 4 (Đầu ra).
 * Ground truth wide & light solid underneath, IMU-only dashed, GPS dots, Fusion solid line with dots.
 */
export function renderComparisonSvg(container, run) {
  const width = 700;
  const height = 340;
  const bounds = computeMapBounds(run);
  const proj = makeProjector(bounds, width, height);

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'qs-compare-svg',
    role: 'img',
  });
  addTitleDesc(
    svg,
    'So sánh quỹ đạo đầu ra',
    'So sánh đường thật, GPS rời rạc, quỹ đạo chỉ dùng IMU và quỹ đạo kết hợp IMU + GPS.',
  );

  const defs = svgEl('defs');
  const clip = svgEl('clipPath', { id: 'qs-compare-clip' });
  clip.appendChild(
    svgEl('rect', {
      x: proj.plotLeft,
      y: proj.plotTop,
      width: proj.plotW,
      height: proj.plotH,
    }),
  );
  defs.appendChild(clip);
  svg.appendChild(defs);

  drawGridAndScaleBar(svg, bounds, proj, width, height);

  const plotG = svgEl('g', { 'clip-path': 'url(#qs-compare-clip)' });

  // 1. Ground truth: wide light solid line underneath
  if (run.truth) {
    plotG.appendChild(
      svgEl('polyline', {
        points: buildPolylinePoints(run.truth.x, run.truth.y, proj),
        fill: 'none',
        stroke: '#9aa6b8',
        'stroke-width': '6',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        opacity: '0.7',
      }),
    );
  }

  // 2. IMU only: dashed line
  if (run.imu_only) {
    plotG.appendChild(
      svgEl('polyline', {
        points: buildPolylinePoints(run.imu_only.x, run.imu_only.y, proj),
        fill: 'none',
        stroke: 'var(--c-imu, #7b4fc9)',
        'stroke-width': '1.8',
        'stroke-dasharray': '6 4',
      }),
    );
  }

  // 3. GPS: dots
  const gx = run.gps?.x || [];
  const gy = run.gps?.y || [];
  for (let i = 0; i < Math.min(gx.length, gy.length); i++) {
    plotG.appendChild(
      svgEl('circle', {
        cx: proj.x(gx[i]).toFixed(1),
        cy: proj.y(gy[i]).toFixed(1),
        r: 2.8,
        fill: 'var(--c-gps, #2a78d6)',
        opacity: '0.8',
      }),
    );
  }

  // 4. Fusion: solid line with dots
  const ex = run.estimate?.x || [];
  const ey = run.estimate?.y || [];
  plotG.appendChild(
    svgEl('polyline', {
      points: buildPolylinePoints(ex, ey, proj),
      fill: 'none',
      stroke: 'var(--c-fused, #d9660a)',
      'stroke-width': '2.3',
    }),
  );
  const dotStride = Math.max(1, Math.floor(ex.length / 45));
  for (let i = 0; i < Math.min(ex.length, ey.length); i += dotStride) {
    plotG.appendChild(
      svgEl('circle', {
        cx: proj.x(ex[i]).toFixed(1),
        cy: proj.y(ey[i]).toFixed(1),
        r: 2.4,
        fill: 'var(--c-fused, #d9660a)',
      }),
    );
  }

  svg.appendChild(plotG);
  container.replaceChildren(svg);
}
