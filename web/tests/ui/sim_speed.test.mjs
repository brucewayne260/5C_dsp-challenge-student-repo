// Stage 3 Part A Item 4: Standalone browser speed benchmark with MATLAB ready (MUST run alone).
// Covers: 60 slider changes (<200ms med, <400ms p95), 10s playback fps (>=50 fps),
// 5s continuous slider drag pause (<100ms UI pause + result cadence with visible page),
// and slider latency during active noise sweep (<0.4s med, <1.2s p95).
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

/**
 * Drive `count` real CDP mouse drags along the #sim-gps_sigma slider track while foregrounded
 * and measure both pending->false and completed curve-render/paint timing (rAF(flush) + frame settle).
 */
async function measureDraggedSliderSteps(browser, count, { pauseBetweenMs = 0, stepTimeoutMs = 10000, label = 'slider' } = {}) {
  await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
  assert.equal(await browser.evalJs(`document.visibilityState`), 'visible', `${label}: expected visible Edge page before slider test`);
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
  await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000, 15);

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
        let gotFalse = false;
        const failTimer = setTimeout(() => {
          obs.disconnect();
          slider.removeEventListener('input', onInp);
          reject(new Error('${label} timeout at i=${i}, gotInput=' + gotInput + ', gotFalse=' + gotFalse));
        }, ${stepTimeoutMs});
        const obs = new MutationObserver(() => {
          if (gotInput && cardBox.dataset.pending === 'false') {
            gotFalse = true;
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
            // views.setRun queues rAF(flush) synchronously inside show(), before our observer queues this rAF;
            // setTimeout(0) resolves only after flush() has painted all new curves in that frame.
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
    if ((i + 1) % 20 === 0) process.stderr.write(`  [speed] ${label} ${i + 1}/${count} (throttled=${throttled.length})\n`);
  }
  await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragTrack.left, y: dragTrack.y, button: 'left', clickCount: 1 }, browser.sessionId);
  return { rawPending, rawDrawn, throttled, pendingStats: summarize(rawPending), drawnStats: summarize(rawDrawn) };
}

const UNTHROTTLE_ARGS = [
  '--disable-extensions',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--disable-features=CalculateNativeWinOcclusion',
];

test('Stage 3 Part A Item 4: Browser speed measurements with MATLAB ready (run alone)', async () => {
  const server = await startServer({ noMatlab: false, port: TEST_PORT });
  const browser = await launchBrowser({ headless: true, extraArgs: UNTHROTTLE_ARGS });
  try {
    console.log(`# Script: web/tests/ui/sim_speed.test.mjs | UNTHROTTLE_ARGS: ${JSON.stringify(UNTHROTTLE_ARGS)} | launchArgs: ${JSON.stringify(browser.launchArgs)}`);
    await waitForMatlabReady(BASE_URL, 90000);
    await browser.setViewport(1440, 900);
    await browser.setReducedMotion(false);
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(
      `document.querySelector('.sim-cards')?.dataset?.pending === 'false' && ` +
      `document.querySelectorAll('.sim-charts canvas').length >= 6`,
      30000,
    );
    await delay(1200);

    const vis = await browser.evalJs(`document.visibilityState`);
    console.log(`# document.visibilityState = ${vis}`);
    assert.equal(vis, 'visible', 'Expected visible Edge page during speed benchmark');

    // Warm up 2 slider calls before timing 60 changes
    for (const wPos of [520, 480]) {
      await browser.evalJs(`(() => {
        const s = document.querySelector('#sim-gps_sigma').closest('.sim-inputs').querySelector('input[type="range"]');
        s.value = '${wPos}';
        s.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000, 15);
    }
    console.log('# Warmup done, starting 60 slider changes');

    // 1. 60 real CDP mouse slider drags -> wait until new curves are DRAWN after rAF flush
    const step1 = await measureDraggedSliderSteps(browser, 60, { label: 'slider' });
    assert.equal(step1.rawDrawn.length, 60, `Expected all 60 mouse slider changes to trigger runs, got ${step1.rawDrawn.length}`);
    console.log(`# throttled refreshes (>600ms rAF): ${step1.throttled.length} ${JSON.stringify(step1.throttled)}`);
    console.log(`# 60 slider drags pending->false (ms): ${JSON.stringify(step1.pendingStats)}`);
    console.log(`# 60 slider drags -> curves drawn (ms): ${JSON.stringify(step1.drawnStats)}`);
    console.log(`# raw 60 pending->false (ms): ${JSON.stringify(step1.rawPending)}`);
    console.log(`# raw 60 curves drawn (ms): ${JSON.stringify(step1.rawDrawn)}`);
    assert.ok(step1.drawnStats.median < 200, `Curves-drawn median ${step1.drawnStats.median} ms >= 200 ms`);
    assert.ok(step1.drawnStats.p95 < 400, `Curves-drawn p95 ${step1.drawnStats.p95} ms >= 400 ms`);

    // Reset back to baseline before playback & drag tests
    await browser.evalJs(`[...document.querySelectorAll('.sim-controls button')].find(b => b.textContent.trim() === 'Về mặc định').click()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000, 20);
    await delay(1200);

    // 2. 10 s playback with all charts visible at 1440 px -> >= 50 fps median
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
    await browser.evalJs(`document.querySelector('.sim-main').scrollIntoView()`);
    await delay(100);
    process.stderr.write('  [speed] starting 10s playback\n');
    const playBox = await browser.evalJs(`(() => {
      const btn = [...document.querySelectorAll('.sim-playback button')].find(b => b.textContent.trim() === 'Phát');
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await browser.evalJs(`(() => {
      window.__pb = { deltas: [], prev: null, tStart: performance.now(), done: false, err: null };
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
      const done = await browser.evalJs(`Boolean(window.__pb && window.__pb.done)`);
      if (done) break;
      await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
      await delay(500);
    }
    const pbState = await browser.evalJs(`window.__pb`);
    assert.equal(pbState?.done, true, `Playback did not finish within 20s: frames=${pbState?.deltas?.length}, elapsed=${pbState ? (pbState.prev - pbState.tStart).toFixed(0) : 0}ms`);
    const playbackStats = pbState.deltas;
    const pbSorted = [...playbackStats].sort((a, b) => a - b);
    const medDelta = pct(pbSorted, 50);
    const p95Delta = pct(pbSorted, 95);
    const medFps = 1000 / medDelta;
    console.log(`# 10s playback: frames=${pbSorted.length}, medianDelta=${medDelta.toFixed(2)}ms (${medFps.toFixed(1)} fps), p95Delta=${p95Delta.toFixed(2)}ms, maxDelta=${pbSorted.at(-1).toFixed(2)}ms`);
    assert.ok(medFps >= 50, `Playback median FPS ${medFps.toFixed(1)} < 50 fps`);

    // 3. 5 s continuous slider drag on visible page -> max UI frame pause < 100 ms + answer rate probe
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
    assert.equal(await browser.evalJs(`document.visibilityState`), 'visible', 'Expected visible Edge page before 5s drag');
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
      const obs = new MutationObserver(() => {
        if (cardBox.dataset.pending === 'true' || cardBox.dataset.pending === 'false') {
          p.answerTimes.push({ t: performance.now(), text: document.querySelector('.sim-card .sim-number')?.textContent || '' });
        }
      });
      // Record every text mutation on first RMSE card during the 5s drag
      const obsText = new MutationObserver(() => {
        p.answerTimes.push(performance.now());
      });
      obsText.observe(cardBox, { childList: true, subtree: true, characterData: true });
      p.stopObs = () => { obs.disconnect(); obsText.disconnect(); };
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
      return { rafDeltas: p.rafDeltas, answerTimes: p.answerTimes, vis: document.visibilityState };
    })()`);
    const maxRafPause = Math.max(...dragProbe.rafDeltas);
    const ansGaps = [];
    for (let i = 1; i < dragProbe.answerTimes.length; i++) {
      ansGaps.push(dragProbe.answerTimes[i] - dragProbe.answerTimes[i - 1]);
    }
    const maxAnsGap = ansGaps.length ? Math.max(...ansGaps) : 0;
    const answersPerSec = (dragProbe.answerTimes.length / 5.0);
    console.log(
      `# 5s drag (vis=${dragProbe.vis}): maxRafPause=${maxRafPause.toFixed(2)}ms (<100ms), ` +
      `cardUpdates=${dragProbe.answerTimes.length} (${answersPerSec.toFixed(2)}/s), maxAnswerGap=${maxAnsGap.toFixed(1)}ms`
    );
    assert.ok(maxRafPause < 100, `Longest UI frame pause while dragging ${maxRafPause.toFixed(2)} ms >= 100 ms`);

    // 4. Slider responsiveness while 50-seed GPS noise sweep is active (20 changes -> med < 400ms, p95 < 1200ms)
    await browser.evalJs(`(() => {
      const sw = document.querySelector('.sim-sweep');
      const selects = sw.querySelectorAll('select');
      selects[0].value = 'gps';
      selects[1].value = '50';
      [...sw.querySelectorAll('button')].find(b => b.textContent.trim() === 'Tính đường sai số').click();
    })()`);
    await browser.waitFor(`document.querySelector('.sim-sweep progress') && !document.querySelector('.sim-sweep progress').hidden`, 10000);
    // Let sweep enter active MATLAB loop
    await delay(400);

    const sweepRes = await measureDraggedSliderSteps(browser, 20, { pauseBetweenMs: 80, stepTimeoutMs: 12000, label: 'sweep-slider' });
    assert.equal(sweepRes.rawDrawn.length, 20, `Expected 20 sweep slider runs, got ${sweepRes.rawDrawn.length}`);
    // Stop sweep cleanly so server exits promptly
    await browser.evalJs(`[...document.querySelectorAll('.sim-sweep button')].find(b => b.textContent.trim() === 'Dừng')?.click()`);
    await delay(500);
    console.log(`# sweep throttled refreshes (>600ms rAF): ${sweepRes.throttled.length} ${JSON.stringify(sweepRes.throttled)}`);
    console.log(`# 20 sweep slider drags pending->false (ms): ${JSON.stringify(sweepRes.pendingStats)}`);
    console.log(`# 20 sweep slider drags -> curves drawn (ms): ${JSON.stringify(sweepRes.drawnStats)}`);
    console.log(`# raw 20 sweep pending->false (ms): ${JSON.stringify(sweepRes.rawPending)}`);
    console.log(`# raw 20 sweep curves drawn (ms): ${JSON.stringify(sweepRes.rawDrawn)}`);
    assert.equal(sweepRes.throttled.length, 0, `Detected throttled frames during sweep slider drag: ${JSON.stringify(sweepRes.throttled)}`);
    assert.ok(sweepRes.drawnStats.median < 400, `Sweep slider curves-drawn median ${sweepRes.drawnStats.median} ms >= 400 ms`);
    assert.ok(sweepRes.drawnStats.p95 < 1200, `Sweep slider curves-drawn p95 ${sweepRes.drawnStats.p95} ms >= 1200 ms`);
    assert.equal(step1.throttled.length, 0, `Detected throttled frames during active slider drag: ${JSON.stringify(step1.throttled)}`);

    assert.deepEqual(browser.consoleErrors, []);
    assert.deepEqual(browser.pageExceptions, []);
  } finally {
    await browser.close();
    await server.stop();
  }
});
