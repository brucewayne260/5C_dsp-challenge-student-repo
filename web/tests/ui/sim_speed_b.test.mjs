// Stage 3 Part B Section 6 Point 6: STANDALONE browser speed benchmark with everything on (MUST run alone).
// Measures until curves are DRAWN (rAF flush settled) on a visible, foregrounded page, plus logs all raw values.
// Also measures planner's requested user case: IMU offset on without estimate_offset (4-heading restart per change).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_URL,
  TEST_PORT,
  delay,
  launchBrowser,
  startServer,
  waitForMatlabReady,
} from './cdp_helper.mjs';

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarize(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return {
    n: s.length,
    min: Number((s[0] || 0).toFixed(2)),
    median: Number(pct(s, 50).toFixed(2)),
    p95: Number(pct(s, 95).toFixed(2)),
    max: Number((s[s.length - 1] || 0).toFixed(2)),
  };
}

async function measureDraggedSliderSteps(browser, count, { pauseBetweenMs = 0, stepTimeoutMs = 15000, label = 'slider' } = {}) {
  await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
  assert.equal(await browser.evalJs(`document.visibilityState`), 'visible', `${label}: expected visible Edge page`);
  const dragTrack = await browser.evalJs(`(() => {
    const s = document.querySelector('#sim-gps_sigma').closest('.sim-inputs').querySelector('input[type="range"]');
    s.scrollIntoView({ block: 'center' });
    const r = s.getBoundingClientRect();
    window.__simSliderTrack = s;
    return { left: r.left + 12, right: r.right - 12, y: r.top + r.height / 2 };
  })()`);
  await delay(100);
  await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragTrack.left, y: dragTrack.y }, browser.sessionId);
  await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragTrack.left, y: dragTrack.y, button: 'left', clickCount: 1 }, browser.sessionId);
  await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 20000, 15);

  const rawPending = [];
  const rawDrawn = [];
  const throttled = [];
  for (let i = 0; i < count; i++) {
    const frac = i % 2 === 0 ? 0.32 + (i % 15) * 0.02 : 0.88 - (i % 15) * 0.02;
    const targetX = dragTrack.left + frac * (dragTrack.right - dragTrack.left);
    await browser.evalJs(`(() => {
      const cardBox = document.querySelector('.sim-cards');
      const slider = window.__simSliderTrack;
      window.__stepMeasure = new Promise((resolve, reject) => {
        let t0 = 0;
        let gotInput = false;
        const failTimer = setTimeout(() => {
          obs.disconnect();
          slider.removeEventListener('input', onInp);
          reject(new Error('${label} timeout at i=${i}, gotInput=' + gotInput));
        }, ${stepTimeoutMs});
        const obs = new MutationObserver(() => {
          if (gotInput && cardBox.dataset.failed === 'true') {
            obs.disconnect();
            clearTimeout(failTimer);
            reject(new Error('${label} failed at i=${i}: ' + (document.querySelector('.sim-failure')?.textContent || 'unknown error')));
            return;
          }
          if (gotInput && cardBox.dataset.pending === 'false') {
            const dtPending = performance.now() - t0;
            obs.disconnect();
            let settled = false;
            const throttleTimer = setTimeout(() => {
              if (!settled) {
                settled = true;
                clearTimeout(failTimer);
                resolve({ dtPending, dtDrawn: performance.now() - t0, throttled: true });
              }
            }, 600);
            requestAnimationFrame(() => {
              setTimeout(() => {
                if (!settled) {
                  settled = true;
                  clearTimeout(throttleTimer);
                  clearTimeout(failTimer);
                  resolve({ dtPending, dtDrawn: performance.now() - t0, throttled: false });
                }
              }, 0);
            });
          }
        });
        function onInp() {
          t0 = performance.now();
          gotInput = true;
          slider.removeEventListener('input', onInp);
          obs.observe(cardBox, { attributes: true, attributeFilter: ['data-pending', 'data-failed'] });
          if (cardBox.dataset.pending !== 'true') {
            obs.disconnect();
            clearTimeout(failTimer);
            resolve(null);
          }
        }
        slider.addEventListener('input', onInp);
      });
    })()`);
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: targetX, y: dragTrack.y, button: 'left', buttons: 1 }, browser.sessionId);
    const res = await browser.evalJs(`window.__stepMeasure`);
    if (res !== null) {
      const dp = Number(res.dtPending.toFixed(1));
      const dd = Number(res.dtDrawn.toFixed(1));
      rawPending.push(dp);
      rawDrawn.push(dd);
      if (res.throttled) throttled.push({ i, dtPending: dp, dtDrawn: dd });
    }
    if (pauseBetweenMs > 0) await delay(pauseBetweenMs);
    if ((i + 1) % 20 === 0) process.stderr.write(`  [speed-b] ${label} ${i + 1}/${count} (throttled=${throttled.length})\n`);
  }
  await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragTrack.left, y: dragTrack.y, button: 'left', clickCount: 1 }, browser.sessionId);
  return { rawPending, rawDrawn, throttled, pendingStats: summarize(rawPending), drawnStats: summarize(rawDrawn) };
}

const ALL_ON_QS = 'offset_ax=15&offset_ay=-10&offset_gyro=0.25&gap_start_s=20&gap_length_s=15&wrong_share=10&wrong_min_m=15&wrong_max_m=40&estimate_offset=on&huber=on&huber_limit=2.5';
const NO_REMEDY_QS = 'offset_ax=15&offset_ay=-10&offset_gyro=0.25&estimate_offset=off&huber=off';
const UNTHROTTLE_ARGS = [
  '--disable-extensions',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--disable-features=CalculateNativeWinOcclusion',
];

test('Stage 3 Part B Speed 1: Everything ON (Section 6 Point 2 profile) standalone curves-drawn benchmark', async () => {
  const server = await startServer({ noMatlab: false, port: TEST_PORT });
  const browser = await launchBrowser({ headless: true, extraArgs: UNTHROTTLE_ARGS });
  try {
    console.log(`# Script: web/tests/ui/sim_speed_b.test.mjs | UNTHROTTLE_ARGS: ${JSON.stringify(UNTHROTTLE_ARGS)} | launchArgs: ${JSON.stringify(browser.launchArgs)}`);
    await waitForMatlabReady(BASE_URL, 90000);
    await browser.setViewport(1440, 900);
    await browser.setReducedMotion(false);
    await browser.navigate(`${BASE_URL}/mo-phong?${ALL_ON_QS}`);
    await browser.waitFor(
      `document.querySelector('.sim-cards')?.dataset?.pending === 'false' && ` +
      `!document.querySelector('.sd-chart7')?.hidden`,
      35000,
    );
    await delay(1200);

    const vis = await browser.evalJs(`document.visibilityState`);
    console.log(`# Part B All-ON document.visibilityState = ${vis}`);
    assert.equal(vis, 'visible', 'Expected visible Edge page during Part B speed benchmark');

    // Warm up 2 slider runs
    for (const wPos of [520, 480]) {
      await browser.evalJs(`(() => {
        const s = document.querySelector('#sim-gps_sigma').closest('.sim-inputs').querySelector('input[type="range"]');
        s.value = '${wPos}';
        s.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000, 15);
    }
    console.log('# Part B All-ON warmup done, starting 60 slider drags');

    // 1. 60 slider drags -> curves drawn
    const step1 = await measureDraggedSliderSteps(browser, 60, { label: 'all-on-slider' });
    assert.equal(step1.rawDrawn.length, 60, `Expected 60 drags, got ${step1.rawDrawn.length}`);
    console.log(`# Part B throttled refreshes (>600ms rAF): ${step1.throttled.length} ${JSON.stringify(step1.throttled)}`);
    console.log(`# Part B 60 drags pending->false (ms): ${JSON.stringify(step1.pendingStats)}`);
    console.log(`# Part B 60 drags -> curves drawn (ms): ${JSON.stringify(step1.drawnStats)}`);
    console.log(`# Part B raw 60 pending->false (ms): ${JSON.stringify(step1.rawPending)}`);
    console.log(`# Part B raw 60 curves drawn (ms): ${JSON.stringify(step1.rawDrawn)}`);

    // 2. 10 s playback with all 7 charts + gap/wrong visuals visible -> >= 50 fps median
    await browser.navigate(`${BASE_URL}/mo-phong?${ALL_ON_QS}`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 25000);
    await delay(1000);
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
    await browser.evalJs(`document.querySelector('.sim-main').scrollIntoView()`);
    await delay(100);
    const playBox = await browser.evalJs(`(() => {
      const btn = [...document.querySelectorAll('.sim-playback button')].find(b => b.textContent.trim() === 'Phát');
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await browser.evalJs(`(() => {
      window.__pb = { deltas: [], prev: null, tStart: performance.now(), done: false };
      const select = document.querySelector('.sim-playback select');
      select.value = '1';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      function step(ts) {
        if (window.__pb.prev !== null) window.__pb.deltas.push(ts - window.__pb.prev);
        window.__pb.prev = ts;
        if (ts - window.__pb.tStart < 10000) requestAnimationFrame(step);
        else {
          const stopBtn = [...document.querySelectorAll('.sim-playback button')].find(b => b.textContent.trim() === 'Dừng');
          if (stopBtn) stopBtn.click();
          window.__pb.done = true;
        }
      }
      requestAnimationFrame(step);
    })()`);
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: playBox.x, y: playBox.y, button: 'left', clickCount: 1 }, browser.sessionId);
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: playBox.x, y: playBox.y, button: 'left', clickCount: 1 }, browser.sessionId);
    const pbDeadline = Date.now() + 20000;
    while (Date.now() < pbDeadline) {
      if (await browser.evalJs(`Boolean(window.__pb && window.__pb.done)`)) break;
      await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
      await delay(500);
    }
    const pbState = await browser.evalJs(`window.__pb`);
    assert.equal(pbState?.done, true, 'Part B playback did not finish within 20s');
    const pbSorted = [...pbState.deltas].sort((a, b) => a - b);
    const medDelta = pct(pbSorted, 50);
    const medFps = 1000 / medDelta;
    console.log(`# Part B 10s playback: frames=${pbSorted.length}, medianDelta=${medDelta.toFixed(2)}ms (${medFps.toFixed(1)} fps), p95Delta=${pct(pbSorted, 95).toFixed(2)}ms`);

    // 3. 5 s continuous drag -> max UI frame pause < 100 ms
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
    const sliderBox = await browser.evalJs(`(() => {
      const s = document.querySelector('#sim-gps_sigma').closest('.sim-inputs').querySelector('input[type="range"]');
      s.scrollIntoView({ block: 'center' });
      const r = s.getBoundingClientRect();
      return { left: r.left + 20, right: r.right - 20, y: r.top + r.height / 2 };
    })()`);
    await delay(100);
    await browser.evalJs(`(() => {
      window.__dragProbe = { rafDeltas: [], answerTimes: [], lastRaf: null, running: true };
      const p = window.__dragProbe;
      function tick(ts) {
        if (p.lastRaf !== null) p.rafDeltas.push(ts - p.lastRaf);
        p.lastRaf = ts;
        if (p.running) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
      const cardBox = document.querySelector('.sim-cards');
      const obsText = new MutationObserver(() => p.answerTimes.push(performance.now()));
      obsText.observe(cardBox, { childList: true, subtree: true, characterData: true });
      p.stopObs = () => obsText.disconnect();
    })()`);
    const dragStart = Date.now();
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sliderBox.left, y: sliderBox.y }, browser.sessionId);
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sliderBox.left, y: sliderBox.y, button: 'left', clickCount: 1 }, browser.sessionId);
    let stepIdx = 0;
    while (Date.now() - dragStart < 5000) {
      const frac = 0.2 + 0.6 * (0.5 + 0.5 * Math.sin(stepIdx * 0.25));
      const x = sliderBox.left + frac * (sliderBox.right - sliderBox.left);
      await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: sliderBox.y, button: 'left', buttons: 1 }, browser.sessionId);
      if (stepIdx % 40 === 0) await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
      stepIdx += 1;
      await delay(25);
    }
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: (sliderBox.left + sliderBox.right) / 2, y: sliderBox.y, button: 'left', clickCount: 1 }, browser.sessionId);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000, 20);
    const dragProbe = await browser.evalJs(`(() => {
      const p = window.__dragProbe;
      p.running = false;
      p.stopObs();
      return { rafDeltas: p.rafDeltas, answerCount: p.answerTimes.length, vis: document.visibilityState };
    })()`);
    const maxRafPause = Math.max(...dragProbe.rafDeltas);
    console.log(`# Part B 5s drag (vis=${dragProbe.vis}): maxRafPause=${maxRafPause.toFixed(2)}ms (<100ms), cardUpdates=${dragProbe.answerCount}`);

    // 4. 20 drags during active 50-seed GPS sweep (all faults + remedies on)
    await browser.evalJs(`(() => {
      const sw = document.querySelector('.sim-sweep');
      const selects = sw.querySelectorAll('select');
      selects[0].value = 'gps';
      selects[1].value = '50';
      [...sw.querySelectorAll('button')].find(b => b.textContent.trim() === 'Tính đường sai số').click();
    })()`);
    await browser.waitFor(`document.querySelector('.sim-sweep progress') && !document.querySelector('.sim-sweep progress').hidden`, 10000);
    await delay(400);
    const sweepRes = await measureDraggedSliderSteps(browser, 20, { pauseBetweenMs: 80, stepTimeoutMs: 15000, label: 'all-on-sweep' });
    await browser.evalJs(`[...document.querySelectorAll('.sim-sweep button')].find(b => b.textContent.trim() === 'Dừng')?.click()`);
    await delay(500);
    console.log(`# Part B sweep throttled (>600ms rAF): ${sweepRes.throttled.length} ${JSON.stringify(sweepRes.throttled)}`);
    console.log(`# Part B 20 sweep drags pending->false (ms): ${JSON.stringify(sweepRes.pendingStats)}`);
    console.log(`# Part B 20 sweep drags -> curves drawn (ms): ${JSON.stringify(sweepRes.drawnStats)}`);
    console.log(`# Part B raw 20 sweep pending->false (ms): ${JSON.stringify(sweepRes.rawPending)}`);
    console.log(`# Part B raw 20 sweep curves drawn (ms): ${JSON.stringify(sweepRes.rawDrawn)}`);

    // Evaluate all assertions AFTER logging everything cleanly
    assert.equal(step1.throttled.length, 0, `Detected throttled frames in 60 drags: ${JSON.stringify(step1.throttled)}`);
    assert.ok(step1.drawnStats.median < 200, `Part B 60 drags curves-drawn median ${step1.drawnStats.median} ms >= 200 ms`);
    assert.ok(step1.drawnStats.p95 < 400, `Part B 60 drags curves-drawn p95 ${step1.drawnStats.p95} ms >= 400 ms`);
    assert.ok(medFps >= 50, `Part B playback median FPS ${medFps.toFixed(1)} < 50 fps`);
    assert.ok(maxRafPause < 100, `Part B 5s drag longest UI pause ${maxRafPause.toFixed(2)} ms >= 100 ms`);
    assert.equal(sweepRes.throttled.length, 0, `Sweep detected throttled frames`);
    assert.ok(sweepRes.drawnStats.median < 400, `Part B sweep median ${sweepRes.drawnStats.median} ms >= 400 ms`);
    assert.ok(sweepRes.drawnStats.p95 < 1200, `Part B sweep p95 ${sweepRes.drawnStats.p95} ms >= 1200 ms`);

    assert.deepEqual(browser.consoleErrors, []);
    assert.deepEqual(browser.pageExceptions, []);
  } finally {
    await browser.close();
    await server.stop();
  }
});

test('Stage 3 Part B User Case (Non-gating): IMU offset ON with NO remedy (triggers 4-heading restart per drag)', async () => {
  const server = await startServer({ noMatlab: false, port: TEST_PORT });
  const browser = await launchBrowser({ headless: true, extraArgs: UNTHROTTLE_ARGS });
  try {
    await waitForMatlabReady(BASE_URL, 90000);
    await browser.setViewport(1440, 900);
    await browser.setReducedMotion(false);
    await browser.navigate(`${BASE_URL}/mo-phong?${NO_REMEDY_QS}`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 30000);
    await delay(800);

    // Warm up 1 drag
    await browser.evalJs(`(() => {
      const s = document.querySelector('#sim-gps_sigma').closest('.sim-inputs').querySelector('input[type="range"]');
      s.value = '510';
      s.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000, 15);

    const res4 = await measureDraggedSliderSteps(browser, 20, { pauseBetweenMs: 40, stepTimeoutMs: 15000, label: 'offset-no-remedy' });
    const notice = await browser.evalJs(`document.querySelector('.sim-notice')?.textContent?.trim() || ''`);
    console.log(`# Non-gating 4-heading case notice: ${JSON.stringify(notice)}`);
    console.log(`# Non-gating 4-heading throttled (>600ms rAF): ${res4.throttled.length}`);
    console.log(`# Non-gating 4-heading 20 drags pending->false (ms): ${JSON.stringify(res4.pendingStats)}`);
    console.log(`# Non-gating 4-heading 20 drags -> curves drawn (ms): ${JSON.stringify(res4.drawnStats)}`);
    console.log(`# Non-gating 4-heading raw 20 pending->false (ms): ${JSON.stringify(res4.rawPending)}`);
    console.log(`# Non-gating 4-heading raw 20 curves drawn (ms): ${JSON.stringify(res4.rawDrawn)}`);
    assert.equal(res4.rawDrawn.length, 20);

    // Non-gating 4-heading case during active 50-seed GPS noise sweep (10 drags)
    await browser.evalJs(`(() => {
      const sw = document.querySelector('.sim-sweep');
      const selects = sw.querySelectorAll('select');
      selects[0].value = 'gps';
      selects[1].value = '50';
      [...sw.querySelectorAll('button')].find(b => b.textContent.trim() === 'Tính đường sai số').click();
    })()`);
    await browser.waitFor(`document.querySelector('.sim-sweep progress') && !document.querySelector('.sim-sweep progress').hidden`, 10000);
    await delay(400);
    const res4Sweep = await measureDraggedSliderSteps(browser, 10, { pauseBetweenMs: 80, stepTimeoutMs: 15000, label: 'offset-no-remedy-sweep' });
    await browser.evalJs(`[...document.querySelectorAll('.sim-sweep button')].find(b => b.textContent.trim() === 'Dừng')?.click()`);
    await delay(500);
    console.log(`# Non-gating 4-heading sweep throttled (>600ms rAF): ${res4Sweep.throttled.length}`);
    console.log(`# Non-gating 4-heading 10 sweep drags pending->false (ms): ${JSON.stringify(res4Sweep.pendingStats)}`);
    console.log(`# Non-gating 4-heading 10 sweep drags -> curves drawn (ms): ${JSON.stringify(res4Sweep.drawnStats)}`);
    console.log(`# Non-gating 4-heading raw 10 sweep pending->false (ms): ${JSON.stringify(res4Sweep.rawPending)}`);
    console.log(`# Non-gating 4-heading raw 10 sweep curves drawn (ms): ${JSON.stringify(res4Sweep.rawDrawn)}`);

    assert.equal(res4.throttled.length, 0);
    assert.deepEqual(browser.consoleErrors, []);
    assert.deepEqual(browser.pageExceptions, []);
  } finally {
    await browser.close();
    await server.stop();
  }
});
