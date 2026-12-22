// Stage 3 Part D Section 8: STANDALONE browser speed benchmark (MUST run alone with MATLAB + GTSAM ready).
// Measures from control release ('change') until curves are DRAWN (rAF flush settled), plus warm first browser load,
// 2D slider latency while a valid 3D fixedlag solve runs (with overlap proof) & while valid 3D data generate (20 drags),
// and valid slow 300s/gpsSigmaH=10/100s-gap/fixedlag30 configuration (>5s notice check).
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
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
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

function overlapsAny(span, intervals) {
  return intervals.some(([a, b]) => span[0] < b && span[1] > a);
}

async function waitForSolver3dReady(baseUrl = BASE_URL, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${baseUrl}/api/status`);
      if (r.ok) {
        const st = await r.json();
        if (st.solver3d === 'ready') return st;
        if (st.solver3d === 'unavailable') throw new Error(`solver3d unavailable: ${st.solver3d_error}`);
      }
    } catch (err) {
      if (err.message.startsWith('solver3d')) throw err;
    }
    await delay(300);
  }
  throw new Error('solver3d did not become ready');
}

async function releaseSeedAndTimeBoth(browser, nextSeed) {
  return browser.evalJs(`(() => {
    const views = document.querySelector('.sim-views');
    const cards = document.querySelector('.sim-cards3d');
    const inp = document.getElementById('sim-seed');
    return new Promise((resolve, reject) => {
      const t0 = performance.now();
      let dataSettled = false;
      let tDataDrawn = null;
      let sawPending = false;
      const failTimer = setTimeout(() => {
        obs.disconnect();
        reject(new Error('Timeout waiting for seed=' + ${JSON.stringify(String(nextSeed))} + ' data/fusion settle'));
      }, 30000);
      const obs = new MutationObserver(() => {
        if (cards.dataset.pending === 'true' || views.dataset.pending === 'true') sawPending = true;
        if (!dataSettled && sawPending && views.dataset.pending === 'false') {
          dataSettled = true;
          requestAnimationFrame(() => requestAnimationFrame(() => { tDataDrawn = performance.now() - t0; }));
        }
        if (sawPending && cards.dataset.pending === 'false' && views.dataset.pending === 'false') {
          clearTimeout(failTimer);
          obs.disconnect();
          requestAnimationFrame(() => requestAnimationFrame(() => {
            const tFusionDrawn = performance.now() - t0;
            resolve({ tDataDrawn: tDataDrawn ?? tFusionDrawn, tFusionDrawn });
          }));
        }
      });
      obs.observe(views, { attributes: true, attributeFilter: ['data-pending'] });
      obs.observe(cards, { attributes: true, attributeFilter: ['data-pending'] });
      inp.value = ${JSON.stringify(String(nextSeed))};
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    });
  })()`);
}

async function releaseOptionAndTimeDrawn(browser, nextK) {
  return browser.evalJs(`(() => {
    const cards = document.querySelector('.sim-cards3d');
    const rk = document.getElementById('sim-robust_k');
    return new Promise((resolve, reject) => {
      const t0 = performance.now();
      let sawPending = false;
      const failTimer = setTimeout(() => {
        obs.disconnect();
        reject(new Error('Timeout waiting for option robust_k=' + ${JSON.stringify(String(nextK))}));
      }, 30000);
      const obs = new MutationObserver(() => {
        if (cards.dataset.pending === 'true') sawPending = true;
        if (sawPending && cards.dataset.pending === 'false') {
          clearTimeout(failTimer);
          obs.disconnect();
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - t0)));
        }
      });
      obs.observe(cards, { attributes: true, attributeFilter: ['data-pending'] });
      rk.value = ${JSON.stringify(String(nextK))};
      rk.dispatchEvent(new Event('change', { bubbles: true }));
    });
  })()`);
}

test('Stage 3 Part D Section 8: Standalone 3D speed, 2D-while-3D speed (20+20 overlap verified), and valid slow 300s fixedlag timer', async () => {
  const server = await startServer({ noMatlab: false, port: TEST_PORT });
  const browser = await launchBrowser({ headless: true, extraArgs: UNTHROTTLE_ARGS });
  try {
    console.log(`# Script: web/tests/ui/sim3d_speed.test.mjs | UNTHROTTLE_ARGS: ${JSON.stringify(UNTHROTTLE_ARGS)} | launchArgs: ${JSON.stringify(browser.launchArgs)}`);
    await waitForMatlabReady(BASE_URL, 120000);
    await waitForSolver3dReady(BASE_URL, 60000);
    await browser.setViewport(1440, 900);
    await browser.setReducedMotion(false);

    // First browser page use (with backend MATLAB Engine and 3D worker already ready)
    const tFirst0 = Date.now();
    await browser.navigate(`${BASE_URL}/mo-phong?view=3d`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.querySelectorAll('.sim-cards3d .sim-card').length >= 5`, 45000);
    await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const firstUseMs = Date.now() - tFirst0;
    console.log(`# 3D first browser page load (backend MATLAB + worker already ready) -> fusion drawn: ${firstUseMs} ms`);
    process.stderr.write(`  [speed-3d] first-page-use (backend ready): ${firstUseMs} ms\n`);

    // Assert initial default settings shown match intended drone defaults before timing sections 1-3
    const initUi = await browser.evalJs(`({
      scenario: document.getElementById('sim-scenario')?.value,
      duration: document.getElementById('sim-duration')?.value,
      gpsSigmaH: document.getElementById('sim-gpsSigmaH')?.value,
      bias: document.getElementById('sim-bias')?.value,
      solver: document.getElementById('sim-solver')?.value,
      failureHidden: document.querySelector('.sim-failure')?.hidden,
    })`);
    assert.deepEqual(initUi, { scenario: 'drone', duration: '120', gpsSigmaH: '1.5', bias: 'on', solver: 'batch', failureHidden: true });

    // 1. 20 seed changes on default drone: time data drawn & fusion drawn
    const dataTimes = [];
    const fusionTimes = [];
    for (let i = 1; i <= 20; i++) {
      const r = await releaseSeedAndTimeBoth(browser, 42 + i);
      dataTimes.push(Number(r.tDataDrawn.toFixed(1)));
      fusionTimes.push(Number(r.tFusionDrawn.toFixed(1)));
      if (i % 5 === 0) process.stderr.write(`  [speed-3d] default-release ${i}/20\n`);
    }
    const dataStats = summarize(dataTimes);
    const fusionStats = summarize(fusionTimes);
    console.log(`# 20 default changes -> data drawn (ms): ${JSON.stringify(dataStats)}`);
    console.log(`# raw 20 data drawn (ms): ${JSON.stringify(dataTimes)}`);
    console.log(`# 20 default changes -> fusion drawn (ms): ${JSON.stringify(fusionStats)}`);
    console.log(`# raw 20 fusion drawn (ms): ${JSON.stringify(fusionTimes)}`);

    // 2. 20 option-only changes (batch)
    const batchOptTimes = [];
    for (let i = 1; i <= 20; i++) {
      const k = (1.5 + (i % 10) * 0.2).toFixed(1);
      const dt = await releaseOptionAndTimeDrawn(browser, k);
      batchOptTimes.push(Number(dt.toFixed(1)));
      if (i % 5 === 0) process.stderr.write(`  [speed-3d] batch-opt ${i}/20\n`);
    }
    const batchOptStats = summarize(batchOptTimes);
    console.log(`# 20 option-only batch changes -> fusion drawn (ms): ${JSON.stringify(batchOptStats)}`);
    console.log(`# raw 20 batch option drawn (ms): ${JSON.stringify(batchOptTimes)}`);

    // 3. 20 option-only changes (fixedlag) + longest UI pause probe while solving
    await browser.evalJs(`(() => {
      const sv = document.getElementById('sim-solver');
      sv.value = 'fixedlag';
      sv.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false'`, 45000);
    await browser.evalJs(`(() => {
      window.__p3d = { last: performance.now(), maxGap: 0, active: true };
      function step(now) {
        const g = now - window.__p3d.last;
        if (g > window.__p3d.maxGap) window.__p3d.maxGap = g;
        window.__p3d.last = now;
        if (window.__p3d.active) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    })()`);
    const lagOptTimes = [];
    for (let i = 1; i <= 20; i++) {
      const k = (1.6 + (i % 9) * 0.2).toFixed(1);
      const dt = await releaseOptionAndTimeDrawn(browser, k);
      lagOptTimes.push(Number(dt.toFixed(1)));
      if (i % 5 === 0) process.stderr.write(`  [speed-3d] fixedlag-opt ${i}/20\n`);
    }
    const maxUiPause = await browser.evalJs(`(() => { window.__p3d.active = false; return window.__p3d.maxGap; })()`);
    const lagOptStats = summarize(lagOptTimes);
    console.log(`# 20 fixedlag changes -> fusion drawn (ms): ${JSON.stringify(lagOptStats)} | maxUiPause=${maxUiPause.toFixed(1)} ms`);
    console.log(`# raw 20 fixedlag drawn (ms): ${JSON.stringify(lagOptTimes)}`);

    // 4. Valid heavy 300s fixedlag run (gpsSigmaH=10 <= max 10, outage 50..150, fixedlag lag=30) -> verify displayed params & >5s notice
    await browser.navigate(`${BASE_URL}/mo-phong?view=3d&duration=300&gpsSigmaH=10&outageStart=50&outageEnd=150&solver=fixedlag&lag=30`);
    await browser.waitFor(`document.getElementById('sim-duration')?.value === '300'`, 15000);
    const slowUi = await browser.evalJs(`({
      duration: document.getElementById('sim-duration')?.value,
      gpsSigmaH: document.getElementById('sim-gpsSigmaH')?.value,
      outageStart: document.getElementById('sim-outageStart')?.value,
      outageEnd: document.getElementById('sim-outageEnd')?.value,
      solver: document.getElementById('sim-solver')?.value,
      lag: document.getElementById('sim-lag')?.value,
      invalid: [...document.querySelectorAll('[aria-invalid="true"]')].map(e => e.id),
    })`);
    assert.equal(slowUi.duration, '300');
    assert.equal(slowUi.gpsSigmaH, '10');
    assert.equal(slowUi.outageStart, '50');
    assert.equal(slowUi.outageEnd, '150');
    assert.equal(slowUi.solver, 'fixedlag');
    assert.equal(slowUi.lag, '30');
    assert.deepEqual(slowUi.invalid, []);
    const tSlow0 = Date.now();
    await browser.waitFor(`document.querySelector('.sim-busy')?.textContent?.includes('lâu hơn bình thường')`, 25000);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false'`, 60000);
    const slowElapsed = Date.now() - tSlow0;
    const slowBannerHidden = await browser.evalJs(`document.querySelector('.sim-failure')?.hidden`);
    assert.equal(slowBannerHidden, true, 'Slow valid config must settle without failure banner');
    console.log(`# Valid slow 300s (gpsSigmaH=10m, gap=100s, fixedlag30) verified controls=${JSON.stringify(slowUi)} solved in ${slowElapsed} ms with >5s notice`);
    process.stderr.write(`  [speed-3d] valid slowest 300s fixedlag: ${slowElapsed} ms\n`);

    // 5. Concurrent 2D slider speed while VALID 3D fixedlag(300s) solve runs (20 drags, overlap verified)
    //    & while VALID 3D data generate repeatedly (20 drags, overlap verified)
    const t2d = await browser.cdp.send('Target.createTarget', { url: 'about:blank' });
    const s2d = (await browser.cdp.send('Target.attachToTarget', { targetId: t2d.targetId, flatten: true })).sessionId;
    await browser.cdp.send('Page.enable', {}, s2d);
    await browser.cdp.send('Runtime.enable', {}, s2d);
    await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, s2d);
    await browser.cdp.send('Page.bringToFront', {}, s2d);
    const eval2d = async (expr) => {
      const r = await browser.cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s2d);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result?.value;
    };
    await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/mo-phong` }, s2d);
    const dl = Date.now() + 25000;
    while (Date.now() < dl) {
      if (await eval2d(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && Boolean(document.querySelector('#sim-gps_sigma'))`)) break;
      await delay(150);
    }
    assert.equal(await eval2d(`document.querySelector('.sim-cards')?.dataset?.pending`), 'false', '2D concurrent tab did not settle');
    assert.equal(await eval2d(`document.visibilityState`), 'visible', '2D concurrent tab must remain visible');

    const p3_resp = await fetch(`${BASE_URL}/api/sim3d/parameters`);
    assert.equal(p3_resp.status, 200, `GET /api/sim3d/parameters status ${p3_resp.status}`);
    const p3_300 = await p3_resp.json();
    const defs3 = Object.fromEntries(p3_300.parameters.map((p) => [p.key, p.default]));
    const opts3 = Object.fromEntries(p3_300.options.map((o) => [o.key, o.default]));
    const dataResp = await fetch(`${BASE_URL}/api/sim3d/data`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: 1, params: { ...defs3, duration: 300, gpsSigmaH: 10, outageStart: 50, outageEnd: 150 } }),
    });
    assert.equal(dataResp.status, 200, `Expected 200 generating valid 300s data, got ${dataResp.status}`);
    const d300 = await dataResp.json();
    assert.ok(typeof d300.data_id === 'string' && d300.data_id.length > 0, `Missing valid data_id: ${JSON.stringify(d300)}`);

    const solveStartMs = performance.now();
    let solveEndMs = 0;
    const slowSolvePromise = fetch(`${BASE_URL}/api/sim3d/solve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: 1, data_id: d300.data_id, options: { ...opts3, solver: 'fixedlag', lag: 30 } }),
    }).then(async (r) => {
      const body = await r.json();
      solveEndMs = performance.now();
      return { status: r.status, body };
    });
    await delay(250);

    const track = await eval2d(`(() => {
      const s = document.querySelector('#sim-gps_sigma').closest('.sim-inputs').querySelector('input[type="range"]');
      s.scrollIntoView({ block: 'center' });
      const r = s.getBoundingClientRect();
      window.__t2 = s;
      return { l: r.left + 12, r: r.right - 12, y: r.top + r.height / 2, w: r.width, h: r.height };
    })()`);
    assert.ok(track.w > 40 && track.h > 0, `2D slider track not visible: ${JSON.stringify(track)}`);
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: track.l, y: track.y }, s2d);
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: track.l, y: track.y, button: 'left', clickCount: 1 }, s2d);

    const dragOne2d = async (frac, tag) => {
      const x = track.l + frac * (track.r - track.l);
      const tStart = performance.now();
      const pDone = eval2d(`new Promise((res, rej) => {
        const c = document.querySelector('.sim-cards');
        let t0 = 0, inpOk = false;
        const timer = setTimeout(() => { obs.disconnect(); rej(new Error('2D drag timeout: ' + ${JSON.stringify(tag)})); }, 15000);
        const obs = new MutationObserver(() => {
          if (inpOk && c.dataset.pending === 'false') {
            clearTimeout(timer); obs.disconnect();
            requestAnimationFrame(() => requestAnimationFrame(() => res(performance.now() - t0)));
          }
        });
        window.__t2.addEventListener('input', () => { t0 = performance.now(); inpOk = true; }, { once: true });
        obs.observe(c, { attributes: true, attributeFilter: ['data-pending'] });
      })`);
      await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: track.y, button: 'left', buttons: 1 }, s2d);
      const dt = Number((await pDone).toFixed(1));
      const tEnd = performance.now();
      return { dt, span: [tStart, tEnd] };
    };

    const twoDWhileSolve = [];
    const twoDSolveSpans = [];
    for (let i = 0; i < 20; i++) {
      const frac = i % 2 === 0 ? 0.30 + (i % 10) * 0.03 : 0.85 - (i % 10) * 0.03;
      const d = await dragOne2d(frac, `solve-${i}`);
      twoDWhileSolve.push(d.dt);
      twoDSolveSpans.push(d.span);
    }
    const solveOutcome = await slowSolvePromise;
    assert.equal(solveOutcome.status, 200, `Concurrent 3D solve failed: ${JSON.stringify(solveOutcome)}`);
    assert.equal(solveOutcome.body.data_id, d300.data_id);
    const solveIntervals = [[solveStartMs, solveEndMs]];
    const solveOverlaps = twoDSolveSpans.filter((sp) => overlapsAny(sp, solveIntervals)).length;
    console.log(`# 3D concurrent solve duration=${(solveEndMs - solveStartMs).toFixed(1)} ms (HTTP ${solveOutcome.status}, data_id=${solveOutcome.body.data_id}) | overlapping 2D drags=${solveOverlaps}/20`);
    assert.equal(solveOverlaps, 20, `Expected all 20 2D drags to overlap active 3D solve, got ${solveOverlaps}/20`);
    process.stderr.write(`  [speed-3d] 2d-while-solve 20/20 done (overlap=${solveOverlaps}/20)\n`);

    // 20 2D drags while continuous VALID DEFAULT 3D data generation runs concurrently (assert every HTTP 200 & valid data_id + overlap)
    let genActive = true;
    const genIntervals = [];
    const genStatuses = [];
    const genLoop = (async () => {
      for (let g = 0; g < 45 && genActive; g++) {
        const gs = performance.now();
        const r = await fetch(`${BASE_URL}/api/sim3d/data`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ request: g + 1, params: { ...defs3, seed: 100 + g } }),
        });
        const payload = await r.json();
        const ge = performance.now();
        genStatuses.push({ status: r.status, data_id: payload.data_id });
        assert.equal(r.status, 200, `Concurrent 3D data gen ${g} failed: ${r.status}`);
        assert.ok(typeof payload.data_id === 'string' && payload.data_id.length > 0);
        genIntervals.push([gs, ge]);
      }
    })();
    await delay(120);

    const twoDWhileData = [];
    const twoDDataSpans = [];
    for (let i = 0; i < 20; i++) {
      const frac = i % 2 === 0 ? 0.30 + (i % 10) * 0.03 : 0.85 - (i % 10) * 0.03;
      const d = await dragOne2d(frac, `data-${i}`);
      twoDWhileData.push(d.dt);
      twoDDataSpans.push(d.span);
    }
    genActive = false;
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: track.l, y: track.y, button: 'left', clickCount: 1 }, s2d);
    await genLoop;

    const dataOverlaps = twoDDataSpans.filter((sp) => overlapsAny(sp, genIntervals)).length;
    const genDurs = genIntervals.map(([a, b]) => Number((b - a).toFixed(1)));
    console.log(`# 3D concurrent DEFAULT data gens (duration=${defs3.duration}, gpsSigmaH=${defs3.gpsSigmaH}) completed=${genStatuses.length} (all HTTP 200, durations ms=${JSON.stringify(genDurs)}) | overlapping 2D drags=${dataOverlaps}/20`);
    assert.ok(dataOverlaps >= 18, `Expected >= 18/20 2D drags overlapping active 3D data generation, got ${dataOverlaps}/20`);

    const twoDSolveStats = summarize(twoDWhileSolve);
    const twoDDataStats = summarize(twoDWhileData);
    console.log(`# 2D slider while 3D fixedlag(300s) solved (20 drags drawn ms): ${JSON.stringify(twoDSolveStats)} | raw: ${JSON.stringify(twoDWhileSolve)}`);
    console.log(`# 2D slider while 3D data generated (20 drags drawn ms): ${JSON.stringify(twoDDataStats)} | raw: ${JSON.stringify(twoDWhileData)}`);

    // Frozen Section 8 assertions
    assert.ok(dataStats.median < 1000, `3D default data median ${dataStats.median} >= 1000 ms`);
    assert.ok(dataStats.p95 < 2000, `3D default data p95 ${dataStats.p95} >= 2000 ms`);
    assert.ok(fusionStats.median < 3000, `3D default fusion median ${fusionStats.median} >= 3000 ms`);
    assert.ok(fusionStats.p95 < 5000, `3D default fusion p95 ${fusionStats.p95} >= 5000 ms`);
    assert.ok(batchOptStats.median < 3000, `3D batch option median ${batchOptStats.median} >= 3000 ms`);
    assert.ok(batchOptStats.p95 < 5000, `3D batch option p95 ${batchOptStats.p95} >= 5000 ms`);
    assert.ok(lagOptStats.median < 6000, `3D fixedlag median ${lagOptStats.median} >= 6000 ms`);
    assert.ok(maxUiPause < 100, `UI pause while solving ${maxUiPause} >= 100 ms`);
    assert.ok(twoDSolveStats.median < 250, `2D while 3D solves median ${twoDSolveStats.median} >= 250 ms`);
    assert.ok(twoDSolveStats.p95 < 500, `2D while 3D solves p95 ${twoDSolveStats.p95} >= 500 ms`);
    assert.ok(twoDDataStats.median < 300, `2D while 3D data median ${twoDDataStats.median} >= 300 ms`);
    assert.deepEqual(browser.consoleErrors, []);
    assert.deepEqual(browser.pageExceptions, []);
  } finally {
    await browser.close();
    await server.stop();
  }
});
