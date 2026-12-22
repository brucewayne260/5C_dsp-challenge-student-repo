// Stage 3 Part C STANDALONE Speed Benchmark: "Dữ liệu thật (KITTI)" tab ONLY (MUST run alone).
// Plan Section 7 point 5 frozen goals (MATLAB ready, tab alone, visible foreground browser):
// - First use after MATLAB is ready -> curves drawn: < 3000 ms (3.0 s)
// - 20 changes from release -> curves drawn: median < 1000 ms (1.0 s), p95 < 1500 ms (1.5 s), 0 throttled
// - Longest page pause while dragging (5 s continuous drag): < 100 ms
// NEVER prints or stores any KITTI recording values; stays strictly on starts 0, 120, 240, 360.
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

const UNTHROTTLE_ARGS = [
  '--disable-extensions',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--disable-features=CalculateNativeWinOcclusion',
];

function pct(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

function summarize(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return {
    n: s.length,
    min: Number((s[0] || 0).toFixed(1)),
    median: Number(pct(s, 50).toFixed(1)),
    p95: Number(pct(s, 95).toFixed(1)),
    max: Number((s[s.length - 1] || 0).toFixed(1)),
  };
}

test('Stage 3 Part C Sec 7.5: Standalone Real-Data tab speed & UI pause (must run alone)', async () => {
  const server = await startServer({ noMatlab: false, port: TEST_PORT });
  const browser = await launchBrowser({ extraArgs: UNTHROTTLE_ARGS });
  try {
    await waitForMatlabReady(BASE_URL, 120000);
    await browser.setViewport(1440, 900);
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);

    // 1. First use after MATLAB is ready -> curves drawn (< 3.0 s)
    const tFirst0 = performance.now();
    await browser.navigate(`${BASE_URL}/mo-phong?view=real`);
    await browser.waitFor(
      `document.querySelector('.sim-cards')?.dataset?.pending === 'false' && ` +
      `document.querySelectorAll('.sim-charts canvas').length >= 6`,
      20000,
    );
    await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const firstUseMs = Math.round(performance.now() - tFirst0);
    console.log(`# Real tab first use (MATLAB ready) -> drawn: ${firstUseMs} ms`);
    process.stderr.write(`  [speed-real] first-use: ${firstUseMs} ms\n`);

    assert.equal(await browser.evalJs(`document.visibilityState`), 'visible');

    // Warmup one change
    await browser.evalJs(`(() => {
      const sd = document.querySelector('#sim-seed');
      sd.value = '2'; sd.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);

    // 2. 20 real pointer drags on #sim-gps_sigma -> release -> curves drawn (< 1000 ms med, < 1500 ms p95)
    const track = await browser.evalJs(`(() => {
      const s = document.querySelector('#sim-gps_sigma').closest('.sim-inputs').querySelector('input[type="range"]');
      s.scrollIntoView({ block: 'center' });
      const r = s.getBoundingClientRect();
      window.__realTrack = s;
      return { left: r.left + 12, right: r.right - 12, y: r.top + r.height / 2, w: r.width };
    })()`);
    assert.ok(track.w > 40);
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: track.left, y: track.y }, browser.sessionId);
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: track.left, y: track.y, button: 'left', clickCount: 1 }, browser.sessionId);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);

    const rawPending = [];
    const rawDrawn = [];
    const throttled = [];
    for (let i = 0; i < 20; i++) {
      const frac = i % 2 === 0 ? 0.30 + (i % 10) * 0.04 : 0.85 - (i % 10) * 0.04;
      const targetX = track.left + frac * (track.right - track.left);
      await browser.evalJs(`(() => {
        const cardBox = document.querySelector('.sim-cards');
        const slider = window.__realTrack;
        window.__realStep = new Promise((resolve, reject) => {
          let t0 = 0, gotInput = false, gotFalse = false;
          const failTimer = setTimeout(() => { obs.disconnect(); reject(new Error('Real drag timeout at ' + ${i})); }, 15000);
          const obs = new MutationObserver(() => {
            if (gotInput && cardBox.dataset.pending === 'false') {
              gotFalse = true;
              const dtPending = performance.now() - t0;
              obs.disconnect();
              let settled = false;
              const thrTimer = setTimeout(() => {
                if (!settled) { settled = true; clearTimeout(failTimer); resolve({ dtPending, dtDrawn: performance.now() - t0, throttled: true }); }
              }, 600);
              requestAnimationFrame(() => {
                setTimeout(() => {
                  if (!settled) { settled = true; clearTimeout(thrTimer); clearTimeout(failTimer); resolve({ dtPending, dtDrawn: performance.now() - t0, throttled: false }); }
                }, 0);
              });
            }
          });
          slider.addEventListener('input', () => {
            t0 = performance.now(); gotInput = true;
            obs.observe(cardBox, { attributes: true, attributeFilter: ['data-pending'] });
          }, { once: true });
        });
      })()`);
      await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: targetX, y: track.y, button: 'left', buttons: 1 }, browser.sessionId);
      const res = await browser.evalJs(`window.__realStep`);
      rawPending.push(Number(res.dtPending.toFixed(1)));
      rawDrawn.push(Number(res.dtDrawn.toFixed(1)));
      if (res.throttled) throttled.push(i + 1);
      if ((i + 1) % 5 === 0) process.stderr.write(`  [speed-real] drag ${i + 1}/20 (throttled=${throttled.length})\n`);
    }
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: track.left, y: track.y, button: 'left', clickCount: 1 }, browser.sessionId);

    // 3. 5s continuous drag to measure longest page pause (rAF delta < 100 ms)
    await browser.evalJs(`(() => {
      window.__realPause = { running: true, deltas: [], last: performance.now() };
      function step(now) {
        if (!window.__realPause.running) return;
        window.__realPause.deltas.push(now - window.__realPause.last);
        window.__realPause.last = now;
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    })()`);
    const tDragStart = Date.now();
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: track.left, y: track.y, button: 'left', clickCount: 1 }, browser.sessionId);
    let stepIdx = 0;
    while (Date.now() - tDragStart < 5000) {
      const f = 0.25 + 0.55 * ((Math.sin(stepIdx * 0.45) + 1) / 2);
      await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: track.left + f * (track.right - track.left), y: track.y, button: 'left', buttons: 1 }, browser.sessionId);
      stepIdx += 1;
      await delay(25);
    }
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: track.left, y: track.y, button: 'left', clickCount: 1 }, browser.sessionId);
    const maxUiPause = await browser.evalJs(`(() => {
      window.__realPause.running = false;
      const ds = window.__realPause.deltas.slice(1);
      return Number(Math.max(0, ...ds).toFixed(2));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);

    const pendStats = summarize(rawPending);
    const drawnStats = summarize(rawDrawn);
    console.log(`# Real 20 slider drags pending->false (ms): ${JSON.stringify(pendStats)} | raw: ${JSON.stringify(rawPending)}`);
    console.log(`# Real 20 slider drags -> curves drawn (ms): ${JSON.stringify(drawnStats)} | throttled=${throttled.length} | raw: ${JSON.stringify(rawDrawn)}`);
    console.log(`# Real 5s continuous drag maxRafPause=${maxUiPause} ms (<100ms)`);

    assert.ok(firstUseMs < 3000, `First use ${firstUseMs} >= 3000 ms`);
    assert.equal(throttled.length, 0, `Throttled refreshes: ${JSON.stringify(throttled)}`);
    assert.ok(drawnStats.median < 1000, `Real median drawn ${drawnStats.median} >= 1000 ms`);
    assert.ok(drawnStats.p95 < 1500, `Real p95 drawn ${drawnStats.p95} >= 1500 ms`);
    assert.ok(maxUiPause < 100, `Real UI pause ${maxUiPause} >= 100 ms`);
    assert.deepEqual(browser.consoleErrors, []);
    assert.deepEqual(browser.pageExceptions, []);
  } finally {
    await browser.close();
    await server.stop();
  }
});
