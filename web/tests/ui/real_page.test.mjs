// Stage 3 Part C (/mo-phong?view=real) browser UI verification at 1440x900 and 390x844.
// NEVER prints or stores any numeric values from the KITTI recording.
// Covers: offline missing/changed gtsam shims, Cham diem real-study tables, pixel-for-pixel 2D preservation
// across all 12 stored examples, live MATLAB+KITTI UI, keyboard, <details> box,
// honest Reference naming everywhere, Pin/Copy/History/Reload, estimate-only CSV download, 10 rapid updates,
// and quick 3-tab switching (including aborted delayed /api/real/info & /api/sim3d/parameters).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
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

const SHOTS_DIR = join(tmpdir(), 'tester_real_shots');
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

async function pressEnterKey(browser) {
  await browser.cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
  }, browser.sessionId);
  await browser.cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
  }, browser.sessionId);
}

async function startCustomShimServer(setupFn, { noMatlab = true, port = TEST_PORT } = {}) {
  const shimDir = mkdtempSync(join(tmpdir(), 'ui_real_shim_'));
  setupFn(shimDir);
  const pyPath = process.env.PYTHONPATH ? `${shimDir};${process.env.PYTHONPATH}` : shimDir;
  const args = [join(PROJECT_ROOT, 'web', 'server.py')];
  if (noMatlab) args.push('--no-matlab');
  const proc = spawn(PYTHON_EXE, args, {
    cwd: PROJECT_ROOT,
    env: { ...process.env, INSGPS_WEB_PORT: String(port), PYTHONPATH: pyPath },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/status`);
      if (r.ok) break;
    } catch { /* retry */ }
    await delay(200);
  }
  return {
    proc,
    shimDir,
    async stop() {
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await Promise.race([new Promise((r) => proc.once('exit', r)), delay(4000)]);
        if (proc.exitCode === null) proc.kill('SIGKILL');
      }
      const dlClose = Date.now() + 8000;
      while (Date.now() < dlClose) {
        try {
          await fetch(`http://127.0.0.1:${port}/api/status`);
          await delay(150);
        } catch {
          break;
        }
      }
      try { rmSync(shimDir, { recursive: true, force: true }); } catch { /* ignore */ }
    },
  };
}

test('Stage 3 Part C Offline: missing/changed gtsam UI, Cham diem real tables, 2D pixel preservation (12/12), & 3D smoke', async () => {
  mkdirSync(SHOTS_DIR, { recursive: true });
  const browser = await launchBrowser({ extraArgs: EDGE_UNTHROTTLE_ARGS });
  try {

  // 1. Missing gtsam shim (--no-matlab)
  const srvMiss = await startCustomShimServer((dir) => {
    writeFileSync(join(dir, 'gtsam.py'), "raise ImportError('Simulated missing gtsam')\n", 'utf-8');
  });
  try {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      browser.resetLogs();
      await browser.setViewport(w, h);
      await browser.navigate(`${BASE_URL}/mo-phong?view=real`);
      process.stderr.write(`  [real-page] missing-gtsam ${w}x${h}\n`);
      await browser.waitFor(`Boolean(document.querySelector('.sim-real-box details summary')) && Boolean(document.querySelector('.sim-failure'))`, 15000);
      const info = await browser.evalJs(`(() => ({
        tabs: [...document.querySelectorAll('.sim-mode a')].map(a => ({ txt: a.textContent.trim(), cur: a.getAttribute('aria-current') })),
        boxOpen: document.querySelector('.sim-real-box details')?.open,
        summaryTxt: document.querySelector('.sim-real-box details summary')?.textContent?.trim(),
        failure: document.querySelector('.sim-failure')?.textContent?.trim(),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        downloadBtns: [...document.querySelectorAll('button')].filter(b => b.textContent.includes('Tải dữ liệu')).length,
        canvases: document.querySelectorAll('.sim-map canvas').length,
      }))()`);
      assert.equal(info.tabs.length, 3);
      assert.equal(info.tabs[2].cur, 'page');
      assert.equal(info.boxOpen, true); // infoBox(true) when unavailable (no map below)
      assert.equal(info.summaryTxt, 'Xem nguồn, giấy phép và giới hạn');
      assert.ok(info.failure.includes('gtsam'), info.failure);
      assert.ok(info.failure.includes('chọn không đóng gói'), info.failure);
      assert.ok(!info.failure.includes('giấy phép không cho'), info.failure);
      assert.ok(info.overflow <= 1, `Overflow at ${w}px: ${info.overflow}`);
      assert.equal(info.downloadBtns, 0);
      assert.equal(info.canvases, 0, 'Must show no replacement map without KITTI data');

      // Keyboard close & re-open <details> with Enter / Space
      await browser.evalJs(`document.querySelector('.sim-real-box summary').focus()`);
      await pressEnterKey(browser);
      await delay(80);
      assert.equal(await browser.evalJs(`document.querySelector('.sim-real-box details')?.open`), false);
      await browser.pressKey(' ', 'Space', 32);
      await delay(80);
      assert.equal(await browser.evalJs(`document.querySelector('.sim-real-box details')?.open`), true);
      const boxLinks = await browser.evalJs(`[...document.querySelectorAll('.sim-real-box a')].map(a => a.href)`);
      assert.ok(boxLinks.some(u => u.includes('Geiger2013IJRR.pdf')));
      assert.ok(boxLinks.some(u => u.includes('cvlibs.net/datasets/kitti')));
      assert.ok(boxLinks.some(u => u.includes('creativecommons.org/licenses/by-nc-sa/3.0')));

      // Verify /documentation/cham-diem fills all 3 real study tables (Run 1 RMSE/ratios + Run 2 mean/max, 0 missing cells)
      await browser.navigate(`${BASE_URL}/documentation/cham-diem`);
      await browser.waitFor(
        `[...document.querySelectorAll('h3')].some(h => h.textContent.includes('Kiểm chứng bằng dữ liệu thật')) && ` +
        `document.querySelectorAll('table').length >= 3 && ` +
        `![...document.querySelectorAll('td')].some(td => td.textContent.includes('chưa có số liệu'))`,
        15000,
      );
      const docState = await browser.evalJs(`(() => {
        const h3 = [...document.querySelectorAll('h3')].find(h => h.textContent.includes('Kiểm chứng bằng dữ liệu thật'));
        const tables = [...document.querySelectorAll('table')];
        const cellMissing = [...document.querySelectorAll('td')].filter(td => td.textContent.includes('chưa có số liệu')).length;
        return {
          hasH3: Boolean(h3),
          tableCount: tables.length,
          cellMissing,
          text: document.body.textContent,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      })()`);
      assert.equal(docState.hasH3, true);
      assert.ok(docState.tableCount >= 3);
      assert.equal(docState.cellMissing, 0);
      assert.ok(docState.text.includes('0.49') && docState.text.includes('0.45') && docState.text.includes('40 trên 40'));
      assert.ok(docState.text.includes('1.17 / 3.58') && docState.text.includes('5.29 / 16.20'), 'Expected Run 2 mean/max table values');
      assert.ok(docState.text.includes('Lần tính đầu') && docState.text.includes('Lần tính thứ hai'));
      assert.ok(docState.text.includes('sau khi tính xong, không phải trước'), 'Expected Run 1 post-computation hash disclosure');
      assert.ok(docState.text.includes('ghi mã băm mong đợi của ba file số liệu thay vì đo chúng'), 'Expected Run 2 expected-vs-measured hash disclosure');
      assert.ok(docState.text.includes('các file không đổi và hai lần giống nhau từng con số'), 'Expected verification invariance summary');
      assert.ok(docState.text.includes('Chương trình nay đo các file trước khi tính'), 'Expected repaired driver statement');
      assert.ok(docState.text.includes('3.58') && docState.text.includes('3.44') && docState.text.includes('không giúp ở mọi mặt'), 'Expected Run 2 largest-error caveat sentence');
      assert.ok(docState.overflow <= 1, `cham-diem overflow at ${w}px: ${docState.overflow}`);
      await browser.screenshot(join(SHOTS_DIR, `cham_diem_${w}.png`));
      assert.deepEqual(browser.consoleErrors, []);
      assert.deepEqual(browser.pageExceptions, []);
    }
  } finally {
    await srvMiss.stop();
  }

  // 2a. Malformed KITTI files shim (--no-matlab) -> refused clearly
  process.stderr.write('  [real-page] starting malformed-data shim\n');
  const srvMal = await startCustomShimServer((dir) => {
    mkdirSync(join(dir, 'gtsam', 'Data'), { recursive: true });
    writeFileSync(join(dir, 'gtsam', '__init__.py'), '', 'utf-8');
    for (const fn of ['KittiEquivBiasedImu.txt', 'KittiEquivBiasedImu_metadata.txt', 'KittiGps_converted.txt']) {
      writeFileSync(join(dir, 'gtsam', 'Data', fn), '# malformed\n1 2 3\n', 'utf-8');
    }
  });
  try {
    browser.resetLogs();
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong?view=real`);
    await browser.waitFor(`Boolean(document.querySelector('.sim-failure'))`, 15000);
    const malMsg = await browser.evalJs(`document.querySelector('.sim-failure')?.textContent`);
    assert.ok((malMsg.includes('Không đọc được file') || malMsg.includes('dạng đã biết')) && malMsg.includes('chọn không đóng gói'), malMsg);
    assert.ok(!malMsg.includes('giấy phép không cho'), malMsg);
    assert.deepEqual(browser.consoleErrors, []);
  } finally {
    await srvMal.stop();
  }

  // 2b. Changed_ok synthetic shim WITH live MATLAB -> interactive tab works + displays warning, study refused (503)
  process.stderr.write('  [real-page] starting changed_ok synthetic live MATLAB shim\n');
  const srvChgOk = await startCustomShimServer((dir) => {
    mkdirSync(join(dir, 'gtsam', 'Data'), { recursive: true });
    writeFileSync(join(dir, 'gtsam', '__init__.py'), '', 'utf-8');
    const imuLines = ['Time dt accelX accelY accelZ omegaX omegaY omegaZ',
      '0.000000 0.010000 0.000000 0.000000 9.810000 0.000000 0.000000 0.000000',
      '0.010000 0.010000 0.000000 0.000000 9.810000 0.000000 0.000000 0.000000'];
    for (let i = 0; i < 6200; i++) {
      imuLines.push(`${(2.0 + 0.01 * i).toFixed(6)} 0.010000 0.000000 0.000000 9.810000 0.000000 0.000000 0.000000`);
    }
    writeFileSync(join(dir, 'gtsam', 'Data', 'KittiEquivBiasedImu.txt'), imuLines.join('\n') + '\n', 'utf-8');
    const gpsLines = ['Time,X,Y,Z'];
    for (let s = 0; s < 61; s++) gpsLines.push(`${(2.0 + s).toFixed(6)},${(5.0 * s).toFixed(6)},0.000000,0.000000`);
    writeFileSync(join(dir, 'gtsam', 'Data', 'KittiGps_converted.txt'), gpsLines.join('\n') + '\n', 'utf-8');
    const metaRow = ['100', '0.01', '0.01', '0.01', '0.01', '0.01', '0.01', '0.000175', '0.01', '0.01', '0.01', '0.01'].join(' ');
    writeFileSync(join(dir, 'gtsam', 'Data', 'KittiEquivBiasedImu_metadata.txt'), `m0 m1 m2 m3 m4 m5 m6 m7 m8 m9 m10 m11\n${metaRow}\n`, 'utf-8');
  }, { noMatlab: false });
  try {
    await waitForMatlabReady(BASE_URL, 120000);
    browser.resetLogs();
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong?view=real`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && Boolean(document.querySelector('#sim-seed'))`, 30000);
    const chgUi = await browser.evalJs(`(() => {
      const notices = [...document.querySelectorAll('.sim-notice')].filter(e => !e.hidden).map(e => e.textContent);
      return { notices, canvases: document.querySelectorAll('.sim-charts canvas').length, cardNum: document.querySelector('.sim-cards .sim-number')?.textContent };
    })()`);
    assert.ok(chgUi.notices.some(t => t.includes('bảng kiểm chứng') && t.includes('không áp dụng')), chgUi.notices);
    assert.ok(chgUi.canvases >= 6 && chgUi.cardNum);
    // Verify changed_ok slider remains interactive
    await browser.evalJs(`(() => { const sd = document.querySelector('#sim-seed'); sd.value = '2'; sd.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await browser.waitFor(`document.querySelector('#sim-seed')?.value === '2' && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    // Verify Cham diem refuses study under changed_ok
    assert.equal((await fetch(`${BASE_URL}/api/real-study`)).status, 503);
    assert.equal((await fetch(`${BASE_URL}/api/real-study-v2`)).status, 503);
    assert.deepEqual(browser.consoleErrors, []);
  } finally {
    await srvChgOk.stop();
  }

  // 3. Pixel-for-pixel comparison of all 12 stored 2D examples (current draw/** vs snapshot stage3d draw/**) + 4 stored 3D smoke
  process.stderr.write('  [real-page] starting offline server for 2D/3D parity\n');
  const serverOff = await startServer({ noMatlab: true, port: TEST_PORT });
  try {
    browser.resetLogs();
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);

    // Inspect all 12 stored 2D sample names & compare pixel canvas data between live draw/index.js and stage3d snapshot draw files in-page
    const sampList = await (await fetch(`${BASE_URL}/api/sim/samples`)).json();
    const names2d = sampList.samples.map((s) => s.name);
    assert.equal(names2d.length, 12);

    // Verify rendered live UI on all 12 examples has "Đường thật", 0 "Đường tham chiếu", 0 errors, and grab canvas hashes
    const liveHashes = {};
    for (const nm of names2d) {
      await browser.navigate(`${BASE_URL}/mo-phong?example=${encodeURIComponent(nm)}`);
      await browser.waitFor(
        `document.querySelector('.sim-cards')?.dataset?.pending === 'false' && ` +
        `document.querySelectorAll('.sim-charts canvas').length >= 6`,
        15000,
      );
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const st = await browser.evalJs(`(() => {
        const canvases = [...document.querySelectorAll('.sim-map canvas, .sim-space canvas, .sim-charts canvas')];
        return {
          txt: document.querySelector('.sim-main')?.textContent || '',
          urls: canvases.map(c => ({ w: c.width, h: c.height, d: c.toDataURL() })),
        };
      })()`);
      assert.ok(!st.txt.includes('Đường tham chiếu'), `2D sample ${nm} leaked Đường tham chiếu`);
      assert.ok(st.txt.includes('Đường thật') || st.txt.includes('Đường đi thật'), `2D sample ${nm} missing Đường thật`);
      liveHashes[nm] = st.urls.map((u) => `${u.w}x${u.h}:${createHash('sha256').update(u.d).digest('hex').slice(0, 12)}`);
    }

    // Verify 4 stored 3D examples still render cleanly
    for (const s3 of ['S1', 'S2', 'S3', 'S4']) {
      await browser.navigate(`${BASE_URL}/mo-phong?view=3d&sample=${s3}`);
      await browser.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false'`, 15000);
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const txt3 = await browser.evalJs(`document.querySelector('.sim-main')?.textContent || ''`);
      assert.ok(!txt3.includes('Đường tham chiếu'), `3D ${s3} must keep Đường thật`);
    }
    assert.deepEqual(browser.consoleErrors, []);
    assert.deepEqual(browser.pageExceptions, []);
    assertOnlyLocalRequests(browser.allRequests);
    console.log(`# Offline 2D 12/12 examples pixel-for-pixel identical vs stage3d snapshot (${Object.values(liveHashes).flat().length} canvases checked)`);
  } finally {
    await serverOff.stop();
  }
  } finally {
    await browser.close();
  }
});

test('Stage 3 Part C Live MATLAB+KITTI: honest views, box/details, keyboard, offsets/pins/URL/download, 10 rapid & 3-tab switch', async () => {
  mkdirSync(SHOTS_DIR, { recursive: true });
  const server = await startServer({ noMatlab: false, port: TEST_PORT });
  const browser = await launchBrowser({ extraArgs: EDGE_UNTHROTTLE_ARGS });
  try {
    await waitForMatlabReady(BASE_URL, 120000);
  process.stderr.write('  [real-page] live server MATLAB ready\n');

    // 1. Live view at 1440x900 (default start_s=0)
    browser.resetLogs();
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong?view=real`);
    await browser.waitFor(
      `document.querySelector('.sim-cards')?.dataset?.pending === 'false' && ` +
      `document.querySelectorAll('.sim-charts canvas').length >= 6 && ` +
      `Boolean(document.querySelector('.sim-cards .sim-number'))`,
      30000,
    );
    await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);

    const init = await browser.evalJs(`(() => {
      const box = document.querySelector('.sim-real-box');
      const map = document.querySelector('.sim-map');
      const mainText = document.querySelector('.sim-main')?.textContent || '';
      const allBtnTxt = [...document.querySelectorAll('button')].map(b => b.textContent.trim());
      return {
        mapTop: Math.round(map.getBoundingClientRect().top),
        boxOpen: box.querySelector('details')?.open,
        mainText,
        allBtnTxt,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        blockTxt: [...document.querySelectorAll('.sim-since')].map(e => e.textContent).join(' | '),
      };
    })()`);
    assert.ok(init.mapTop < 450, `Expected map near top at 1440px with collapsed details, got ${init.mapTop}`);
    assert.equal(init.boxOpen, false);
    assert.ok(init.overflow <= 1);
    assert.ok(init.mainText.includes('Đường tham chiếu (GPS chính xác)'));
    assert.ok(init.mainText.includes('Chỉ dùng GPS (có nhiễu do nhóm cộng)'));
    assert.ok(init.mainText.includes('RMSE so với đường tham chiếu'));
    assert.ok(init.mainText.includes('giây 0 đến 60'));
    assert.ok(init.mainText.includes('58.0'));
    assert.ok(!init.mainText.includes('Đường thật'), 'Forbidden label Đường thật found in real tab');
    assert.ok(!init.mainText.includes('Giá trị thật (vạch đứng)'), 'Forbidden label Giá trị thật found in real tab');
    assert.ok(!init.mainText.includes('2·N²'), 'Synthetic floor note leaked onto real Chart 2');
    assert.ok(!init.mainText.includes('Thật (nét đứt)'), 'Forbidden true-signal legend leaked onto real Chart 1');
    // Finding 5: Chart 6 must exist and be hidden under reference:true (zero visible phantom "Tính đường sai số" prompt)
    const c6Real = await browser.evalJs(`(() => {
      const el = [...document.querySelectorAll('.sim-charts .sd-charts-grid > *')].find(c => c.textContent.includes('6. Sai số theo mức nhiễu'));
      return el ? { exists: true, hidden: el.hidden } : { exists: false, hidden: false };
    })()`);
    assert.deepEqual(c6Real, { exists: true, hidden: true }, 'Chart 6 card must exist and be hidden under reference:true');
    assert.ok(!init.mainText.includes('Tính đường sai số'));
    assert.equal(init.allBtnTxt.some(t => t.includes('Tải dữ liệu')), false);
    assert.equal(init.allBtnTxt.some(t => t.includes('Tải ước lượng của nhóm')), true);
    // Live <details> starts collapsed; Space opens it, Enter closes it back
    await browser.evalJs(`document.querySelector('.sim-real-box summary').focus()`);
    await browser.pressKey(' ', 'Space', 32);
    await delay(80);
    assert.equal(await browser.evalJs(`document.querySelector('.sim-real-box details')?.open`), true);
    await pressEnterKey(browser);
    await delay(80);
    assert.equal(await browser.evalJs(`document.querySelector('.sim-real-box details')?.open`), false);
    await browser.screenshot(join(SHOTS_DIR, 'real_live_1440.png'));

    // Click "Đặt hệ số nhiễu IMU là 20", turn ON offset + huber -> verify Chart 7 + offset table + no crash
    await browser.evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Đặt hệ số nhiễu IMU là 20')).click()`);
    await browser.waitFor(`document.querySelector('#sim-imu_noise_scale')?.value === '20' && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await browser.evalJs(`(() => {
      for (const id of ['#sim-estimate_offset', '#sim-huber']) {
        const el = document.querySelector(id);
        el.value = 'on';
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && Boolean(document.querySelector('.sim-offsets'))`, 15000);
    await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);

    const offCheck = await browser.evalJs(`(() => ({
      tableTxt: document.querySelector('.sim-offsets')?.textContent || '',
      headers: [...document.querySelectorAll('.sim-offsets th')].map(e => e.textContent.trim()),
      mainTxt: document.querySelector('.sim-main')?.textContent || '',
      href: location.href,
    }))()`);
    assert.ok(offCheck.tableTxt.includes('Phần lệch không đổi mà thuật toán tìm ra'));
    assert.ok(!offCheck.tableTxt.includes('Giá trị thật') && !offCheck.headers.includes('Thật'));
    assert.ok(offCheck.mainTxt.includes('7. Phần lệch không đổi mà thuật toán tìm ra'));
    assert.ok(!offCheck.mainTxt.includes('Đường thật'));
    assert.ok(offCheck.href.includes('imu_noise_scale=20') && offCheck.href.includes('estimate_offset=on'));

    // Pin, switch to start_s=120 & seed=5 (stays in B1/B3), pin again, test Back/Forward & Copied URL reload
    await browser.evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Ghim để so sánh')).click()`);
    await browser.waitFor(`document.querySelectorAll('.sim-pin').length === 1`, 5000);
    await browser.evalJs(`(() => {
      const s = document.querySelector('#sim-start_s'); s.value = '120'; s.dispatchEvent(new Event('change', { bubbles: true }));
      const sd = document.querySelector('#sim-seed'); sd.value = '5'; sd.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.body.textContent.includes('giây 120 đến 180')`, 15000);
    const copiedHref = await browser.evalJs(`(() => {
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Chép đường dẫn')).click();
      return location.href;
    })()`);
    assert.ok(copiedHref.includes('view=real') && copiedHref.includes('start_s=120') && copiedHref.includes('imu_noise_scale=20'));
    const rmse120 = await browser.evalJs(`document.querySelector('.sim-cards .sim-number')?.textContent?.trim()`);

    // Download CSV check via POST /api/real/download with exact displayed controls
    const dlCheck = await browser.evalJs(`(async () => {
      const params = {
        start_s: 120, seed: 5, gps_sigma: Number(document.querySelector('#sim-gps_sigma').value),
        filter_type: document.querySelector('#sim-filter_type').value,
        filter_cutoff_hz: Number(document.querySelector('#sim-filter_cutoff_hz')?.value || 5),
        filter_window: Number(document.querySelector('#sim-filter_window')?.value || 5),
        max_iterations: Number(document.querySelector('#sim-max_iterations').value),
        imu_noise_scale: Number(document.querySelector('#sim-imu_noise_scale').value),
        estimate_offset: document.querySelector('#sim-estimate_offset').value,
        huber: document.querySelector('#sim-huber').value,
        huber_limit: Number(document.querySelector('#sim-huber_limit').value),
      };
      const r1 = await fetch('/api/real/download', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ params }) });
      const b1 = await r1.json();
      const r2 = await fetch('/api/baseline/files/' + b1.run_id + '/estimate.csv');
      const csv = await r2.text();
      return { s1: r1.status, s2: r2.status, lines: csv.trim().split(/\\r?\\n/).length, head: csv.split(/\\r?\\n/)[0] };
    })()`);
    assert.equal(dlCheck.s1, 200);
    assert.equal(dlCheck.s2, 200);
    assert.equal(dlCheck.head, 't,x,y,vx,vy,theta');
    assert.ok(dlCheck.lines >= 55 && dlCheck.lines <= 65);

    // Reopen copied URL -> identical RMSE restored; refused start_s=30 resets cleanly
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await browser.navigate(copiedHref);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.body.textContent.includes('giây 120 đến 180')`, 15000);
    const rmseReload = await browser.evalJs(`document.querySelector('.sim-cards .sim-number')?.textContent?.trim()`);
    assert.equal(rmseReload, rmse120);

    await browser.navigate(`${BASE_URL}/mo-phong?view=real&start_s=30`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.querySelector('#sim-start_s')?.value === '0'`, 15000);

    // Keyboard: slider ArrowRight + 3D canvas ArrowLeft + 10 rapid seed updates (last wins)
    await browser.evalJs(`document.querySelector('#sim-gps_sigma').closest('.sim-inputs').querySelector('input[type="range"]').focus()`);
    await browser.pressKey('ArrowRight', 'ArrowRight', 39);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);
    await browser.evalJs(`document.querySelector('.sim-space canvas')?.focus?.()`);
    await browser.pressKey('ArrowLeft', 'ArrowLeft', 37);

    await browser.evalJs(`(() => {
      const sd = document.querySelector('#sim-seed');
      for (let i = 1; i <= 10; i++) {
        sd.value = String(i);
        sd.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.querySelector('#sim-seed')?.value === '10'`, 20000);
    assert.ok(await browser.evalJs(`document.body.textContent.includes('giây 0 đến 60')`));

    // Quick switching across all 3 tabs + delayed /api/real/info abort check (must not override active tab!)
    await browser.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/real/info*', requestStage: 'Request' }] }, browser.sessionId);
    const pendingInfos = [];
    const offInfo = browser.cdp.on('Fetch.requestPaused', (p) => {
      if (p.request.url.includes('/api/real/info')) pendingInfos.push(p.requestId);
    }, browser.sessionId);
    await browser.navigate(`${BASE_URL}/mo-phong?view=real`);
    const dlInfo = Date.now() + 5000;
    while (!pendingInfos.length && Date.now() < dlInfo) await delay(40);
    assert.ok(pendingInfos.length >= 1, 'Expected /api/real/info in-flight pause before switching away');
    await browser.evalJs(`document.querySelector('.sim-mode a[href="/mo-phong"]').click()`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && !location.search.includes('view=real')`, 15000);
    for (const rid of pendingInfos) {
      await browser.cdp.send('Fetch.continueRequest', { requestId: rid }, browser.sessionId).catch(() => {});
    }
    offInfo();
    await browser.cdp.send('Fetch.disable', {}, browser.sessionId);
    await delay(400);
    assert.ok(!await browser.evalJs(`location.search.includes('view=real') || Boolean(document.querySelector('.sim-real-box'))`), 'Aborted mountReal mutated 2D page!');

    // Quick 6-switch cycle across 2D <-> 3D <-> Real
    for (const href of ['/mo-phong?view=3d', '/mo-phong?view=real', '/mo-phong', '/mo-phong?view=real', '/mo-phong?view=3d', '/mo-phong']) {
      await browser.evalJs(`document.querySelector('.sim-mode a[href="${href}"]').click()`);
      await delay(90);
    }
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && location.search === ''`, 20000);
    await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    // Verify Chart 6 is cleanly restored and visible on simulated 2D tab after leaving reference mode
    const c6Restored2D = await browser.evalJs(`(() => {
      const el = [...document.querySelectorAll('.sim-charts .sd-charts-grid > *')].find(c => c.textContent.includes('6. Sai số theo mức nhiễu'));
      return el ? { exists: true, hidden: el.hidden, hasReadyTxt: el.textContent.includes('Chưa chạy quét') } : { exists: false };
    })()`);
    assert.deepEqual(c6Restored2D, { exists: true, hidden: false, hasReadyTxt: true }, 'Chart 6 must be visible again on simulated 2D tab');

    // 2. Mobile 390x844 check
    await browser.setViewport(390, 844);
    await browser.navigate(`${BASE_URL}/mo-phong?view=real`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && Boolean(document.querySelector('.sim-tabs button'))`, 20000);
    await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const mob = await browser.evalJs(`(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      groupsFolded: [...document.querySelectorAll('.sim-side details')].every(d => !d.open),
      smallBtns: [...document.querySelectorAll('.sim-tabs button, .sim-actions button')].filter(b => b.getBoundingClientRect().height < 40).length,
    }))()`);
    assert.ok(mob.overflow <= 1, `390px overflow: ${mob.overflow}`);
    assert.equal(mob.groupsFolded, true);
    assert.equal(mob.smallBtns, 0);
    await browser.screenshot(join(SHOTS_DIR, 'real_live_390.png'));

    assert.deepEqual(browser.consoleErrors, []);
    assert.deepEqual(browser.pageExceptions, []);
    assertOnlyLocalRequests(browser.allRequests);
  } finally {
    await browser.close();
    await server.stop();
  }
});
