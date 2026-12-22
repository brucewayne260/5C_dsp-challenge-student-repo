// Pure frame builder and numeric narration helpers for the Quickstart player.
// No DOM access here so this module can be tested directly with node --test.

export const STEP_IDS = [
  'doc-du-lieu',
  'loc-nhieu',
  'khoi-tao',
  'gop-imu',
  'dat-cham',
  'tinh-do-lech',
  'giai-he',
  'cap-nhat',
  'cham-diem',
];

const FILTER_LABELS = {
  none: 'không lọc',
  moving_average: 'trung bình trượt (moving average)',
  fir: 'FIR',
  butterworth: 'Butterworth',
};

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
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }
  return value.toFixed(decimals);
}

export function formatCost(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }
  const abs = Math.abs(value);
  if (abs >= 1e5) {
    const exp = Math.floor(Math.log10(abs));
    const mant = value / Math.pow(10, exp);
    return `${mant.toFixed(2)} × 10${toSuperscript(exp)}`;
  }
  return value.toFixed(2);
}

export function radToDeg(rad) {
  if (typeof rad !== 'number' || !Number.isFinite(rad)) return 0;
  return (rad * 180) / Math.PI;
}

export function getFilterLabel(filter) {
  if (!filter || !filter.type || filter.type === 'none') {
    return FILTER_LABELS.none;
  }
  const base = FILTER_LABELS[filter.type] || String(filter.type);
  if (filter.type === 'moving_average') {
    const win = Number.isFinite(filter.window) ? filter.window : 5;
    return `${base}, cửa sổ ${win} mẫu`;
  }
  const cutoff = Number.isFinite(filter.cutoff_hz) ? filter.cutoff_hz : 5;
  return `${base}, tần số cắt ${formatNum(cutoff, 1)} Hz`;
}

function getIntervalDt(run, k) {
  const gpsT = run?.gps?.t || [];
  if (Number.isFinite(gpsT[k]) && Number.isFinite(gpsT[k + 1]) && gpsT[k + 1] > gpsT[k]) {
    return gpsT[k + 1] - gpsT[k];
  }
  const iv = run?.intervals?.[k];
  const imuHz = Number.isFinite(run?.meta?.sampling_rate?.imu_hz)
    ? run.meta.sampling_rate.imu_hz
    : 50;
  if (iv && Number.isFinite(iv.end) && Number.isFinite(iv.start) && iv.end > iv.start) {
    return (iv.end - iv.start) / imuHz;
  }
  return 0.5;
}

/**
 * Compute starting-velocity + IMU-predicted displacement for interval k (0-based).
 * Separates constant-speed straight motion (v_k * T) from the acceleration-added
 * offset R(theta_k) * [dx, dy], and sums them for the full IMU prediction.
 */
export function computeIntervalPrediction(run, k) {
  const intervals = Array.isArray(run?.intervals) ? run.intervals : [];
  const iv = intervals[k];
  if (!iv) return null;

  const iter0 = run?.iterations?.[0];
  const gpsX = run?.gps?.x || [];
  const gpsY = run?.gps?.y || [];
  const startX = Number.isFinite(gpsX[k]) ? gpsX[k] : iter0?.x?.[k] || 0;
  const startY = Number.isFinite(gpsY[k]) ? gpsY[k] : iter0?.y?.[k] || 0;
  const dt = getIntervalDt(run, k);

  let theta0 = Number.isFinite(iter0?.theta?.[k])
    ? iter0.theta[k]
    : Number.isFinite(run?.initial?.theta)
      ? run.initial.theta
      : 0;
  let vx0 = Number.isFinite(iter0?.vx?.[k]) ? iter0.vx[k] : null;
  let vy0 = Number.isFinite(iter0?.vy?.[k]) ? iter0.vy[k] : null;

  // Fallback propagation from initial state if iter0 lacks vx/vy
  if (vx0 === null || vy0 === null) {
    let tvx = Number.isFinite(run?.initial?.vx) ? run.initial.vx : 0;
    let tvy = Number.isFinite(run?.initial?.vy) ? run.initial.vy : 0;
    let tth = Number.isFinite(run?.initial?.theta) ? run.initial.theta : 0;
    for (let j = 0; j < k; j++) {
      const prev = intervals[j];
      if (!prev) break;
      const c = Math.cos(tth);
      const s = Math.sin(tth);
      tvx += c * (prev.dvx || 0) - s * (prev.dvy || 0);
      tvy += s * (prev.dvx || 0) + c * (prev.dvy || 0);
      tth += prev.dtheta || 0;
    }
    vx0 = tvx;
    vy0 = tvy;
    if (!Number.isFinite(iter0?.theta?.[k])) theta0 = tth;
  }

  const c0 = Math.cos(theta0);
  const s0 = Math.sin(theta0);

  const constDx = vx0 * dt;
  const constDy = vy0 * dt;
  const constDist = Math.hypot(constDx, constDy);

  const accDxMap = c0 * (iv.dx || 0) - s0 * (iv.dy || 0);
  const accDyMap = s0 * (iv.dx || 0) + c0 * (iv.dy || 0);
  const accelOffsetMag = Math.hypot(iv.dx || 0, iv.dy || 0);

  const totalDx = constDx + accDxMap;
  const totalDy = constDy + accDyMap;
  const totalDist = Math.hypot(totalDx, totalDy);

  const dvMag = Math.hypot(iv.dvx || 0, iv.dvy || 0);
  const dthetaDeg = radToDeg(iv.dtheta);
  const speed0 = Math.hypot(vx0, vy0);
  const stepsCount =
    Number.isFinite(iv.end) && Number.isFinite(iv.start)
      ? Math.max(0, iv.end - iv.start)
      : 0;

  return {
    k,
    dt,
    stepsCount,
    sampleCount: stepsCount + 1,
    startX,
    startY,
    theta0,
    vx0,
    vy0,
    speed0,
    dthetaDeg,
    dvMag,
    accelOffsetMag,
    constDx,
    constDy,
    constDist,
    accDxMap,
    accDyMap,
    totalDx,
    totalDy,
    totalDist,
    constEndX: startX + constDx,
    constEndY: startY + constDy,
    totalEndX: startX + totalDx,
    totalEndY: startY + totalDy,
  };
}

/**
 * Compute Euclidean distance between each dot in iterState and the corresponding GPS reading.
 * Returns { lengths: number[], maxDist: number, top3: Array<{index, label, dist, time}> }.
 */
export function computeGpsResiduals(iterState, gps) {
  const x = iterState?.x || [];
  const y = iterState?.y || [];
  const gx = gps?.x || [];
  const gy = gps?.y || [];
  const gt = gps?.t || [];
  const nodeArr = Array.isArray(gps?.node) ? gps.node : null;
  const M = Math.min(gx.length, gy.length);

  const lengths = new Array(M);
  const items = [];
  let maxDist = 0;

  for (let i = 0; i < M; i++) {
    const dotIdx = nodeArr && Number.isInteger(nodeArr[i]) ? nodeArr[i] : i;
    if (dotIdx < 0 || dotIdx >= x.length || dotIdx >= y.length) {
      lengths[i] = 0;
      continue;
    }
    const dx = x[dotIdx] - gx[i];
    const dy = y[dotIdx] - gy[i];
    const dist = Math.hypot(dx, dy);
    lengths[i] = Number.isFinite(dist) ? dist : 0;
    if (lengths[i] > maxDist) maxDist = lengths[i];
    items.push({
      index: i,
      dotIndex: dotIdx,
      label: dotIdx + 1,
      dist: lengths[i],
      time: Number.isFinite(gt[i]) ? gt[i] : dotIdx,
    });
  }

  items.sort((a, b) => b.dist - a.dist);
  return {
    lengths,
    maxDist,
    top3: items.slice(0, 3),
  };
}

/**
 * Compute positional IMU link residuals in metres:
 *   || R(theta_k)' * (p_{k+1} - p_k - v_k * T) - [dx, dy] ||
 * Uses iterState.vx and iterState.vy (contract v1+).
 */
export function computeImuResiduals(iterState, run) {
  const intervals = Array.isArray(run?.intervals) ? run.intervals : [];
  const x = iterState?.x || [];
  const y = iterState?.y || [];
  const theta = iterState?.theta || [];
  const vx = iterState?.vx || [];
  const vy = iterState?.vy || [];
  const gt = run?.gps?.t || [];
  const M = Math.min(intervals.length, Math.max(0, Math.min(x.length, y.length) - 1));

  const lengths = new Array(M);
  const items = new Array(M);
  let maxDist = 0;

  for (let k = 0; k < M; k++) {
    const iv = intervals[k];
    const T = getIntervalDt(run, k);
    const th = Number.isFinite(theta[k]) ? theta[k] : 0;
    const vxk = Number.isFinite(vx[k]) ? vx[k] : 0;
    const vyk = Number.isFinite(vy[k]) ? vy[k] : 0;

    const dpMapX = x[k + 1] - x[k] - vxk * T;
    const dpMapY = y[k + 1] - y[k] - vyk * T;

    // R(theta_k)^T * dpMap
    const c = Math.cos(th);
    const s = Math.sin(th);
    const dpVehX = c * dpMapX + s * dpMapY;
    const dpVehY = -s * dpMapX + c * dpMapY;

    const dist = Math.hypot(dpVehX - (iv.dx || 0), dpVehY - (iv.dy || 0));
    const safeDist = Number.isFinite(dist) ? dist : 0;
    lengths[k] = safeDist;
    if (safeDist > maxDist) maxDist = safeDist;
    items[k] = {
      index: k,
      label: k + 1,
      fromLabel: k + 1,
      toLabel: k + 2,
      dist: safeDist,
      time: Number.isFinite(gt[k]) ? gt[k] : k,
    };
  }

  items.sort((a, b) => b.dist - a.dist);
  return {
    lengths,
    maxDist,
    top3: items.slice(0, 3),
  };
}

/**
 * Compute both GPS and IMU residuals for an iteration state and decide
 * which link type dominates the total cost (cost_imu vs cost_gps).
 */
export function chooseDominantResiduals(iterState, run) {
  const gps = computeGpsResiduals(iterState, run?.gps);
  const imu = computeImuResiduals(iterState, run);
  const costImu = Number.isFinite(iterState?.cost_imu) ? iterState.cost_imu : 0;
  const costGps = Number.isFinite(iterState?.cost_gps) ? iterState.cost_gps : 0;
  const allGpsZero = gps.maxDist < 1e-6;
  const dominant =
    imu.lengths.length > 0 && (costImu >= costGps || allGpsZero) ? 'imu' : 'gps';

  return {
    dominant,
    gps,
    imu,
    allGpsZero,
  };
}

/**
 * Find the estimate point with the largest Euclidean error against ground truth.
 * Returns null if ground truth or estimate is unavailable.
 */
export function findWorstErrorPoint(run) {
  const truth = run?.truth;
  const est = run?.estimate;
  if (
    !truth ||
    !est ||
    !Array.isArray(truth.t) ||
    truth.t.length === 0 ||
    !Array.isArray(est.x) ||
    est.x.length === 0
  ) {
    return null;
  }

  const K = Math.min(est.x.length, est.y.length, est.t.length);
  let best = null;

  for (let i = 0; i < K; i++) {
    const targetT = est.t[i];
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
    const tx = truth.x[lo];
    const ty = truth.y[lo];
    const err = Math.hypot(est.x[i] - tx, est.y[i] - ty);
    if (!Number.isFinite(err)) continue;
    if (!best || err > best.err) {
      best = {
        index: i,
        label: i + 1,
        time: targetT,
        estX: est.x[i],
        estY: est.y[i],
        truthX: tx,
        truthY: ty,
        err,
      };
    }
  }

  return best;
}

/**
 * Compute per-dot displacement arrows between two solver iterations,
 * plus an enlargement factor when arrows are small relative to the map span.
 */
export function computeStepArrows(prevState, nextState, mapSpan = 100) {
  const px = prevState?.x || [];
  const py = prevState?.y || [];
  const nx = nextState?.x || [];
  const ny = nextState?.y || [];
  const K = Math.min(px.length, py.length, nx.length, ny.length);

  const arrows = new Array(K);
  let maxLen = 0;
  let sumLen = 0;

  for (let i = 0; i < K; i++) {
    const dx = nx[i] - px[i];
    const dy = ny[i] - py[i];
    const len = Math.hypot(dx, dy);
    const safeLen = Number.isFinite(len) ? len : 0;
    arrows[i] = {
      index: i,
      x: px[i],
      y: py[i],
      dx: Number.isFinite(dx) ? dx : 0,
      dy: Number.isFinite(dy) ? dy : 0,
      len: safeLen,
    };
    if (safeLen > maxLen) maxLen = safeLen;
    sumLen += safeLen;
  }

  const safeSpan = mapSpan > 0 && Number.isFinite(mapSpan) ? mapSpan : 100;
  const targetMax = safeSpan * 0.08;
  let scale = 1;
  if (maxLen > 1e-6 && maxLen < targetMax) {
    const raw = targetMax / maxLen;
    if (raw >= 50) scale = Math.min(500, Math.round(raw / 10) * 10);
    else if (raw >= 10) scale = Math.round(raw / 5) * 5;
    else if (raw >= 2) scale = Math.round(raw);
    else scale = 1;
  }

  return {
    arrows,
    maxLen,
    meanLen: K > 0 ? sumLen / K : 0,
    scale,
  };
}

/**
 * Build the ordered list of frames for a contract-shaped run object.
 * Pure function (no DOM). Works for any K >= 1, with or without ground truth,
 * with 1 or more iterations, and whether converged is true or false.
 */
export function buildFrames(run) {
  if (!run || typeof run !== 'object') {
    return [];
  }

  const frames = [];
  const K = Array.isArray(run.gps?.t) ? run.gps.t.length : 0;
  const intervals = Array.isArray(run.intervals) ? run.intervals : [];
  const iterations = Array.isArray(run.iterations) ? run.iterations : [];

  // 1. doc-du-lieu: GPS points appear in time order, IMU signals fill the strip
  const loadChunks = K >= 4 ? 4 : Math.max(1, K);
  for (let c = 1; c <= loadChunks; c++) {
    const progress = c / loadChunks;
    const gpsCount = K > 0 ? Math.max(1, Math.round(K * progress)) : 0;
    frames.push({
      step: 'doc-du-lieu',
      progress,
      gpsCount: c === loadChunks ? K : gpsCount,
      chunkIndex: c - 1,
      chunkTotal: loadChunks,
    });
  }

  // 2. loc-nhieu: 2 s window of IMU raw vs filtered (and true when present)
  frames.push({
    step: 'loc-nhieu',
  });

  // 3. khoi-tao: initial GPS points ringed + arrow for initial heading and speed
  frames.push({
    step: 'khoi-tao',
  });

  // 4. gop-imu: intervals 0..4 one by one, then in groups of 10
  const numIntervals = intervals.length;
  if (numIntervals === 0) {
    frames.push({
      step: 'gop-imu',
      interval: null,
      intervalEnd: null,
    });
  } else {
    const singleCount = Math.min(5, numIntervals);
    for (let k = 0; k < singleCount; k++) {
      frames.push({
        step: 'gop-imu',
        interval: k,
        intervalEnd: k,
      });
    }
    for (let start = 5; start < numIntervals; start += 10) {
      const end = Math.min(start + 9, numIntervals - 1);
      frames.push({
        step: 'gop-imu',
        interval: start,
        intervalEnd: end,
      });
    }
  }

  // 5. dat-cham: initial factor graph (all dots, IMU links, GPS links)
  frames.push({
    step: 'dat-cham',
  });

  // 6-8. Solver loop: tinh-do-lech -> giai-he -> cap-nhat for each accepted iteration
  const acceptedCount = Math.max(0, iterations.length - 1);
  if (acceptedCount === 0) {
    frames.push({ step: 'tinh-do-lech', iteration: 0, prevIteration: 0 });
    frames.push({ step: 'giai-he', iteration: 0, prevIteration: 0 });
    frames.push({ step: 'cap-nhat', iteration: 0, prevIteration: 0 });
  } else {
    for (let it = 1; it <= acceptedCount; it++) {
      frames.push({ step: 'tinh-do-lech', iteration: it, prevIteration: it - 1 });
      frames.push({ step: 'giai-he', iteration: it, prevIteration: it - 1 });
      frames.push({ step: 'cap-nhat', iteration: it, prevIteration: it - 1 });
    }
  }

  // 9. cham-diem: ground truth comparison + result cards highlight
  frames.push({
    step: 'cham-diem',
  });

  return frames;
}

/**
 * Map each step id to the first frame index where it appears.
 */
export function getStepFirstFrameIndex(frames) {
  const map = {};
  for (let i = 0; i < frames.length; i++) {
    const step = frames[i].step;
    if (map[step] === undefined) {
      map[step] = i;
    }
  }
  return map;
}

/**
 * Produce a clear Vietnamese explanation for the current frame using real numbers from run.
 * Uses 1-based numbering for all reader-facing labels and superscript exponents.
 * Guaranteed not to emit "undefined" or "NaN".
 */
export function describeFrame(frame, run, stepsById = {}, mapSpan = 100) {
  if (!frame || !run) {
    return { title: '', text: '', badge: '' };
  }

  const stepMeta = stepsById[frame.step] || {};
  const title = stepMeta.title || frame.step;
  const imuN = Array.isArray(run.imu?.t) ? run.imu.t.length : 0;
  const gpsK = Array.isArray(run.gps?.t) ? run.gps.t.length : 0;
  const imuHz = Number.isFinite(run.meta?.sampling_rate?.imu_hz)
    ? run.meta.sampling_rate.imu_hz
    : 50;
  const gpsHz = Number.isFinite(run.meta?.sampling_rate?.gps_hz)
    ? run.meta.sampling_rate.gps_hz
    : 2;
  const duration =
    gpsK > 1 && Number.isFinite(run.gps.t[gpsK - 1]) && Number.isFinite(run.gps.t[0])
      ? run.gps.t[gpsK - 1] - run.gps.t[0]
      : Number.isFinite(run.meta?.trajectory?.duration_s)
        ? run.meta.trajectory.duration_s
        : 0;

  switch (frame.step) {
    case 'doc-du-lieu': {
      const shownGps = Number.isFinite(frame.gpsCount) ? frame.gpsCount : gpsK;
      const shownImu = Math.round(imuN * (frame.progress || 1));
      return {
        title,
        badge: `${shownGps}/${gpsK} điểm GPS`,
        text: `Đang nạp ${shownGps}/${gpsK} điểm GPS (${formatNum(gpsHz, 0)} lần/giây) và ${shownImu}/${imuN} mẫu IMU (${formatNum(imuHz, 0)} lần/giây) trong ${formatNum(duration, 1)} giây chuyển động.`,
      };
    }

    case 'loc-nhieu': {
      const filter = run.options?.filter;
      const label = getFilterLabel(filter);
      if (!filter || filter.type === 'none') {
        return {
          title,
          badge: 'Không lọc',
          text: `Bộ lọc đang tắt (${label}): không có thay đổi nào giữa tín hiệu thô và tín hiệu đưa vào tính toán. Biểu đồ cửa sổ 2 giây cho thấy hai đường trùng nhau hoàn toàn.`,
        };
      }
      const hasTrue = Array.isArray(run.imu?.ax_true);
      const trueNote = hasTrue
        ? ' Đường nét đứt là tín hiệu thật không nhiễu.'
        : ' Dữ liệu này không có đường thật để đối chiếu.';
      return {
        title,
        badge: label,
        text: `Áp dụng bộ lọc ${label} cho ax, ay và gyro. Biểu đồ chính phóng to kênh ax trong cửa sổ 2 giây: đường xám mảnh kèm chấm là số đo thô, đường tím đậm là sau khi lọc.${trueNote}`,
      };
    }

    case 'khoi-tao': {
      const init = run.initial || {};
      const gpsUsed = Number.isFinite(init.gps_used) ? init.gps_used : Math.min(gpsK, 9);
      const speed = Math.hypot(
        Number.isFinite(init.vx) ? init.vx : 0,
        Number.isFinite(init.vy) ? init.vy : 0,
      );
      const deg = radToDeg(init.theta);
      return {
        title,
        badge: `${gpsUsed} điểm GPS đầu`,
        text: `Dùng ${gpsUsed} điểm GPS đầu tiên (GPS 1 đến GPS ${gpsUsed}, được khoanh tròn) để đoán điểm xuất phát (${formatNum(init.x, 2)} m, ${formatNum(init.y, 2)} m), tốc độ ${formatNum(speed, 2)} m/s và hướng ${formatNum(deg, 1)} độ.`,
      };
    }

    case 'gop-imu': {
      const intervals = Array.isArray(run.intervals) ? run.intervals : [];
      if (frame.interval === null || intervals.length === 0) {
        return {
          title,
          badge: '0 đoạn',
          text: 'Không có cặp điểm GPS liên tiếp nào để gộp mẫu IMU.',
        };
      }
      const k = frame.interval;
      const kEnd = Number.isFinite(frame.intervalEnd) ? frame.intervalEnd : k;
      const pred = computeIntervalPrediction(run, k);
      if (!pred) {
        return { title, badge: '', text: '' };
      }

      if (k === kEnd) {
        return {
          title,
          badge: `Đoạn ${k + 1}/${intervals.length}`,
          text: `Đoạn ${k + 1} (GPS ${k + 1} tới GPS ${k + 2}, ${pred.stepsCount} bước IMU từ ${pred.sampleCount} mẫu): quay ${formatNum(pred.dthetaDeg, 1)} độ, vận tốc đổi ${formatNum(pred.dvMag, 2)} m/s, lệch thêm ${formatNum(pred.accelOffsetMag, 2)} m so với khi cứ chạy thẳng đều. Vì IMU chỉ đo sự thay đổi nên tổng quãng đường dự đoán (${formatNum(pred.totalDist, 2)} m, mũi tên liền) phải cộng thêm phần chạy thẳng đều (${formatNum(pred.constDist, 2)} m, mũi tên nét đứt) từ vận tốc đầu đoạn ${formatNum(pred.speed0, 2)} m/s (ước lượng từ GPS đầu rồi mang tiếp bằng IMU).`,
        };
      }
      return {
        title,
        badge: `Đoạn ${k + 1}–${kEnd + 1}/${intervals.length}`,
        text: `Gộp nhanh nhóm đoạn ${k + 1} đến ${kEnd + 1} (từ GPS ${k + 1} đến GPS ${kEnd + 2}, mỗi đoạn ${pred.stepsCount} bước IMU). Tại đoạn ${k + 1}, xe quay ${formatNum(pred.dthetaDeg, 1)} độ, vận tốc đổi ${formatNum(pred.dvMag, 2)} m/s, lệch thêm ${formatNum(pred.accelOffsetMag, 2)} m so với chạy thẳng đều và đi tổng cộng khoảng ${formatNum(pred.totalDist, 2)} m theo vận tốc đầu đoạn mang tiếp từ GPS.`,
      };
    }

    case 'dat-cham': {
      const numLinks = Math.max(0, gpsK - 1);
      const cost0 = run.iterations?.[0]?.cost;
      const restart = run.restart;
      let restartNote = '';
      if (restart && typeof restart === 'object' && Number.isFinite(restart.theta)) {
        const tried = Number.isFinite(restart.tried) ? restart.tried : 4;
        restartNote = ` Hướng đoán từ GPS không khớp với số đo nên bộ giải đã thử ${tried} hướng xuất phát và chọn hướng tốt nhất (${formatNum(radToDeg(restart.theta), 1)} độ).`;
      }
      return {
        title,
        badge: `${gpsK} chấm`,
        text: `Đặt ${gpsK} chấm ban đầu (chấm 1 đến chấm ${gpsK}) tại vị trí GPS, nối bằng ${numLinks} dây IMU giữa các chấm liền kề và ${gpsK} dây GPS. Tổng độ lệch ban đầu là ${formatCost(cost0)}.${restartNote}`,
      };
    }

    case 'tinh-do-lech': {
      const iterations = Array.isArray(run.iterations) ? run.iterations : [];
      const prevIdx = Number.isFinite(frame.prevIteration) ? frame.prevIteration : 0;
      const iterState = iterations[prevIdx] || iterations[0];
      const analysis = chooseDominantResiduals(iterState, run);
      const totalIter = Math.max(0, iterations.length - 1);
      const iterLabel =
        totalIter > 0 ? `Vòng lặp ${frame.iteration}/${totalIter}` : 'Trạng thái ban đầu';

      const zeroGpsNote = analysis.allGpsZero
        ? ' Ở bước đầu các chấm đang đặt đúng tại vị trí GPS nên mọi dây GPS đều lệch 0.00 m; phần lớn độ lệch đến từ các dây IMU bị kéo căng.'
        : '';

      let topText = '';
      if (analysis.dominant === 'imu' && analysis.imu.top3.length > 0) {
        topText = ` Ba dây IMU lệch lớn nhất: ${analysis.imu.top3
          .map((item) => `dây ${item.label} (chấm ${item.fromLabel}–${item.toLabel}: ${formatNum(item.dist, 2)} m)`)
          .join(', ')}.`;
      } else if (analysis.gps.top3.length > 0) {
        topText = ` Ba dây GPS lệch lớn nhất: ${analysis.gps.top3
          .map((item) => `chấm ${item.label} (${formatNum(item.dist, 2)} m)`)
          .join(', ')}.`;
      }

      return {
        title,
        badge: iterLabel,
        text: `${iterLabel}: tính độ lệch của mọi dây IMU và dây GPS. Tổng độ lệch hiện tại là ${formatCost(iterState?.cost)} (IMU: ${formatCost(iterState?.cost_imu)}, GPS: ${formatCost(iterState?.cost_gps)}).${zeroGpsNote}${topText}`,
      };
    }

    case 'giai-he': {
      const iterations = Array.isArray(run.iterations) ? run.iterations : [];
      const prevIdx = Number.isFinite(frame.prevIteration) ? frame.prevIteration : 0;
      const nextIdx = Number.isFinite(frame.iteration) ? frame.iteration : prevIdx;
      const prevState = iterations[prevIdx] || iterations[0];
      const nextState = iterations[nextIdx] || prevState;
      const totalIter = Math.max(0, iterations.length - 1);
      const iterLabel =
        totalIter > 0 ? `Vòng lặp ${frame.iteration}/${totalIter}` : 'Vòng lặp 0';
      const arrowInfo = computeStepArrows(prevState, nextState, mapSpan);
      const scaleNote =
        arrowInfo.scale > 1
          ? ` Các mũi tên trên bản đồ được phóng đại ${arrowInfo.scale} lần để dễ quan sát.`
          : '';
      return {
        title,
        badge: iterLabel,
        text: `${iterLabel}: giải hệ phương trình tìm lượng sửa cho ${gpsK} chấm; dịch chuyển lớn nhất ${formatNum(arrowInfo.maxLen, 3)} m, trung bình ${formatNum(arrowInfo.meanLen, 3)} m.${scaleNote}`,
      };
    }

    case 'cap-nhat': {
      const iterations = Array.isArray(run.iterations) ? run.iterations : [];
      const prevIdx = Number.isFinite(frame.prevIteration) ? frame.prevIteration : 0;
      const nextIdx = Number.isFinite(frame.iteration) ? frame.iteration : prevIdx;
      const prevState = iterations[prevIdx] || iterations[0];
      const nextState = iterations[nextIdx] || prevState;
      const totalIter = Math.max(0, iterations.length - 1);
      const iterLabel =
        totalIter > 0 ? `Vòng lặp ${frame.iteration}/${totalIter}` : 'Trạng thái cuối';
      const oldCost = prevState?.cost;
      const newCost = nextState?.cost;
      const isLast = nextIdx === totalIter;
      let convNote = '';
      if (isLast) {
        convNote =
          run.converged === false
            ? ' Cảnh báo: bộ giải chưa hội tụ trong số vòng lặp tối đa.'
            : ' Lượng sửa đã rất nhỏ, bộ giải hội tụ.';
      }
      return {
        title,
        badge: iterLabel,
        text: `${iterLabel}: cập nhật vị trí mọi chấm. Tổng độ lệch thay đổi từ ${formatCost(oldCost)} xuống ${formatCost(newCost)}.${convNote}`,
      };
    }

    case 'cham-diem': {
      const hasMetrics = Boolean(run.metrics && run.metrics.fused);
      if (!hasMetrics) {
        return {
          title,
          badge: 'Không có đường thật',
          text: 'Dữ liệu này không có file đường thật (ground_truth.csv) nên không thể tính RMSE hay sai số trung bình. Bạn vẫn có thể xem quỹ đạo ước lượng và tải file estimate.csv bên dưới.',
        };
      }
      const worst = findWorstErrorPoint(run);
      const worstNote = worst
        ? ` Điểm lệch lớn nhất nằm tại chấm ${worst.label} (${formatNum(worst.err, 2)} m), được phóng to ở khung góc trên bản đồ.`
        : '';
      return {
        title,
        badge: `RMSE ${formatNum(run.metrics.fused.rmse, 2)} m`,
        text: `${summarizeResult(run)}${worstNote}`,
      };
    }

    default:
      return {
        title,
        badge: '',
        text: stepMeta.explanation || '',
      };
  }
}

/**
 * Compute one clear Vietnamese sentence summarizing the scoring result of a run.
 * Accurate even when fusion is NOT better than GPS or IMU alone, and when there is no ground truth.
 */
export function summarizeResult(run) {
  if (!run || !run.metrics || !run.metrics.fused) {
    return 'Không có đường thật (ground_truth.csv) nên không thể chấm điểm RMSE cho lượt chạy này.';
  }

  const fused = run.metrics.fused.rmse;
  const gps = run.metrics.gps_only?.rmse;
  const imu = run.metrics.imu_only?.rmse;

  if (!Number.isFinite(fused)) {
    return 'Không thể tính sai số RMSE hợp lệ cho lượt chạy này.';
  }

  const hasGps = Number.isFinite(gps) && gps > 0;
  const hasImu = Number.isFinite(imu) && imu > 0;

  if (hasGps && hasImu) {
    if (fused < gps && fused < imu) {
      const pctGps = ((gps - fused) / gps) * 100;
      return `Kết hợp IMU + GPS đạt RMSE ${formatNum(fused, 2)} m, giảm ${formatNum(pctGps, 0)}% sai số so với chỉ dùng GPS (${formatNum(gps, 2)} m) và chính xác hơn nhiều so với chỉ dùng IMU (${formatNum(imu, 2)} m).`;
    }
    if (fused >= gps && fused <= imu) {
      return `Ở lượt chạy này, kết hợp IMU + GPS có RMSE ${formatNum(fused, 2)} m, chưa tốt hơn chỉ dùng GPS (${formatNum(gps, 2)} m) nhưng vẫn tốt hơn chỉ dùng IMU (${formatNum(imu, 2)} m).`;
    }
    if (fused >= imu && fused < gps) {
      return `Ở lượt chạy này, kết hợp IMU + GPS có RMSE ${formatNum(fused, 2)} m, tốt hơn chỉ dùng GPS (${formatNum(gps, 2)} m) nhưng chưa tốt hơn chỉ dùng IMU (${formatNum(imu, 2)} m).`;
    }
    return `Ở lượt chạy này, kết hợp IMU + GPS có RMSE ${formatNum(fused, 2)} m, cao hơn cả chỉ dùng GPS (${formatNum(gps, 2)} m) và chỉ dùng IMU (${formatNum(imu, 2)} m) — cần kiểm tra lại dữ liệu hoặc tham số nhiễu.`;
  }

  if (hasGps) {
    if (fused < gps) {
      const pctGps = ((gps - fused) / gps) * 100;
      return `Kết hợp IMU + GPS đạt RMSE ${formatNum(fused, 2)} m, giảm ${formatNum(pctGps, 0)}% so với chỉ dùng GPS (${formatNum(gps, 2)} m).`;
    }
    return `Kết hợp IMU + GPS đạt RMSE ${formatNum(fused, 2)} m, không thấp hơn chỉ dùng GPS (${formatNum(gps, 2)} m) ở lượt chạy này.`;
  }

  return `Kết hợp IMU + GPS đạt RMSE ${formatNum(fused, 2)} m và sai số trung bình ${formatNum(run.metrics.fused.mean, 2)} m.`;
}

/**
 * Explain in 1-2 sentences why "Chỉ dùng IMU" drifts far off.
 * When ground truth exists, computes initial velocity error (m/s) from the first truth samples
 * against run.initial — never hard-coded.
 */
export function explainImuDrift(run) {
  if (!run) return '';
  const init = run.initial;
  const truth = run.truth;
  const gpsT = Array.isArray(run.gps?.t) ? run.gps.t : [];
  const duration =
    gpsT.length > 1 && Number.isFinite(gpsT[gpsT.length - 1]) && Number.isFinite(gpsT[0])
      ? gpsT[gpsT.length - 1] - gpsT[0]
      : Number.isFinite(run.meta?.trajectory?.duration_s)
        ? run.meta.trajectory.duration_s
        : null;

  if (
    init &&
    Number.isFinite(init.vx) &&
    Number.isFinite(init.vy) &&
    truth &&
    Array.isArray(truth.t) &&
    truth.t.length >= 2 &&
    Number.isFinite(truth.t[0]) &&
    Number.isFinite(truth.t[1]) &&
    truth.t[1] > truth.t[0]
  ) {
    const dt = truth.t[1] - truth.t[0];
    const trueVx = (truth.x[1] - truth.x[0]) / dt;
    const trueVy = (truth.y[1] - truth.y[0]) / dt;
    const dv = Math.hypot(init.vx - trueVx, init.vy - trueVy);
    if (Number.isFinite(dv)) {
      const durPart =
        Number.isFinite(duration) && duration > 0
          ? ` Khi cộng dồn suốt ${formatNum(duration, 0)} giây mà không có GPS kéo lại, sai số vận tốc ban đầu nhân lên thành độ lệch hàng chục mét.`
          : ' Khi cộng dồn theo thời gian mà không có GPS kéo lại, sai số vận tốc ban đầu nhân lên thành độ lệch lớn.';
      return `Đường "Chỉ dùng IMU" lệch xa vì vận tốc ban đầu được đoán từ vài điểm GPS đầu (không lấy từ đường thật): ở lượt chạy này vận tốc đoán ban đầu lệch ${formatNum(dv, 2)} m/s.${durPart}`;
    }
  }

  return 'Đường "Chỉ dùng IMU" bắt đầu từ vận tốc và hướng đoán từ vài điểm GPS đầu tiên, nên sai số nhỏ lúc đầu sẽ cộng dồn dần theo thời gian khi không có GPS kéo lại.';
}
