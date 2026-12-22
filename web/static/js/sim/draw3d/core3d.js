// Pure (no-DOM) math helpers for Stage 3 Part D (3D Simulation).
// Reuses existing exports of ../draw/core.js without modifying 2D behaviour.

import {
  interpolateAtTime,
  computeBounds2D,
  niceLogTicks,
} from '../draw/core.js';

export {
  niceStep,
  niceLinearTicks,
  niceLogTicks,
  makeScaleLinear,
  makeScaleLog,
  findIndexAtTime,
  interpolateAtTime,
  interpolateAngleAtTime,
  isInGap,
  project3D,
  fitProjection3D,
  VIEW_PRESETS_3D,
  createClock,
  formatNum,
  MPS2_TO_MG,
  RAD_TO_DEG,
} from '../draw/core.js';

/**
 * Compute horizontal (x, y) and vertical (z) bounds from 3D data + optional fusion + pinned,
 * deliberately excluding drifted imu_only so it may leave the frame.
 */
export function computeBounds3D(data, fusion = null, pinned = []) {
  const b2 = computeBounds2D(
    {
      truth: data?.truth,
      gps: data?.gps,
      estimate: fusion?.estimate,
    },
    (pinned || []).map((p) => ({ title: p?.title, run: { estimate: p?.fusion?.estimate || p?.data?.truth } })),
  );
  let minZ = Infinity;
  let maxZ = -Infinity;
  const pushZ = (zs) => {
    if (!Array.isArray(zs)) return;
    for (let i = 0; i < zs.length; i++) {
      const z = zs[i];
      if (Number.isFinite(z)) {
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
    }
  };
  pushZ(data?.truth?.z);
  pushZ(data?.gps?.z);
  pushZ(fusion?.estimate?.z);
  if (!Number.isFinite(minZ)) {
    minZ = 0;
    maxZ = 10;
  }
  const spanZ = Math.max(maxZ - minZ, 1);
  return {
    ...b2,
    minZ,
    maxZ,
    spanZ,
  };
}

/**
 * Height stretch factor for real-height 3D view (plan-simulation-3d.md section 7.6):
 * - 1x means 1 m up is as long as 1 m sideways.
 * - 'auto': smallest of [1, 2, 5, 10, 20, 50] such that spanZ * s >= 0.25 * spanH, never < 1.
 */
const AUTO_STRETCH_STEPS = [1, 2, 5, 10, 20, 50];

export function computeHeightStretch(spanH, spanZ, mode = 'auto') {
  if (mode === 1 || mode === '1' || mode === '1x') return 1;
  if (mode === 2 || mode === '2' || mode === '2x') return 2;
  if (mode === 5 || mode === '5' || mode === '5x') return 5;
  const h = Math.max(spanH || 100, 1e-6);
  const z = Math.max(spanZ || 0, 1e-6);
  const target = 0.25 * h;
  for (const s of AUTO_STRETCH_STEPS) {
    if (z * s >= target) return s;
  }
  return 50;
}

/**
 * Fit 3D projection for box nx in [-1, 1], ny in [-1, 1], nz in [0, zTop]
 * where 1 horizontal unit = halfH metres and 1 vertical unit = halfH / stretch metres,
 * so at stretch = 1, 1 m vertically equals 1 m horizontally.
 */
export function fitProjection3DHeight(W, H, yaw, pitch, zTop = 1, { left = 56, right = 18, top = 22, bottom = 16 } = {}) {
  const zMax = Math.max(0.05, Number.isFinite(zTop) ? zTop : 1);
  const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const zMid = zMax / 2;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const nx of [-1, 1]) {
    for (const ny of [-1, 1]) {
      for (const nz of [0, zMax]) {
        const x1 = cyaw * nx - syaw * ny;
        const y1 = syaw * nx + cyaw * ny;
        const z1 = nz - zMid;
        const px = x1;
        const py = -(z1 * cp - y1 * sp);
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }
  const availW = Math.max(20, W - left - right);
  const availH = Math.max(20, H - top - bottom);
  const scale = Math.min(availW / Math.max(1e-3, maxX - minX), availH / Math.max(1e-3, maxY - minY));
  const cx = left + availW / 2 - ((minX + maxX) / 2) * scale;
  const cy = top + availH / 2 - ((minY + maxY) / 2) * scale;
  return { yaw, pitch, cx, cy, scale, zMid, zMax };
}

export function project3DHeight(nx, ny, nz, view) {
  const cyaw = Math.cos(view.yaw), syaw = Math.sin(view.yaw);
  const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  const x1 = cyaw * nx - syaw * ny;
  const y1 = syaw * nx + cyaw * ny;
  const z1 = nz - view.zMid;
  return {
    x: view.cx + x1 * view.scale,
    y: view.cy - (z1 * cp - y1 * sp) * view.scale,
    depth: y1 * cp + z1 * sp,
  };
}

export function wrapDeg(deg) {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d === -180 && deg > 0) d = 180;
  return d;
}

/**
 * Compute wrapped heading error (estimate.yaw_deg - truth.yaw_deg) in degrees [-180, 180].
 * Both truth.yaw_deg and estimate.yaw_deg are continuous angles in degrees (plan-simulation-3d.md section 5).
 */
export function computeHeadingErrorDeg(truth, estimate) {
  if (!truth?.t || !Array.isArray(truth.yaw_deg) || !estimate?.t || !Array.isArray(estimate.yaw_deg)) return [];
  const n = Math.min(estimate.t.length, estimate.yaw_deg.length);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const tYaw = interpolateAtTime(truth.t, truth.yaw_deg, estimate.t[i]);
    out[i] = Number.isFinite(tYaw) && Number.isFinite(estimate.yaw_deg[i]) ? wrapDeg(estimate.yaw_deg[i] - tYaw) : null;
  }
  return out;
}

/**
 * Compute horizontal GPS position error hypot(gx - tx, gy - ty) at each GPS timestamp.
 */
export function computeGpsHorizError(truth, gps) {
  if (!truth?.t || !truth?.x || !truth?.y || !gps?.t || !gps?.x || !gps?.y) return [];
  const n = Math.min(gps.t.length, gps.x.length, gps.y.length);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const tx = interpolateAtTime(truth.t, truth.x, gps.t[i]);
    const ty = interpolateAtTime(truth.t, truth.y, gps.t[i]);
    out[i] = Number.isFinite(tx) && Number.isFinite(ty) ? Math.hypot(gps.x[i] - tx, gps.y[i] - ty) : null;
  }
  return out;
}

/**
 * Return exact 1-second node truth (data.nodes.t + data.nodes.truth) when available
 * so derived GPS and heading error series match exact scoring nodes; fall back to
 * reduced display data.truth when nodes are absent.
 */
export function getExactTruthSeries(data) {
  const nt = data?.nodes?.t;
  const ntr = data?.nodes?.truth;
  if (
    Array.isArray(nt) &&
    nt.length > 0 &&
    ntr &&
    Array.isArray(ntr.x) &&
    ntr.x.length === nt.length &&
    Array.isArray(ntr.y) &&
    ntr.y.length === nt.length &&
    Array.isArray(ntr.yaw_deg) &&
    ntr.yaw_deg.length === nt.length
  ) {
    return { t: nt, x: ntr.x, y: ntr.y, z: ntr.z, yaw_deg: ntr.yaw_deg };
  }
  return data?.truth || null;
}

/**
 * Compute full Chart 1 vertical range (metres) fitting all drawn GPS and fusion
 * horizontal errors with 15% headroom and no silent upper cap.
 */
export function computeErrMax(gpsH, fusionH) {
  let yMax = 1;
  if (Array.isArray(gpsH)) {
    for (let i = 0; i < gpsH.length; i++) {
      const v = gpsH[i];
      if (Number.isFinite(v) && v > yMax) yMax = v;
    }
  }
  if (Array.isArray(fusionH)) {
    for (let i = 0; i < fusionH.length; i++) {
      const v = fusionH[i];
      if (Number.isFinite(v) && v > yMax) yMax = v;
    }
  }
  return yMax * 1.15;
}

/**
 * Compute logarithmic axis tick specification for Chart 1 covering all positive
 * finite GPS and fusion errors without cutting off large values.
 */
export function computeErrLogSpec(gpsH, fusionH) {
  let lo = Infinity;
  let hi = 1;
  const scan = (arr) => {
    if (!Array.isArray(arr)) return;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (Number.isFinite(v)) {
        if (v > 0 && v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
  };
  scan(gpsH);
  scan(fusionH);
  const minPos = Number.isFinite(lo) ? Math.max(1e-2, Math.min(0.1, lo)) : 0.01;
  return niceLogTicks(minPos, hi);
}

export function computeZRange(data, fusion = null) {
  let lo = Infinity;
  let hi = -Infinity;
  const push = (arr) => {
    if (!Array.isArray(arr)) return;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (Number.isFinite(v)) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
  };
  push(data?.truth?.z);
  push(data?.gps?.z);
  push(fusion?.estimate?.z);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = data?.height?.min ?? 0;
    hi = data?.height?.max ?? 10;
  }
  const span = Math.max(hi - lo, 2);
  const pad = span * 0.12;
  return { lo: lo - pad, hi: hi + pad };
}

export function medianStep(tArr) {
  if (!Array.isArray(tArr) || tArr.length < 2) return Infinity;
  const diffs = [];
  for (let i = 1; i < tArr.length; i++) {
    const d = tArr[i] - tArr[i - 1];
    if (Number.isFinite(d) && d > 0) diffs.push(d);
  }
  if (diffs.length === 0) return Infinity;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

export function get3DDuration(data, fusion = null) {
  const candidates = [data?.truth?.t, data?.signals?.t, fusion?.estimate?.t, data?.gps?.t];
  for (const arr of candidates) {
    if (Array.isArray(arr) && arr.length > 0) {
      const last = arr[arr.length - 1];
      if (Number.isFinite(last) && last > 0) return last;
    }
  }
  return 60;
}

export function fusionStateLabel(fusionState) {
  if (fusionState === 'solving') return 'đang kết hợp';
  if (fusionState === 'unavailable') return 'Máy này không có GTSAM nên không kết hợp được';
  return 'chưa có kết quả kết hợp';
}

export function offsetReasonLabel(reason) {
  if (reason === 'not_saved') return 'Không có trong dữ liệu tuần 2.';
  if (reason === 'not_estimated') return 'Không bật ước lượng độ lệch ở lần chạy này.';
  return 'Không có dữ liệu độ lệch.';
}
