// Contract-shaped run generator for unit tests ONLY (never imported by the page).

export function makeMockRun({
  K = 21,
  withTruth = true,
  numIterations = 4,
  converged = true,
  filterType = 'butterworth',
  warnings = [],
  fusionWorseThanGps = false,
  restart = null,
} = {}) {
  const imuHz = 50;
  const gpsHz = 2;
  const stepsPerGps = Math.round(imuHz / gpsHz); // 25
  const N = Math.max(1, (K - 1) * stepsPerGps + 1);

  const imuT = new Array(N);
  const ax = new Array(N);
  const ay = new Array(N);
  const gyro = new Array(N);
  const axUsed = new Array(N);
  const ayUsed = new Array(N);
  const gyroUsed = new Array(N);
  const axTrue = withTruth ? new Array(N) : null;
  const ayTrue = withTruth ? new Array(N) : null;
  const gyroTrue = withTruth ? new Array(N) : null;

  for (let i = 0; i < N; i++) {
    const t = i / imuHz;
    imuT[i] = t;
    const baseAx = 0.2 * Math.cos(t * 0.4);
    const baseAy = 0.5 * Math.sin(t * 0.3);
    const baseGyro = 0.1 * Math.cos(t * 0.2);
    const noise = 0.15 * Math.sin(i * 1.7);
    ax[i] = baseAx + noise;
    ay[i] = baseAy - noise;
    gyro[i] = baseGyro + 0.02 * Math.cos(i * 2.3);
    axUsed[i] = filterType === 'none' ? ax[i] : baseAx + 0.03 * noise;
    ayUsed[i] = filterType === 'none' ? ay[i] : baseAy - 0.03 * noise;
    gyroUsed[i] = filterType === 'none' ? gyro[i] : baseGyro + 0.004 * Math.cos(i * 2.3);
    if (withTruth) {
      axTrue[i] = baseAx;
      ayTrue[i] = baseAy;
      gyroTrue[i] = baseGyro;
    }
  }

  const gpsT = new Array(K);
  const gpsX = new Array(K);
  const gpsY = new Array(K);
  const trueX = new Array(K);
  const trueY = new Array(K);
  const trueTheta = new Array(K);

  for (let k = 0; k < K; k++) {
    const t = k / gpsHz;
    gpsT[k] = t;
    const tx = 40 * Math.sin(t * 0.12);
    const ty = 20 * Math.sin(t * 0.24);
    trueX[k] = tx;
    trueY[k] = ty;
    trueTheta[k] = Math.atan2(4.8 * Math.cos(t * 0.24), 4.8 * Math.cos(t * 0.12));
    gpsX[k] = tx + 1.8 * Math.sin(k * 1.3);
    gpsY[k] = ty + 1.8 * Math.cos(k * 0.9);
  }

  const intervals = [];
  for (let k = 0; k < K - 1; k++) {
    const start = k * stepsPerGps;
    const end = (k + 1) * stepsPerGps;
    intervals.push({
      start,
      end,
      dtheta: trueTheta[k + 1] - trueTheta[k],
      dvx: 0.1 * Math.cos(k),
      dvy: 0.1 * Math.sin(k),
      dx: Math.hypot(trueX[k + 1] - trueX[k], trueY[k + 1] - trueY[k]),
      dy: 0.05 * Math.sin(k),
      sigma: [0.01, 0.05, 0.05, 0.03, 0.03],
    });
  }

  const iterations = [];
  const totalStates = numIterations + 1; // item 0 = initial guess + numIterations accepted
  for (let it = 0; it < totalStates; it++) {
    const blend = numIterations > 0 ? it / numIterations : 0;
    const x = new Array(K);
    const y = new Array(K);
    const theta = new Array(K);
    const vx = new Array(K);
    const vy = new Array(K);
    for (let k = 0; k < K; k++) {
      const t = gpsT[k];
      x[k] = gpsX[k] * (1 - 0.85 * blend) + trueX[k] * (0.85 * blend);
      y[k] = gpsY[k] * (1 - 0.85 * blend) + trueY[k] * (0.85 * blend);
      theta[k] = trueTheta[k] + (1 - blend) * 0.05;
      vx[k] = 4.8 * Math.cos(t * 0.12) + (1 - blend) * 0.5;
      vy[k] = 4.8 * Math.cos(t * 0.24) - (1 - blend) * 0.5;
    }
    const cost = it === 0 ? 7.8e9 : 500 * Math.pow(0.45, it) + 115;
    iterations.push({
      cost,
      cost_imu: it === 0 ? cost : cost * 0.4,
      cost_gps: it === 0 ? 0 : cost * 0.6,
      step: it === 0 ? null : 2.5 * Math.pow(0.35, it),
      x,
      y,
      theta,
      vx,
      vy,
    });
  }

  const last = iterations[iterations.length - 1];
  const imuOnlyX = new Array(K);
  const imuOnlyY = new Array(K);
  for (let k = 0; k < K; k++) {
    imuOnlyX[k] = trueX[k] + 0.04 * k * k;
    imuOnlyY[k] = trueY[k] - 0.03 * k * k;
  }

  const fusedRmse = fusionWorseThanGps ? 4.5 : 0.42;
  const gpsRmse = 2.85;
  const imuRmse = 9.4;

  return {
    version: 1,
    run_id: 'mock_run',
    source: 'sample',
    warnings: [...warnings],
    seconds: 0.05,
    meta: {
      name: 'mock_baseline',
      seed: 42,
      trajectory: {
        type: 'figure8',
        half_width_m: 40,
        lap_time_s: 60,
        duration_s: (K - 1) / gpsHz,
      },
      sampling_rate: { imu_hz: imuHz, gps_hz: gpsHz },
      noise: {
        type: 'white_gaussian',
        accel_sigma: 0.0277,
        gyro_sigma: 0.00062,
        gps_sigma: 2.12,
        accel_noise_density: 0.00392,
        gyro_noise_density: 0.0000873,
      },
      frame: {
        accel: 'vehicle',
        x: 'forward',
        y: 'left',
        theta: 'counter-clockwise from x axis',
      },
      units: { position: 'm', velocity: 'm/s', angle: 'rad', time: 's' },
    },
    options: {
      filter: {
        type: filterType,
        cutoff_hz: 5,
        window: 5,
      },
      max_iterations: 20,
    },
    imu: {
      t: imuT,
      ax,
      ay,
      gyro,
      ax_used: axUsed,
      ay_used: ayUsed,
      gyro_used: gyroUsed,
      ax_true: axTrue,
      ay_true: ayTrue,
      gyro_true: gyroTrue,
    },
    gps: { t: gpsT, x: gpsX, y: gpsY },
    truth: withTruth
      ? { t: gpsT, x: trueX, y: trueY, theta: trueTheta }
      : null,
    initial: {
      theta: trueTheta[0] || 0,
      vx: 4.8,
      vy: 4.8,
      x: gpsX[0] || 0,
      y: gpsY[0] || 0,
      gps_used: Math.min(9, K),
    },
    intervals,
    iterations,
    converged,
    restart,
    estimate: {
      t: gpsT,
      x: last.x,
      y: last.y,
      vx: new Array(K).fill(4.8),
      vy: new Array(K).fill(4.8),
      theta: last.theta,
      sigma_x: new Array(K).fill(0.35),
      sigma_y: new Array(K).fill(0.35),
    },
    imu_only: { t: gpsT, x: imuOnlyX, y: imuOnlyY },
    errors: withTruth
      ? {
          t: gpsT,
          fused: new Array(K).fill(fusedRmse * 0.9),
          gps_only: new Array(K).fill(gpsRmse * 0.9),
          imu_only: new Array(K).fill(imuRmse * 0.9),
        }
      : null,
    metrics: withTruth
      ? {
          fused: { rmse: fusedRmse, mean: fusedRmse * 0.85, max: fusedRmse * 1.8 },
          gps_only: { rmse: gpsRmse, mean: gpsRmse * 0.88, max: gpsRmse * 2.1 },
          imu_only: { rmse: imuRmse, mean: imuRmse * 0.8, max: imuRmse * 2.4 },
        }
      : null,
  };
}
