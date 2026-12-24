// Main entry point for Stage 3 Part D (3D Simulation) drawing module.
// Follows plan-simulation-3d.md sections 4, 5, 6, 7:
//   createViews3d({ space, map, charts })
//   views.setRun(data, fusion | null, { stale, fusionState, pinned, keepTime })
//   views.setHeightScale(1 | 2 | 5 | 'auto')
//   views.time; views.setTime(t); views.play(speed); views.pause(); views.onTime(cb); views.destroy()

import { computeBounds3D, get3DDuration, createClock } from './core3d.js';
import { isElementVisible } from '../draw/canvas.js';
import { createView3DReal } from './view3d-real.js';
import { createMap2DFor3D } from './map2d-3d.js';
import { createCharts3D } from './charts3d.js';

export function createViews3d({ space, map, charts }) {
  let currentData = null;
  let currentFusion = null;
  let currentStale = false;
  let currentFusionState = 'none';
  let pinnedRuns = [];
  let cachedBounds = null;
  let duration = 60;
  let dataSerial = 0;
  let fusionSerial = 0;

  let dirty = false;
  let rafId = null;
  let destroyed = false;
  const timeListeners = new Set();

  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function pinnedDiffers(nextP, prevP) {
    if (nextP.length !== prevP.length) return true;
    for (let i = 0; i < nextP.length; i++) {
      if (
        nextP[i]?.title !== prevP[i]?.title ||
        nextP[i]?.data !== prevP[i]?.data ||
        nextP[i]?.fusion !== prevP[i]?.fusion
      ) {
        return true;
      }
    }
    return false;
  }

  function markDirty() {
    if (destroyed) return;
    dirty = true;
    if (rafId === null) rafId = requestAnimationFrame(flush);
  }

  const view3D = createView3DReal(space, { onDirty: markDirty });
  const mapView = createMap2DFor3D(map);
  const chartViews = createCharts3D(charts, { onDirty: markDirty });

  const clock = createClock({
    reducedMotion,
    onTick(t) {
      for (const cb of timeListeners) {
        try { cb(t); } catch { /* ignore */ }
      }
      markDirty();
    },
  });

  function flush() {
    rafId = null;
    if (destroyed || !dirty) return;
    dirty = false;
    if (!currentData) return;

    const payload = {
      data: currentData,
      fusion: currentFusion,
      stale: currentStale,
      fusionState: currentFusionState,
      pinned: pinnedRuns,
      bounds: cachedBounds,
      duration,
      time: clock.time,
      dataSerial,
      fusionSerial,
    };
    if (isElementVisible(space)) view3D.render(payload);
    if (isElementVisible(map)) mapView.render(payload);
    if (isElementVisible(charts)) chartViews.render(payload);
  }

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => markDirty()) : null;
  if (ro) {
    if (space) ro.observe(space);
    if (map) ro.observe(map);
    if (charts) ro.observe(charts);
  }

  return {
    get time() { return clock.time; },

    setRun(data, fusion = null, { stale = false, pinned = [], keepTime = true, fusionState = 'none' } = {}) {
      if (!data || destroyed) return;
      const nextPinned = Array.isArray(pinned) ? pinned : [];
      // Section 7.2: only pair a fusion with data of the same data_id
      const idsMismatch =
        fusion &&
        data.data_id !== undefined &&
        data.data_id !== null &&
        fusion.data_id !== undefined &&
        fusion.data_id !== null &&
        fusion.data_id !== data.data_id;
      const nextFusion = idsMismatch ? null : fusion || null;
      const nextStale = Boolean(stale);
      const nextFusionState = fusionState || 'none';

      if (data !== currentData || pinnedDiffers(nextPinned, pinnedRuns)) {
        dataSerial += 1;
      }
      if (nextFusion !== currentFusion || nextStale !== currentStale || nextFusionState !== currentFusionState) {
        fusionSerial += 1;
      }

      currentData = data;
      currentFusion = nextFusion;
      currentStale = nextStale;
      currentFusionState = nextFusionState;
      pinnedRuns = nextPinned;
      cachedBounds = computeBounds3D(currentData, currentFusion, pinnedRuns);
      duration = get3DDuration(currentData, currentFusion);
      clock.setDuration(duration, keepTime);
      markDirty();
    },

    setHeightScale(mode) {
      if (destroyed) return;
      view3D.setHeightScale(mode);
    },

    setTime(t) { clock.setTime(t); },
    play(speed = 1) { clock.play(speed); },
    pause() { clock.pause(); },
    step(dir = 1) { clock.step(dir); },
    onTime(cb) {
      if (typeof cb === 'function') timeListeners.add(cb);
      return () => timeListeners.delete(cb);
    },

    destroy() {
      destroyed = true;
      clock.destroy();
      if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
      if (ro) ro.disconnect();
      timeListeners.clear();
      view3D.destroy();
      mapView.destroy();
      chartViews.destroy();
    },
  };
}
