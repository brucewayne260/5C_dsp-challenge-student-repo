// Browser UI tests (with MATLAB): seeds, filters, file upload, no-ground-truth, broken files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PROJECT_ROOT,
  BASE_URL,
  delay,
  startServer,
  waitForMatlabReady,
  launchBrowser,
} from './cdp_helper.mjs';

const SAMPLE_DIR = join(PROJECT_ROOT, 'web', 'sample');
const SAMPLE_RUN = JSON.parse(readFileSync(join(SAMPLE_DIR, 'run.json'), 'utf8'));

test('Browser UI (with MATLAB): seeds, filters, sample upload, no-GT upload, broken files', async () => {
  const server = await startServer({ noMatlab: false });
  const browser = await launchBrowser();
  const tmpUploadDir = mkdtempSync(join(tmpdir(), 'tester_uploads_'));

  // Track JSON bodies of /api/baseline/run* responses via CDP
  const apiBodies = [];
  browser.cdp.on('Network.loadingFinished', async (p) => {
    const info = browser.responseStatuses.get(p.requestId);
    if (!info) return;
    if (info.url.endsWith('/api/baseline/run') || info.url.endsWith('/api/baseline/run-files')) {
      try {
        const res = await browser.cdp.send('Network.getResponseBody', { requestId: p.requestId }, browser.sessionId);
        const parsed = JSON.parse(res.body);
        apiBodies.push({ url: info.url, status: info.status, body: parsed });
      } catch {
        // ignore if body unavailable
      }
    }
  }, browser.sessionId);

  try {
    await waitForMatlabReady(BASE_URL, 90000);
    await browser.setViewport(1440, 900);
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
    await browser.navigate(`${BASE_URL}/quickstart`);
    await browser.waitFor(`document.querySelector('.qs-status-banner')?.classList.contains('qs-status-ready')`, 20000);

    // Helper to run sample form with given seed & filter
    async function runSampleUI({ seed, filterType, cutoff = 5, win = 5 }) {
      const beforeRows = await browser.evalJs(`document.querySelectorAll('.qs-history-table tbody tr').length`);
      const prevCount = apiBodies.length;
      await browser.evalJs(`(() => {
        const s = document.getElementById('qs-seed-input');
        s.value = '${seed}';
        const f = document.getElementById('qs-filter-select');
        f.value = '${filterType}';
        f.dispatchEvent(new Event('change', { bubbles: true }));
        document.getElementById('qs-cutoff-input').value = '${cutoff}';
        document.getElementById('qs-window-input').value = '${win}';
        document.querySelector('.qs-sample-form button[type="submit"]').click();
      })()`);
      await browser.waitFor(`document.querySelectorAll('.qs-history-table tbody tr').length > ${beforeRows}`, 30000);
      await browser.waitFor(`!document.querySelector('.qs-sample-form button[type="submit"]').disabled`, 10000);
      await delay(150);
      assert.ok(apiBodies.length > prevCount, 'Expected /api/baseline/run response');
      return apiBodies[apiBodies.length - 1].body;
    }

    // Helper to fetch and verify every advertised download link after a run
    async function assertAllDownloadsWork(runId, expectTruth, expectedMetadataText = null) {
      const links = await browser.evalJs(`[...document.querySelectorAll('.qs-downloads a.qs-dl-btn')].map(a => ({ name: a.textContent.trim(), href: a.getAttribute('href') || '' }))`);
      const names = links.map((l) => l.name);
      for (const reqName of ['estimate.csv', 'imu.csv', 'gps.csv', 'metadata.json']) {
        assert.ok(names.includes(reqName), `Missing download link ${reqName} for run ${runId}; got ${names}`);
      }
      if (expectTruth) {
        assert.ok(names.includes('ground_truth.csv'), `Missing ground_truth.csv link for run ${runId}`);
      } else {
        assert.ok(!names.includes('ground_truth.csv'), `Unexpected ground_truth.csv link when truth is absent`);
      }
      for (const link of links) {
        assert.ok(link.href.startsWith(`/api/baseline/files/${encodeURIComponent(runId)}/`), `Download link ${link.href} does not match run ${runId}`);
        const resp = await fetch(`${BASE_URL}${link.href}`);
        assert.equal(resp.status, 200, `Download failed for ${link.href}: HTTP ${resp.status}`);
        const body = await resp.text();
        assert.ok(body.length > 0, `Empty download body for ${link.href}`);
        if (link.name === 'metadata.json') {
          const parsed = JSON.parse(body);
          assert.ok(parsed && typeof parsed === 'object' && parsed.noise && parsed.sampling_rate, `Invalid metadata.json for ${link.href}`);
          if (expectedMetadataText !== null) {
            assert.equal(body, expectedMetadataText, 'Uploaded metadata.json was modified');
          }
        } else {
          assert.ok(body.startsWith('t,'), `Invalid CSV header in ${link.href}`);
        }
      }
    }

    // 1. Two seeds give two different results
    const run42 = await runSampleUI({ seed: 42, filterType: 'butterworth', cutoff: 5 });
    assert.equal(run42.restart, null, 'Baseline seed 42 should have restart === null');
    await assertAllDownloadsWork(run42.run_id, true);
    const run7 = await runSampleUI({ seed: 7, filterType: 'butterworth', cutoff: 5 });
    assert.notEqual(run42.run_id, run7.run_id);
    assert.notEqual(run42.metrics.fused.rmse, run7.metrics.fused.rmse, 'Two seeds must give two different results');

    // 2. Each filter runs: fir, moving_average, none (butterworth already ran above)
    const runFir = await runSampleUI({ seed: 42, filterType: 'fir', cutoff: 5 });
    assert.equal(runFir.options.filter.type, 'fir');
    const runMa = await runSampleUI({ seed: 42, filterType: 'moving_average', win: 5 });
    assert.equal(runMa.options.filter.type, 'moving_average');
    const runNone = await runSampleUI({ seed: 42, filterType: 'none' });
    assert.equal(runNone.options.filter.type, 'none');
    // Check loc-nhieu step clearly explains filter 'none' leaves signal unchanged
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
    await browser.evalJs(`[...document.querySelectorAll('.qs-step-btn')].find(b => b.textContent.includes('Lọc nhiễu'))?.click()`);
    await browser.waitFor(`document.querySelector('.qs-explain-title')?.textContent.includes('Lọc nhiễu')`, 5000);
    const noneExplain = await browser.evalJs(`document.querySelector('.qs-explain-text')?.textContent || ''`);
    assert.match(noneExplain, /không lọc|không đổi|giữ nguyên/i, `Filter none explanation unclear: ${noneExplain}`);

    // 3. Upload the three sample files (imu.csv, gps.csv, ground_truth.csv) WITHOUT metadata.json -> metrics match direct run within 1e-3, all downloads work
    await browser.evalJs(`[...document.querySelectorAll('.qs-input-section .qs-tab')].find(b => b.textContent.includes('Dữ liệu của bạn')).click()`);
    await browser.evalJs(`(() => {
      const f = document.getElementById('qs-filter-select');
      f.value = 'butterworth';
      f.dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('qs-cutoff-input').value = '5';
    })()`);

    await browser.setFiles('#qs-file-imu', [join(SAMPLE_DIR, 'imu.csv')]);
    await browser.setFiles('#qs-file-gps', [join(SAMPLE_DIR, 'gps.csv')]);
    await browser.setFiles('#qs-file-ground_truth', [join(SAMPLE_DIR, 'ground_truth.csv')]);
    await browser.setFiles('#qs-file-metadata', []);

    const prevUploadLen = apiBodies.length;
    await browser.evalJs(`document.querySelector('.qs-upload-form button[type="submit"]').click()`);
    await browser.waitFor(`document.querySelector('.qs-upload-status')?.textContent.includes('Đã chạy xong')`, 30000);
    await delay(150);
    const uploadRun = apiBodies[apiBodies.length - 1].body;
    assert.ok(apiBodies.length > prevUploadLen);
    assert.ok(Math.abs(uploadRun.metrics.fused.rmse - SAMPLE_RUN.metrics.fused.rmse) < 1e-3, 'Uploaded fused RMSE differs from direct run');
    assert.ok(Math.abs(uploadRun.metrics.fused.mean - SAMPLE_RUN.metrics.fused.mean) < 1e-3, 'Uploaded fused mean differs from direct run');
    assert.ok(Math.abs(uploadRun.metrics.gps_only.rmse - SAMPLE_RUN.metrics.gps_only.rmse) < 1e-3, 'Uploaded GPS RMSE differs from direct run');
    await assertAllDownloadsWork(uploadRun.run_id, true);

    // 4. Upload without ground truth and without metadata -> result without score, all downloads work, cham-diem handles missing truth cleanly
    await browser.setFiles('#qs-file-imu', [join(SAMPLE_DIR, 'imu.csv')]);
    await browser.setFiles('#qs-file-gps', [join(SAMPLE_DIR, 'gps.csv')]);
    await browser.setFiles('#qs-file-ground_truth', []);
    await browser.setFiles('#qs-file-metadata', []);
    await browser.evalJs(`(() => {
      document.querySelector('.qs-upload-status').textContent = '';
      document.querySelector('.qs-upload-form button[type="submit"]').click();
    })()`);
    await browser.waitFor(`(() => {
      const s = document.querySelector('.qs-upload-status')?.textContent?.trim() || '';
      return s.length > 0 && !s.startsWith('Đang đọc file');
    })()`, 30000);
    const noGtStatus = await browser.evalJs(`document.querySelector('.qs-upload-status').textContent.trim()`);
    assert.match(noGtStatus, /Đã chạy xong/, `No-GT upload failed with status: ${noGtStatus}`);
    await browser.waitFor(`document.querySelector('.qs-no-truth')?.hidden === false`, 5000);
    const noGtRun = apiBodies[apiBodies.length - 1].body;
    await assertAllDownloadsWork(noGtRun.run_id, false);
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
    const clickedStep = await browser.evalJs(`(() => {
      const btn = [...document.querySelectorAll('.qs-step-btn')].find(b => b.textContent.includes('Chấm điểm'));
      if (!btn) return null;
      btn.click();
      return btn.textContent;
    })()`);
    assert.ok(clickedStep, 'Could not find Chấm điểm step button');
    try {
      await browser.waitFor(`document.querySelector('.qs-explain-title')?.textContent.includes('Chấm điểm')`, 5000);
    } catch (err) {
      const dbg = await browser.evalJs(`({ title: document.querySelector('.qs-explain-title')?.textContent, counter: document.querySelector('.qs-frame-counter')?.textContent })`);
      throw new Error(`${err.message} | dbg=${JSON.stringify(dbg)} | exceptions=${JSON.stringify(browser.pageExceptions)}`);
    }
    const noGtChamDiem = await browser.evalJs(`document.querySelector('.qs-explain-text')?.textContent || ''`);
    assert.match(noGtChamDiem, /không|chưa|đường thật/i);
    await browser.evalJs(`[...document.querySelectorAll('.qs-controls-buttons button')].find(b => b.textContent.trim() === 'Về đầu')?.click()`);
    await browser.waitFor(`document.querySelector('.qs-frame-counter')?.textContent.startsWith('1 / ')`, 5000);
    const noTruthInfo = await browser.evalJs(`({
      banner: document.querySelector('.qs-no-truth').textContent,
      cards: document.querySelectorAll('.qs-metric-card').length,
      counter: document.querySelector('.qs-frame-counter').textContent,
    })`);
    assert.match(noTruthInfo.banner, /không kèm đường thật/);
    assert.equal(noTruthInfo.cards, 0);
    assert.match(noTruthInfo.counter, /^1 \/ /);

    // 4b. Upload with all 4 sample files (including metadata.json) -> supplied metadata.json preserved
    const suppliedMetaText = readFileSync(join(SAMPLE_DIR, 'metadata.json'), 'utf8');
    await browser.setFiles('#qs-file-imu', [join(SAMPLE_DIR, 'imu.csv')]);
    await browser.setFiles('#qs-file-gps', [join(SAMPLE_DIR, 'gps.csv')]);
    await browser.setFiles('#qs-file-ground_truth', [join(SAMPLE_DIR, 'ground_truth.csv')]);
    await browser.setFiles('#qs-file-metadata', [join(SAMPLE_DIR, 'metadata.json')]);
    await browser.evalJs(`(() => {
      document.querySelector('.qs-upload-status').textContent = '';
      document.querySelector('.qs-upload-form button[type="submit"]').click();
    })()`);
    await browser.waitFor(`(() => {
      const s = document.querySelector('.qs-upload-status')?.textContent?.trim() || '';
      return s.length > 0 && !s.startsWith('Đang đọc file');
    })()`, 30000);
    const fullStatus = await browser.evalJs(`document.querySelector('.qs-upload-status').textContent.trim()`);
    assert.match(fullStatus, /Đã chạy xong/, `Full 4-file upload failed: ${fullStatus}`);
    const fullUploadRun = apiBodies[apiBodies.length - 1].body;
    await assertAllDownloadsWork(fullUploadRun.run_id, true, suppliedMetaText);

    // 4c. Upload with 10x-too-small declared GPS sigma -> triggers high-cost warning
    const smallNoiseMeta = join(tmpUploadDir, 'meta_small_noise.json');
    const origMeta = JSON.parse(suppliedMetaText);
    origMeta.noise.gps_sigma = origMeta.noise.gps_sigma / 10.0;
    writeFileSync(smallNoiseMeta, JSON.stringify(origMeta), 'utf8');
    await browser.setFiles('#qs-file-imu', [join(SAMPLE_DIR, 'imu.csv')]);
    await browser.setFiles('#qs-file-gps', [join(SAMPLE_DIR, 'gps.csv')]);
    await browser.setFiles('#qs-file-ground_truth', []);
    await browser.setFiles('#qs-file-metadata', [smallNoiseMeta]);
    await browser.evalJs(`(() => {
      document.querySelector('.qs-upload-status').textContent = '';
      document.querySelector('.qs-upload-form button[type="submit"]').click();
    })()`);
    await browser.waitFor(`(() => {
      const s = document.querySelector('.qs-upload-status')?.textContent?.trim() || '';
      return s.length > 0 && !s.startsWith('Đang đọc file');
    })()`, 30000);
    await browser.waitFor(`document.querySelector('.qs-warnings')?.hidden === false`, 5000);
    const warnText = await browser.evalJs(`document.querySelector('.qs-warnings')?.textContent || ''`);
    assert.match(warnText, /Tổng độ lệch cuối vẫn lớn hơn mức mong đợi/i, `Expected wrong-noise warning, got: ${warnText}`);

    // 5. Broken files (missing column, letters in a number, time going back, empty file)
    const validGps = join(SAMPLE_DIR, 'gps.csv');
    const brokenCases = [
      {
        name: 'missing column',
        imuText: 't,ax,ay\n0.00,0.0,0.0\n0.02,0.0,0.0\n',
      },
      {
        name: 'letters in a number',
        imuText: 't,ax,ay,gyro\n0.00,abc,0.0,0.0\n0.02,0.0,0.0,0.0\n',
      },
      {
        name: 'time going back',
        imuText: 't,ax,ay,gyro\n0.02,0.0,0.0,0.0\n0.01,0.0,0.0,0.0\n0.04,0.0,0.0,0.0\n',
      },
      {
        name: 'empty file',
        imuText: '',
      },
    ];

    for (let i = 0; i < brokenCases.length; i++) {
      const c = brokenCases[i];
      const brokenPath = join(tmpUploadDir, `broken_${i}.csv`);
      writeFileSync(brokenPath, c.imuText, 'utf8');
      await browser.setFiles('#qs-file-imu', [brokenPath]);
      await browser.setFiles('#qs-file-gps', [validGps]);
      await browser.setFiles('#qs-file-ground_truth', []);
      await browser.evalJs(`(() => {
        document.querySelector('.qs-upload-status').textContent = '';
        document.querySelector('.qs-upload-form button[type="submit"]').click();
      })()`);
      await browser.waitFor(`(() => {
        const s = document.querySelector('.qs-upload-status')?.textContent?.trim() || '';
        return s.length > 0 && !s.startsWith('Đang đọc file');
      })()`, 20000);
      const statusMsg = await browser.evalJs(`document.querySelector('.qs-upload-status').textContent.trim()`);
      assert.ok(!statusMsg.includes('Đã chạy xong'), `Broken case "${c.name}" unexpectedly succeeded: ${statusMsg}`);
      assert.ok(/[À-ỹ]|file|không|thiếu|cột|số|thời gian/i.test(statusMsg), `Broken case "${c.name}" message not clear: "${statusMsg}"`);
    }

    // Verify page stays usable after broken uploads: step forward in player and switch tab back to sample
    await browser.cdp.send('Page.bringToFront', {}, browser.sessionId);
    await browser.evalJs(`[...document.querySelectorAll('.qs-controls-buttons button')].find(b => b.textContent.trim() === 'Tiến').click()`);
    await browser.waitFor(`document.querySelector('.qs-frame-counter')?.textContent.startsWith('2 / ')`, 5000);
    await browser.evalJs(`[...document.querySelectorAll('.qs-input-section .qs-tab')].find(b => b.textContent.includes('Dữ liệu mẫu')).click()`);
    const sampleVisible = await browser.evalJs(`!document.querySelector('.qs-sample-form').closest('.qs-input-pane').hidden`);
    assert.equal(sampleVisible, true, 'Page did not stay usable after broken file tests');

    assert.deepEqual(browser.pageExceptions, [], 'Unexpected page exceptions during MATLAB browser tests');
  } finally {
    rmSync(tmpUploadDir, { recursive: true, force: true });
    await browser.close();
    await server.stop();
  }
});
