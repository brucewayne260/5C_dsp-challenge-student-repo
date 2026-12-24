// Main entry point for Stage 3 Simulation drawing module (plan-simulation.md A5).
// Exports createViews({ map, space, charts }).

import { computeBounds2D, getRunDuration, createClock } from './core.js';
import { isElementVisible } from './canvas.js';
import { createMap2D } from './map2d.js';
import { createView3D } from './view3d.js';
import { createCharts } from './charts.js';

export function createViews({ map, space, charts }) {
  let currentRun = null;
  let pinnedRuns = [];
  let cachedBounds = null;
  let duration = 60;
  let noiseLevels = null;
  let noiseVary = 'gps';
  let runSerial = 0;
  let noiseSerial = 0;

  let dirty = false;
  let rafId = null;
  let destroyed = false;
  const timeListeners = new Set();

  function pinnedDiffers(nextPinned, prevPinned) {
    if (nextPinned.length !== prevPinned.length) return true;
    for (let i = 0; i < nextPinned.length; i++) {
      if (nextPinned[i]?.run !== prevPinned[i]?.run || nextPinned[i]?.title !== prevPinned[i]?.title) {
        return true;
      }
    }
    return false;
  }

  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function markDirty() {
    if (destroyed) return;
    dirty = true;
    if (rafId === null) {
      rafId = requestAnimationFrame(flush);
    }
  }

  const mapView = createMap2D(map, { onDirty: markDirty });
  const view3D = createView3D(space, { onDirty: markDirty });
  const chartViews = createCharts(charts, { onDirty: markDirty });

  const clock = createClock({
    reducedMotion,
    onTick(t) {
      for (const cb of timeListeners) {
        try { cb(t); } catch { /* ignore listener errors */ }
      }
      markDirty();
    },
  });

  function flush() {
    rafId = null;
    if (destroyed || !dirty) return;
    dirty = false;
    if (!currentRun) return;

    const payload = {
      run: currentRun,
      runSerial,
      pinned: pinnedRuns,
      bounds: cachedBounds,
      duration,
      time: clock.time,
      noiseLevels,
      noiseVary,
      noiseSerial,
    };

    if (isElementVisible(map)) mapView.render(payload);
    if (isElementVisible(space)) view3D.render(payload);
    if (isElementVisible(charts)) chartViews.render(payload);
  }

  // Watch container size & visibility changes (handles mobile tabs smoothly)
  const ro =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => markDirty())
      : null;
  if (ro) {
    if (map) ro.observe(map);
    if (space) ro.observe(space);
    if (charts) ro.observe(charts);
  }

  return {
    get time() {
      return clock.time;
    },

    setRun(run, { pinned = [], keepTime = true } = {}) {
      if (!run || destroyed) return;
      const nextPinned = Array.isArray(pinned) ? pinned : [];
      const changed = run !== currentRun || pinnedDiffers(nextPinned, pinnedRuns);
      if (changed) runSerial += 1;
      currentRun = run;
      pinnedRuns = nextPinned;
      cachedBounds = computeBounds2D(run, pinnedRuns);
      duration = getRunDuration(run);
      clock.setDuration(duration, keepTime);
      markDirty();
    },

    setNoiseCurve(levels, vary = 'gps') {
      const nextLevels = Array.isArray(levels) ? levels : null;
      const nextVary = vary || 'gps';
      if (nextLevels !== noiseLevels || nextVary !== noiseVary) {
        noiseSerial += 1;
      }
      noiseLevels = nextLevels;
      noiseVary = nextVary;
      markDirty();
    },

    setTime(t) {
      clock.setTime(t);
    },

    play(speed = 1) {
      clock.play(speed);
    },

    pause() {
      clock.pause();
    },

    step(dir = 1) {
      clock.step(dir);
    },

    onTime(callback) {
      if (typeof callback === 'function') {
        timeListeners.add(callback);
      }
      return () => timeListeners.delete(callback);
    },

    destroy() {
      destroyed = true;
      clock.destroy();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (ro) ro.disconnect();
      timeListeners.clear();
      mapView.destroy();
      view3D.destroy();
      chartViews.destroy();
    },
  };
}
