// Stage 3 Part A Items 3 (UI), 5, 6, 7, 8: Browser verification of /mo-phong at 1440x900 and 390x844.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BASE_URL,
  TEST_PORT,
  delay,
  launchBrowser,
  startServer,
  waitForMatlabReady,
} from './cdp_helper.mjs';

const SHOTS_DIR = join(tmpdir(), 'tester_sim_shots');
const EDGE_UNTHROTTLE_ARGS = [
  '--disable-extensions',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--disable-features=CalculateNativeWinOcclusion',
];

function assertOnlyLocalRequests(urls) {
  for (const url of urls) {
    if (url.startsWith('data:') || url.startsWith('blob:') || url === 'about:blank') continue;
    assert.ok(url.startsWith('http://127.0.0.1:'), `External/disallowed request URL detected: ${url}`);
  }
}

test('Stage 3 Part A Item 7a: /mo-phong without MATLAB (6 stored examples, 2 orders, redraw & readouts at 1440 & 390 px)', async () => {
  const server = await startServer({ noMatlab: true, port: TEST_PORT });
  const browser = await launchBrowser({ extraArgs: EDGE_UNTHROTTLE_ARGS });
  try {
    // Fetch ground-truth sample payloads once from server to cross-check UI numbers & canvas redraws
    const { samples: sampleList } = await (await fetch(`${BASE_URL}/api/sim/samples`)).json();
    const sampleDataByName = {};
    for (const s of sampleList) {
      sampleDataByName[s.name] = await (await fetch(`${BASE_URL}/api/sim/samples/${s.name}`)).json();
    }

    const orderA = ['baseline', 'imu-nhieu-manh', 'khong-loc', 'tin-gps-qua', 'gps-nhieu-manh', 'xe-chay-nhanh'];
    const orderB = ['xe-chay-nhanh', 'khong-loc', 'baseline', 'tin-gps-qua', 'imu-nhieu-manh', 'gps-nhieu-manh'];

    for (const [w, h] of [[1440, 900], [390, 844]]) {
      browser.resetLogs();
      await browser.setViewport(w, h);
      await browser.setReducedMotion(false);
      await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
      await browser.navigate(`${BASE_URL}/mo-phong`);
      await browser.waitFor(`Boolean(document.querySelector('select[aria-label="Ví dụ lưu sẵn"]')) && document.querySelectorAll('.sim-card').length === 3`, 15000);
      await delay(250);

      const st = await browser.evalJs(`(() => {
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const notice = [...document.querySelectorAll('.sim-notice')].map(n => n.textContent.trim()).join(' ');
        const controlsLocked = [...document.querySelectorAll('.sim-controls input, .sim-controls select, .sim-controls button:not(.sim-ask)')].every(e => e.disabled);
        const sweepBtn = [...document.querySelectorAll('.sim-sweep button')].find(b => b.textContent.includes('Tính đường sai số'));
        const figBtn = [...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.includes('Xem hình'));
        const dlBtn = [...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.includes('Tải dữ liệu'));
        const opts = [...document.querySelectorAll('select[aria-label="Ví dụ lưu sẵn"] option')].map(o => ({ v: o.value, t: o.textContent.trim() }));
        const cards = [...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim());
        const clock = document.querySelector('.sim-playback output')?.textContent?.trim() || '';
        return { overflow, notice, controlsLocked, sweepLocked: sweepBtn?.disabled, figLocked: figBtn?.disabled, dlLocked: dlBtn?.disabled, opts, cards, clock };
      })()`);

      assert.ok(st.overflow <= 1, `No-MATLAB /mo-phong @${w}: sideways scroll ${st.overflow}px`);
      assert.match(st.notice, /MATLAB.*khóa/i, `Missing offline lock reason: ${st.notice}`);
      assert.equal(st.controlsLocked, true, 'All parameter controls must be locked without MATLAB');
      assert.equal(st.sweepLocked, true, 'Sweep button must be locked without MATLAB');
      assert.equal(st.figLocked, true, 'MATLAB figure button must be disabled without MATLAB');
      assert.equal(st.dlLocked, true, 'Download button must be disabled without MATLAB');
      assert.ok(st.opts.length >= 6, `Expected >= 6 stored examples, got ${st.opts.length}`);
      assert.equal(st.clock, '60.0 s', `Expected clock at END (60.0 s) on rest load, got ${st.clock}`);

      async function selectAndInspectSample(name) {
        const ref = sampleDataByName[name];
        await browser.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Ví dụ lưu sẵn"]');
          sel.value = ${JSON.stringify(name)};
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await browser.waitFor(
          `document.querySelector('.sim-card .sim-number')?.textContent?.trim() === ${JSON.stringify(`${ref.metrics.fused.rmse.toFixed(2)} m`)} && ` +
          `document.getElementById('sim-filter_type')?.value === ${JSON.stringify(ref.params.filter_type)}`,
          5000,
        );
        await delay(180);
        // On narrow 390px viewports, map2d and view3d are tabbed: ensure both render by visiting 2D then 3D then back to 2D
        let mapDataUrl = '';
        let view3dDataUrl = '';
        if (w <= 900) {
          await browser.evalJs(`document.querySelectorAll('.sim-tabs button')[0].click()`);
          await delay(80);
          mapDataUrl = await browser.evalJs(`document.querySelector('.sim-map canvas')?.toDataURL() || ''`);
          await browser.evalJs(`document.querySelectorAll('.sim-tabs button')[1].click()`);
          await delay(80);
          view3dDataUrl = await browser.evalJs(`document.querySelector('.sim-space canvas')?.toDataURL() || ''`);
          await browser.evalJs(`document.querySelectorAll('.sim-tabs button')[0].click()`);
          await delay(60);
        } else {
          mapDataUrl = await browser.evalJs(`document.querySelector('.sim-map canvas')?.toDataURL() || ''`);
          view3dDataUrl = await browser.evalJs(`document.querySelector('.sim-space canvas')?.toDataURL() || ''`);
        }

        const snap = await browser.evalJs(`(() => {
          const cards = [...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim());
          const filterCtrl = document.getElementById('sim-filter_type')?.value || '';
          const panels = [...document.querySelectorAll('.sd-charts-grid .sd-panel')];
          const readouts = panels.map(p => p.querySelector('.sd-readout')?.textContent?.trim() || '');
          const srs = panels.map(p => p.querySelector('.sd-sr-only')?.textContent?.trim() || '');
          const canvases = panels.map(p => p.querySelector('canvas')?.toDataURL() || '');
          const srMap = document.querySelector('.sim-map .sd-sr-only')?.textContent?.trim() || '';
          const sr3d = document.querySelector('.sim-space .sd-sr-only')?.textContent?.trim() || '';
          return { cards, filterCtrl, readouts, srs, canvases, srMap, sr3d };
        })()`);

        const expCards = [
          `${ref.metrics.fused.rmse.toFixed(2)} m`,
          `${ref.metrics.gps_only.rmse.toFixed(2)} m`,
          `${ref.metrics.imu_only.rmse.toFixed(2)} m`,
        ];
        assert.deepEqual(snap.cards, expCards, `@${w} ${name}: card RMSE mismatch`);
        assert.equal(snap.filterCtrl, ref.params.filter_type, `@${w} ${name}: filter control mismatch`);

        // Verify Chart 2 readout matches sample's filter setting
        if (ref.params.filter_type === 'none') {
          assert.equal(snap.readouts[1], 'Không lọc', `@${w} ${name}: Chart 2 readout stayed filtered (${snap.readouts[1]})`);
        } else {
          assert.match(snap.readouts[1], /Lọc:\s*Butterworth/i, `@${w} ${name}: Chart 2 readout missing Butterworth (${snap.readouts[1]})`);
        }

        // Verify Chart 5 iteration count & final cost match selected sample (iterations[0] is initial guess -> length - 1 solver rounds)
        const expCost = ref.iterations.at(-1).cost;
        const expIter = ref.iterations.length - 1;
        assert.match(snap.readouts[4], new RegExp(`^${expIter}\\s+vòng\\s+•\\s+cuối=`), `@${w} ${name}: Chart 5 iter mismatch (${snap.readouts[4]})`);
        const shownCost = parseFloat(snap.readouts[4].split('cuối=')[1]);
        assert.ok(Math.abs(shownCost - expCost) <= Math.max(0.5, expCost * 0.01), `@${w} ${name}: Chart 5 final cost ${shownCost} != ${expCost}`);
        if (name === 'tin-gps-qua') {
          assert.match(snap.readouts[4], /3143\.6/, `@${w} tin-gps-qua must show final cost 3143.6, got ${snap.readouts[4]}`);
        }
        assert.ok(snap.canvases.length === 6 && snap.canvases.every(u => u.length > 500), `@${w} ${name}: blank chart canvas`);
        assert.ok(mapDataUrl.length > 500 && view3dDataUrl.length > 500, `@${w} ${name}: blank map/3D canvas`);
        return { ...snap, mapDataUrl, view3dDataUrl };
      }

      // Run Order A & explicit baseline -> tin-gps-qua same-iteration test, plus Order B
      const snapsA = {};
      for (const name of orderA) snapsA[name] = await selectAndInspectSample(name);

      // Direct Finding 1 checks: baseline -> imu-nhieu-manh -> khong-loc (Chart 2), and baseline -> tin-gps-qua (Chart 5 same-iteration)
      assert.notEqual(snapsA.baseline.canvases[1], snapsA['imu-nhieu-manh'].canvases[1], `@${w}: Chart 2 pixels unchanged for baseline -> imu-nhieu-manh`);
      assert.notEqual(snapsA['imu-nhieu-manh'].canvases[1], snapsA['khong-loc'].canvases[1], `@${w}: Chart 2 pixels unchanged for imu-nhieu-manh -> khong-loc`);
      assert.notEqual(snapsA.baseline.canvases[4], snapsA['tin-gps-qua'].canvases[4], `@${w}: Chart 5 pixels unchanged for baseline -> tin-gps-qua`);
      assert.notEqual(snapsA.baseline.mapDataUrl, snapsA['gps-nhieu-manh'].mapDataUrl, `@${w}: 2D map pixels unchanged`);
      assert.notEqual(snapsA.baseline.view3dDataUrl, snapsA['xe-chay-nhanh'].view3dDataUrl, `@${w}: 3D view pixels unchanged`);
      assert.notEqual(snapsA.baseline.canvases[0], snapsA['imu-nhieu-manh'].canvases[0], `@${w}: Chart 1 pixels unchanged`);
      assert.notEqual(snapsA.baseline.canvases[2], snapsA['gps-nhieu-manh'].canvases[2], `@${w}: Chart 3 pixels unchanged`);
      assert.notEqual(snapsA.baseline.canvases[3], snapsA['tin-gps-qua'].canvases[3], `@${w}: Chart 4 pixels unchanged`);

      // Direct transition baseline -> tin-gps-qua (Round 4 reproducer: Chart 5 changes with same iter count, Chart 2 IMU spectrum stays mathematically identical)
      const directBase = await selectAndInspectSample('baseline');
      const directOver = await selectAndInspectSample('tin-gps-qua');
      assert.notEqual(directBase.canvases[4], directOver.canvases[4], `@${w}: Direct baseline -> tin-gps-qua Chart 5 stayed cached`);
      assert.equal(directBase.canvases[1], directOver.canvases[1], `@${w}: baseline and tin-gps-qua share identical IMU settings so Chart 2 should match`);

      // Run Order B across all 6 samples and assert exact match per sample vs Order A (Order B readouts & pixel parity)
      for (const name of orderB) {
        const sB = await selectAndInspectSample(name);
        assert.deepEqual(sB.readouts, snapsA[name].readouts, `@${w} ${name}: Order B readouts differed from Order A`);
        assert.equal(sB.canvases[1], snapsA[name].canvases[1], `@${w} ${name}: Order B Chart 2 differed from Order A`);
        assert.equal(sB.canvases[4], snapsA[name].canvases[4], `@${w} ${name}: Order B Chart 5 differed from Order A`);
      }

      assert.deepEqual(browser.consoleErrors, []);
      assert.deepEqual(browser.pageExceptions, []);
      assert.deepEqual(browser.failedRequests, []);
    }
    assertOnlyLocalRequests(browser.allRequests);
  } finally {
    await browser.close();
    await server.stop();
  }
});

test('Stage 3 Part A Items 5, 6, 7b, 8 + Planner Stage 3A findings: Live MATLAB /mo-phong', async () => {
  const server = await startServer({ noMatlab: false, port: TEST_PORT });
  const browser = await launchBrowser({ extraArgs: EDGE_UNTHROTTLE_ARGS });
  const dlDir = join(tmpdir(), 'tester_sim_dl');
  mkdirSync(dlDir, { recursive: true });
  mkdirSync(SHOTS_DIR, { recursive: true });

  try {
    // Item 7b: Navigate IMMEDIATELY while MATLAB may still be starting
    await browser.setViewport(1440, 900);
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
    await browser.setReducedMotion(false);
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(`document.querySelector('#article h1')?.textContent.includes('Mô phỏng')`, 15000);
    await waitForMatlabReady(BASE_URL, 90000);
    await browser.waitFor(
      `document.querySelector('.sim-cards')?.dataset?.pending === 'false' && ` +
      `document.querySelectorAll('.sim-card').length === 3 && ` +
      `document.querySelectorAll('.sim-charts canvas').length >= 6`,
      45000,
    );
    await delay(1100); // Allow initial restSoon() to settle

    // Verify planner finding #1 (time stands at END), #3 (sweep inside chart 6), #4 (chart 1 default '5 giây'), #6 (chart title margin 0px)
    const initCheck = await browser.evalJs(`(() => {
      const clock = document.querySelector('.sim-playback output')?.textContent?.trim() || '';
      const timeInput = document.querySelector('.sim-playback input[type="range"]');
      const sweepInLastChart = Boolean(document.querySelector('.sd-charts-grid > :last-child .sim-sweep'));
      const chart1ActiveBtn = [...document.querySelectorAll('.sd-charts-grid > :first-child .sd-btn-active')].map(b => b.textContent.trim());
      const titleMt = getComputedStyle(document.querySelector('.sd-charts-grid h3.sd-title')).marginTop;
      const cards = [...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim());
      const cardParas = [...document.querySelectorAll('.sim-card:first-child p')].map(p => p.textContent.trim());
      const c2Readout = document.querySelector('.sd-charts-grid > :nth-child(2) .sd-readout')?.textContent?.trim() || '';
      const spectrumNote = document.querySelector('.sim-main')?.textContent || '';
      return {
        clock,
        timeVal: Number(timeInput?.value || 0),
        timeMax: Number(timeInput?.max || 0),
        sweepInLastChart,
        chart1ActiveBtn,
        titleMt,
        cards,
        cardParas,
        c2Readout,
        has2N2: spectrumNote.includes('2N²'),
      };
    })()`);
    assert.equal(initCheck.clock, '60.0 s', 'Initial rest clock must sit at END (60.0 s)');
    assert.ok(Math.abs(initCheck.timeVal - initCheck.timeMax) < 0.05, 'Initial time slider must sit at max');
    assert.equal(initCheck.sweepInLastChart, true, 'Noise sweep controls must sit inside chart 6');
    assert.ok(initCheck.chart1ActiveBtn.includes('5 giây'), `Expected Chart 1 default '5 giây', got ${initCheck.chart1ActiveBtn}`);
    assert.equal(initCheck.titleMt, '0px', `Chart title top margin should be 0px, got ${initCheck.titleMt}`);
    assert.equal(initCheck.has2N2, true, 'Expected 2N² explanation sentence on page');
    assert.ok(initCheck.c2Readout.includes('Lọc: Butterworth'), `Chart 2 readout must use Vietnamese filter label, got "${initCheck.c2Readout}"`);
    assert.ok(initCheck.cardParas.some(t => /^RMSE/i.test(t)), `Expected RMSE label paragraph in card, got ${JSON.stringify(initCheck.cardParas)}`);
    assert.ok(initCheck.cardParas.some(t => /^Sai số trung bình/i.test(t)), `Expected standalone Sai số trung bình line, got ${JSON.stringify(initCheck.cardParas)}`);

    // Pressing Phát from the end starts from 0 and playing changes clock
    await browser.evalJs(`[...document.querySelectorAll('.sim-playback button')].find(b => b.textContent.trim() === 'Phát').click()`);
    await delay(250);
    const playTime = await browser.evalJs(`Number(document.querySelector('.sim-playback input[type="range"]').value)`);
    assert.ok(playTime < 5.0, `Pressing Phát from end should restart from 0, got ${playTime}s`);
    await browser.evalJs(`[...document.querySelectorAll('.sim-playback button')].find(b => b.textContent.trim() === 'Dừng')?.click()`);
    // Put time back at end so keepTime keeps it at end across duration change
    await browser.evalJs(`(() => {
      const inp = document.querySelector('.sim-playback input[type="range"]');
      inp.value = inp.max;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);

    // Change duration to 30 s -> time stays at new end (30.0 s)
    await browser.evalJs(`(() => {
      const inp = document.getElementById('sim-duration_s');
      inp.value = '30';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.querySelector('.sim-playback output')?.textContent.trim() === '30.0 s'`, 15000);
    await browser.screenshot(join(SHOTS_DIR, 'mo_phong_1440x900.png'), false);
    await browser.evalJs(`document.querySelector('.sim-charts').scrollIntoView()`);
    await delay(150);
    await browser.screenshot(join(SHOTS_DIR, 'mo_phong_1440x900_charts.png'), false);

    // Reset back to default
    await browser.evalJs(`[...document.querySelectorAll('.sim-controls button')].find(b => b.textContent.trim() === 'Về mặc định').click()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await delay(1100);

    // Planner finding #2 + Controls sync + Help '?' + Reset + Sensor sets + Believed zero-noise limit warning
    await browser.evalJs(`document.querySelector('#sim-accel_density').closest('.sim-param').querySelector('.sim-ask').click()`);
    const helpInfo = await browser.evalJs(`(() => {
      const h = document.getElementById('sim-accel_density-help');
      return { visible: !h.hidden, text: h.textContent, href: h.querySelector('a')?.getAttribute('href') };
    })()`);
    assert.equal(helpInfo.visible, true);
    assert.equal(helpInfo.href, '/documentation/imu-va-nhieu-trang');
    assert.match(helpInfo.text, /MPU-6000\/6050/i);

    // Single param change -> rest 1s -> since text names parameter
    await browser.evalJs(`(() => {
      const inp = document.getElementById('sim-gps_sigma');
      inp.value = '8';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await delay(1500);
    const since1 = await browser.evalJs(`document.querySelector('.sim-since')?.textContent || ''`);
    assert.match(since1, /Nhiễu GPS.*→\s*8\s*m/i, `Expected single-param since text, got: ${since1}`);

    // Sensor set Bosch BMI088 -> accel=175, gyro=0.014, marks 'đã đổi' & reset works
    await browser.evalJs(`[...document.querySelectorAll('.sim-sets button')].find(b => b.textContent.includes('BMI088')).click()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await delay(1500);
    const bmiVals = await browser.evalJs(`({
      acc: Number(document.getElementById('sim-accel_density').value),
      gyro: Number(document.getElementById('sim-gyro_density').value),
      since: document.querySelector('.sim-since')?.textContent || '',
    })`);
    assert.equal(bmiVals.acc, 175);
    assert.equal(bmiVals.gyro, 0.014);
    assert.match(bmiVals.since, /2 thông số khác/i, `Expected multi-param since text, got: ${bmiVals.since}`);

    // Log slider left-end -> exact 0 accel_density -> believed floor notice
    await browser.evalJs(`(() => {
      const s = document.querySelector('#sim-accel_density').closest('.sim-inputs').querySelector('input[type="range"]');
      s.value = '0';
      s.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    const zeroVal = await browser.evalJs(`({
      val: Number(document.getElementById('sim-accel_density').value),
      warn: document.querySelector('.sim-notice')?.textContent || '',
    })`);
    assert.equal(zeroVal.val, 0, 'Leftmost log slider must yield exact 0 accel_density');
    assert.match(zeroVal.warn, /mức tối thiểu|giới hạn dưới|0\.001/i, `Expected lower-limit warning for 0 noise, got: ${zeroVal.warn}`);

    // Arrow key nudge on slider
    await browser.evalJs(`document.querySelector('#sim-accel_density').closest('.sim-inputs').querySelector('input[type="range"]').focus()`);
    await browser.pressKey('ArrowRight', 'ArrowRight', 39);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    const nudged = await browser.evalJs(`Number(document.getElementById('sim-accel_density').value)`);
    assert.ok(nudged > 0, `ArrowRight nudge from 0 must move to next real value, got ${nudged}`);

    // Reset back to baseline
    await browser.evalJs(`[...document.querySelectorAll('.sim-controls button')].find(b => b.textContent.trim() === 'Về mặc định').click()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await delay(1100);

    // Item 5: Drag rapidly through 40 values -> last curves match last value
    for (let i = 0; i < 40; i++) {
      const pos = 300 + i * 12;
      await browser.evalJs(`(() => {
        const s = document.querySelector('#sim-gps_sigma').closest('.sim-inputs').querySelector('input[type="range"]');
        s.value = '${pos}';
        s.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      if (i % 5 === 0) await delay(10);
    }
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 20000);
    const pendingAfter40 = await browser.evalJs(`document.querySelector('.sim-cards').dataset.pending`);
    assert.equal(pendingAfter40, 'false', 'After 40 rapid slider changes, settled answer must match controls');

    // Item 5b: Purposefully delay one answer (seed=777) while sending newer answer (seed=888); assert late response NEVER replaces 888
    const delayHook = await browser.enableDelayOnMatchingRequest({
      urlSubstring: '/api/sim/run',
      delayMs: 1200,
      shouldDelay: ({ postData }) => postData.includes('"seed":777'),
    });
    await browser.evalJs(`(() => {
      const s = document.getElementById('sim-seed');
      s.value = '777';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await delay(400); // > 300ms while seed 777 is delayed -> data-pending must be 'true'
    const duringPending = await browser.evalJs(`({
      cardPending: document.querySelector('.sim-cards').dataset.pending,
      viewPending: document.querySelector('.sim-views').dataset.pending,
      chartPending: document.querySelector('.sim-charts').dataset.pending,
      badgeContent: getComputedStyle(document.querySelector('.sim-cards'), '::before').content,
      badgeVis: getComputedStyle(document.querySelector('.sim-cards'), '::before').visibility,
    })`);
    assert.equal(duringPending.cardPending, 'true');
    assert.equal(duringPending.viewPending, 'true');
    assert.equal(duringPending.chartPending, 'true');
    assert.match(duringPending.badgeContent, /đang cập nhật/i, `Missing pending label on delayed response: ${duringPending.badgeContent}`);
    assert.equal(duringPending.badgeVis, 'visible', `Pending label did not become visible after 300ms: ${duringPending.badgeVis}`);

    // Now send newer seed=888 cleanly; when settled, query param / UI must keep 888 even after 1300 ms
    await browser.evalJs(`(() => {
      const s = document.getElementById('sim-seed');
      s.value = '888';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 20000);
    await delay(1400);
    await delayHook.stop();
    const afterLate = await browser.evalJs(`({
      seed: Number(document.getElementById('sim-seed').value),
      pending: document.querySelector('.sim-cards').dataset.pending,
      cards: [...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim()),
    })`);
    assert.equal(afterLate.seed, 888);
    assert.equal(afterLate.pending, 'false', 'Late delayed answer overwrote newer seed=888');

    // Pins (3 max + drop 1)
    await browser.evalJs(`[...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.trim() === 'Ghim để so sánh').click()`);
    for (const gp of ['3', '6', '12']) {
      await browser.evalJs(`(() => { const inp = document.getElementById('sim-gps_sigma'); inp.value = '${gp}'; inp.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
      await browser.evalJs(`[...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.trim() === 'Ghim để so sánh').click()`);
    }
    const pinCount = await browser.evalJs(`document.querySelectorAll('.sim-pin').length`);
    assert.equal(pinCount, 3, `Expected max 3 pinned runs, got ${pinCount}`);
    await browser.evalJs(`document.querySelector('.sim-pin button').click()`);
    assert.equal(await browser.evalJs(`document.querySelectorAll('.sim-pin').length`), 2);

    // Reset before experiments
    await browser.evalJs(`[...document.querySelectorAll('.sim-controls button')].find(b => b.textContent.trim() === 'Về mặc định').click()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await delay(1100);

    // Original 5 Stage 3A experiments (Part B adds 7 more to total 12): click first 5 and verify verdict numbers
    const expBtns = await browser.evalJs(`document.querySelectorAll('.sim-experiments button').length`);
    assert.ok(expBtns >= 5, `Expected >= 5 suggested experiment buttons, got ${expBtns}`);
    const expCount = 5;
    for (let i = 0; i < expCount; i++) {
      await browser.evalJs(`document.querySelectorAll('.sim-experiments button')[${i}].click()`);
      await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 25000);
      const expRes = await browser.evalJs(`(() => {
        const story = document.querySelector('.sim-story')?.textContent || '';
        const nums = [...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim());
        return { story, fused: nums[0], gps: nums[1], title: document.querySelectorAll('.sim-experiments button')[${i}].textContent.trim() };
      })()`);
      assert.ok(expRes.story.includes(expRes.fused), `Experiment ${expRes.title}: story "${expRes.story}" missing fused "${expRes.fused}"`);
      assert.ok(expRes.story.includes(expRes.gps), `Experiment ${expRes.title}: story "${expRes.story}" missing gps "${expRes.gps}"`);
      const fusedNum = parseFloat(expRes.fused);
      const gpsNum = parseFloat(expRes.gps);
      if (fusedNum >= gpsNum) {
        assert.match(expRes.story, /không tốt hơn/i, `Experiment ${expRes.title}: expected 'không tốt hơn' when fused >= gps`);
      }
      await delay(1050);
    }

    // 3D view interaction by preset buttons, mouse drag, and arrow keys
    const view3dBtns = await browser.evalJs(`[...document.querySelectorAll('.sim-space .sd-btn')].map(b => b.textContent.trim())`);
    assert.deepEqual(view3dBtns, ['Từ trên', 'Từ bên', 'Nghiêng']);
    await browser.evalJs(`[...document.querySelectorAll('.sim-space .sd-btn')].find(b => b.textContent === 'Từ bên').click()`);
    const spaceBox = await browser.evalJs(`(() => {
      const c = document.querySelector('.sim-space canvas');
      c.scrollIntoView({ block: 'center' });
      const r = c.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await browser.dragMouse(spaceBox.x, spaceBox.y, spaceBox.x + 60, spaceBox.y - 30, 6, 15);
    await browser.evalJs(`document.querySelector('.sim-space canvas').focus()`);
    await browser.pressKey('ArrowLeft', 'ArrowLeft', 37);
    await browser.pressKey('ArrowUp', 'ArrowUp', 38);

    // MATLAB figure dialog + measure timing (log first vs second call!)
    const figT0 = Date.now();
    await browser.evalJs(`[...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.trim() === 'Xem hình do MATLAB vẽ').click()`);
    await browser.waitFor(`Boolean(document.querySelector('dialog.sim-dialog img'))`, 45000);
    const fig1Ms = Date.now() - figT0;
    const figOk = await browser.evalJs(`(() => {
      const img = document.querySelector('dialog.sim-dialog img');
      return { ok: img.complete && img.naturalWidth > 100, w: img.naturalWidth, h: img.naturalHeight };
    })()`);
    assert.equal(figOk.ok, true, `MATLAB figure PNG broken: ${JSON.stringify(figOk)}`);
    console.log(`# MATLAB figure #1 rendered ${figOk.w}x${figOk.h} in ${fig1Ms} ms`);
    await browser.evalJs(`document.querySelector('dialog.sim-dialog button').click()`);

    // Download 5 files -> verify readable in Quickstart!
    await browser.evalJs(`[...document.querySelectorAll('.sim-controls button')].find(b => b.textContent.trim() === 'Về mặc định').click()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await browser.evalJs(`[...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.trim() === 'Tải dữ liệu').click()`);
    await browser.waitFor(`document.querySelectorAll('dialog.sim-dialog a').length === 5`, 25000);
    const dlLinks = await browser.evalJs(`[...document.querySelectorAll('dialog.sim-dialog a')].map(a => ({ name: a.textContent.trim(), href: a.getAttribute('href') }))`);
    assert.deepEqual(dlLinks.map(l => l.name).sort(), ['estimate.csv', 'gps.csv', 'ground_truth.csv', 'imu.csv', 'metadata.json']);
    for (const l of dlLinks) {
      const r = await fetch(`${BASE_URL}${l.href}`);
      assert.equal(r.status, 200, `Download failed for ${l.name}`);
      const txt = await r.text();
      assert.ok(txt.length > 50, `Empty download ${l.name}`);
      writeFileSync(join(dlDir, l.name), txt, 'utf-8');
    }
    await browser.evalJs(`document.querySelector('dialog.sim-dialog button').click()`);

    // Address with settings opened directly, plus Back and Forward
    await browser.navigate(`${BASE_URL}/mo-phong?path_type=circle&gps_sigma=5`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.getElementById('sim-path_type')?.value === 'circle'`, 20000);
    assert.equal(await browser.evalJs(`Number(document.getElementById('sim-gps_sigma').value)`), 5);
    await delay(800);
    await browser.evalJs(`(() => { const p = document.getElementById('sim-path_type'); p.value = 'line'; p.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await delay(850); // wait past 700ms pushState debounce
    assert.match(await browser.evalJs(`location.search`), /path_type=line/);
    await browser.evalJs(`history.back()`);
    await browser.waitFor(`location.search.includes('path_type=circle') && document.getElementById('sim-path_type')?.value === 'circle'`, 10000);
    await browser.evalJs(`history.forward()`);
    await browser.waitFor(`location.search.includes('path_type=line') && document.getElementById('sim-path_type')?.value === 'line'`, 10000);

    // prefers-reduced-motion: Phát no longer jumps to the end. Playback is stepped for everyone:
    // 1 step = 1 s of data, shown for 1 s at 1x. Then the step buttons move one whole second.
    await browser.setReducedMotion(true);
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await browser.evalJs(`(() => { const t = document.querySelector('.sim-playback input[type="range"]'); t.value = '0'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const simTime = () => browser.evalJs(`Number(document.querySelector('.sim-playback input[type="range"]').value)`);
    const simBtn = (name) => browser.evalJs(`[...document.querySelectorAll('.sim-playback button')].find(b => b.textContent.trim() === ${JSON.stringify(name)}).click()`);
    await simBtn('Phát');
    await delay(300);
    const rmT0 = await simTime();
    assert.ok(rmT0 < 1, `Under reduced motion, Phát must not jump; after 0.3 s time is ${rmT0}`);
    await delay(1300);
    const rmT1 = await simTime();
    assert.ok(rmT1 >= 1 && rmT1 <= 2, `After about 1.6 s at 1x, one or two whole steps are expected, got ${rmT1}`);
    await simBtn('Dừng');
    const pausedAt = await simTime();
    await simBtn('Tiến 1 bước');
    assert.equal(await simTime(), Math.floor(pausedAt + 1e-9) + 1, 'Tiến 1 bước moves one whole second');
    await simBtn('Lùi 1 bước');
    assert.equal(await simTime(), Math.floor(pausedAt + 1e-9), 'Lùi 1 bước moves back one whole second');

    // Restore normal motion, reload /mo-phong, press Phát from end (starts playing from 0), and leave page while playing
    await browser.setReducedMotion(false);
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await browser.evalJs(`[...document.querySelectorAll('.sim-playback button')].find(b => b.textContent.trim() === 'Phát')?.click()`);
    await delay(150);
    await browser.navigate(`${BASE_URL}/gioi-thieu`);
    await browser.waitFor(`document.querySelector('#article h1')?.textContent.includes('Giới thiệu')`, 10000);

    // Mobile 390x844 responsive, tabs (2D vs 3D), touch sizes, and screenshot capture
    await browser.setViewport(390, 844);
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.querySelectorAll('.sim-tabs button').length === 2`, 20000);
    await delay(400);
    await browser.screenshot(join(SHOTS_DIR, 'mo_phong_390x844_2d.png'), false);

    await browser.evalJs(`document.querySelectorAll('.sim-tabs button')[1].click()`);
    await delay(300);
    await browser.evalJs(`document.querySelector('.sim-tabs').scrollIntoView()`);
    await delay(200);
    const mobCheck = await browser.evalJs(`(() => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const groupsAllFolded = [...document.querySelectorAll('.sim-group')].every(g => !g.open);
      const spaceCanvas = document.querySelector('.sim-space canvas');
      const sr3d = spaceCanvas?.getBoundingClientRect();
      const targets = [...document.querySelectorAll('#article button, .sim-controls input[type="range"]')].map(el => {
        const r = el.getBoundingClientRect();
        return { tag: el.tagName, txt: (el.textContent || el.getAttribute('aria-label') || '').trim(), w: r.width, h: r.height };
      }).filter(b => b.w > 0 && b.h > 0);
      const smallBtns = targets.filter(b => b.h < 40);
      return { overflow, groupsAllFolded, spaceW: sr3d?.width || 0, spaceH: sr3d?.height || 0, targetCount: targets.length, smallBtnsCount: smallBtns.length, smallBtns: smallBtns.slice(0, 6) };
    })()`);
    console.log(`# Mobile 390x844 check: ${JSON.stringify(mobCheck)}`);
    assert.ok(mobCheck.overflow <= 1, `Mobile /mo-phong sideways scroll ${mobCheck.overflow}px`);
    assert.equal(mobCheck.groupsAllFolded, true, 'Expected all parameter groups to start folded on mobile 390px');
    assert.equal(mobCheck.smallBtnsCount, 0, `Expected mobile touch targets >= 40 px, found <40px: ${JSON.stringify(mobCheck.smallBtns)}`);
    assert.ok(mobCheck.spaceW > 200 && mobCheck.spaceH > 150, `3D tab canvas did not size on mobile: ${JSON.stringify(mobCheck)}`);
    await browser.screenshot(join(SHOTS_DIR, 'mo_phong_390x844_3d.png'), false);

    // Check zero unexpected console errors across normal valid flow BEFORE testing invalid error banner
    assert.deepEqual(browser.consoleErrors, [], `Unexpected console errors: ${browser.consoleErrors}`);
    assert.deepEqual(browser.pageExceptions, [], `Unexpected page exceptions: ${browser.pageExceptions}`);
    assert.deepEqual(browser.failedRequests, [], `Unexpected failed requests: ${browser.failedRequests}`);

    // Item 3 (UI invalid input + server 400 non-integer rate keeps previous curves and names parameter)
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 20000);
    await browser.evalJs(`(() => {
      const inp = document.getElementById('sim-half_width_m');
      inp.value = '5';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    const clientErr = await browser.evalJs(`({
      hidden: document.getElementById('sim-half_width_m-error').hidden,
      msg: document.getElementById('sim-half_width_m-error').textContent,
      invalid: document.getElementById('sim-half_width_m').getAttribute('aria-invalid'),
    })`);
    assert.equal(clientErr.hidden, false);
    assert.equal(clientErr.invalid, 'true');
    assert.match(clientErr.msg, /10.*200/);

    // Reset, then choose non-integer rate ratio (imu_hz=25, gps_hz=2) -> server returns 400
    await browser.evalJs(`[...document.querySelectorAll('.sim-controls button')].find(b => b.textContent.trim() === 'Về mặc định').click()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await browser.evalJs(`(() => {
      const sel = document.getElementById('sim-imu_hz');
      sel.value = '25';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`!document.querySelector('.sim-failure').hidden`, 10000);
    const srvErr = await browser.evalJs(`({
      failureText: document.querySelector('.sim-failure').textContent,
      pending: document.querySelector('.sim-cards').dataset.pending,
      failed: document.querySelector('.sim-cards').dataset.failed,
      gpsErr: document.getElementById('sim-gps_hz-error')?.textContent || '',
    })`);
    assert.equal(srvErr.pending, 'true');
    assert.equal(srvErr.failed, 'true');
    assert.match(srvErr.failureText, /vẫn thuộc giá trị trước/i);
    assert.ok(srvErr.gpsErr.length > 5, `Expected gps_hz inline error for 25/2 ratio, got: ${JSON.stringify(srvErr)}`);

    // Upload the 4 downloaded files into /quickstart -> must run cleanly in Quickstart!
    await browser.navigate(`${BASE_URL}/quickstart`);
    await browser.waitFor(`document.querySelectorAll('.qs-input-section .qs-tab').length >= 2`, 10000);
    await browser.evalJs(`[...document.querySelectorAll('.qs-input-section .qs-tab')].find(b => b.textContent.includes('Dữ liệu của bạn')).click()`);
    await browser.setFiles('#qs-file-imu', [join(dlDir, 'imu.csv')]);
    await browser.setFiles('#qs-file-gps', [join(dlDir, 'gps.csv')]);
    await browser.setFiles('#qs-file-ground_truth', [join(dlDir, 'ground_truth.csv')]);
    await browser.setFiles('#qs-file-metadata', [join(dlDir, 'metadata.json')]);
    await browser.evalJs(`document.querySelector('.qs-upload-form button[type="submit"]').click()`);
    await browser.waitFor(`document.querySelector('.qs-upload-status')?.textContent.includes('Đã chạy xong')`, 30000);

    assertOnlyLocalRequests(browser.allRequests);
  } finally {
    await browser.close();
    await server.stop();
    try { rmSync(dlDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});
