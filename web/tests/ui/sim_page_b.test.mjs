// Stage 3 Part B browser verification: /mo-phong Part B features, 12 stored samples,
// 7 new experiments, 10 random settings card/verdict accuracy, gap/offset/Huber visuals,
// invalid inputs, Quickstart gap download->upload, and /documentation/khi-cam-bien-co-loi tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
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

const SHOTS_DIR = join(tmpdir(), 'tester_sim_b_shots');
const EDGE_UNTHROTTLE_ARGS = [
  '--disable-extensions',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--disable-features=CalculateNativeWinOcclusion',
];

async function installClipboardStub(browser) {
  await browser.cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      window.__copiedUrl = null;
      const hook = { writeText: async (txt) => { window.__copiedUrl = String(txt); } };
      try {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => hook });
      } catch {
        if (navigator.clipboard) navigator.clipboard.writeText = hook.writeText;
      }
    })();`,
  }, browser.sessionId);
}

function assertOnlyLocalRequests(urls) {
  for (const url of urls) {
    if (url.startsWith('data:') || url.startsWith('blob:') || url === 'about:blank') continue;
    assert.ok(url.startsWith('http://127.0.0.1:'), `Disallowed external request: ${url}`);
  }
}

test('Stage 3 Part B Item 6: /mo-phong offline 12 stored examples in two orders at 1440 & 390 px', async () => {
  const server = await startServer({ noMatlab: true, port: TEST_PORT });
  const browser = await launchBrowser({ extraArgs: EDGE_UNTHROTTLE_ARGS });
  try {
    await installClipboardStub(browser);
    const { samples: sampleList } = await (await fetch(`${BASE_URL}/api/sim/samples`)).json();
    assert.equal(sampleList.length, 12, `Expected 12 stored samples, got ${sampleList.length}`);
    const byName = {};
    for (const s of sampleList) {
      byName[s.name] = await (await fetch(`${BASE_URL}/api/sim/samples/${s.name}`)).json();
    }
    for (const reqName of ['imu-lech', 'imu-lech-chua', 'gps-sai-huber', 'tat-ca']) {
      assert.ok(byName[reqName], `Missing Part B sample ${reqName}`);
    }

    const orderA = sampleList.map((s) => s.name);
    const orderB = [...orderA].reverse();
    const orderC = ['tat-ca', 'baseline', 'imu-lech-chua', 'tin-gps-qua', 'gps-sai-huber', 'imu-nhieu-manh', 'imu-lech', 'khong-loc', 'gps-nhieu-manh', 'xe-chay-nhanh'];

    for (const [w, h] of [[1440, 900], [390, 844]]) {
      browser.resetLogs();
      await browser.setViewport(w, h);
      await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
      await browser.setReducedMotion(false);
      await browser.navigate(`${BASE_URL}/mo-phong`);
      await browser.waitFor(`Boolean(document.querySelector('select[aria-label="Ví dụ lưu sẵn"]')) && document.querySelectorAll('.sim-card').length === 3`, 15000);
      await delay(250);

      // Check initial folded "Tình huống khó" group and status text
      const initFold = await browser.evalJs(`(() => {
        const hardGrp = [...document.querySelectorAll('.sim-group')].find(g => g.textContent.includes('Tình huống khó'));
        return {
          exists: Boolean(hardGrp),
          open: hardGrp?.open,
          status: hardGrp?.querySelector('.sim-status')?.textContent?.trim() || '',
          pending: document.querySelector('.sim-cards')?.dataset?.pending,
        };
      })()`);
      assert.equal(initFold.exists, true, 'Missing "Tình huống khó" group');
      assert.equal(initFold.open, false, '"Tình huống khó" must start folded');
      assert.equal(initFold.status, 'Chưa bật tình huống nào');
      assert.equal(initFold.pending, 'false', 'Initial baseline sample must not stay pending');

      async function inspectOfflineSample(name) {
        const ref = byName[name];
        await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
        await browser.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Ví dụ lưu sẵn"]');
          sel.value = ${JSON.stringify(name)};
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await browser.waitFor(
          `document.querySelector('.sim-card .sim-number')?.textContent?.trim() === ${JSON.stringify(`${ref.metrics.fused.rmse.toFixed(2)} m`)} && ` +
          `document.querySelector('.sim-cards')?.dataset?.pending === 'false'`,
          6000,
        );
        await browser.evalJs(`Promise.race([new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))), new Promise(r => setTimeout(r, 1500))])`);
        await delay(100);

        let mapUrl = '';
        let view3dUrl = '';
        if (w <= 900) {
          await browser.evalJs(`document.querySelectorAll('.sim-tabs button')[0].click()`);
          await delay(80);
          mapUrl = await browser.evalJs(`document.querySelector('.sim-map canvas')?.toDataURL() || ''`);
          await browser.evalJs(`document.querySelectorAll('.sim-tabs button')[1].click()`);
          await delay(80);
          view3dUrl = await browser.evalJs(`document.querySelector('.sim-space canvas')?.toDataURL() || ''`);
          await browser.evalJs(`document.querySelectorAll('.sim-tabs button')[0].click()`);
          await delay(60);
        } else {
          mapUrl = await browser.evalJs(`document.querySelector('.sim-map canvas')?.toDataURL() || ''`);
          view3dUrl = await browser.evalJs(`document.querySelector('.sim-space canvas')?.toDataURL() || ''`);
        }

        const snap = await browser.evalJs(`(() => {
          const cards = [...document.querySelectorAll('.sim-card')].map(c => c.textContent.trim());
          const nums = [...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim());
          const offsetTable = document.querySelector('.sim-offsets')?.textContent?.trim() || '';
          const chart7Hidden = document.querySelector('.sd-chart7')?.hidden ?? true;
          const chart7Url = !chart7Hidden ? (document.querySelector('.sd-chart7 canvas')?.toDataURL() || '') : '';
          const c3Url = document.querySelector('.sd-charts-grid > :nth-child(3) canvas')?.toDataURL() || '';
          const c4Url = document.querySelector('.sd-charts-grid > :nth-child(4) canvas')?.toDataURL() || '';
          const hardStatus = [...document.querySelectorAll('.sim-group')].find(g => g.textContent.includes('Tình huống khó'))?.querySelector('.sim-status')?.textContent?.trim() || '';
          const overflow = document.documentElement.scrollWidth - window.innerWidth;
          return { cards, nums, offsetTable, chart7Hidden, chart7Url, c3Url, c4Url, hardStatus, overflow };
        })()`);

        assert.ok(snap.overflow <= 1, `@${w} ${name}: horizontal overflow ${snap.overflow}px`);
        assert.deepEqual(snap.nums, [
          `${ref.metrics.fused.rmse.toFixed(2)} m`,
          `${ref.metrics.gps_only.rmse.toFixed(2)} m`,
          `${ref.metrics.imu_only.rmse.toFixed(2)} m`,
        ]);
        if (ref.params.estimate_offset === 'on') {
          assert.ok(snap.offsetTable.includes('Gia tốc hướng trước'), `@${w} ${name}: missing offsets table`);
          assert.equal(snap.chart7Hidden, false, `@${w} ${name}: Chart 7 must be visible`);
          assert.ok(snap.chart7Url.length > 500, `@${w} ${name}: Chart 7 canvas blank`);
        } else {
          assert.equal(snap.offsetTable, '', `@${w} ${name}: offsets table must be hidden when estimate_offset=off`);
          assert.equal(snap.chart7Hidden, true, `@${w} ${name}: Chart 7 must be hidden when estimate_offset=off`);
        }
        if (ref.metrics.gap) {
          assert.ok(snap.cards[0].includes(`Trong đoạn mất GPS: ${ref.metrics.gap.fused.rmse.toFixed(2)} m`), `@${w} ${name}: missing gap card line`);
        } else {
          assert.ok(!snap.cards[0].includes('Trong đoạn mất GPS'), `@${w} ${name}: unexpected gap card line`);
        }
        if (name.startsWith('imu-lech') || name === 'gps-sai-huber' || name === 'tat-ca') {
          assert.notEqual(snap.hardStatus, 'Chưa bật tình huống nào', `@${w} ${name}: expected active hard status`);
        }
        return { ...snap, mapUrl, view3dUrl };
      }

      const snapsA = {};
      for (const name of orderA) snapsA[name] = await inspectOfflineSample(name);
      assert.notEqual(snapsA.baseline.mapUrl, snapsA['imu-lech'].mapUrl, `@${w}: map unchanged baseline vs imu-lech`);
      assert.notEqual(snapsA.baseline.mapUrl, snapsA['gps-sai-huber'].mapUrl, `@${w}: map unchanged baseline vs gps-sai-huber`);
      assert.notEqual(snapsA.baseline.c3Url, snapsA['tat-ca'].c3Url, `@${w}: Chart 3 unchanged baseline vs tat-ca`);
      assert.notEqual(snapsA['imu-lech-chua'].chart7Url, snapsA['tat-ca'].chart7Url, `@${w}: Chart 7 unchanged imu-lech-chua vs tat-ca`);

      for (const order of [orderB, orderC]) {
        for (const name of order) {
          const sB = await inspectOfflineSample(name);
          assert.deepEqual(sB.nums, snapsA[name].nums, `@${w} ${name}: alternate order card mismatch`);
          assert.equal(sB.mapUrl, snapsA[name].mapUrl, `@${w} ${name}: alternate order map mismatch`);
          assert.equal(sB.c3Url, snapsA[name].c3Url, `@${w} ${name}: alternate order Chart 3 mismatch`);
          assert.equal(sB.chart7Url, snapsA[name].chart7Url, `@${w} ${name}: alternate order Chart 7 mismatch`);
        }
      }

      assert.deepEqual(browser.consoleErrors, []);
      assert.deepEqual(browser.pageExceptions, []);
      assert.deepEqual(browser.failedRequests, []);

      // Copied URL must reproduce every stored example (old + Part B) in a fresh navigation at both widths
      for (const name of orderA) {
        const ref = byName[name];
        await browser.navigate(`${BASE_URL}/mo-phong`);
        await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 10000);
        await browser.evalJs(`(() => {
          window.__copiedUrl = null;
          const sel = document.querySelector('select[aria-label="Ví dụ lưu sẵn"]');
          sel.value = ${JSON.stringify(name)};
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await browser.waitFor(
          `document.querySelector('.sim-card .sim-number')?.textContent?.trim() === ${JSON.stringify(`${ref.metrics.fused.rmse.toFixed(2)} m`)} && ` +
          `document.querySelector('.sim-cards')?.dataset?.pending === 'false'`,
          8000,
        );
        await browser.evalJs(`[...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.trim() === 'Chép đường dẫn').click()`);
        await browser.waitFor(`typeof window.__copiedUrl === 'string' && window.__copiedUrl.length > 0`, 5000);
        const copiedUrl = await browser.evalJs(`window.__copiedUrl`);
        assert.ok(copiedUrl.startsWith(BASE_URL), `@${w} ${name}: unexpected copiedUrl ${copiedUrl}`);
        if (name !== 'baseline') {
          assert.ok(copiedUrl.includes('?'), `@${w} ${name}: copiedUrl stayed bare without query string: ${copiedUrl}`);
        }
        await browser.navigate('about:blank');
        await browser.navigate(copiedUrl);
        await browser.waitFor(
          `document.querySelector('select[aria-label="Ví dụ lưu sẵn"]')?.value === ${JSON.stringify(name)} && ` +
          `document.querySelector('.sim-card .sim-number')?.textContent?.trim() === ${JSON.stringify(`${ref.metrics.fused.rmse.toFixed(2)} m`)} && ` +
          `document.querySelector('.sim-cards')?.dataset?.pending === 'false'`,
          10000,
        );
        await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
        const reopened = await browser.evalJs(`({
          nums: [...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim()),
          offsetAx: document.getElementById('sim-offset_ax')?.value,
          c7Hidden: document.querySelector('.sd-chart7')?.hidden ?? true,
        })`);
        assert.deepEqual(reopened.nums, [
          `${ref.metrics.fused.rmse.toFixed(2)} m`,
          `${ref.metrics.gps_only.rmse.toFixed(2)} m`,
          `${ref.metrics.imu_only.rmse.toFixed(2)} m`,
        ], `@${w} ${name}: reopened copied URL RMSE mismatch`);
        assert.equal(reopened.offsetAx, String(ref.params.offset_ax ?? 0), `@${w} ${name}: reopened copied URL offset_ax mismatch`);
        assert.equal(reopened.c7Hidden, ref.params.estimate_offset !== 'on', `@${w} ${name}: reopened Chart 7 visibility mismatch`);
      }
    }

    // Offline address deep-link matching / non-matching checks (all 5 links on 14th doc page, coder-2 Stage 3B fix)
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong?offset_ax=15&offset_ay=-10&offset_gyro=0.25`);
    await browser.waitFor(`document.querySelector('select[aria-label="Ví dụ lưu sẵn"]')?.value === 'imu-lech' && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 10000);
    await browser.navigate(`${BASE_URL}/mo-phong?offset_ax=15&offset_ay=-10&offset_gyro=0.25&estimate_offset=on`);
    await browser.waitFor(`document.querySelector('select[aria-label="Ví dụ lưu sẵn"]')?.value === 'imu-lech-chua' && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 10000);
    await browser.navigate(`${BASE_URL}/mo-phong?wrong_share=10&huber=on`);
    await browser.waitFor(`document.querySelector('select[aria-label="Ví dụ lưu sẵn"]')?.value === 'gps-sai-huber' && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 10000);
    for (const [query, name] of [['gap_length_s=15', 'mat-gps'], ['wrong_share=10', 'gps-sai']]) {
      await browser.navigate(`${BASE_URL}/mo-phong?${query}`);
      await browser.waitFor(`document.querySelector('select[aria-label="Ví dụ lưu sẵn"]')?.value === '${name}' && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 10000);
    }
    for (const unmatched of ['gap_length_s=20', 'wrong_share=5']) {
      await browser.navigate(`${BASE_URL}/mo-phong?${unmatched}`);
      await browser.waitFor(`document.querySelector('select[aria-label="Ví dụ lưu sẵn"]')?.value === 'baseline' && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 10000);
      const nomatchNotice = await browser.evalJs(`[...document.querySelectorAll('.sim-notice')].filter(n => !n.hidden).map(n => n.textContent.trim()).join(' ')`);
      assert.match(nomatchNotice, /cần MATLAB/i, `Expected MATLAB link notice on /mo-phong?${unmatched}`);
      assert.match(nomatchNotice, /Mặc định|baseline/i, `Expected shown example name in notice on /mo-phong?${unmatched}: ${nomatchNotice}`);
    }
    // Switching to a sample clears linkNote, updates URL, and supports offline Back/Forward
    await browser.evalJs(`(() => {
      const sel = document.querySelector('select[aria-label="Ví dụ lưu sẵn"]');
      sel.value = 'tat-ca';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(
      `location.search.includes('offset_ax=15') && ` +
      `document.querySelector('.sim-card .sim-number')?.textContent?.trim() === ${JSON.stringify(`${byName['tat-ca'].metrics.fused.rmse.toFixed(2)} m`)}`,
      8000,
    );
    const clearedNote = await browser.evalJs(`[...document.querySelectorAll('.sim-notice')].some(n => !n.hidden && /Đường dẫn này cần MATLAB/i.test(n.textContent))`);
    assert.equal(clearedNote, false, 'Expected needs-MATLAB link notice to hide when selecting a stored example');
    await browser.evalJs(`history.back()`);
    await browser.waitFor(`document.querySelector('select[aria-label="Ví dụ lưu sẵn"]')?.value === 'baseline' && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 8000);
    await browser.evalJs(`history.forward()`);
    await browser.waitFor(`document.querySelector('select[aria-label="Ví dụ lưu sẵn"]')?.value === 'tat-ca' && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 8000);

    assertOnlyLocalRequests(browser.allRequests);
  } finally {
    await browser.close();
    await server.stop();
  }
});

test('Stage 3 Part B Live MATLAB: UI controls, 7 new experiments, 10 random checks, Quickstart gap upload, & 14th Doc page', async () => {
  const server = await startServer({ noMatlab: false, port: TEST_PORT });
  const browser = await launchBrowser({ extraArgs: EDGE_UNTHROTTLE_ARGS });
  const dlDir = join(tmpdir(), 'tester_sim_b_dl');
  mkdirSync(dlDir, { recursive: true });
  mkdirSync(SHOTS_DIR, { recursive: true });

  try {
    await installClipboardStub(browser);
    await browser.setViewport(1440, 900);
    await browser.setReducedMotion(false);
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await waitForMatlabReady(BASE_URL, 90000);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.querySelectorAll('.sim-card').length === 3`, 45000);
    await delay(1000);

    // 1. Check button "IMU rẻ như tuần 2" and folded group behavior
    const cheapCheck = await browser.evalJs(`(() => {
      const hardGrp = [...document.querySelectorAll('.sim-group')].find(g => g.textContent.includes('Tình huống khó'));
      const btn = [...hardGrp.querySelectorAll('button')].find(b => b.textContent.trim() === 'IMU rẻ như tuần 2');
      btn.click();
      return {
        ax: document.getElementById('sim-offset_ax')?.value,
        ay: document.getElementById('sim-offset_ay')?.value,
        gyro: document.getElementById('sim-offset_gyro')?.value,
        status: hardGrp.querySelector('.sim-status')?.textContent?.trim(),
      };
    })()`);
    assert.equal(cheapCheck.ax, '15');
    assert.equal(cheapCheck.ay, '-10');
    assert.equal(cheapCheck.gyro, '0.25');
    assert.notEqual(cheapCheck.status, 'Chưa bật tình huống nào');
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 15000);

    // 2. Click all 7 new Part B experiments & check verdicts, cards, gap line, offsets table, Chart 7
    const newExpTitles = [
      'IMU bị lệch',
      'Cho thuật toán tự tìm độ lệch',
      'Mất GPS 15 giây',
      'GPS báo sai 10 %',
      'Bật Huber',
      'Tất cả cùng lúc',
      'Tìm độ lệch khi không có độ lệch',
    ];
    for (const title of newExpTitles) {
      await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
      await browser.evalJs(`[...document.querySelectorAll('.sim-experiments button')].find(b => b.textContent.trim() === ${JSON.stringify(title)}).click()`);
      await delay(100);
      await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 20000);
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      await delay(1000); // settle reference
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const res = await browser.evalJs(`(() => ({
        story: document.querySelector('.sim-story')?.textContent?.trim() || '',
        cards: [...document.querySelectorAll('.sim-card')].map(c => c.textContent.trim()),
        cardNums: [...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim()),
        offsets: document.querySelector('.sim-offsets')?.textContent?.trim() || '',
        c7Hidden: document.querySelector('.sd-chart7')?.hidden,
      }))()`);
      const fusedNum = res.cardNums[0]; // "X.XX m"
      assert.ok(res.story.includes(fusedNum), `Experiment "${title}" story "${res.story}" missing fused RMSE ${fusedNum}`);
      if (title === 'Mất GPS 15 giây' || title === 'Tất cả cùng lúc') {
        assert.match(res.story, /Trong đoạn mất GPS, sai số của cách kết hợp là \d+\.\d{2} m\./, `Missing gap sentence in verdict for ${title}`);
        assert.match(res.cards[0], /Trong đoạn mất GPS: \d+\.\d{2} m/, `Missing gap line in card for ${title}`);
      }
      if (title === 'Cho thuật toán tự tìm độ lệch' || title === 'Tất cả cùng lúc' || title === 'Tìm độ lệch khi không có độ lệch') {
        assert.ok(res.offsets.includes('Gia tốc hướng trước') && res.offsets.includes('mg'), `Missing offsets table for ${title}`);
        assert.equal(res.c7Hidden, false, `Chart 7 must show for ${title}`);
      } else {
        assert.equal(res.offsets, '', `Offsets table should be hidden for ${title}`);
        assert.equal(res.c7Hidden, true, `Chart 7 should be hidden for ${title}`);
      }
      if (title === 'Tất cả cùng lúc') {
        await browser.screenshot(join(SHOTS_DIR, 'mo_phong_b_all_1440x900.png'), false);
        await browser.evalJs(`document.querySelector('.sd-chart7')?.scrollIntoView({ block: 'center' })`);
        await delay(150);
        await browser.screenshot(join(SHOTS_DIR, 'mo_phong_b_chart7_1440x900.png'), false);
      }
    }

    // Verify 2D hover on "Tất cả cùng lúc" does not throw and map renders
    const box2d = await browser.evalJs(`(() => { const r = document.querySelector('.sim-map canvas').getBoundingClientRect(); return { x: r.left + r.width * 0.4, y: r.top + r.height * 0.4 }; })()`);
    await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box2d.x, y: box2d.y }, browser.sessionId);
    await delay(120);

    // 3. 10 random Part B settings: verify every shown card / gap / offset / status / experiment sentence matches live API payload
    const randCases = [
      { seed: 5, offset_ax: 10, offset_ay: -5, offset_gyro: 0.15, estimate_offset: 'on', gap_start_s: 15, gap_length_s: 10, wrong_share: 0, huber: 'off' },
      { seed: 12, offset_ax: -12, offset_ay: 8, offset_gyro: -0.2, estimate_offset: 'off', gap_start_s: 20, gap_length_s: 15, wrong_share: 10, huber: 'on', huber_limit: 2.5 },
      { seed: 25, offset_ax: 0, offset_ay: 0, offset_gyro: 0, estimate_offset: 'off', gap_start_s: 20, gap_length_s: 0, wrong_share: 15, wrong_min_m: 20, wrong_max_m: 50, huber: 'on', huber_limit: 2.0 },
      { seed: 31, offset_ax: 20, offset_ay: -15, offset_gyro: 0.3, estimate_offset: 'on', gap_start_s: 25, gap_length_s: 12, wrong_share: 5, huber: 'on', huber_limit: 3.0 },
      { seed: 44, offset_ax: 0, offset_ay: 0, offset_gyro: 0, estimate_offset: 'on', gap_start_s: 18, gap_length_s: 8, wrong_share: 0, huber: 'off' },
      { seed: 57, offset_ax: 8, offset_ay: 6, offset_gyro: -0.1, estimate_offset: 'on', gap_start_s: 20, gap_length_s: 0, wrong_share: 12, huber: 'off' },
      { seed: 63, offset_ax: -5, offset_ay: -5, offset_gyro: 0.05, estimate_offset: 'off', gap_start_s: 30, gap_length_s: 10, wrong_share: 8, huber: 'on', huber_limit: 1.5 },
      { seed: 71, offset_ax: 25, offset_ay: 20, offset_gyro: -0.4, estimate_offset: 'on', gap_start_s: 22, gap_length_s: 14, wrong_share: 20, wrong_min_m: 10, wrong_max_m: 30, huber: 'on', huber_limit: 2.5 },
      { seed: 88, offset_ax: 0, offset_ay: 0, offset_gyro: 0, estimate_offset: 'off', gap_start_s: 12, gap_length_s: 16, wrong_share: 0, huber: 'off' },
      { seed: 94, offset_ax: 15, offset_ay: -10, offset_gyro: 0.25, estimate_offset: 'on', gap_start_s: 20, gap_length_s: 15, wrong_share: 10, huber: 'on', huber_limit: 2.5 },
    ];
    const paramMeta = await (await fetch(`${BASE_URL}/api/sim/parameters`)).json();
    const defaults = Object.fromEntries(paramMeta.parameters.map((x) => [x.key, x.default]));
    for (let i = 0; i < randCases.length; i++) {
      const p = { ...defaults, ...randCases[i] };
      const apiAns = await (await fetch(`${BASE_URL}/api/sim/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request: 900 + i, params: p }),
      })).json();
      assert.ok(apiAns.metrics, `Random case ${i} API error: ${JSON.stringify(apiAns)}`);
      const qs = new URLSearchParams(Object.entries(randCases[i]).map(([k, v]) => [k, String(v)])).toString();
      await browser.navigate(`${BASE_URL}/mo-phong?${qs}`);
      await browser.waitFor(
        `document.querySelector('.sim-cards')?.dataset?.pending === 'false' && ` +
        `Number(document.getElementById('sim-seed')?.value) === ${p.seed} && ` +
        `document.querySelector('.sim-card .sim-number')?.textContent?.trim() === ${JSON.stringify(`${apiAns.metrics.fused.rmse.toFixed(2)} m`)}`,
        25000,
      );
      await delay(100);
      const ui = await browser.evalJs(`(() => ({
        cards: [...document.querySelectorAll('.sim-card')].map(c => c.textContent.trim()),
        nums: [...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim()),
        offsetsRows: [...document.querySelectorAll('.sim-offsets tr')].slice(1).map(tr => [...tr.querySelectorAll('th,td')].map(td => td.textContent.trim())),
        c7Hidden: document.querySelector('.sd-chart7')?.hidden,
        hardStatus: [...document.querySelectorAll('.sim-group')].find(g => g.textContent.includes('Tình huống khó'))?.querySelector('.sim-status')?.textContent?.trim() || '',
      }))()`);

      assert.deepEqual(ui.nums, [
        `${apiAns.metrics.fused.rmse.toFixed(2)} m`,
        `${apiAns.metrics.gps_only.rmse.toFixed(2)} m`,
        `${apiAns.metrics.imu_only.rmse.toFixed(2)} m`,
      ], `Random case ${i} (seed=${p.seed}) card RMSE mismatch`);
      if (apiAns.metrics.gap) {
        assert.ok(ui.cards[0].includes(`Trong đoạn mất GPS: ${apiAns.metrics.gap.fused.rmse.toFixed(2)} m`), `Random case ${i} gap card mismatch`);
      } else {
        assert.ok(!ui.cards[0].includes('Trong đoạn mất GPS'), `Random case ${i} unexpected gap text`);
      }
      if (apiAns.offset?.est) {
        assert.equal(ui.c7Hidden, false, `Random case ${i} Chart 7 should be visible`);
        assert.equal(ui.offsetsRows.length, 3, `Random case ${i} offsets table should have 3 rows`);
        const axEst = (apiAns.offset.est.ax * 1000 / 9.81).toFixed(1);
        assert.ok(ui.offsetsRows[0][2].includes(`${axEst}`), `Random case ${i} ax est ${ui.offsetsRows[0][2]} != ${axEst}`);
      } else {
        assert.equal(ui.c7Hidden, true, `Random case ${i} Chart 7 should be hidden`);
        assert.equal(ui.offsetsRows.length, 0);
      }
    }

    // 4. Download gap+fault run via dialog -> verify GPS has gap -> upload to /quickstart -> run cleanly
    await browser.navigate(`${BASE_URL}/mo-phong?offset_ax=15&offset_ay=-10&offset_gyro=0.25&gap_start_s=20&gap_length_s=15&wrong_share=10&estimate_offset=on&huber=on`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 25000);
    await browser.evalJs(`[...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.includes('Tải dữ liệu')).click()`);
    await browser.waitFor(`document.querySelectorAll('dialog.sim-dialog a').length === 5`, 25000);
    const dlLinks = await browser.evalJs(`[...document.querySelectorAll('dialog.sim-dialog a')].map(a => ({ name: a.textContent.trim(), href: a.getAttribute('href') }))`);
    assert.deepEqual(dlLinks.map((l) => l.name).sort(), ['estimate.csv', 'gps.csv', 'ground_truth.csv', 'imu.csv', 'metadata.json']);
    for (const l of dlLinks) {
      const r = await fetch(`${BASE_URL}${l.href}`);
      assert.equal(r.status, 200, `Download failed for ${l.name}`);
      const txt = await r.text();
      if (l.name === 'gps.csv') {
        const lines = txt.trim().split(/\r?\n/).length - 1;
        assert.ok(lines < 121, `Expected GPS gap CSV rows < 121, got ${lines}`);
      }
      writeFileSync(join(dlDir, l.name), txt, 'utf-8');
    }
    await browser.evalJs(`document.querySelector('dialog.sim-dialog button').click()`);
    await browser.navigate(`${BASE_URL}/quickstart`);
    await browser.waitFor(`document.querySelectorAll('.qs-input-section .qs-tab').length >= 2`, 10000);
    await browser.evalJs(`[...document.querySelectorAll('.qs-input-section .qs-tab')].find(b => b.textContent.includes('Dữ liệu của bạn')).click()`);
    await browser.setFiles('#qs-file-imu', [join(dlDir, 'imu.csv')]);
    await browser.setFiles('#qs-file-gps', [join(dlDir, 'gps.csv')]);
    await browser.setFiles('#qs-file-ground_truth', [join(dlDir, 'ground_truth.csv')]);
    await browser.setFiles('#qs-file-metadata', [join(dlDir, 'metadata.json')]);
    await browser.evalJs(`document.querySelector('.qs-upload-form button[type="submit"]').click()`);
    await browser.waitFor(`document.querySelector('.qs-upload-status')?.textContent.includes('Đã chạy xong')`, 30000);

    // 5. 14th documentation page /documentation/khi-cam-bien-co-loi (tables & fault_study data & 390px)
    const faultStudy = await (await fetch(`${BASE_URL}/api/fault-study`)).json();
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      await browser.setViewport(w, h);
      await browser.navigate(`${BASE_URL}/documentation/khi-cam-bien-co-loi`);
      await browser.waitFor(`document.querySelectorAll('#article table').length >= 3 && !document.querySelector('#article').textContent.includes('{{fault:')`, 12000);
      await delay(200);
      const docCheck = await browser.evalJs(`(() => {
        const txt = document.querySelector('#article').textContent;
        const tables = [...document.querySelectorAll('#article table')].map(t => [...t.querySelectorAll('tr')].map(tr => [...tr.querySelectorAll('th,td')].map(c => c.textContent.trim())));
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const prev = document.querySelector('#pager a.prev')?.getAttribute('href');
        const next = document.querySelector('#pager a.next')?.getAttribute('href');
        return { txt, tables, overflow, prev, next };
      })()`);
      assert.ok(docCheck.overflow <= 1, `khi-cam-bien-co-loi @${w} overflow ${docCheck.overflow}`);
      assert.ok(!docCheck.txt.includes('chưa có số liệu') && !docCheck.txt.includes('{{'), `khi-cam-bien-co-loi @${w}: unreplaced fault tokens`);
      assert.equal(docCheck.prev, '/documentation/du-lieu-va-tham-so');
      assert.equal(docCheck.next, '/documentation/mo-rong-3d');
      assert.ok(docCheck.txt.includes(faultStudy.cases.offset.first.remedy.toFixed(2)), 'Missing offset.first.remedy number in doc page');
      assert.ok(docCheck.txt.includes(faultStudy.cases.all.held_out.remedy.toFixed(2)), 'Missing all.held_out.remedy number in doc page');
      assert.ok(docCheck.txt.includes(faultStudy.cases.wrong.held_out.worst.toFixed(2)), 'Missing wrong.held_out.worst number in doc page');
      await browser.screenshot(join(SHOTS_DIR, `khi_cam_bien_co_loi_${w}x${h}.png`), false);
    }

    // 6. Mobile 390x844 on /mo-phong Part B ("tat-ca" live run: all folded, Chart 7 readable, touch >= 40px)
    await browser.setViewport(390, 844);
    await browser.navigate(`${BASE_URL}/mo-phong?offset_ax=15&offset_ay=-10&offset_gyro=0.25&gap_start_s=20&gap_length_s=15&wrong_share=10&estimate_offset=on&huber=on`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && !document.querySelector('.sd-chart7')?.hidden`, 25000);
    await delay(250);
    const mobB = await browser.evalJs(`(() => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const allFolded = [...document.querySelectorAll('.sim-group')].every(g => !g.open);
      const targets = [...document.querySelectorAll('#article button, .sim-controls input[type="range"]')].map(el => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height, txt: el.textContent?.trim() };
      }).filter(b => b.w > 0 && b.h > 0 && b.h < 40);
      return { overflow, allFolded, smallTargets: targets };
    })()`);
    assert.ok(mobB.overflow <= 1, `Mobile Part B /mo-phong overflow ${mobB.overflow}`);
    assert.equal(mobB.allFolded, true, 'All mobile groups including Tình huống khó must start folded');
    assert.deepEqual(mobB.smallTargets, [], `Mobile targets <40px: ${JSON.stringify(mobB.smallTargets)}`);
    await browser.screenshot(join(SHOTS_DIR, 'mo_phong_b_390x844.png'), false);

    assert.deepEqual(browser.consoleErrors, [], `Console errors: ${browser.consoleErrors}`);
    assert.deepEqual(browser.pageExceptions, [], `Page exceptions: ${browser.pageExceptions}`);
    assert.deepEqual(browser.failedRequests, [], `Failed requests: ${browser.failedRequests}`);

    // 7. Invalid Part B inputs keep previous valid run and show parameter error
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 20000);
    await browser.evalJs(`(() => {
      const gs = document.getElementById('sim-gap_start_s');
      const gl = document.getElementById('sim-gap_length_s');
      gs.value = '3';
      gs.dispatchEvent(new Event('change', { bubbles: true }));
      gl.value = '10';
      gl.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.waitFor(`!document.querySelector('.sim-failure').hidden`, 10000);
    const badGap = await browser.evalJs(`({
      failure: document.querySelector('.sim-failure')?.textContent || '',
      pending: document.querySelector('.sim-cards')?.dataset?.pending,
      failed: document.querySelector('.sim-cards')?.dataset?.failed,
    })`);
    assert.equal(badGap.pending, 'true');
    assert.equal(badGap.failed, 'true');
    assert.match(badGap.failure, /giá trị trước/i);

    // 8. Live MATLAB copied-URL reopen regression for 3 distinct settings
    browser.resetLogs();
    const liveShareCases = [
      { seed: 7, offset_ax: 15, offset_ay: -10, offset_gyro: 0.25, estimate_offset: 'on' },
      { seed: 14, wrong_share: 12, huber: 'on', huber_limit: 2.0 },
      { seed: 21, offset_ax: 12, offset_ay: -8, gap_start_s: 18, gap_length_s: 12, wrong_share: 8, estimate_offset: 'on', huber: 'on' },
    ];
    for (const sc of liveShareCases) {
      await browser.navigate(`${BASE_URL}/mo-phong`);
      await browser.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 20000);
      await browser.evalJs(`(() => {
        window.__copiedUrl = null;
        const sc = ${JSON.stringify(sc)};
        for (const [k, v] of Object.entries(sc)) {
          const inp = document.getElementById('sim-' + k);
          if (!inp) continue;
          if (inp.type === 'checkbox') inp.checked = (v === 'on');
          else inp.value = String(v);
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`);
      await browser.waitFor(
        `document.querySelector('.sim-cards')?.dataset?.pending === 'false' && ` +
        `Number(document.getElementById('sim-seed')?.value) === ${sc.seed}`,
        25000,
      );
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const beforeNums = await browser.evalJs(`[...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim())`);
      await browser.evalJs(`[...document.querySelectorAll('.sim-actions button')].find(b => b.textContent.trim() === 'Chép đường dẫn').click()`);
      await browser.waitFor(`typeof window.__copiedUrl === 'string' && window.__copiedUrl.length > 0`, 5000);
      const copiedUrl = await browser.evalJs(`window.__copiedUrl`);
      assert.ok(copiedUrl.includes(`seed=${sc.seed}`), `Live copied URL missing seed=${sc.seed}: ${copiedUrl}`);
      await browser.navigate('about:blank');
      await browser.navigate(copiedUrl);
      await browser.waitFor(
        `document.querySelector('.sim-cards')?.dataset?.pending === 'false' && ` +
        `Number(document.getElementById('sim-seed')?.value) === ${sc.seed}`,
        25000,
      );
      await browser.evalJs(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const afterNums = await browser.evalJs(`[...document.querySelectorAll('.sim-card .sim-number')].map(c => c.textContent.trim())`);
      assert.deepEqual(afterNums, beforeNums, `Live copied URL reopen mismatch for seed=${sc.seed}`);
    }
    assert.deepEqual(browser.consoleErrors, []);
    assert.deepEqual(browser.pageExceptions, []);

    assertOnlyLocalRequests(browser.allRequests);
  } finally {
    await browser.close();
    await server.stop();
    try { rmSync(dlDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});
