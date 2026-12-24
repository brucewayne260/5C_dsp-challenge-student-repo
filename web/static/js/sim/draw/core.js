// Pure (no-DOM) math, scales, 3D projection, binary search, range helpers, and shared clock
// for the Stage 3 Simulation canvas drawing module.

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

export function formatPower10(exp) {
  return `10${toSuperscript(exp)}`;
}

export function formatNum(v, decimals = 2) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  return v.toFixed(decimals);
}

// Vietnamese labels matching web/matlab/sim_parameters.json (filter_type.choices)
const FILTER_LABELS = {
  none: 'Không lọc',
  moving_average: 'Trung bình trượt',
  fir: 'FIR',
  butterworth: 'Butterworth',
};

export function formatFilterLabel(params) {
  const ft = params?.filter_type || 'none';
  if (ft === 'none') return FILTER_LABELS.none;
  const label = FILTER_LABELS[ft] || ft;
  if (ft === 'moving_average') {
    const win = params?.filter_window;
    return Number.isFinite(win) ? `Lọc: ${label} (${win} mẫu)` : `Lọc: ${label}`;
  }
  const fc = params?.filter_cutoff_hz;
  return Number.isFinite(fc) ? `Lọc: ${label} (${fc} Hz)` : `Lọc: ${label}`;
}

export const MPS2_TO_MG = 1000 / 9.81;
export const RAD_TO_DEG = 180 / Math.PI;

/**
 * Convert run.offset (in m/s^2 and rad/s) to Chart 7 display entries (mg and deg/s).
 * Returns null when nothing is estimated (offset.est or offset.sigma is null/missing).
 */
export function convertOffsetsToDisplay(offset) {
  if (!offset?.est || !offset?.sigma) return null;
  const t = offset.true || {};
  const e = offset.est;
  const s = offset.sigma;
  const toVal = (v, k) => (Number.isFinite(v) ? v * k : null);
  return [
    {
      key: 'ax',
      label: 'Độ lệch gia tốc ax',
      unit: 'mg',
      trueVal: toVal(t.ax, MPS2_TO_MG),
      estVal: toVal(e.ax, MPS2_TO_MG),
      sigmaVal: toVal(s.ax, MPS2_TO_MG),
    },
    {
      key: 'ay',
      label: 'Độ lệch gia tốc ay',
      unit: 'mg',
      trueVal: toVal(t.ay, MPS2_TO_MG),
      estVal: toVal(e.ay, MPS2_TO_MG),
      sigmaVal: toVal(s.ay, MPS2_TO_MG),
    },
    {
      key: 'gyro',
      label: 'Độ lệch con quay gyro',
      unit: '°/s',
      trueVal: toVal(t.gyro, RAD_TO_DEG),
      estVal: toVal(e.gyro, RAD_TO_DEG),
      sigmaVal: toVal(s.gyro, RAD_TO_DEG),
    },
  ];
}

export function isInGap(t, gap) {
  return Boolean(
    gap &&
      Number.isFinite(gap.start) &&
      Number.isFinite(gap.end) &&
      gap.end > gap.start &&
      Number.isFinite(t) &&
      t >= gap.start &&
      t <= gap.end,
  );
}

/**
 * Find the nearest GPS reading to a pointer position (ptrX, ptrY) in canvas pixels.
 * Returns { index, distPx, t, x, y, wrong, weight, node } or null if none within maxDistPx.
 */
export function findNearestGpsReading(gps, pxFn, pyFn, ptrX, ptrY, maxDistPx = 14) {
  if (!gps || !Array.isArray(gps.x) || !Array.isArray(gps.y)) return null;
  const M = Math.min(gps.x.length, gps.y.length);
  let best = null;
  let bestD2 = maxDistPx * maxDistPx;
  for (let i = 0; i < M; i++) {
    const gx = pxFn(gps.x[i]);
    const gy = pyFn(gps.y[i]);
    const dx = gx - ptrX;
    const dy = gy - ptrY;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestD2) {
      bestD2 = d2;
      best = {
        index: i,
        distPx: Math.sqrt(d2),
        t: Array.isArray(gps.t) ? gps.t[i] : null,
        x: gps.x[i],
        y: gps.y[i],
        wrong: Boolean(Array.isArray(gps.wrong) && gps.wrong[i]),
        weight: Array.isArray(gps.weight) && Number.isFinite(gps.weight[i]) ? gps.weight[i] : 1,
        node: Array.isArray(gps.node) && Number.isInteger(gps.node[i]) ? gps.node[i] : i,
      };
    }
  }
  return best;
}

export function niceStep(roughStep) {
  if (!Number.isFinite(roughStep) || roughStep <= 0) return 1;
  const exp = Math.floor(Math.log10(roughStep));
  const base = Math.pow(10, exp);
  const f = roughStep / base;
  if (f < 1.5) return 1 * base;
  if (f < 3.5) return 2 * base;
  if (f < 7.5) return 5 * base;
  return 10 * base;
}

export function niceLinearTicks(min, max, targetCount = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (max <= min) return [min];
  const step = niceStep((max - min) / Math.max(1, targetCount - 1));
  const start = Math.ceil(min / step) * step;
  const ticks = [];
  for (let v = start; v <= max + step * 1e-6; v += step) {
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    if (ticks.length > 32) break;
  }
  return ticks.length ? ticks : [min, max];
}

export function niceLogTicks(minVal, maxVal) {
  const lo = Math.max(minVal, 1e-12);
  const hi = Math.max(maxVal, lo * 10);
  const eMin = Math.floor(Math.log10(lo));
  const eMax = Math.max(eMin + 1, Math.ceil(Math.log10(hi)));
  const span = eMax - eMin;
  const step = span > 9 ? 3 : span > 5 ? 2 : 1;
  const ticks = [];
  for (let e = eMin; e <= eMax; e += step) {
    ticks.push({ exp: e, value: Math.pow(10, e), label: formatPower10(e) });
  }
  if (ticks[ticks.length - 1].exp !== eMax) {
    ticks.push({ exp: eMax, value: Math.pow(10, eMax), label: formatPower10(eMax) });
  }
  return { eMin, eMax, ticks };
}

export function makeScaleLinear(d0, d1, r0, r1) {
  const span = d1 - d0 || 1;
  return (v) => r0 + ((v - d0) / span) * (r1 - r0);
}

export function makeScaleLog(eMin, eMax, r0, r1) {
  const span = eMax - eMin || 1;
  return (v) => {
    const lv = Math.log10(Math.max(v, Math.pow(10, eMin - 2)));
    const clamped = Math.max(eMin, Math.min(eMax, lv));
    return r0 + ((clamped - eMin) / span) * (r1 - r0);
  };
}

/**
 * Binary search: returns largest index i in [0, tArr.length - 1] with tArr[i] <= t.
 */
export function findIndexAtTime(tArr, t) {
  if (!Array.isArray(tArr) || tArr.length === 0) return -1;
  if (t <= tArr[0]) return 0;
  const last = tArr.length - 1;
  if (t >= tArr[last]) return last;
  let lo = 0;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tArr[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function interpolateAtTime(tArr, vArr, t) {
  if (!Array.isArray(tArr) || !Array.isArray(vArr) || tArr.length === 0) return null;
  const i = findIndexAtTime(tArr, t);
  if (i < 0) return null;
  if (i >= tArr.length - 1 || t <= tArr[0]) return vArr[i];
  const t0 = tArr[i];
  const t1 = tArr[i + 1];
  const dt = t1 - t0;
  if (dt <= 0) return vArr[i];
  const u = Math.max(0, Math.min(1, (t - t0) / dt));
  return vArr[i] + u * (vArr[i + 1] - vArr[i]);
}

export function interpolateAngleAtTime(tArr, aArr, t) {
  if (!Array.isArray(tArr) || !Array.isArray(aArr) || tArr.length === 0) return 0;
  const i = findIndexAtTime(tArr, t);
  if (i < 0) return 0;
  if (i >= tArr.length - 1 || t <= tArr[0]) return aArr[i];
  const t0 = tArr[i];
  const t1 = tArr[i + 1];
  const dt = t1 - t0;
  if (dt <= 0) return aArr[i];
  const u = Math.max(0, Math.min(1, (t - t0) / dt));
  let diff = aArr[i + 1] - aArr[i];
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return aArr[i] + u * diff;
}

/**
 * Compute padded [yMin, yMax] for a signal bucket channel ({ low, high, used, true })
 * optionally restricted to a time window [tStart, tEnd].
 */
export function computeSignalRange(ch, tArr = null, tStart = -Infinity, tEnd = Infinity) {
  let yMin = Infinity;
  let yMax = -Infinity;
  const low = ch?.low;
  const high = ch?.high;
  const used = ch?.used;
  const n = Math.max(low?.length || 0, high?.length || 0, used?.length || 0);
  for (let i = 0; i < n; i++) {
    if (tArr && (tArr[i] < tStart || tArr[i] > tEnd)) continue;
    const a = low ? low[i] : used[i];
    const b = high ? high[i] : used[i];
    if (Number.isFinite(a) && a < yMin) yMin = a;
    if (Number.isFinite(b) && b > yMax) yMax = b;
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return { yMin: -1, yMax: 1 };
  const pad = Math.max(0.02, (yMax - yMin) * 0.14);
  return { yMin: yMin - pad, yMax: yMax + pad };
}

/**
 * Compute vertical cap for Chart 3 (position error over time) so huge IMU-only drift
 * does not flatten fusion and GPS curves.
 */
export function computeErrorCap(errors) {
  let maxGpsFused = 1;
  let maxImu = 0;
  const g = errors?.gps_only || [];
  const f = errors?.fused || [];
  const im = errors?.imu_only || [];
  for (let i = 0; i < g.length; i++) {
    if (Number.isFinite(g[i]) && g[i] > maxGpsFused) maxGpsFused = g[i];
  }
  for (let i = 0; i < f.length; i++) {
    if (Number.isFinite(f[i]) && f[i] > maxGpsFused) maxGpsFused = f[i];
  }
  for (let i = 0; i < im.length; i++) {
    if (Number.isFinite(im[i]) && im[i] > maxImu) maxImu = im[i];
  }
  return Math.min(Math.max(maxGpsFused * 1.4, maxImu), maxGpsFused * 2.5);
}

/**
 * Compute 2D equal-scale bounding box from ground truth and GPS (and estimate),
 * deliberately excluding imu_only so drifted IMU-only curves may leave the frame.
 */
export function computeBounds2D(run, pinned = []) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const push = (xs, ys) => {
    if (!Array.isArray(xs) || !Array.isArray(ys)) return;
    const n = Math.min(xs.length, ys.length);
    for (let i = 0; i < n; i++) {
      const x = xs[i], y = ys[i];
      if (Number.isFinite(x) && Number.isFinite(y)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  };
  if (run?.truth) push(run.truth.x, run.truth.y);
  if (run?.gps) push(run.gps.x, run.gps.y);
  if (run?.estimate) push(run.estimate.x, run.estimate.y);
  for (const p of pinned || []) {
    if (p?.run?.estimate) push(p.run.estimate.x, p.run.estimate.y);
  }
  if (!Number.isFinite(minX)) {
    minX = -10; maxX = 10; minY = -10; maxY = 10;
  }
  const dx = Math.max(maxX - minX, 2);
  const dy = Math.max(maxY - minY, 2);
  const pad = Math.max(dx, dy) * 0.1;
  return {
    minX: minX - pad,
    maxX: maxX + pad,
    minY: minY - pad,
    maxY: maxY + pad,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    span: Math.max(dx, dy),
  };
}

export function getRunDuration(run) {
  const candidates = [
    run?.truth?.t,
    run?.signals?.t,
    run?.estimate?.t,
    run?.gps?.t,
  ];
  for (const arr of candidates) {
    if (Array.isArray(arr) && arr.length > 0) {
      const last = arr[arr.length - 1];
      if (Number.isFinite(last) && last > 0) return last;
    }
  }
  return 60;
}

// =========================================================================
// 3D Projection (x East, y North, z Time upwards)
// =========================================================================
export const VIEW_PRESETS_3D = {
  tilt: { yaw: -0.62, pitch: 0.48 },   // nghiêng
  top: { yaw: 0, pitch: Math.PI / 2 - 0.01 }, // từ trên
  side: { yaw: 0, pitch: 0.06 },       // từ bên
};

/**
 * Orthographic 3D projection of normalized coordinates (nx, ny in [-1, 1], nz in [0, 1])
 * to 2D canvas coordinates (px, py) and depth.
 */
export function project3D(nx, ny, nz, { yaw, pitch, cx, cy, scale }) {
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  // Rotate around vertical z-axis by yaw
  const x1 = cyaw * nx - syaw * ny;
  const y1 = syaw * nx + cyaw * ny;
  const z1 = nz - 0.5;

  // Tilt by pitch (pitch = 0 -> side view, pitch = pi/2 -> top view)
  const screenX = cx + x1 * scale;
  const screenY = cy - (z1 * cp - y1 * sp) * scale;
  const depth = y1 * cp + z1 * sp;
  return { x: screenX, y: screenY, depth };
}

/**
 * Compute { yaw, pitch, cx, cy, scale } so the entire 3D bounding box
 * (nx in [-1, 1], ny in [-1, 1], nz in [0, 1]) fills the canvas frame cleanly
 * for every viewing direction and every path size.
 */
export function fitProjection3D(W, H, yaw, pitch, { left = 48, right = 18, top = 22, bottom = 16 } = {}) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const unit = { yaw, pitch, cx: 0, cy: 0, scale: 1 };
  for (const nx of [-1, 1]) {
    for (const ny of [-1, 1]) {
      for (const nz of [0, 1]) {
        const p = project3D(nx, ny, nz, unit);
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
  }
  const availW = Math.max(20, W - left - right);
  const availH = Math.max(20, H - top - bottom);
  const spanX = Math.max(1e-3, maxX - minX);
  const spanY = Math.max(1e-3, maxY - minY);
  const scale = Math.min(availW / spanX, availH / spanY);
  const cx = left + availW / 2 - ((minX + maxX) / 2) * scale;
  const cy = top + availH / 2 - ((minY + maxY) / 2) * scale;
  return { yaw, pitch, cx, cy, scale };
}

// =========================================================================
// Shared playback clock (pure logic; uses injected rAF/now for testability)
// =========================================================================
export function createClock({
  onTick,
  reducedMotion = false,
  raf = (fn) => requestAnimationFrame(fn),
  cancelRaf = (id) => cancelAnimationFrame(id),
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
} = {}) {
  let time = 60;
  let duration = 60;
  let hasDuration = false;
  let atEnd = true;
  let speed = 1;
  let playing = false;
  let rafId = null;
  let lastMs = 0;

  // Phát theo từng bước: một bước là 1 giây dữ liệu, hiện trong 1 giây / tốc độ (ms = 1000 / speed).
  // Bước cuối rơi đúng vào cuối đường chạy. Giống nhau cho mọi người, kể cả khi trình duyệt báo
  // prefers-reduced-motion (tham số reducedMotion được giữ lại cho tương thích nhưng không còn ảnh hưởng).
  function nextStepTime(dir) {
    if (dir > 0) return Math.min(duration, Math.floor(time + 1e-9) + 1);
    return Math.max(0, Math.ceil(time - 1e-9) - 1);
  }

  function step(ts) {
    rafId = null;
    if (!playing) return;
    const curMs = Number.isFinite(ts) ? ts : now();
    const stepMs = 1000 / speed;
    const waited = curMs - lastMs;
    if (waited >= stepMs - 1e-6) {
      // lastMs cộng đúng một bước để không trôi thời gian; nếu tab bị treo lâu thì không nhảy nhiều bước.
      lastMs = waited > 2 * stepMs ? curMs : lastMs + stepMs;
      time = nextStepTime(1);
      atEnd = time >= duration - 1e-6;
      if (onTick) onTick(time);
      if (atEnd) {
        time = duration;
        playing = false;
        return;
      }
    }
    rafId = raf(step);
  }

  return {
    get time() { return time; },
    get duration() { return duration; },
    get playing() { return playing; },
    get speed() { return speed; },
    get atEnd() { return atEnd; },
    setDuration(d, keepTime = true) {
      const nextDur = Math.max(0.01, Number.isFinite(d) ? d : 60);
      const prevTime = time;
      duration = nextDur;
      if (!hasDuration || (keepTime && atEnd)) {
        // Initial load or resting at the end: stand at the end so all curves are full colour
        time = duration;
        atEnd = true;
      } else if (keepTime) {
        time = Math.min(duration, Math.max(0, time));
        atEnd = time >= duration - 1e-6;
      } else {
        time = 0;
        atEnd = false;
      }
      hasDuration = true;
      if (onTick && (time !== prevTime || !keepTime || atEnd)) {
        onTick(time);
      }
    },
    setTime(t) {
      time = Math.min(duration, Math.max(0, Number.isFinite(t) ? t : 0));
      atEnd = time >= duration - 1e-6;
      if (onTick) onTick(time);
    },
    play(newSpeed = 1) {
      speed = Math.max(0.5, Math.min(8, Number.isFinite(newSpeed) ? newSpeed : 1));
      if (time >= duration - 1e-6) {
        time = 0;
        atEnd = false;
        if (onTick) onTick(time);
      }
      playing = true;
      lastMs = now();
      if (rafId === null) rafId = raf(step);
    },
    pause() {
      playing = false;
      if (rafId !== null) {
        cancelRaf(rafId);
        rafId = null;
      }
    },
    // Lùi (dir < 0) hoặc tiến (dir > 0) đúng một bước 1 giây dữ liệu; dừng phát nếu đang phát.
    step(dir = 1) {
      this.pause();
      time = nextStepTime(dir >= 0 ? 1 : -1);
      atEnd = time >= duration - 1e-6;
      if (onTick) onTick(time);
    },
    destroy() {
      this.pause();
    },
  };
}
