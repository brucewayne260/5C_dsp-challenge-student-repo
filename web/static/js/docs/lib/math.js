// Pure calculation helpers for all 11 interactive Documentation figures.
// Zero DOM access so every function can be tested directly with node --test.

export const CEP_FACTOR = 1.1774100225154747; // sqrt(2 * ln(2))
export const G0 = 9.80665;

// =========================================================================
// Seeded PRNG (Mulberry32) and Gaussian (Box-Muller)
// =========================================================================
export function makeRng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randn(rng) {
  let u1 = rng();
  let u2 = rng();
  if (u1 < 1e-12) u1 = 1e-12;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// =========================================================================
// 1. quay-truc: 2D rotation from vehicle axes to map axes
// =========================================================================
export function rotateVehicleToMap(axVeh, ayVeh, thetaRad) {
  const c = Math.cos(thetaRad);
  const s = Math.sin(thetaRad);
  return {
    axMap: c * axVeh - s * ayVeh,
    ayMap: s * axVeh + c * ayVeh,
    cos: c,
    sin: s,
  };
}

// =========================================================================
// 2. bo-loc: exact port of src/algorithm/baseline/filter_imu_2d.m (design + zero_phase)
// =========================================================================
export function designFilter(filt, fs) {
  const type = filt?.type || 'none';
  if (type === 'none') {
    return { b: [1], a: [1] };
  }
  if (type === 'moving_average') {
    const W = Math.round(filt.window || 5);
    if (W < 1 || W % 2 !== 1) {
      throw new Error(`Cửa sổ trung bình trượt phải là số nguyên lẻ (${W}).`);
    }
    return { b: new Array(W).fill(1 / W), a: [1] };
  }
  if (type === 'fir') {
    const fcHz = filt.cutoff_hz;
    if (!(fcHz > 0 && fcHz < fs / 2)) {
      throw new Error(`Tần số cắt phải trong (0, ${fs / 2}) Hz.`);
    }
    const fc = fcHz / fs;
    const L = 2 * Math.ceil(1.65 / fc) + 1;
    const half = (L - 1) / 2;
    const h = new Array(L);
    let sum = 0;
    for (let i = 0; i < L; i++) {
      const m = i - half;
      const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
      const win = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (L - 1));
      h[i] = sinc * win;
      sum += h[i];
    }
    return { b: h.map((v) => v / sum), a: [1] };
  }
  if (type === 'butterworth') {
    const fcHz = filt.cutoff_hz;
    if (!(fcHz > 0 && fcHz < fs / 2)) {
      throw new Error(`Tần số cắt phải trong (0, ${fs / 2}) Hz.`);
    }
    const W = Math.tan((Math.PI * fcHz) / fs);
    const W2 = W * W;
    const n = 1 / (1 + Math.SQRT2 * W + W2);
    const b = [n * W2, 2 * n * W2, n * W2];
    const a = [1, 2 * n * (W2 - 1), n * (1 - Math.SQRT2 * W + W2)];
    return { b, a };
  }
  throw new Error(`Loại bộ lọc không hợp lệ: ${type}`);
}

/**
 * Direct-Form II transposed IIR/FIR filter matching MATLAB `filter(b, a, x, zi)`.
 */
export function lfilter(b, a, x, zi = null) {
  const n = x.length;
  const order = Math.max(b.length, a.length);
  const bb = new Array(order).fill(0);
  const aa = new Array(order).fill(0);
  for (let i = 0; i < b.length; i++) bb[i] = b[i] / a[0];
  for (let i = 0; i < a.length; i++) aa[i] = a[i] / a[0];

  const z = new Array(Math.max(0, order - 1)).fill(0);
  if (zi) {
    for (let i = 0; i < Math.min(z.length, zi.length); i++) z[i] = zi[i];
  }

  const y = new Array(n);
  if (order === 1) {
    for (let i = 0; i < n; i++) y[i] = bb[0] * x[i];
    return y;
  }

  for (let i = 0; i < n; i++) {
    const xi = x[i];
    const yi = bb[0] * xi + z[0];
    y[i] = yi;
    for (let k = 0; k < order - 2; k++) {
      z[k] = bb[k + 1] * xi - aa[k + 1] * yi + z[k + 1];
    }
    z[order - 2] = bb[order - 1] * xi - aa[order - 1] * yi;
  }
  return y;
}

export function filterSignalZeroPhase(x, filt, fs) {
  const { b, a } = designFilter(filt, fs);
  if (b.length === 1 && a.length === 1) {
    return x.slice();
  }
  const N = x.length;
  if (N <= 1) return x.slice();

  let pad = filt.type === 'butterworth' ? Math.ceil((3 * fs) / filt.cutoff_hz) : b.length;
  pad = Math.min(pad, N - 1);

  const long = new Array(N + 2 * pad);
  for (let i = 0; i < pad; i++) {
    long[i] = 2 * x[0] - x[pad - i];
  }
  for (let i = 0; i < N; i++) {
    long[pad + i] = x[i];
  }
  for (let i = 0; i < pad; i++) {
    long[pad + N + i] = 2 * x[N - 1] - x[N - 2 - i];
  }

  const order = Math.max(a.length, b.length);
  const bb = new Array(order).fill(0);
  const aa = new Array(order).fill(0);
  for (let i = 0; i < b.length; i++) bb[i] = b[i];
  for (let i = 0; i < a.length; i++) aa[i] = a[i];

  // zi = flip(cumsum(flip(bb(2:end) - aa(2:end))))
  const zi = new Array(order - 1).fill(0);
  let acc = 0;
  for (let k = order - 2; k >= 0; k--) {
    acc += bb[k + 1] - aa[k + 1];
    zi[k] = acc;
  }

  const fwd = lfilter(b, a, long, zi.map((v) => v * long[0]));
  fwd.reverse();
  const bwd = lfilter(b, a, fwd, zi.map((v) => v * fwd[0]));
  bwd.reverse();

  return bwd.slice(pad, pad + N);
}

/**
 * Exact frequency response |H(f)| and zero-phase |H(f)|^2 at a single frequency f (Hz).
 */
export function evalFreqResponseAt(b, a, fs, f) {
  const w = (2 * Math.PI * f) / fs;
  let br = 0, bi = 0, ar = 0, ai = 0;
  for (let k = 0; k < b.length; k++) {
    br += b[k] * Math.cos(k * w);
    bi -= b[k] * Math.sin(k * w);
  }
  for (let k = 0; k < a.length; k++) {
    ar += a[k] * Math.cos(k * w);
    ai -= a[k] * Math.sin(k * w);
  }
  const num = Math.hypot(br, bi);
  const den = Math.hypot(ar, ai) || 1e-12;
  const h = num / den;
  return { mag: h, magZeroPhase: h * h };
}

/**
 * Frequency response |H(f)| and zero-phase |H(f)|^2 over [0, fs/2].
 */
export function computeFreqResponse(b, a, fs, nPts = 128) {
  const freqs = new Array(nPts);
  const mag = new Array(nPts);
  const magZeroPhase = new Array(nPts);

  for (let i = 0; i < nPts; i++) {
    const f = (i / (nPts - 1)) * (fs / 2);
    const ev = evalFreqResponseAt(b, a, fs, f);
    freqs[i] = f;
    mag[i] = ev.mag;
    magZeroPhase[i] = ev.magZeroPhase;
  }
  return { freqs, mag, magZeroPhase };
}

/**
 * Single-sided amplitude spectrum of a real signal (DFT on up to 512 samples for speed).
 */
export function computeSpectrum(x, fs, maxBins = 96) {
  const N = Math.min(x.length, 512);
  if (N < 4) return { freqs: [], amps: [] };
  let mean = 0;
  for (let i = 0; i < N; i++) mean += x[i];
  mean /= N;

  const half = Math.floor(N / 2);
  const step = Math.max(1, Math.floor(half / maxBins));
  const freqs = [];
  const amps = [];
  for (let k = 0; k <= half; k += step) {
    let re = 0;
    let im = 0;
    const angStep = (-2 * Math.PI * k) / N;
    for (let n = 0; n < N; n++) {
      const xn = x[n] - mean;
      const ang = angStep * n;
      re += xn * Math.cos(ang);
      im += xn * Math.sin(ang);
    }
    freqs.push((k * fs) / N);
    amps.push((2 * Math.hypot(re, im)) / N);
  }
  return { freqs, amps };
}

// =========================================================================
// 3. gop-imu: exact port of src/algorithm/baseline/preintegrate_2d.m with step snapshots
// =========================================================================
function mat5Mul(A, B) {
  const C = Array.from({ length: 5 }, () => new Array(5).fill(0));
  for (let i = 0; i < 5; i++) {
    for (let k = 0; k < 5; k++) {
      const aik = A[i][k];
      if (aik === 0) continue;
      for (let j = 0; j < 5; j++) C[i][j] += aik * B[k][j];
    }
  }
  return C;
}

function mat5MulT(A, B) {
  const C = Array.from({ length: 5 }, () => new Array(5).fill(0));
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      let s = 0;
      for (let k = 0; k < 5; k++) s += A[i][k] * B[j][k];
      C[i][j] = s;
    }
  }
  return C;
}

export function ellipseFromCov2(p00, p01, p11) {
  const trace = p00 + p11;
  const diff = p00 - p11;
  const disc = Math.hypot(diff, 2 * p01);
  const l1 = Math.max(0, 0.5 * (trace + disc));
  const l2 = Math.max(0, 0.5 * (trace - disc));
  const angle = 0.5 * Math.atan2(2 * p01, diff);
  return {
    rx: Math.sqrt(l1),
    ry: Math.sqrt(l2),
    angleRad: angle,
  };
}

/**
 * Preintegrate an interval (arrays of length M+1, e.g. 26 samples -> 25 steps).
 * Returns { final, steps } where steps[0..M] hold running dtheta, dvx, dvy, dx, dy, P, ellipse.
 */
export function preintegrateIntervalSteps(t, ax, ay, gyro, sigmaA, sigmaG) {
  let dtheta = 0;
  let dvx = 0;
  let dvy = 0;
  let dx = 0;
  let dy = 0;
  let P = Array.from({ length: 5 }, () => new Array(5).fill(0));
  const q0 = sigmaG * sigmaG;
  const qa = sigmaA * sigmaA;

  const steps = [
    {
      step: 0,
      dtheta: 0,
      dvx: 0,
      dvy: 0,
      dx: 0,
      dy: 0,
      sigmaX: 0,
      sigmaY: 0,
      ellipse: { rx: 0, ry: 0, angleRad: 0 },
    },
  ];

  for (let m = 0; m < t.length - 1; m++) {
    const dt = t[m + 1] - t[m];
    const theta1 = dtheta + 0.5 * (gyro[m] + gyro[m + 1]) * dt;
    const c0 = Math.cos(dtheta), s0 = Math.sin(dtheta);
    const c1 = Math.cos(theta1), s1 = Math.sin(theta1);

    const a0x = c0 * ax[m] - s0 * ay[m];
    const a0y = s0 * ax[m] + c0 * ay[m];
    const a1x = c1 * ax[m + 1] - s1 * ay[m + 1];
    const a1y = s1 * ax[m + 1] + c1 * ay[m + 1];
    const amx = 0.5 * (a0x + a1x);
    const amy = 0.5 * (a0y + a1y);

    // S * am = [-amy; amx]
    const samx = -amy;
    const samy = amx;

    const F = [
      [1, 0, 0, 0, 0],
      [samx * dt, 1, 0, 0, 0],
      [samy * dt, 0, 1, 0, 0],
      [0.5 * samx * dt * dt, dt, 0, 1, 0],
      [0.5 * samy * dt * dt, 0, dt, 0, 1],
    ];

    const dt2 = 0.5 * dt * dt;
    const G = [
      [dt, 0, 0],
      [0, c0 * dt, -s0 * dt],
      [0, s0 * dt, c0 * dt],
      [0, c0 * dt2, -s0 * dt2],
      [0, s0 * dt2, c0 * dt2],
    ];

    // P = F * P * F' + G * Q * G'
    const FP = mat5Mul(F, P);
    const newP = mat5MulT(FP, F);
    const qDiag = [q0, qa, qa];
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) {
        let gqgt = 0;
        for (let r = 0; r < 3; r++) {
          gqgt += G[i][r] * qDiag[r] * G[j][r];
        }
        newP[i][j] += gqgt;
      }
    }
    P = newP;

    dx += dvx * dt + ((2 * a0x + a1x) / 6) * dt * dt;
    dy += dvy * dt + ((2 * a0y + a1y) / 6) * dt * dt;
    dvx += amx * dt;
    dvy += amy * dt;
    dtheta = theta1;

    steps.push({
      step: m + 1,
      dtheta,
      dvx,
      dvy,
      dx,
      dy,
      sigmaX: Math.sqrt(Math.max(0, P[3][3])),
      sigmaY: Math.sqrt(Math.max(0, P[4][4])),
      ellipse: ellipseFromCov2(P[3][3], P[3][4], P[4][4]),
    });
  }

  return {
    final: {
      dtheta,
      dvx,
      dvy,
      dx,
      dy,
      P,
      sigma: [0, 1, 2, 3, 4].map((i) => Math.sqrt(Math.max(0, P[i][i]))),
    },
    steps,
  };
}

// =========================================================================
// 4. keo-cham: 3-dot linear factor graph (cost + exact analytical solver)
// =========================================================================
export function computeFactorGraphCost(dots, gps, imuLinks, wGps, wImu) {
  let costGps = 0;
  for (let i = 0; i < 3; i++) {
    const dx = dots[i].x - gps[i].x;
    const dy = dots[i].y - gps[i].y;
    costGps += 0.5 * wGps * (dx * dx + dy * dy);
  }
  let costImu = 0;
  for (let k = 0; k < 2; k++) {
    const dx = dots[k + 1].x - dots[k].x - imuLinks[k].dx;
    const dy = dots[k + 1].y - dots[k].y - imuLinks[k].dy;
    costImu += 0.5 * wImu * (dx * dx + dy * dy);
  }
  return {
    total: costGps + costImu,
    costGps,
    costImu,
  };
}

function solve3x3(A, b) {
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const diag = M[col][col] || 1e-12;
    for (let j = col; j < 4; j++) M[col][j] /= diag;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let j = col; j < 4; j++) M[r][j] -= f * M[col][j];
    }
  }
  return [M[0][3], M[1][3], M[2][3]];
}

/**
 * Exact global minimum for the 3-dot 2D factor graph:
 *   min 0.5 * wGps * sum ||p_i - g_i||^2 + 0.5 * wImu * sum ||(p_{k+1} - p_k) - d_k||^2
 */
export function solveFactorGraph3(gps, imuLinks, wGps, wImu) {
  const A = [
    [wGps + wImu, -wImu, 0],
    [-wImu, wGps + 2 * wImu, -wImu],
    [0, -wImu, wGps + wImu],
  ];
  const bx = [
    wGps * gps[0].x - wImu * imuLinks[0].dx,
    wGps * gps[1].x + wImu * (imuLinks[0].dx - imuLinks[1].dx),
    wGps * gps[2].x + wImu * imuLinks[1].dx,
  ];
  const by = [
    wGps * gps[0].y - wImu * imuLinks[0].dy,
    wGps * gps[1].y + wImu * (imuLinks[0].dy - imuLinks[1].dy),
    wGps * gps[2].y + wImu * imuLinks[1].dy,
  ];
  const xs = solve3x3(A, bx);
  const ys = solve3x3(A, by);
  return [
    { x: xs[0], y: ys[0] },
    { x: xs[1], y: ys[1] },
    { x: xs[2], y: ys[2] },
  ];
}

// =========================================================================
// 5. rmse: RMSE and mean error
// =========================================================================
export function computeRmseAndMean(errors) {
  const n = errors.length;
  if (n === 0) return { rmse: 0, mean: 0, max: 0 };
  let sum = 0;
  let sumSq = 0;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const e = Math.abs(errors[i]);
    sum += e;
    sumSq += e * e;
    if (e > max) max = e;
  }
  return {
    rmse: Math.sqrt(sumSq / n),
    mean: sum / n,
    max,
  };
}

// =========================================================================
// 6. vong-cep: 2D Gaussian GPS cloud and CEP circle share
// =========================================================================
export function simulateCepCloud(cep, count = 300, seed = 42) {
  const sigma = cep / CEP_FACTOR;
  const rng = makeRng(seed);
  const points = new Array(count);
  let inside = 0;
  for (let i = 0; i < count; i++) {
    const x = randn(rng) * sigma;
    const y = randn(rng) * sigma;
    const r = Math.hypot(x, y);
    const isIn = r <= cep;
    if (isIn) inside += 1;
    points[i] = { x, y, r, inside: isIn };
  }
  return {
    cep,
    sigma,
    count,
    insideCount: inside,
    insideRatio: count > 0 ? inside / count : 0,
    points,
  };
}

// =========================================================================
// 7. nhieu-trang: white noise signal & histogram vs Gaussian bell curve
// =========================================================================
export function simulateWhiteNoise(densityUgPerSqrtHz, fs, durationS = 2, seed = 42) {
  const densityMs2 = densityUgPerSqrtHz * 1e-6 * G0;
  const sigmaFormula = densityMs2 * Math.sqrt(fs);
  const N = Math.max(20, Math.round(fs * durationS));
  const rng = makeRng(seed);

  const t = new Array(N);
  const samples = new Array(N);
  let sum = 0;
  for (let i = 0; i < N; i++) {
    t[i] = i / fs;
    const v = randn(rng) * sigmaFormula;
    samples[i] = v;
    sum += v;
  }
  const mean = sum / N;
  let varSum = 0;
  for (let i = 0; i < N; i++) {
    const d = samples[i] - mean;
    varSum += d * d;
  }
  const sigmaMeasured = Math.sqrt(varSum / Math.max(1, N - 1));

  // Histogram over [-3.5 sigma, +3.5 sigma]
  const nBins = 15;
  const halfRange = Math.max(sigmaFormula * 3.5, 1e-6);
  const binW = (2 * halfRange) / nBins;
  const bins = new Array(nBins).fill(0);
  for (let i = 0; i < N; i++) {
    const idx = Math.floor((samples[i] + halfRange) / binW);
    if (idx >= 0 && idx < nBins) bins[idx] += 1;
  }
  const densities = bins.map((c) => c / (N * binW));

  return {
    t,
    samples,
    N,
    sigmaFormula,
    sigmaMeasured,
    halfRange,
    binW,
    densities,
  };
}

// =========================================================================
// 8. troi-imu: 1D IMU drift (wrong initial velocity vs white accel noise)
// =========================================================================
export function simulateImuDrift1D({
  mode = 'accel_noise', // 'initial_speed' | 'accel_noise'
  v0Error = 0.5, // m/s
  sigmaA = 0.0277, // m/s^2 per sample
  durationS = 60,
  dt = 0.02,
  numPaths = 30,
  seed = 42,
} = {}) {
  const steps = Math.round(durationS / dt);
  const stride = Math.max(1, Math.round(steps / 60)); // 61 plotted time points
  const sampleIndices = [];
  for (let s = 0; s <= steps; s += stride) sampleIndices.push(s);
  if (sampleIndices[sampleIndices.length - 1] !== steps) sampleIndices.push(steps);

  const times = sampleIndices.map((s) => s * dt);
  const M = times.length;
  const rng = makeRng(seed);
  const paths = [];

  for (let p = 0; p < numPaths; p++) {
    const pts = new Array(M);
    let pos = 0;
    let vel = 0;
    if (mode === 'initial_speed') {
      vel = randn(rng) * v0Error;
    }
    let outIdx = 0;
    if (sampleIndices[0] === 0) {
      pts[0] = 0;
      outIdx = 1;
    }
    for (let s = 1; s <= steps; s++) {
      const a = mode === 'accel_noise' ? randn(rng) * sigmaA : 0;
      pos += vel * dt + 0.5 * a * dt * dt;
      vel += a * dt;
      if (outIdx < M && s === sampleIndices[outIdx]) {
        pts[outIdx] = pos;
        outIdx += 1;
      }
    }
    paths.push(pts);
  }

  // Measured std dev across paths & theoretical curve at each time point
  const measuredStd = new Array(M);
  const theoryStd = new Array(M);
  for (let k = 0; k < M; k++) {
    const tk = times[k];
    let mean = 0;
    for (let p = 0; p < numPaths; p++) mean += paths[p][k];
    mean /= numPaths;
    let sq = 0;
    for (let p = 0; p < numPaths; p++) {
      const d = paths[p][k] - mean;
      sq += d * d;
    }
    measuredStd[k] = Math.sqrt(sq / Math.max(1, numPaths - 1));
    theoryStd[k] =
      mode === 'initial_speed'
        ? Math.abs(v0Error) * tk
        : sigmaA * Math.sqrt(dt / 3) * Math.pow(tk, 1.5);
  }

  return {
    times,
    paths,
    measuredStd,
    theoryStd,
    finalMeasured: measuredStd[M - 1],
    finalTheory: theoryStd[M - 1],
  };
}

// =========================================================================
// 9. bo-giai: 1D Gauss-Newton on a nonlinear residual r(x)
// =========================================================================
export function eval1DResidual(x) {
  // Smooth nonlinear residual with a unique global minimum at x = 2.0
  // J(x) = 1 + 0.45 * cos(x - 2) > 0.55 everywhere, visibly curved for Gauss-Newton
  const u = x - 2;
  const r = u + 0.45 * Math.sin(u);
  const J = 1 + 0.45 * Math.cos(u);
  return { r, J, cost: 0.5 * r * r };
}

export function runGaussNewton1D(x0, maxSteps = 12) {
  const history = [];
  let x = x0;
  for (let it = 0; it <= maxSteps; it++) {
    const { r, J, cost } = eval1DResidual(x);
    history.push({ iter: it, x, r, J, cost });
    if (Math.abs(r) < 1e-6 || it === maxSteps) break;
    // Damped Gauss-Newton step so it never divides by zero near stationary points
    const h = -(J * r) / (J * J + 1e-4);
    const nextX = x + h;
    if (Math.abs(h) < 1e-6) {
      x = nextX;
      const fin = eval1DResidual(x);
      history.push({ iter: it + 1, x, r: fin.r, J: fin.J, cost: fin.cost });
      break;
    }
    x = nextX;
  }
  return history;
}

// =========================================================================
// 10. quy-dao: exact kinematics from stored imu_*_true (50 Hz) & figure8 formula
// =========================================================================
function findNearestIdx(arr, target) {
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(arr[lo - 1] - target) < Math.abs(arr[lo] - target)) {
    lo -= 1;
  }
  return lo;
}

export function computeTrajectoryKinematics(run) {
  const src = run?.truth || run?.estimate;
  if (!src || !Array.isArray(src.t) || src.t.length < 3) {
    return null;
  }
  const t = src.t;
  const x = src.x;
  const y = src.y;
  const n = t.length;

  const traj = run?.meta?.trajectory;
  const isFigure8 =
    traj &&
    traj.type === 'figure8' &&
    Number.isFinite(traj.half_width_m) &&
    Number.isFinite(traj.lap_time_s) &&
    traj.lap_time_s > 0;
  const A = isFigure8 ? traj.half_width_m : 0;
  const w0 = isFigure8 ? (2 * Math.PI) / traj.lap_time_s : 0;

  const imuT = Array.isArray(run?.imu?.t) ? run.imu.t : null;
  const hasImuTrue =
    imuT &&
    imuT.length > 0 &&
    Array.isArray(run.imu.ax_true) &&
    Array.isArray(run.imu.ay_true) &&
    Array.isArray(run.imu.gyro_true);

  const vx = new Array(n);
  const vy = new Array(n);
  const ax = new Array(n);
  const ay = new Array(n);
  const speed = new Array(n);
  const theta = new Array(n);
  const omega = new Array(n);

  for (let i = 0; i < n; i++) {
    if (isFigure8) {
      vx[i] = A * w0 * Math.cos(w0 * t[i]);
      vy[i] = A * w0 * Math.cos(2 * w0 * t[i]);
    } else {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(n - 1, i + 1);
      const dt = t[i1] - t[i0] || 1e-3;
      vx[i] = (x[i1] - x[i0]) / dt;
      vy[i] = (y[i1] - y[i0]) / dt;
    }
    speed[i] = Math.hypot(vx[i], vy[i]);
    theta[i] =
      Array.isArray(src.theta) && Number.isFinite(src.theta[i])
        ? src.theta[i]
        : Math.atan2(vy[i], vx[i]);
  }

  for (let i = 0; i < n; i++) {
    if (hasImuTrue) {
      const j = findNearestIdx(imuT, t[i]);
      const axV = run.imu.ax_true[j];
      const ayV = run.imu.ay_true[j];
      const c = Math.cos(theta[i]);
      const s = Math.sin(theta[i]);
      ax[i] = c * axV - s * ayV;
      ay[i] = s * axV + c * ayV;
      omega[i] = run.imu.gyro_true[j];
    } else {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(n - 1, i + 1);
      const dt = t[i1] - t[i0] || 1e-3;
      ax[i] = (vx[i1] - vx[i0]) / dt;
      ay[i] = (vy[i1] - vy[i0]) / dt;
      let dth = theta[i1] - theta[i0];
      while (dth > Math.PI) dth -= 2 * Math.PI;
      while (dth < -Math.PI) dth += 2 * Math.PI;
      omega[i] = dth / dt;
    }
  }

  return { t, x, y, vx, vy, ax, ay, speed, theta, omega };
}

// =========================================================================
// 12. loi-cam-bien: Constant IMU offset vs white noise & 1D Huber M-estimator
// =========================================================================

/**
 * Compare constant accelerometer offset drift 0.5 * b * t^2 against white-noise
 * position std sigma * sqrt(dt / 3) * t^1.5 (Woodman 2007, formula 18).
 * bMg is offset in mg (1 mg = 9.81e-3 m/s^2).
 */
export function computeOffsetVsNoise(bMg, { sigma = 0.02774687, dt = 0.02, T = 60, steps = 120 } = {}) {
  const b = Math.abs(bMg) * 1e-3 * 9.81; // m/s^2
  const noiseCoeff = sigma * Math.sqrt(dt / 3);
  const t = [];
  const offsetErr = [];
  const noiseStd = [];
  for (let i = 0; i <= steps; i++) {
    const ti = (T * i) / steps;
    t.push(ti);
    offsetErr.push(0.5 * b * ti * ti);
    noiseStd.push(noiseCoeff * Math.pow(ti, 1.5));
  }
  // Crossing time t* where 0.5 * b * t^2 = noiseCoeff * t^1.5 => t* = (2 * noiseCoeff / b)^2
  const crossT = b > 1e-12 ? Math.pow((2 * noiseCoeff) / b, 2) : Infinity;
  const crossErr = Number.isFinite(crossT) ? 0.5 * b * crossT * crossT : Infinity;
  return {
    bMps2: b,
    noiseCoeff,
    t,
    offsetErr,
    noiseStd,
    crossT,
    crossErr,
    offsetAtEnd: offsetErr[offsetErr.length - 1],
    noiseAtEnd: noiseStd[noiseStd.length - 1],
  };
}

/**
 * 1D ordinary least squares (mean) vs exact Huber M-estimator (IRLS)
 * minimizing sum rho_c(|z_i - x| / sigma) where weight w_i = min(1, c / u_i).
 */
export function solveHuber1D(readings, sigma = 2.1233226, c = 2.5) {
  const n = readings.length;
  if (n === 0) return { squaresMean: 0, huberEst: 0, weights: [], uValues: [] };
  const squaresMean = readings.reduce((s, v) => s + v, 0) / n;
  const sorted = [...readings].sort((a, b) => a - b);
  let x = sorted[Math.floor(n / 2)];
  const sig = Math.max(sigma, 1e-6);
  const lim = Math.max(c, 0.1);
  let weights = new Array(n).fill(1);
  let uValues = new Array(n).fill(0);

  for (let iter = 0; iter < 60; iter++) {
    let wSum = 0;
    let wzSum = 0;
    for (let i = 0; i < n; i++) {
      const u = Math.abs(readings[i] - x) / sig;
      const w = u <= lim ? 1 : lim / u;
      uValues[i] = u;
      weights[i] = w;
      wSum += w;
      wzSum += w * readings[i];
    }
    const nextX = wSum > 0 ? wzSum / wSum : squaresMean;
    if (Math.abs(nextX - x) < 1e-12) {
      x = nextX;
      break;
    }
    x = nextX;
  }
  // Recompute final u and weights at converged x
  for (let i = 0; i < n; i++) {
    const u = Math.abs(readings[i] - x) / sig;
    uValues[i] = u;
    weights[i] = u <= lim ? 1 : lim / u;
  }
  return { squaresMean, huberEst: x, weights, uValues };
}
