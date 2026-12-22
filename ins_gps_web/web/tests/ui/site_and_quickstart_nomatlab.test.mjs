// Browser UI tests (without MATLAB): all pages, 1440x900 & 390x844, 404, no external requests,
// Giới thiệu, Glossary, Quickstart (--no-matlab), and keyboard-only navigation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  PROJECT_ROOT,
  BASE_URL,
  delay,
  startServer,
  launchBrowser,
} from './cdp_helper.mjs';

const SHOTS_DIR = join(tmpdir(), 'tester_ui_shots');
const STEPS_JSON = JSON.parse(readFileSync(join(PROJECT_ROOT, 'web', 'content', 'quickstart', 'steps.json'), 'utf8'));
const SAMPLE_RUN = JSON.parse(readFileSync(join(PROJECT_ROOT, 'web', 'sample', 'run.json'), 'utf8'));

const ROUTES = [
  { path: '/gioi-thieu', name: 'gioi-thieu', expectH1: 'Giới thiệu' },
  { path: '/quickstart', name: 'quickstart', expectH1: 'Quickstart' },
  { path: '/documentation', name: 'documentation', expectH1: 'Documentation' },
  { path: '/mo-phong', name: 'mo-phong', expectH1: 'Mô phỏng' },
  { path: '/glossary', name: 'glossary', expectH1: 'Glossary' },
];

function assertOnlyLocalRequests(urls) {
  for (const u of urls) {
    if (u.startsWith('data:') || u.startsWith('blob:') || u === 'about:blank') continue;
    const parsed = new URL(u);
    assert.equal(parsed.hostname, '127.0.0.1', `Unexpected external/non-127.0.0.1 request: ${u}`);
  }
}

test('Browser UI (--no-matlab): pages, responsive layout, 404, Giới thiệu, Glossary, Quickstart, keyboard', async () => {
  const server = await startServer({ noMatlab: true });
  const browser = await launchBrowser();

  try {
    // 1. Every page at 1440x900 and 390x844
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await browser.setViewport(width, height);
      for (const route of ROUTES) {
        browser.resetLogs();
        await browser.navigate(`${BASE_URL}${route.path}`);
        await browser.waitFor(`Boolean(document.querySelector('#article h1')?.textContent.trim())`);
        if (route.path === '/quickstart') {
          await browser.waitFor(`document.querySelector('.qs-frame-counter')?.textContent.includes('/') && !document.querySelector('.qs-frame-counter')?.textContent.startsWith('0 /')`);
          await delay(300);
        }
        if (route.path === '/gioi-thieu') {
          await browser.waitFor(`document.querySelectorAll('#article .js-plotly-plot').length >= 3`);
          await delay(300);
        }

        const info = await browser.evalJs(`(() => {
          const h1 = document.querySelector('#article h1')?.textContent?.trim() || '';
          const overflow = document.documentElement.scrollWidth - window.innerWidth;
          const imgs = [...document.querySelectorAll('#article img')].map(img => ({
            src: img.getAttribute('src'),
            ok: img.complete && img.naturalWidth > 0,
          }));
          const katexErrors = document.querySelectorAll('#article .katex-error').length;
          return { h1, overflow, imgs, katexErrors };
        })()`);

        assert.ok(info.h1.includes(route.expectH1), `${route.path} @${width}: unexpected h1 "${info.h1}"`);
        assert.ok(info.overflow <= 1, `${route.path} @${width}: horizontal overflow ${info.overflow}px`);
        assert.equal(info.katexErrors, 0, `${route.path} @${width}: KaTeX errors found`);
        for (const img of info.imgs) {
          assert.ok(img.ok, `${route.path} @${width}: broken image ${img.src}`);
        }
        assert.deepEqual(browser.consoleErrors, [], `${route.path} @${width}: console errors`);
        assert.deepEqual(browser.pageExceptions, [], `${route.path} @${width}: page exceptions`);
        assert.deepEqual(browser.failedRequests, [], `${route.path} @${width}: failed requests`);

        await browser.screenshot(join(SHOTS_DIR, `${route.name}_${width}x${height}.png`), true);
        if (route.path === '/gioi-thieu') {
          await browser.evalJs(`document.getElementById('ket-qua')?.scrollIntoView()`);
          await delay(150);
          await browser.screenshot(join(SHOTS_DIR, `gioi-thieu_ketqua_${width}x${height}.png`), false);
          await browser.evalJs(`document.getElementById('neu-muon-doc-cong-thuc')?.scrollIntoView()`);
          await delay(150);
          await browser.screenshot(join(SHOTS_DIR, `gioi-thieu_katex_${width}x${height}.png`), false);
        }
      }
    }

    // 2. Back and Forward + direct address
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/gioi-thieu`);
    await browser.waitFor(`document.querySelector('#article h1')?.textContent.includes('Giới thiệu')`);
    await browser.evalJs(`document.querySelector('#topnav a[href="/glossary"]').click()`);
    await browser.waitFor(`document.querySelector('#article h1')?.textContent.includes('Glossary')`);
    await browser.evalJs(`document.querySelector('#topnav a[href="/documentation"]').click()`);
    await browser.waitFor(`document.querySelector('#article h1')?.textContent.includes('Documentation')`);
    await browser.evalJs(`history.back()`);
    await browser.waitFor(`document.querySelector('#article h1')?.textContent.includes('Glossary')`);
    await browser.evalJs(`history.forward()`);
    await browser.waitFor(`document.querySelector('#article h1')?.textContent.includes('Documentation')`);

    // 3. Unknown address opened directly (/khong-co) -> 404 + site's own not-found page; /api/khong-co -> 404 JSON
    const direct404Resp = await fetch(`${BASE_URL}/khong-co`, { headers: { Accept: 'text/html' } });
    assert.equal(direct404Resp.status, 404);
    const direct404Html = await direct404Resp.text();
    assert.match(direct404Html, /<!doctype html>/i);

    browser.resetLogs();
    await browser.navigate(`${BASE_URL}/khong-co`);
    await browser.waitFor(`document.querySelector('#article h1')?.textContent.includes('Không tìm thấy trang')`);
    const nav404Statuses = [...browser.responseStatuses.values()].filter((r) => r.url.endsWith('/khong-co'));
    assert.ok(nav404Statuses.some((r) => r.status === 404), 'Browser navigation to /khong-co must receive HTTP 404');
    assert.deepEqual(browser.pageExceptions, []);

    const api404Resp = await fetch(`${BASE_URL}/api/khong-co`);
    assert.equal(api404Resp.status, 404);
    const api404Json = await api404Resp.json();
    assert.ok(typeof api404Json.error === 'string' && api404Json.error.length > 0);

    // 4. Giới thiệu: stored numbers + every glossary link lands on a term
    await browser.navigate(`${BASE_URL}/gioi-thieu`);
    await browser.waitFor(`document.querySelectorAll('#article .js-plotly-plot').length >= 3`);
    const gtCheck = await browser.evalJs(`(() => {
      const text = document.querySelector('#article').textContent;
      const links = [...document.querySelectorAll('#article a[href^="/glossary#"]')].map(a => a.getAttribute('href'));
      const katexCount = document.querySelectorAll('#article .katex').length;
      return {
        hasPlaceholder: text.includes('{{') || text.includes('Chưa có số liệu'),
        text,
        uniqueGlossaryLinks: [...new Set(links)],
        katexCount,
      };
    })()`);
    assert.equal(gtCheck.hasPlaceholder, false, 'Giới thiệu contains unreplaced placeholder');
    assert.ok(gtCheck.katexCount >= 2, 'Expected rendered KaTeX formulas on Giới thiệu');
    assert.ok(gtCheck.text.includes(SAMPLE_RUN.metrics.fused.rmse.toFixed(2)), 'Giới thiệu missing fused RMSE');
    assert.ok(gtCheck.text.includes(SAMPLE_RUN.metrics.gps_only.rmse.toFixed(2)), 'Giới thiệu missing GPS RMSE');

    for (const href of gtCheck.uniqueGlossaryLinks) {
      const id = href.split('#')[1];
      await browser.navigate(`${BASE_URL}/gioi-thieu`);
      await browser.waitFor(`Boolean(document.querySelector('#article a[href="${href}"]'))`);
      await browser.evalJs(`document.querySelector('#article a[href="${href}"]').click()`);
      await browser.waitFor(`location.pathname === '/glossary' && Boolean(document.getElementById('${id}'))`);
      const hitOk = await browser.evalJs(`Boolean(document.getElementById('${id}')?.closest('.gl-term'))`);
      assert.ok(hitOk, `Glossary link ${href} did not land on a term`);
    }

    // 5. Glossary: search "sai so", level filter, /glossary#rmse (direct load from clean state)
    await browser.navigate('about:blank');
    await browser.navigate(`${BASE_URL}/glossary#${'rmse'}`);
    await browser.waitFor(`Boolean(document.querySelector('.gl-term.hit #rmse'))`);
    const rmseInView = await browser.evalJs(`(() => {
      const r = document.getElementById('rmse').getBoundingClientRect();
      return r.top >= -10 && r.top < window.innerHeight;
    })()`);
    assert.ok(rmseInView, '/glossary#rmse did not scroll term into view');

    await browser.evalJs(`(() => {
      const inp = document.querySelector('.gl-tools input[type="search"]');
      inp.value = 'sai so';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await delay(100);
    const searchTitles = await browser.evalJs(`[...document.querySelectorAll('.gl-term h3')].map(h => h.textContent)`);
    assert.ok(searchTitles.some((t) => /sai số/i.test(t)), `Expected a "Sai số" term for query "sai so", got ${JSON.stringify(searchTitles)}`);

    await browser.evalJs(`(() => {
      const inp = document.querySelector('.gl-tools input[type="search"]');
      inp.value = '';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const sel = document.querySelectorAll('.gl-tools select')[0];
      sel.value = 'co-ban';
      sel.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await delay(100);
    const badges = await browser.evalJs(`[...document.querySelectorAll('.gl-term .badge')].map(b => b.textContent.trim())`);
    assert.ok(badges.length > 0 && badges.every((b) => b === 'Cơ bản'), `Unexpected badges for level co-ban: ${badges}`);

    // 6. Quickstart with --no-matlab
    const apiCode = await (await fetch(`${BASE_URL}/api/code`)).json();
    await browser.navigate(`${BASE_URL}/quickstart`);
    await browser.waitFor(`document.querySelector('.qs-frame-counter')?.textContent.includes('/') && !document.querySelector('.qs-frame-counter')?.textContent.startsWith('0 /')`);
    await browser.waitFor(`!document.querySelector('.qs-code-file')?.textContent.includes('Chưa tải') || document.querySelectorAll('.qs-step-btn').length === 9`);
    await delay(200);

    const metaText = await browser.evalJs(`document.querySelector('.qs-run-meta')?.textContent || ''`);
    assert.match(metaText, /Seed 42/);
    assert.match(metaText, /Butterworth/);

    // Play (Phát) moves frames
    const beforePlay = await browser.evalJs(`document.querySelector('.qs-frame-counter').textContent`);
    await browser.evalJs(`[...document.querySelectorAll('.qs-controls-buttons button')].find(b => b.textContent.trim() === 'Phát').click()`);
    await delay(1450);
    const duringPlay = await browser.evalJs(`document.querySelector('.qs-frame-counter').textContent`);
    assert.notEqual(duringPlay, beforePlay, 'Phát did not advance frames');
    await browser.evalJs(`[...document.querySelectorAll('.qs-controls-buttons button')].find(b => b.textContent.trim() === 'Dừng')?.click()`);

    // Tiến and Lùi move 1 frame
    await browser.evalJs(`[...document.querySelectorAll('.qs-controls-buttons button')].find(b => b.textContent.trim() === 'Về đầu').click()`);
    await delay(80);
    assert.match(await browser.evalJs(`document.querySelector('.qs-frame-counter').textContent`), /^1 \/ /);
    await browser.evalJs(`[...document.querySelectorAll('.qs-controls-buttons button')].find(b => b.textContent.trim() === 'Tiến').click()`);
    await delay(80);
    assert.match(await browser.evalJs(`document.querySelector('.qs-frame-counter').textContent`), /^2 \/ /);
    await browser.evalJs(`[...document.querySelectorAll('.qs-controls-buttons button')].find(b => b.textContent.trim() === 'Lùi').click()`);
    await delay(80);
    assert.match(await browser.evalJs(`document.querySelector('.qs-frame-counter').textContent`), /^1 \/ /);

    // Slider jumps
    const totalFrames = await browser.evalJs(`parseInt(document.getElementById('qs-frame-slider').max, 10) + 1`);
    assert.ok(totalFrames > 10, `Expected >10 frames, got ${totalFrames}`);
    await browser.evalJs(`(() => {
      const s = document.getElementById('qs-frame-slider');
      s.value = '8';
      s.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await delay(80);
    assert.equal(await browser.evalJs(`document.querySelector('.qs-frame-counter').textContent`), `9 / ${totalFrames}`);

    // Step list jumps & verify steps.json structure
    assert.ok(Array.isArray(STEPS_JSON.steps) && STEPS_JSON.steps.length === 9, 'web/content/quickstart/steps.json must contain 9 steps');
    const stepsById = Object.fromEntries(STEPS_JSON.steps.map((s) => [s.id, s]));
    const stepBtnsCount = await browser.evalJs(`document.querySelectorAll('.qs-step-btn').length`);
    assert.equal(stepBtnsCount, 9);
    async function assertActivePseudocodeFitsAtWidth(widthLabel) {
      await browser.evalJs(`[...document.querySelectorAll('.qs-code-panel .qs-tab')].find(b => b.textContent.trim() === 'Mã giả')?.click()`);
      await delay(60);
      for (let i = 0; i < 9; i++) {
        await browser.evalJs(`document.querySelectorAll('.qs-step-btn')[${i}].click()`);
        await delay(150);
        const title = await browser.evalJs(`document.querySelector('.qs-explain-title').textContent.trim()`);
        const stepItem = STEPS_JSON.steps[i];
        assert.equal(title, stepItem.title, `Step button ${i} (${widthLabel}) jumped to wrong title "${title}"`);
        const bounds = await browser.evalJs(`(() => {
          const body = document.querySelector('.qs-code-body');
          const grp = document.querySelector('.qs-pseudo-list .qs-pseudo-group.qs-code-line-active');
          if (!body || !grp) return null;
          const b = body.getBoundingClientRect();
          const g = grp.getBoundingClientRect();
          return {
            stepId: grp.dataset.stepId || '',
            bodyTop: b.top, bodyBottom: b.bottom, bodyHeight: b.height,
            groupTop: g.top, groupBottom: g.bottom, groupHeight: g.height,
          };
        })()`);
        assert.ok(bounds, `Missing .qs-code-body or active .qs-pseudo-group at step ${stepItem.id} (${widthLabel})`);
        assert.ok(
          bounds.groupHeight <= bounds.bodyHeight + 0.5 &&
          bounds.groupTop >= bounds.bodyTop - 0.5 &&
          bounds.groupBottom <= bounds.bodyBottom + 0.5,
          `Active pseudocode group "${bounds.stepId}" clipped inside .qs-code-body at ${widthLabel}: ${JSON.stringify(bounds)}`
        );
      }
    }
    await assertActivePseudocodeFitsAtWidth('1440x900');

    // Verify round-2 contract fields on stored sample run
    const K = SAMPLE_RUN.gps.t.length;
    assert.equal(SAMPLE_RUN.restart, null, 'Sample run seed 42 should have restart === null');
    for (const it of SAMPLE_RUN.iterations) {
      assert.ok(Array.isArray(it.vx) && it.vx.length === K, 'Sample iteration missing vx[K]');
      assert.ok(Array.isArray(it.vy) && it.vy.length === K, 'Sample iteration missing vy[K]');
    }

    // At EVERY frame: highlighted pseudocode group, highlighted MATLAB lines, and step title belong to the same step
    const titleToStep = new Map(STEPS_JSON.steps.map((s) => [s.title, s]));
    let gopImuCount = 0;
    let firstResidualInfo = null;
    let lastResidualInfo = null;
    for (let idx = 0; idx < totalFrames; idx++) {
      await browser.evalJs(`(() => {
        const s = document.getElementById('qs-frame-slider');
        s.value = '${idx}';
        s.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await delay(35);

      const frameInfo = await browser.evalJs(`(() => {
        const title = document.querySelector('.qs-explain-title')?.textContent?.trim() || '';
        const activeGroup = document.querySelector('.qs-pseudo-list .qs-pseudo-group.qs-code-line-active');
        const activeStepId = activeGroup?.dataset?.stepId || '';
        const activeGroupLines = [...(activeGroup?.querySelectorAll('.qs-pseudo-line') || [])].map(el => el.textContent.trim());
        const restartLit = document.querySelectorAll('.qs-pseudo-list .qs-pseudo-aux.qs-code-line-loop').length;
        return { title, activeStepId, activeGroupLines, restartLit };
      })()`);

      const step = titleToStep.get(frameInfo.title);
      assert.ok(step, `Frame ${idx}: unknown step title "${frameInfo.title}"`);
      assert.equal(frameInfo.activeStepId, step.id, `Frame ${idx}: active pseudocode group "${frameInfo.activeStepId}" != step "${step.id}"`);
      const expectedStepLines = STEPS_JSON.lines.filter((l) => l.id === step.id).map((l) => l.text.trim());
      assert.deepEqual(frameInfo.activeGroupLines, expectedStepLines, `Frame ${idx}: pseudocode lines mismatch for "${step.id}"`);

      // Switch to Code MATLAB tab and verify highlighted MATLAB line range
      await browser.evalJs(`[...document.querySelectorAll('.qs-code-panel .qs-tab')].find(b => b.textContent.trim() === 'Code MATLAB').click()`);
      await delay(25);
      const matlabInfo = await browser.evalJs(`(() => {
        const header = document.querySelector('.qs-code-file')?.textContent || '';
        const activeNums = [...document.querySelectorAll('.qs-matlab-code .qs-m-line.qs-code-line-active .qs-m-num')].map(el => Number(el.textContent));
        return { header, activeNums };
      })()`);
      const expectedStep = apiCode.steps[step.id];
      assert.ok(matlabInfo.header.includes(expectedStep.file), `Frame ${idx}: header "${matlabInfo.header}" missing ${expectedStep.file}`);
      assert.equal(matlabInfo.activeNums[0], expectedStep.start, `Frame ${idx}: MATLAB start line mismatch`);
      assert.equal(matlabInfo.activeNums.at(-1), expectedStep.end, `Frame ${idx}: MATLAB end line mismatch`);

      // Switch back to Mã giả for the next frame check
      await browser.evalJs(`[...document.querySelectorAll('.qs-code-panel .qs-tab')].find(b => b.textContent.trim() === 'Mã giả').click()`);
      await delay(20);

      // Regression checks: 1-based numbering, no ASCII '10^n' in numbers, per-step visuals & explanations
      const visText = await browser.evalJs(`(() => {
        const parts = [
          document.querySelector('.qs-explain')?.textContent || '',
          document.querySelector('.qs-top-residuals')?.textContent || '',
          document.querySelector('.qs-run-meta')?.textContent || '',
          document.querySelector('.qs-map-wrap')?.textContent || '',
          document.querySelector('.qs-strip-wrap')?.textContent || '',
        ];
        return parts.join('\\n');
      })()`);
      assert.doesNotMatch(visText, /#0\b|chấm\s+0\b|GPS\s+0\b|khoảng\s+0\b/i, `Frame ${idx}: found 0-based reader label in "${visText}"`);
      assert.doesNotMatch(visText, /\b10\s*\^\s*-?\d+/, `Frame ${idx}: found ASCII 10^ exponent instead of superscript`);

      if (step.id === 'loc-nhieu') {
        const filterView = await browser.evalJs(`(() => {
          const stageTxt = (document.querySelector('.qs-map-wrap')?.textContent || '') + ' ' + (document.querySelector('.qs-strip-wrap')?.textContent || '');
          const circles = document.querySelectorAll('.qs-map-wrap circle, .qs-strip-wrap circle').length;
          const lines = document.querySelectorAll('.qs-map-wrap path, .qs-map-wrap polyline, .qs-strip-wrap path, .qs-strip-wrap polyline').length;
          return { stageTxt, circles, lines };
        })()`);
        assert.match(filterView.stageTxt, /ax/i, 'Filter view missing ax signal chart');
        assert.match(filterView.stageTxt, /ay/i, 'Filter view missing ay signal chart');
        assert.match(filterView.stageTxt, /gyro/i, 'Filter view missing gyro signal chart');
        assert.ok(filterView.circles >= 10 && filterView.lines >= 3, `Filter view missing raw dots/signal lines: ${JSON.stringify(filterView)}`);
      }

      if (step.id === 'gop-imu') {
        gopImuCount += 1;
        const explainTxt = await browser.evalJs(`document.querySelector('.qs-explain-text')?.textContent || ''`);
        assert.match(stepsById['gop-imu'].explanation, /lệch thêm.*chạy thẳng đều/i, 'gop-imu explanation must describe deviation from straight constant-speed motion');
        if (gopImuCount <= 5) {
          const mapInfo = await browser.evalJs(`(() => {
            const txt = document.querySelector('.qs-map-wrap')?.textContent || '';
            const dashed = document.querySelectorAll('.qs-map-wrap [stroke-dasharray]').length;
            const lines = document.querySelectorAll('.qs-map-wrap path, .qs-map-wrap polyline, .qs-map-wrap line').length;
            return { txt, dashed, lines };
          })()`);
          assert.match(mapInfo.txt, /chạy thẳng đều/i, `Interval ${gopImuCount} local map missing constant-speed label`);
          assert.ok(mapInfo.dashed >= 1 && mapInfo.lines >= 3, `Interval ${gopImuCount} local map missing dashed/solid arrows: ${JSON.stringify(mapInfo)}`);
        }
        if (gopImuCount === 3) {
          assert.doesNotMatch(explainTxt, /quãng đường\s+0\.03\s*m/i, `Interval 3 falsely calls 0.03 m total distance: ${explainTxt}`);
          assert.match(explainTxt, /0\.03\s*m/, `Interval 3 missing 0.03 m deviation: ${explainTxt}`);
          assert.match(explainTxt, /vận tốc|chạy thẳng đều/i, `Interval 3 missing starting velocity / constant-speed note: ${explainTxt}`);
        }
      }

      if (step.id === 'tinh-do-lech') {
        const resInfo = await browser.evalJs(`(() => {
          const box = document.querySelector('.qs-top-residuals');
          const txt = box && !box.hidden ? box.textContent : '';
          const explain = document.querySelector('.qs-explain-text')?.textContent || '';
          const badge = document.querySelector('.qs-explain-badge')?.textContent || '';
          return { txt, explain, badge };
        })()`);
        if (!firstResidualInfo) firstResidualInfo = resInfo;
        lastResidualInfo = resInfo;
      }

      if (step.id === 'cham-diem') {
        const scoreInfo = await browser.evalJs(`(() => {
          const mapSvg = document.querySelector('.qs-map-wrap svg');
          const shapes = [...(mapSvg?.querySelectorAll('path, polyline') || [])];
          const truthIdx = shapes.findIndex(p => {
            const st = (p.getAttribute('stroke') || '').toLowerCase();
            const w = parseFloat(p.getAttribute('stroke-width') || '0');
            return w >= 5 && (st.includes('#9aa6b8') || st.includes('#2f3b4c') || st.includes('--c-truth'));
          });
          const fusedIdx = shapes.findIndex(p => (p.getAttribute('stroke') || '').toLowerCase().includes('#d9660a') || (p.getAttribute('stroke') || '').includes('--c-fused'));
          const truthW = truthIdx >= 0 ? parseFloat(shapes[truthIdx].getAttribute('stroke-width') || getComputedStyle(shapes[truthIdx]).strokeWidth || '0') : 0;
          const fusedW = fusedIdx >= 0 ? parseFloat(shapes[fusedIdx].getAttribute('stroke-width') || getComputedStyle(shapes[fusedIdx]).strokeWidth || '0') : 0;
          const txt = document.querySelector('.qs-map-wrap')?.textContent || '';
          return { truthIdx, fusedIdx, truthW, fusedW, txt };
        })()`);
        assert.ok(scoreInfo.truthIdx >= 0 && scoreInfo.fusedIdx >= 0, `Scoring SVG missing truth or fused path: ${JSON.stringify(scoreInfo)}`);
        assert.ok(scoreInfo.truthIdx < scoreInfo.fusedIdx, `Truth path must be drawn underneath fused path`);
        assert.ok(scoreInfo.truthW >= 5 && scoreInfo.truthW > scoreInfo.fusedW, `Truth path must be wide and visible underneath (${scoreInfo.truthW} vs ${scoreInfo.fusedW})`);
        assert.match(scoreInfo.txt, /0\.61\s*m|phóng đại/i, `Scoring SVG missing magnified max-error inset: ${scoreInfo.txt}`);
      }
    }

    // Capture screenshots of the fixed Quickstart step visuals at 1440x900 and 390x844
    await browser.setViewport(1440, 900);
    await browser.evalJs(`[...document.querySelectorAll('.qs-step-btn')].find(b => b.textContent.includes('Lọc nhiễu')).click()`);
    await browser.waitFor(`document.querySelector('.qs-explain-title')?.textContent.includes('Lọc nhiễu')`);
    await delay(100);
    await browser.screenshot(join(SHOTS_DIR, 'qs_loc_nhieu_1440x900.png'), false);

    await browser.evalJs(`[...document.querySelectorAll('.qs-step-btn')].find(b => b.textContent.includes('Gộp các mẫu IMU')).click()`);
    await browser.waitFor(`document.querySelector('.qs-explain-title')?.textContent.includes('Gộp các mẫu IMU')`);
    await browser.evalJs(`[...document.querySelectorAll('.qs-controls-buttons button')].find(b => b.textContent.trim() === 'Tiến').click()`);
    await delay(60);
    await browser.evalJs(`[...document.querySelectorAll('.qs-controls-buttons button')].find(b => b.textContent.trim() === 'Tiến').click()`);
    await delay(100);
    await browser.screenshot(join(SHOTS_DIR, 'qs_gop_imu_3_1440x900.png'), false);

    await browser.evalJs(`[...document.querySelectorAll('.qs-step-btn')].find(b => b.textContent.includes('Tính độ lệch')).click()`);
    await browser.waitFor(`document.querySelector('.qs-explain-title')?.textContent.includes('Tính độ lệch')`);
    await delay(100);
    await browser.screenshot(join(SHOTS_DIR, 'qs_tinh_do_lech_1_1440x900.png'), false);

    await browser.evalJs(`[...document.querySelectorAll('.qs-step-btn')].find(b => b.textContent.includes('Chấm điểm')).click()`);
    await browser.waitFor(`document.querySelector('.qs-explain-title')?.textContent.includes('Chấm điểm')`);
    await delay(100);
    await browser.screenshot(join(SHOTS_DIR, 'qs_cham_diem_1440x900.png'), false);

    await browser.setViewport(390, 844);
    await assertActivePseudocodeFitsAtWidth('390x844');
    await browser.evalJs(`document.querySelector('.qs-player-section').scrollIntoView()`);
    await delay(100);
    await browser.screenshot(join(SHOTS_DIR, 'qs_cham_diem_390x844.png'), false);
    await browser.evalJs(`[...document.querySelectorAll('.qs-step-btn')].find(b => b.textContent.includes('Lọc nhiễu')).click()`);
    await browser.waitFor(`document.querySelector('.qs-explain-title')?.textContent.includes('Lọc nhiễu')`);
    await browser.evalJs(`document.querySelector('.qs-player-section').scrollIntoView()`);
    await delay(100);
    await browser.screenshot(join(SHOTS_DIR, 'qs_loc_nhieu_390x844.png'), false);
    await browser.setViewport(1440, 900);
    await browser.evalJs(`[...document.querySelectorAll('.qs-step-btn')].find(b => b.textContent.includes('Chấm điểm')).click()`);
    await browser.waitFor(`document.querySelector('.qs-explain-title')?.textContent.includes('Chấm điểm')`);
    await delay(100);

    assert.ok(firstResidualInfo && lastResidualInfo, 'Missing tinh-do-lech frames');
    assert.match(firstResidualInfo.txt, /IMU/i, `First residual step must highlight IMU links, got: "${firstResidualInfo.txt}"`);
    assert.doesNotMatch(firstResidualInfo.txt, /3 dây GPS lệch lớn nhất.*0\.00\s*m/i, `First residual step must not show all-zero GPS top 3`);
    assert.match(firstResidualInfo.explain, /GPS.*0|bằng 0|trùng.*GPS/i, `First residual step must explain why GPS residuals start at zero`);
    const firstResNums = [...firstResidualInfo.txt.matchAll(/(\d+\.\d+)\s*m/g)].map((m) => parseFloat(m[1]));
    const lastResNums = [...lastResidualInfo.txt.matchAll(/(\d+\.\d+)\s*m/g)].map((m) => parseFloat(m[1]));
    assert.equal(lastResNums.length, 3, `Expected 3 residual values at last iteration, got: ${lastResidualInfo.txt}`);
    assert.ok(lastResNums.every((v) => v < 10.0), `Last iteration residuals unexpectedly large (>=10 m): ${lastResidualInfo.txt}`);
    assert.ok(Math.max(...firstResNums) > Math.max(...lastResNums), `Expected first iteration max residual (${firstResNums}) > last (${lastResNums})`);

    // Last frame metrics match run.json
    const cardTexts = await browser.evalJs(`[...document.querySelectorAll('.qs-metric-card')].map(c => c.textContent)`);
    assert.equal(cardTexts.length, 3);
    assert.ok(cardTexts[0].includes(`${SAMPLE_RUN.metrics.fused.rmse.toFixed(2)} m`));
    assert.ok(cardTexts[0].includes(`${SAMPLE_RUN.metrics.fused.mean.toFixed(2)} m`));
    assert.ok(cardTexts[1].includes(`${SAMPLE_RUN.metrics.gps_only.rmse.toFixed(2)} m`));
    assert.ok(cardTexts[2].includes(`${SAMPLE_RUN.metrics.imu_only.rmse.toFixed(2)} m`));

    // Verify EVERY advertised download link on stored sample run returns 200 with valid content
    const sampleLinks = await browser.evalJs(`[...document.querySelectorAll('.qs-downloads a.qs-dl-btn')].map(a => ({ name: a.textContent.trim(), href: a.getAttribute('href') || '' }))`);
    assert.deepEqual(sampleLinks.map((l) => l.name).sort(), ['estimate.csv', 'gps.csv', 'ground_truth.csv', 'imu.csv', 'metadata.json']);
    for (const link of sampleLinks) {
      const resp = await fetch(`${BASE_URL}${link.href}`);
      assert.equal(resp.status, 200, `Sample download failed for ${link.href}`);
      const text = await resp.text();
      if (link.name === 'metadata.json') {
        assert.ok(JSON.parse(text).sampling_rate.imu_hz === 50);
      } else if (link.name === 'estimate.csv') {
        const csvLines = text.trim().split(/\r?\n/);
        assert.equal(csvLines[0].trim(), 't,x,y,vx,vy,theta');
        assert.equal(csvLines.length, 122);
      } else {
        assert.ok(text.startsWith('t,'), `Invalid CSV header for ${link.name}`);
      }
    }

    // 7. Keyboard-only check: Tab to Phát, check visible focus, press Enter to play, pause, ArrowRight/ArrowLeft
    await browser.evalJs(`document.querySelector('.qs-controls-buttons button')?.focus()`);
    let reachedPlay = false;
    for (let t = 0; t < 10; t++) {
      const active = await browser.evalJs(`(() => {
        const el = document.activeElement;
        if (!el) return null;
        const st = getComputedStyle(el);
        return {
          text: el.textContent?.trim(),
          outlineStyle: st.outlineStyle,
          outlineWidth: st.outlineWidth,
          boxShadow: st.boxShadow,
        };
      })()`);
      if (active?.text === 'Phát' || active?.text === 'Dừng') {
        reachedPlay = true;
        const hasVisibleFocus = (active.outlineStyle !== 'none' && active.outlineWidth !== '0px') || active.boxShadow !== 'none';
        assert.ok(hasVisibleFocus, `Phát button lacks visible focus indicator: ${JSON.stringify(active)}`);
        break;
      }
      await browser.pressKey('Tab', 'Tab', 9);
      await delay(30);
    }
    assert.ok(reachedPlay, 'Could not reach Phát button via Tab');

    await browser.evalJs(`[...document.querySelectorAll('.qs-controls-buttons button')].find(b => b.textContent.trim() === 'Về đầu').click()`);
    await delay(50);
    await browser.evalJs(`document.getElementById('qs-frame-slider').focus()`);
    await browser.pressKey('ArrowRight', 'ArrowRight', 39);
    await delay(60);
    assert.match(await browser.evalJs(`document.querySelector('.qs-frame-counter').textContent`), /^2 \/ /);
    await browser.pressKey('ArrowLeft', 'ArrowLeft', 37);
    await delay(60);
    assert.match(await browser.evalJs(`document.querySelector('.qs-frame-counter').textContent`), /^1 \/ /);

    // 8. Check no request ever left 127.0.0.1
    assertOnlyLocalRequests(browser.allRequests);
    assert.deepEqual(browser.consoleErrors, []);
    assert.deepEqual(browser.pageExceptions, []);
  } finally {
    await browser.close();
    await server.stop();
  }
});
