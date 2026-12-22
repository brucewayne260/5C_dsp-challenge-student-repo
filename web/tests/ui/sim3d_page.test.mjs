// Stage 3 Part D (/mo-phong?view=3d) comprehensive browser UI verification at 1440x900 and 390x844.
// Covers: offline stored S1..S4, solver options live without MATLAB, copied URLs & reload, unmatched links,
// card order & 3-per-row layout >=901px, Chart 1 GPS gap break, Week 2 live buttons & CSS, path scenarios,
// remedies on/off, height stretch 1x/2x/5x/auto, keyboard 3D rotation, playback, pins, 10 quick changes (last wins),
// error/retry, no-GTSAM shim mode, and 2D tab preservation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BASE_URL,
  PROJECT_ROOT,
  PYTHON_EXE,
  TEST_PORT,
  delay,
  launchBrowser,
  startServer,
  waitForMatlabReady,
} from './cdp_helper.mjs';

const SHOTS_DIR = join(tmpdir(), 'tester_sim3d_shots');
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
    assert.ok(url.startsWith('http://127.0.0.1:'), `External request URL detected: ${url}`);
  }
}

async function waitForSolver3dReady(baseUrl = BASE_URL, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${baseUrl}/api/status`);
      if (r.ok) {
        const st = await r.json();
        if (st.solver3d === 'ready' || st.solver3d === 'unavailable') return st;
      }
    } catch { /* retry */ }
    await delay(300);
  }
  throw new Error('solver3d did not leave starting state');
}

async function startNoGtsamServer(port = TEST_PORT) {
  const shimDir = mkdtempSync(join(tmpdir(), 'ui_nogtsam_'));
  writeFileSync(join(shimDir, 'gtsam.py'), "raise ImportError('Simulated missing gtsam')\n", 'utf-8');
  const sep = ';';
  const pyPath = process.env.PYTHONPATH ? `${shimDir}${sep}${process.env.PYTHONPATH}` : shimDir;
  const proc = spawn(PYTHON_EXE, [join(PROJECT_ROOT, 'web', 'server.py')], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, INSGPS_WEB_PORT: String(port), PYTHONPATH: pyPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return {
    proc,
    shimDir,
    async stop() {
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await Promise.race([new Promise((r) => proc.once('exit', r)), delay(4000)]);
        if (proc.exitCode === null) proc.kill('SIGKILL');
      }
      try { rmSync(shimDir, { recursive: true, force: true }); } catch { /* ignore */ }
    },
  };
}

test('Stage 3 Part D Offline (--no-matlab + GTSAM) UI at 1440 & 390 px', async () => {
  mkdirSync(SHOTS_DIR, { recursive: true });
  const server = await startServer({ noMatlab: true, port: TEST_PORT });
  const browser = await launchBrowser({ extraArgs: EDGE_UNTHROTTLE_ARGS });
  try {
    await waitForSolver3dReady(BASE_URL, 60000);
    const sampResp = await fetch(`${BASE_URL}/api/sim3d/samples`);
    assert.equal(sampResp.status, 200);
    const { samples } = await sampResp.json();
    assert.deepEqual(samples.map((s) => s.name), ['S1', 'S2', 'S3', 'S4']);
    const samplePayloads = {};
    for (const s of samples) {
      const r_s = await fetch(`${BASE_URL}/api/sim3d/samples/${s.name}`);
      assert.equal(r_s.status, 200);
      samplePayloads[s.name] = await r_s.json();
    }

    for (const [w, h] of [[1440, 900], [390, 844]]) {
      browser.resetLogs();
      await browser.setViewport(w, h);
      await browser.setReducedMotion(false);
      await browser.navigate(`${BASE_URL}/mo-phong?view=3d`);
      await browser.waitFor(
        `document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && ` +
        `document.querySelectorAll('.sim-cards3d .sim-card').length >= 5`,
        15000,
      );
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);

      // Verify tabs, Week 2 fixed note, locked path/sensors, unlocked solver options
      const init = await browser.evalJs(`(() => {
        const tabs = [...document.querySelectorAll('.sim-mode a')].map(a => ({
          txt: a.textContent.trim(), cur: a.getAttribute('aria-current'), href: a.getAttribute('href'),
        }));
        const cardTitles = [...document.querySelectorAll('.sim-cards3d .sim-card h3')].map(h => h.textContent.trim());
        const cardTops = [...document.querySelectorAll('.sim-cards3d .sim-card')].map(c => Math.round(c.getBoundingClientRect().top));
        const robustCtrl = document.getElementById('sim-robust');
        const scenarioCtrl = document.getElementById('sim-scenario');
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const txt = document.querySelector('#article')?.textContent || '';
        return { tabs, cardTitles, cardTops, robustDisabled: robustCtrl?.disabled, scenarioDisabled: scenarioCtrl?.disabled, overflow, txt };
      })()`);

      assert.ok(init.overflow <= 1, `Offline 3D @${w} horizontal overflow: ${init.overflow}`);
      assert.equal(init.tabs.length, 3);
      assert.equal(init.tabs[1].cur, 'page');
      assert.equal(init.scenarioDisabled, true, 'Scenario control must be locked offline');
      assert.equal(init.robustDisabled, false, 'GTSAM solver robust option must stay unlocked offline when GTSAM is ready');
      assert.match(init.txt, /Không so các số ở đây với số của tab 2D/);
      // Card order without gap (S1): rmse_h, rmse_3d, yaw_deg, GPS, IMU
      assert.deepEqual(init.cardTitles, [
        'Sai số ngang (RMSE)',
        'Sai số 3D (RMSE)',
        'Sai số hướng',
        'Chỉ dùng GPS (gồm cả khoảng lệch ăng-ten)',
        'Chỉ dùng IMU, bắt đầu từ trạng thái đúng',
      ]);
      if (w >= 901) {
        assert.equal(init.cardTops[0], init.cardTops[1]);
        assert.equal(init.cardTops[1], init.cardTops[2]);
        assert.ok(init.cardTops[3] > init.cardTops[0], `Expected row 2 below row 1 on >=901px: ${init.cardTops}`);
      }

      // Inspect all 4 stored sets S1..S4 (card order with/without gap, Chart 1 redraw, Chart 4 Week 2 reason)
      const c1Urls = {};
      for (const nm of ['S1', 'S2', 'S3', 'S4']) {
        const ref = samplePayloads[nm];
        await browser.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Bộ dữ liệu lưu sẵn"]');
          sel.value = ${JSON.stringify(nm)};
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await browser.waitFor(
          `document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && ` +
          `document.querySelector('.sim-cards3d .sim-card .sim-number')?.textContent?.trim() === ${JSON.stringify(`${ref.fusion.metrics.rmse_h.toFixed(2)} m`)}`,
          12000,
        );
        await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
        const snap = await browser.evalJs(`(() => {
          const titles = [...document.querySelectorAll('.sim-cards3d .sim-card h3')].map(h => h.textContent.trim());
          const nums = [...document.querySelectorAll('.sim-cards3d .sim-card .sim-number')].map(n => n.textContent.trim());
          const c1 = document.querySelectorAll('.sd-charts-grid .sd-panel canvas')[0]?.toDataURL() || '';
          const c4Read = document.querySelectorAll('.sd-charts-grid .sd-readout')[3]?.textContent || '';
          const href = location.search;
          return { titles, nums, c1, c4Read, href };
        })()`);
        if (ref.fusion.metrics.rmse_gap != null) {
          assert.deepEqual(snap.titles, [
            'Sai số ngang (RMSE)', 'Sai số 3D (RMSE)', 'Trong đoạn mất GPS',
            'Sai số hướng', 'Chỉ dùng GPS (gồm cả khoảng lệch ăng-ten)', 'Chỉ dùng IMU, bắt đầu từ trạng thái đúng',
          ]);
        } else {
          assert.deepEqual(snap.titles, [
            'Sai số ngang (RMSE)', 'Sai số 3D (RMSE)',
            'Sai số hướng', 'Chỉ dùng GPS (gồm cả khoảng lệch ăng-ten)', 'Chỉ dùng IMU, bắt đầu từ trạng thái đúng',
          ]);
        }
        assert.match(snap.c4Read, /Không có trong dữ liệu tuần 2/i);
        assert.ok(snap.href.includes(`sample=${nm}`), `URL missing sample=${nm}: ${snap.href}`);
        c1Urls[nm] = snap.c1;
      }
      assert.notEqual(c1Urls.S1, c1Urls.S3, 'Chart 1 must redraw between S1 and S3');

      // Live GTSAM option change without MATLAB on S2 + copied URL / reload reproduction
      await browser.evalJs(`(() => {
        const sel = document.querySelector('select[aria-label="Bộ dữ liệu lưu sẵn"]');
        sel.value = 'S2';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && location.search.includes('sample=S2')`, 10000);
      await browser.evalJs(`(() => {
        const rb = document.getElementById('sim-robust');
        rb.value = 'none';
        rb.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && location.search.includes('robust=none')`, 25000);
      const copied = await browser.evalJs(`({ href: location.href, num: document.querySelector('.sim-cards3d .sim-card .sim-number')?.textContent?.trim() })`);
      await browser.navigate('about:blank');
      await browser.navigate(copied.href);
      await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.querySelector('select[aria-label="Bộ dữ liệu lưu sẵn"]')?.value === 'S2'`, 25000);
      const afterReload = await browser.evalJs(`({ robust: document.getElementById('sim-robust')?.value, num: document.querySelector('.sim-cards3d .sim-card .sim-number')?.textContent?.trim() })`);
      assert.equal(afterReload.robust, 'none');
      assert.equal(afterReload.num, copied.num);

      if (w === 390) {
        await browser.screenshot(join(SHOTS_DIR, 'sim3d_offline_s3_390.png'), false);
      } else {
        await browser.evalJs(`document.querySelectorAll('.sd-charts-grid .sd-panel')[0]?.scrollIntoView({ block: 'center' })`);
        await delay(150);
        await browser.screenshot(join(SHOTS_DIR, 'sim3d_offline_s3_1440_chart1.png'), false);
      }
      assert.deepEqual(browser.consoleErrors, []);
      assert.deepEqual(browser.pageExceptions, []);
      assert.deepEqual(browser.failedRequests, []);
    }

    // Finding 3: Same-view 3D SPA navigation & Back/Forward between S1 and S3 (offline)
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong?view=3d&sample=S1`);
    await browser.waitFor(`document.querySelector('select[aria-label="Bộ dữ liệu lưu sẵn"]')?.value === 'S1' && document.querySelector('.sim-cards3d')?.dataset?.pending === 'false'`, 12000);
    await browser.evalJs(`(() => {
      const a = document.createElement('a');
      a.href = '/mo-phong?view=3d&sample=S3';
      a.id = 'test-s3-nav';
      document.body.appendChild(a);
      a.click();
      a.remove();
    })()`);
    await browser.waitFor(
      `document.querySelector('select[aria-label="Bộ dữ liệu lưu sẵn"]')?.value === 'S3' && ` +
      `document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && ` +
      `document.querySelector('.sim-cards3d')?.textContent?.includes('Trong đoạn mất GPS')`,
      12000,
    );
    await browser.evalJs(`history.back()`);
    await browser.waitFor(
      `document.querySelector('select[aria-label="Bộ dữ liệu lưu sẵn"]')?.value === 'S1' && ` +
      `document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && ` +
      `!document.querySelector('.sim-cards3d')?.textContent?.includes('Trong đoạn mất GPS')`,
      12000,
    );
    await browser.evalJs(`history.forward()`);
    await browser.waitFor(
      `document.querySelector('select[aria-label="Bộ dữ liệu lưu sẵn"]')?.value === 'S3' && ` +
      `document.querySelector('.sim-cards3d')?.dataset?.pending === 'false'`,
      12000,
    );

    // Finding 4: Obsolete async mount3d cancelled when leaving to 2D / another page under delayed /api/sim3d/parameters
    for (const [leaveHref, stayPath, checkExpr] of [
      ['/mo-phong', '/mo-phong', `location.search === '' && document.querySelectorAll('.sim-cards3d').length === 0 && document.querySelectorAll('.sim-cards .sim-card').length === 3`],
      ['/gioi-thieu', '/gioi-thieu', `location.search === '' && document.querySelectorAll('.sim-cards3d').length === 0 && Boolean(document.querySelector('#article h1')?.textContent?.includes('Giới thiệu'))`],
    ]) {
      await browser.navigate(`${BASE_URL}/mo-phong`);
      await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 10000);
      const delayer = await browser.enableDelayOnMatchingRequest({ urlSubstring: 'sim3d/parameters', shouldDelay: () => true, delayMs: 1700 });
      try {
        await browser.evalJs(`document.querySelector('.sim-mode a[href="/mo-phong?view=3d"]').click()`);
        await delay(150);
        await browser.evalJs(`(() => {
          const a = document.createElement('a');
          a.href = ${JSON.stringify(leaveHref)};
          document.body.appendChild(a);
          a.click();
          a.remove();
        })()`);
        await delay(2200);
        assert.equal(delayer.getHitCount(), 1, `Expected delayed /api/sim3d/parameters hit for leave->${stayPath}`);
        assert.equal(await browser.evalJs(checkExpr), true, `Delayed obsolete mount3d leaked onto ${stayPath}`);
      } finally {
        await delayer.stop();
      }
    }

    // Quick switching both ways 2D <-> 3D without waiting between clicks -> settles cleanly on final tab
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 10000);
    for (let k = 0; k < 6; k++) {
      const targetHref = k % 2 === 0 ? '/mo-phong?view=3d' : '/mo-phong';
      await browser.evalJs(`document.querySelector('.sim-mode a[href="' + ${JSON.stringify(targetHref)} + '"]')?.click()`);
      await delay(35);
    }
    await browser.waitFor(
      `location.search === '' && document.querySelectorAll('.sim-cards3d').length === 0 && ` +
      `document.querySelectorAll('.sim-cards .sim-card').length === 3 && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`,
      12000,
    );
    await browser.evalJs(`document.querySelector('.sim-mode a[href="/mo-phong?view=3d"]').click()`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.querySelectorAll('.sim-cards3d .sim-card').length >= 5`, 12000);
    // Offline Chart 1 Log/Linear toggle on S4 (with outliers -> large GPS error spikes) at 1440 and 390
    for (const [bw, bh] of [[1440, 900], [390, 844]]) {
      await browser.setViewport(bw, bh);
      await browser.navigate(`${BASE_URL}/mo-phong?view=3d&sample=S4&robust=none`);
      await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.querySelectorAll('.sd-charts-grid .sd-panel canvas').length === 5`, 25000);
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const cLin = await browser.evalJs(`document.querySelectorAll('.sd-charts-grid .sd-panel canvas')[0]?.toDataURL() || ''`);
      await browser.evalJs(`[...document.querySelectorAll('.sd-charts-grid .sd-panel:first-child button')].find(b => b.textContent.trim() === 'Log').click()`);
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const cLog = await browser.evalJs(`document.querySelectorAll('.sd-charts-grid .sd-panel canvas')[0]?.toDataURL() || ''`);
      assert.notEqual(cLog, cLin, `Offline Chart 1 Log toggle failed at ${bw}px`);
      assert.ok((await browser.evalJs(`document.documentElement.scrollWidth - window.innerWidth`)) <= 1);
    }

    // Unmatched deep link offline shows MATLAB notice
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong?view=3d&size=150`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false'`, 12000);
    const noticeTxt = await browser.evalJs(`[...document.querySelectorAll('.sim-notice')].filter(n => !n.hidden).map(n => n.textContent.trim()).join(' ')`);
    assert.match(noticeTxt, /cần MATLAB/i);
    assertOnlyLocalRequests(browser.allRequests);
  } finally {
    await browser.close();
    await server.stop();
  }
});

test('Stage 3 Part D No-GTSAM Shim: live MATLAB data works cleanly with clear unavailable sentence & disabled Pin', async () => {
  // No-GTSAM shim server: live MATLAB data works cleanly, displays clear no-GTSAM sentence, disables Pin button
  const ngSrv = await startNoGtsamServer(TEST_PORT);
  const browser2 = await launchBrowser({ extraArgs: EDGE_UNTHROTTLE_ARGS });
  try {
    await waitForMatlabReady(BASE_URL, 90000);
    await waitForSolver3dReady(BASE_URL, 30000);
    await browser2.setViewport(1440, 900);
    await browser2.navigate(`${BASE_URL}/mo-phong?view=3d`);
    await browser2.waitFor(
      `document.querySelector('.sim-views')?.dataset?.pending === 'false' && ` +
      `document.querySelectorAll('.sim-cards3d .sim-card').length === 2`,
      30000,
    );
    await delay(300);
    const ngUi = await browser2.evalJs(`({
      txt: document.querySelector('#article')?.textContent || '',
      pinDisabled: [...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.includes('Ghim'))?.disabled,
    })`);
    assert.match(ngUi.txt, /không có GTSAM/i);
    assert.equal(ngUi.pinDisabled, true);
    assert.deepEqual(browser2.consoleErrors, []);
    assert.deepEqual(browser2.pageExceptions, []);
  } finally {
    await browser2.close();
    await ngSrv.stop();
  }
});

test('Stage 3 Part D Live MATLAB + GTSAM: scenarios, Week 2 sets, height stretch, keyboard, playback, pins, 10 quick updates, errors, 2D check', async () => {
  mkdirSync(SHOTS_DIR, { recursive: true });
  const server = await startServer({ noMatlab: false, port: TEST_PORT });
  const browser = await launchBrowser({ extraArgs: EDGE_UNTHROTTLE_ARGS });
  try {
    await waitForMatlabReady(BASE_URL, 120000);
    await waitForSolver3dReady(BASE_URL, 60000);
    await browser.setViewport(1440, 900);
    await browser.setReducedMotion(false);
    await browser.navigate(`${BASE_URL}/mo-phong?view=3d`);
    await browser.waitFor(
      `document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && ` +
      `document.querySelectorAll('.sim-cards3d .sim-card').length >= 5`,
      45000,
    );
    await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);

    // 1. Check Week 2 buttons styling + card order (3 per row on 1440 px) + screenshot
    const liveInit = await browser.evalJs(`(() => {
      const setBtns = [...document.querySelectorAll('.sim-sets button')];
      const styles = setBtns.map(b => {
        const s = getComputedStyle(b);
        const r = b.getBoundingClientRect();
        return { txt: b.textContent.trim(), border: s.borderTopWidth, h: r.height };
      });
      const titles = [...document.querySelectorAll('.sim-cards3d .sim-card h3')].map(h => h.textContent.trim());
      return { styles, titles };
    })()`);
    assert.equal(liveInit.styles.length, 4, 'Expected 4 Week 2 scenario buttons');
    for (const s of liveInit.styles) {
      assert.ok(parseFloat(s.border) >= 1 && s.h >= 30, `Unstyled Week 2 button: ${JSON.stringify(s)}`);
    }
    await browser.screenshot(join(SHOTS_DIR, 'sim3d_live_1440.png'), false);

    // 2. Test height stretch buttons (1x, 2x, 5x, Tự động) + 3D view presets + keyboard rotation
    for (const lbl of ['1×', '2×', '5×', 'Tự động']) {
      await browser.evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(lbl)}).click()`);
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const sr = await browser.evalJs(`document.querySelector('.sim-views .sd-panel:first-child .sd-sr-only')?.textContent || ''`);
      assert.ok(sr.length > 0 || lbl === 'Tự động');
    }
    const c3dBeforeKey = await browser.evalJs(`document.querySelector('.sim-views canvas')?.toDataURL() || ''`);
    await browser.evalJs(`document.querySelector('.sim-views canvas').focus()`);
    await browser.pressKey('ArrowRight', 'ArrowRight', 39);
    await browser.pressKey('ArrowRight', 'ArrowRight', 39);
    await browser.pressKey('ArrowUp', 'ArrowUp', 38);
    await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const c3dAfterKey = await browser.evalJs(`document.querySelector('.sim-views canvas')?.toDataURL() || ''`);
    assert.notEqual(c3dAfterKey, c3dBeforeKey, 'Keyboard arrows must rotate 3D real-height view');

    // 3. Playback button & time slider + signal 5s/full toggle
    await browser.evalJs(`[...document.querySelectorAll('.sim-playback button')].find(b => b.textContent.trim() === 'Phát').click()`);
    await delay(250);
    await browser.evalJs(`[...document.querySelectorAll('.sim-playback button')].find(b => b.textContent.trim() === 'Dừng')?.click()`);
    await browser.evalJs(`(() => {
      const r = document.querySelector('.sim-playback input[type="range"]');
      r.value = r.max;
      r.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);

    // 4. Pinning + offset off -> card value change + unpin
    await browser.evalJs(`[...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.includes('Ghim')).click()`);
    await browser.waitFor(`document.querySelectorAll('.sim-pin').length === 1`, 5000);
    await browser.evalJs(`(() => {
      const b = document.getElementById('sim-bias');
      b.value = 'off';
      b.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && location.search.includes('bias=off')`, 30000);
    const storyOff = await browser.evalJs(`document.querySelector('#article').textContent`);
    assert.match(storyOff, /Độ lệch của IMU không được ước lượng vì đang tắt/i);
    await browser.evalJs(`document.querySelector('.sim-pin button').click()`);
    assert.equal(await browser.evalJs(`document.querySelectorAll('.sim-pin').length`), 0);

    // 5. Scenario switching + copied URL reload + mobile 390x844
    await browser.evalJs(`(() => {
      const s = document.getElementById('sim-scenario');
      s.value = 'circle';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && location.search.includes('scenario=circle')`, 30000);
    const circleUrl = await browser.evalJs(`location.href`);
    const circleNum = await browser.evalJs(`document.querySelector('.sim-cards3d .sim-card .sim-number')?.textContent?.trim()`);
    await browser.navigate('about:blank');
    await browser.navigate(circleUrl);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.getElementById('sim-scenario')?.value === 'circle'`, 30000);
    assert.equal(await browser.evalJs(`document.querySelector('.sim-cards3d .sim-card .sim-number')?.textContent?.trim()`), circleNum);

    // Finding 2 (live MATLAB): outlierProb uses solver fraction (0.1 / 0.3) in URL & reload, percent (10 / 30) in control
    await browser.navigate(`${BASE_URL}/mo-phong?view=3d&outlierProb=0.1`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.getElementById('sim-outlierProb')?.value === '10'`, 30000);
    assert.ok((await browser.evalJs(`location.search`)).includes('outlierProb=0.1'));
    await browser.evalJs(`(() => {
      const inp = document.getElementById('sim-outlierProb');
      inp.value = '30';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && location.search.includes('outlierProb=0.3')`, 30000);
    const probUrl = await browser.evalJs(`location.href`);
    assert.ok(!probUrl.includes('outlierProb=30'), `URL leaked percent instead of fraction: ${probUrl}`);
    await browser.navigate('about:blank');
    await browser.navigate(probUrl);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false'`, 30000);
    assert.equal(await browser.evalJs(`document.getElementById('sim-outlierProb')?.value`), '30');

    // Finding 3 (live MATLAB): Same-view 3D SPA navigation & Back/Forward preserve exact state
    await browser.navigate(`${BASE_URL}/mo-phong?view=3d&seed=42`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.getElementById('sim-seed')?.value === '42'`, 30000);
    await browser.evalJs(`(() => {
      const a = document.createElement('a');
      a.href = '/mo-phong?view=3d&seed=55&robust=cauchy';
      document.body.appendChild(a);
      a.click();
      a.remove();
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.getElementById('sim-seed')?.value === '55' && document.getElementById('sim-robust')?.value === 'cauchy'`, 30000);
    await browser.evalJs(`history.back()`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.getElementById('sim-seed')?.value === '42'`, 30000);
    await browser.evalJs(`history.forward()`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.getElementById('sim-seed')?.value === '55'`, 30000);

    // Finding 7 (live MATLAB): Allowed >60m error run (bias=off, biasScale=3) renders uncapped Chart 1 & Log toggle at 1440 and 390 px
    for (const [bw, bh] of [[1440, 900], [390, 844]]) {
      await browser.setViewport(bw, bh);
      await browser.navigate(`${BASE_URL}/mo-phong?view=3d&bias=off&biasScale=3`);
      await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.querySelectorAll('.sim-cards3d .sim-card').length >= 5`, 35000);
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const linShot = await browser.evalJs(`(() => {
        const num = parseFloat(document.querySelector('.sim-cards3d .sim-card .sim-number')?.textContent || '0');
        const c1 = document.querySelectorAll('.sd-charts-grid .sd-panel canvas')[0]?.toDataURL() || '';
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        return { num, c1, overflow };
      })()`);
      assert.ok(linShot.num > 60, `Expected >60m horizontal error for bias=off biasScale=3, got ${linShot.num}`);
      assert.ok(linShot.overflow <= 1, `Bad-result @${bw} overflow ${linShot.overflow}`);
      await browser.evalJs(`document.querySelectorAll('.sd-charts-grid .sd-panel')[0].scrollIntoView({ block: 'center' })`);
      await delay(120);
      if (bw === 1440) await browser.screenshot(join(SHOTS_DIR, 'sim3d_bad60m_linear_1440.png'), false);
      await browser.evalJs(`[...document.querySelectorAll('.sd-charts-grid .sd-panel:first-child button')].find(b => b.textContent.trim() === 'Log').click()`);
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const logUrl = await browser.evalJs(`document.querySelectorAll('.sd-charts-grid .sd-panel canvas')[0]?.toDataURL() || ''`);
      assert.notEqual(logUrl, linShot.c1, `Chart 1 Log toggle did not redraw at ${bw}px`);
      await browser.screenshot(join(SHOTS_DIR, `sim3d_bad60m_log_${bw}.png`), false);
      await browser.evalJs(`[...document.querySelectorAll('.sd-charts-grid .sd-panel:first-child button')].find(b => b.textContent.trim() === 'Tuyến tính').click()`);
    }
    await browser.setViewport(1440, 900);

    await browser.setViewport(390, 844);
    await browser.navigate(`${BASE_URL}/mo-phong?view=3d`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false'`, 30000);
    await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const mob = await browser.evalJs(`({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      folded: [...document.querySelectorAll('.sim-group')].every(g => !g.open),
    })`);
    assert.ok(mob.overflow <= 1, `3D Mobile overflow ${mob.overflow}`);
    assert.equal(mob.folded, true);
    await browser.screenshot(join(SHOTS_DIR, 'sim3d_live_390.png'), false);

    // 6. 10 quick 3D changes in a row -> last one wins, equals fresh load of seed=110
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong?view=3d`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false'`, 30000);
    for (let s = 101; s <= 110; s++) {
      await browser.evalJs(`(() => {
        const inp = document.getElementById('sim-seed');
        inp.value = ${JSON.stringify(String(s))};
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await delay(80);
    }
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.getElementById('sim-seed')?.value === '110'`, 60000);
    const rapidNums = await browser.evalJs(`[...document.querySelectorAll('.sim-cards3d .sim-card .sim-number')].map(c => c.textContent.trim())`);
    await browser.navigate('about:blank');
    await browser.navigate(`${BASE_URL}/mo-phong?view=3d&seed=110`);
    await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false'`, 30000);
    const freshNums = await browser.evalJs(`[...document.querySelectorAll('.sim-cards3d .sim-card .sim-number')].map(c => c.textContent.trim())`);
    assert.deepEqual(rapidNums, freshNums, '10 rapid 3D changes must settle on seed=110 identically to fresh load');

    // 7. Refused input checks: client-side out-of-range (duration=20) & server 400 (duration=30 < needed standing+takeoff+ramps)
    assert.deepEqual(browser.consoleErrors, []);
    assert.deepEqual(browser.pageExceptions, []);
    await browser.evalJs(`(() => {
      const inp = document.getElementById('sim-duration');
      inp.value = '20';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    assert.equal(await browser.evalJs(`document.getElementById('sim-duration').getAttribute('aria-invalid')`), 'true');
    await browser.evalJs(`(() => {
      const inp = document.getElementById('sim-duration');
      inp.value = '30';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`!document.querySelector('.sim-failure').hidden`, 10000);
    assert.match(await browser.evalJs(`document.querySelector('.sim-failure').textContent`), /giá trị trước/i);

    // Finding 5 (live MATLAB, two browser tabs open at once): Page 2 keeps solving/finishes after Page 1 leaves 3D via /api/sim3d/leave
    const tab2 = await browser.cdp.send('Target.createTarget', { url: 'about:blank' });
    const s2 = (await browser.cdp.send('Target.attachToTarget', { targetId: tab2.targetId, flatten: true })).sessionId;
    await browser.cdp.send('Page.enable', {}, s2);
    await browser.cdp.send('Runtime.enable', {}, s2);
    await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, s2);
    const evalT2 = async (expr) => {
      const r = await browser.cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s2);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result?.value;
    };
    await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/mo-phong?view=3d&seed=77` }, s2);
    const dl2 = Date.now() + 30000;
    while (Date.now() < dl2) {
      if (await evalT2(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.getElementById('sim-seed')?.value === '77'`)) break;
      await delay(150);
    }
    assert.equal(await evalT2(`document.querySelector('.sim-cards3d')?.dataset?.pending`), 'false');

    // Busy worker in Tab 2 (fixedlag 30), queue solve in Tab 1 (fixedlag) & newer option in Tab 2 (batch), then Tab 1 leaves to 2D
    await evalT2(`(() => { const sv = document.getElementById('sim-solver'); sv.value = 'fixedlag'; sv.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await delay(250);
    await browser.evalJs(`(() => { const sv = document.getElementById('sim-solver'); sv.value = 'fixedlag'; sv.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await delay(120);
    await evalT2(`(() => { const sv = document.getElementById('sim-solver'); sv.value = 'batch'; sv.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await delay(100);
    await browser.evalJs(`document.querySelector('.sim-mode a[href="/mo-phong"]').click()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.querySelectorAll('.sim-card').length === 3`, 25000);
    const dl2b = Date.now() + 45000;
    while (Date.now() < dl2b) {
      if (await evalT2(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.getElementById('sim-solver')?.value === 'batch'`)) break;
      await delay(200);
    }
    assert.equal(await evalT2(`document.querySelector('.sim-cards3d')?.dataset?.pending`), 'false', 'Tab 2 must complete after Tab 1 left 3D');
    assert.equal(await evalT2(`document.getElementById('sim-seed')?.value`), '77');
    await browser.cdp.send('Target.closeTarget', { targetId: tab2.targetId });

    const leaveCalls = browser.allRequests.filter((u) => u.includes('/api/sim3d/leave'));
    assert.ok(leaveCalls.length >= 1, `Expected POST /api/sim3d/leave on departing 3D tab, saw requests: ${leaveCalls}`);
    assertOnlyLocalRequests(browser.allRequests);
  } finally {
    await browser.close();
    await server.stop();
  }
});
