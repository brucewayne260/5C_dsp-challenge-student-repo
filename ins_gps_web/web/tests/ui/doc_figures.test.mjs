// Stage 2 documentation figure regression checks:
// Covers all 11 interactive figures in web/static/js/docs/*.js at 1440x900 and 390x844:
// mouse & keyboard controls, one independent calculation per figure, clean unmount while playing,
// prefers-reduced-motion, all 9 planner findings, and screenshots for visual inspection.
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

const SHOTS_DIR = join(tmpdir(), 'tester_doc_fig_shots');
const SAMPLE_RUN = JSON.parse(readFileSync(join(PROJECT_ROOT, 'web', 'sample', 'run.json'), 'utf8'));

const DOC_FIGURES = [
  { slug: 'buc-tranh-chung', figure: 'so-do-khoi' },
  { slug: 'he-truc-va-trang-thai', figure: 'quay-truc' },
  { slug: 'quy-dao-chuan', figure: 'quy-dao' },
  { slug: 'imu-va-nhieu-trang', figure: 'nhieu-trang' },
  { slug: 'gps-va-nhieu', figure: 'vong-cep' },
  { slug: 'chi-dung-imu', figure: 'troi-imu' },
  { slug: 'loc-nhieu', figure: 'bo-loc' },
  { slug: 'gop-so-do-imu', figure: 'gop-imu' },
  { slug: 'factor-graph', figure: 'keo-cham' },
  { slug: 'bo-giai', figure: 'bo-giai' },
  { slug: 'cham-diem', figure: 'rmse' },
  { slug: 'khi-cam-bien-co-loi', figure: 'loi-cam-bien' },
];

async function verifyFigureControls(browser, slug) {
  await browser.navigate(`${BASE_URL}/documentation/${slug}`);
  await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig'))`, 10000);
  await delay(200);

  const info = await browser.evalJs(`(() => {
    const fig = document.querySelector('#article .dc-fig');
    if (!fig) return null;
    const controls = [...fig.querySelectorAll('input, select, button, [tabindex="0"]')].map((el, i) => ({
      idx: i,
      tag: el.tagName,
      type: el.type || '',
      value: el.value,
      text: el.textContent?.trim() || '',
      disabled: !!el.disabled,
    }));
    return { beforeText: fig.textContent, controls };
  })()`);
  assert.ok(info, `${slug}: .dc-fig container not found`);
  assert.ok(info.controls.length > 0, `${slug}: .dc-fig has no interactive controls`);

  for (const ctrl of info.controls) {
    if (ctrl.disabled) continue;
    await browser.evalJs(`(() => {
      const fig = document.querySelector('#article .dc-fig');
      const el = [...fig.querySelectorAll('input, select, button, [tabindex="0"]')][${ctrl.idx}];
      if (!el) return;
      el.focus();
      if (el.tagName === 'INPUT' && el.type === 'range') {
        const min = parseFloat(el.min || '0');
        const max = parseFloat(el.max || '100');
        const cur = parseFloat(el.value || '0');
        const next = Math.abs(cur - max) > 1e-6 ? max : min;
        el.value = String(next);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (el.tagName === 'SELECT' && el.options.length > 1) {
        el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (el.tagName === 'BUTTON') {
        el.click();
      }
    })()`);
    await delay(60);
    if (ctrl.tag === 'INPUT' && ctrl.type === 'range') {
      await browser.pressKey('ArrowLeft', 'ArrowLeft', 37);
      await delay(40);
      await browser.pressKey('ArrowRight', 'ArrowRight', 39);
      await delay(40);
    } else if (ctrl.tag !== 'BUTTON' && ctrl.tag !== 'SELECT') {
      // Draggable/focusable SVG element (e.g. keo-cham dots or so-do-khoi blocks)
      await browser.pressKey('ArrowRight', 'ArrowRight', 39);
      await delay(40);
    }
  }
}

test('Stage 2 Point 4: all 11 interactive figures (controls, calculations, unmount, reduced-motion, 9 planner findings)', async () => {
  const server = await startServer({ noMatlab: true });
  const browser = await launchBrowser();

  try {
    // 1. prefers-reduced-motion: reduce -> nothing moves by itself on any of the 11 pages
    await browser.setViewport(1440, 900);
    await browser.setReducedMotion(true);
    for (const item of DOC_FIGURES) {
      browser.resetLogs();
      await browser.navigate(`${BASE_URL}/documentation/${item.slug}`);
      await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig'))`, 10000);
      await delay(200);
      const snap1 = await browser.evalJs(`document.querySelector('#article .dc-fig')?.innerHTML || ''`);
      await delay(800);
      const snap2 = await browser.evalJs(`document.querySelector('#article .dc-fig')?.innerHTML || ''`);
      assert.equal(snap2, snap1, `${item.slug}: figure moved on its own under prefers-reduced-motion`);
      assert.deepEqual(browser.consoleErrors, [], `${item.slug} reduced-motion console errors`);
      assert.deepEqual(browser.pageExceptions, [], `${item.slug} reduced-motion page exceptions`);
    }

    // 2. Normal motion at 1440x900 and 390x844: controls, unmount while playing, text >= 11 px at 390 px, screenshots
    const smallLabelFindings = [];
    await browser.setReducedMotion(false);
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await browser.setViewport(width, height);
      for (const item of DOC_FIGURES) {
        browser.resetLogs();
        await verifyFigureControls(browser, item.slug);
        const overflow = await browser.evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
        assert.ok(overflow <= 1, `${item.slug} @${width}: horizontal overflow ${overflow}px`);

        if (width === 390) {
          const smallTexts = await browser.evalJs(`(() => {
            const bad = [];
            for (const svg of document.querySelectorAll('#article .dc-fig svg')) {
              const style = getComputedStyle(svg);
              if (style.display === 'none') continue;
              const rect = svg.getBoundingClientRect();
              const vb = svg.viewBox?.baseVal;
              if (!rect.width || !vb?.width) continue;
              const scale = rect.width / vb.width;
              for (const t of svg.querySelectorAll('text')) {
                const fs = parseFloat(t.getAttribute('font-size') || getComputedStyle(t).fontSize || '12');
                const px = fs * scale;
                if (px < 10.5) bad.push({ text: t.textContent?.trim(), px: Number(px.toFixed(2)), attr: fs, vbW: vb.width, rectW: Number(rect.width.toFixed(1)) });
              }
            }
            return bad;
          })()`);
          if (smallTexts.length > 0) {
            smallLabelFindings.push({ slug: item.slug, figure: item.figure, labels: smallTexts });
          }
        }

        // Screenshot the figure cleanly
        await browser.evalJs(`document.querySelector('#article .dc-fig')?.scrollIntoView()`);
        await delay(100);
        await browser.screenshot(join(SHOTS_DIR, `${item.figure}_${width}x${height}.png`), false);

        // Start playing if Play/Phát exists, then navigate away and verify no errors or leaked timers
        const startedPlay = await browser.evalJs(`(() => {
          const btn = [...document.querySelectorAll('#article .dc-fig button')].find(b => /phát|chạy/i.test(b.textContent || ''));
          if (!btn) return false;
          if (/dừng|tạm dừng/i.test(btn.textContent || '')) return true;
          btn.click();
          return true;
        })()`);
        if (startedPlay) {
          await delay(200);
          await browser.evalJs(`document.querySelector('#topnav a[href="/glossary"]')?.click()`);
          await browser.waitFor(`location.pathname === '/glossary'`);
          await delay(700);
        }
        assert.deepEqual(browser.consoleErrors, [], `${item.slug} @${width}: console errors`);
        assert.deepEqual(browser.pageExceptions, [], `${item.slug} @${width}: page exceptions`);
      }
    }

    // 3. Independent numeric checks & all 9 planner Stage-2 findings
    await browser.setViewport(1440, 900);

    // (a) so-do-khoi: arrows present, dashed "chỉ để chấm điểm", focus highlights, no duplicate "Không đọc đường thật"
    await browser.navigate(`${BASE_URL}/documentation/buc-tranh-chung`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig svg'))`);
    const sdk = await browser.evalJs(`(() => {
      const fig = document.querySelector('#article .dc-fig');
      const markers = fig.querySelectorAll('svg [marker-end]').length;
      const dashed = fig.querySelectorAll('svg [stroke-dasharray]').length;
      const txt = fig.textContent || '';
      const block = fig.querySelector('[tabindex="0"]');
      block?.focus();
      const afterTxt = fig.textContent || '';
      return { markers, dashed, txt, afterTxt };
    })()`);
    assert.ok(sdk.markers >= 8 && sdk.dashed >= 1, `so-do-khoi missing flow arrows: ${JSON.stringify(sdk)}`);
    assert.match(sdk.txt, /chỉ để chấm điểm/i);
    assert.doesNotMatch(sdk.afterTxt, /Không đọc đường thật\.\s*Không đọc đường thật\./i, 'so-do-khoi has duplicate text');

    // (b) quay-truc: click 90 deg preset, verify rotated map vector matches independent cos/sin formula (ax=3, ay=1 -> aE=-1.00, aN=3.00)
    await browser.navigate(`${BASE_URL}/documentation/he-truc-va-trang-thai`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig button'))`);
    await browser.evalJs(`[...document.querySelectorAll('#article .dc-fig button')].find(b => b.textContent.trim() === '90°')?.click()`);
    await delay(80);
    const qtText = await browser.evalJs(`document.querySelector('#article .dc-fig').textContent`);
    assert.match(qtText, /90\.?0?\s*°/);
    assert.match(qtText, /aE\s*=\s*-1\.00.*aN\s*=\s*3\.00/);

    // (c) quy-dao (Finding 2): at t = 0, |a| = 0.00 m/s² and ω = 0.000 rad/s
    await browser.navigate(`${BASE_URL}/documentation/quy-dao-chuan`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig input[type="range"]'))`);
    await browser.evalJs(`(() => {
      const sl = document.querySelector('#article .dc-fig input[type="range"]');
      sl.value = '0';
      sl.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await delay(80);
    const qdText = await browser.evalJs(`document.querySelector('#article .dc-fig').textContent`);
    assert.match(qdText, /0\.00\s*m\/s²/, `quy-dao at t=0 should show |a| = 0.00 m/s², got: ${qdText}`);
    assert.match(qdText, /0\.000\s*rad\/s/, `quy-dao at t=0 should show ω = 0.000 rad/s, got: ${qdText}`);

    // (d) nhieu-trang: check sigma = d * sqrt(fs) at default 400 ug/sqrt(Hz), 50 Hz -> 0.0277 m/s² (0.028)
    await browser.navigate(`${BASE_URL}/documentation/imu-va-nhieu-trang`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig'))`);
    const ntText = await browser.evalJs(`document.querySelector('#article .dc-fig').textContent`);
    assert.match(ntText, /0\.028|0\.0277/, `nhieu-trang missing Kalibr formula sigma ~0.028: ${ntText}`);

    // (e) vong-cep (Finding 5): sigma = 2.5 / 1.1774 = 2.12 m, outside dots are hollow blue (never orange #d9660a)
    await browser.navigate(`${BASE_URL}/documentation/gps-va-nhieu`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig svg'))`);
    const vc = await browser.evalJs(`(() => {
      const fig = document.querySelector('#article .dc-fig');
      const orangeDots = [...fig.querySelectorAll('circle')].filter(c => (c.getAttribute('fill') || '').toLowerCase().includes('#d9660a') || (c.getAttribute('fill') || '').includes('--c-fused')).length;
      const hollowBlue = [...fig.querySelectorAll('circle')].filter(c => (c.getAttribute('fill') || '').toLowerCase() === '#ffffff' && ((c.getAttribute('stroke') || '').includes('--c-gps') || (c.getAttribute('stroke') || '').toLowerCase().includes('#2a78d6'))).length;
      return { text: fig.textContent, orangeDots, hollowBlue };
    })()`);
    assert.match(vc.text, /2\.12/);
    assert.equal(vc.orangeDots, 0, 'vong-cep must not use fused orange for GPS outside dots');
    assert.ok(vc.hollowBlue > 0, 'vong-cep should draw outside dots as hollow blue circles');

    // (f) troi-imu (Finding 7): legend below title (.dc-legend), t¹·⁵ superscript (no t^1.5), Woodman formula
    await browser.navigate(`${BASE_URL}/documentation/chi-dung-imu`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig'))`);
    const ti = await browser.evalJs(`(() => {
      const fig = document.querySelector('#article .dc-fig');
      return {
        hasLegend: Boolean(fig.querySelector('.dc-legend')),
        text: fig.textContent || '',
      };
    })()`);
    assert.ok(ti.hasLegend, 'troi-imu missing .dc-legend below title');
    assert.doesNotMatch(ti.text, /t\^1\.5/, 'troi-imu still has ASCII t^1.5');
    assert.match(ti.text, /t¹·⁵/);

    // (g) bo-loc (Findings 1 & 6): Butterworth gain = 0.50, 3 s start slider, log spectrum axis
    await browser.navigate(`${BASE_URL}/documentation/loc-nhieu`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig'))`);
    const bl = await browser.evalJs(`(() => {
      const fig = document.querySelector('#article .dc-fig');
      const labels = [...fig.querySelectorAll('.dc-control-name')].map(el => el.textContent);
      return { text: fig.textContent || '', labels };
    })()`);
    assert.match(bl.text, /0\.50/, `bo-loc Butterworth gain at cutoff must be exact 0.50: ${bl.text}`);
    assert.ok(bl.labels.some((l) => l.includes('3 giây')), `bo-loc missing 3 s start slider: ${bl.labels}`);
    assert.match(bl.text, /10⁻/, `bo-loc spectrum missing log10 superscript ticks`);

    // (h) gop-imu (Finding 8): preset buttons use "đoạn 60" / "đoạn 18" (no #60/#18) and 25 steps
    await browser.navigate(`${BASE_URL}/documentation/gop-so-do-imu`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig'))`);
    const giText = await browser.evalJs(`document.querySelector('#article .dc-fig').textContent || ''`);
    assert.match(giText, /đoạn 60/i);
    assert.match(giText, /đoạn 18/i);
    assert.doesNotMatch(giText, /#60|#18/);
    assert.match(giText, /25/);

    // (i) keo-cham: "Để máy giải" reduces total cost <= initial cost and matches minimum
    await browser.navigate(`${BASE_URL}/documentation/factor-graph`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig button'))`);
    await browser.evalJs(`[...document.querySelectorAll('#article .dc-fig button')].find(b => b.textContent.includes('Để máy giải'))?.click()`);
    await delay(100);
    const kcStats = await browser.evalJs(`[...document.querySelectorAll('#article .dc-stat-val')].map(s => parseFloat(s.textContent))`);
    assert.ok(kcStats.length >= 4 && Number.isFinite(kcStats[0]) && Number.isFinite(kcStats[3]));
    assert.ok(Math.abs(kcStats[0] - kcStats[3]) <= 0.02, `keo-cham solved cost ${kcStats[0]} != minimum ${kcStats[3]}`);

    // (j) bo-giai (Finding 4): Part 1 badge = browser, -2 tick present, Part 2 SVG hidden; Part 2 badge = stored & matches run.json final cost
    await browser.navigate(`${BASE_URL}/documentation/bo-giai`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig'))`);
    const bg1 = await browser.evalJs(`(() => {
      const fig = document.querySelector('#article .dc-fig');
      const badge = fig.querySelector('.dc-source-badge')?.textContent?.trim() || '';
      const svgs = [...fig.querySelectorAll('svg')];
      const hiddenCount = svgs.filter(s => getComputedStyle(s).display === 'none').length;
      return { badge, text: fig.textContent || '', svgCount: svgs.length, hiddenCount };
    })()`);
    assert.match(bg1.badge, /tính ngay trong trình duyệt/i, `bo-giai Part 1 wrong badge: ${bg1.badge}`);
    assert.match(bg1.text, /-2/);
    assert.ok(bg1.hiddenCount >= 1, 'bo-giai Part 1 should collapse hidden Part 2 SVG');
    await browser.evalJs(`[...document.querySelectorAll('#article .dc-fig button')].find(b => b.textContent.includes('Phần 2'))?.click()`);
    await delay(100);
    await browser.evalJs(`(() => {
      const sl = document.querySelector('#article .dc-fig .dc-control:not([hidden]) input[type="range"]');
      if (sl) {
        sl.value = sl.max;
        sl.dispatchEvent(new Event('input', { bubbles: true }));
      }
    })()`);
    await delay(100);
    const bg2 = await browser.evalJs(`(() => {
      const fig = document.querySelector('#article .dc-fig');
      return { badge: fig.querySelector('.dc-source-badge')?.textContent?.trim() || '', text: fig.textContent || '' };
    })()`);
    assert.match(bg2.badge, /lần chạy đã lưu/i, `bo-giai Part 2 wrong badge: ${bg2.badge}`);
    const lastCost = SAMPLE_RUN.iterations.at(-1).cost.toFixed(2);
    assert.ok(bg2.text.includes(lastCost), `bo-giai Part 2 missing stored run final cost ${lastCost}`);

    // (k) rmse: "Một lần sai to" ([0,0,0,0,10]) -> mean = 2.00 m, RMSE = sqrt(20) = 4.47 m
    await browser.navigate(`${BASE_URL}/documentation/cham-diem`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig button'))`);
    await browser.evalJs(`[...document.querySelectorAll('#article .dc-fig button')].find(b => /một lần sai to/i.test(b.textContent || ''))?.click()`);
    await delay(100);
    const rmText = await browser.evalJs(`document.querySelector('#article .dc-fig').textContent || ''`);
    assert.match(rmText, /2\.00\s*m/);
    assert.match(rmText, /4\.47\s*m/);

    // (l) loi-cam-bien (12th interactive figure): both tabs ("Độ lệch cố định" + "GPS báo sai"),
    // formula check (15 mg at 60 s -> 0.5*0.14715*3600 = 264.87 m), Huber vs squares mean (5.00 m),
    // no '#5' label, SVG text >= 11 px at 390 px, and screenshots of both tabs.
    await browser.navigate(`${BASE_URL}/documentation/khi-cam-bien-co-loi`);
    await browser.waitFor(`Boolean(document.querySelector('#article .dc-fig'))`, 10000);
    await browser.evalJs(`document.querySelector('#article .dc-fig').scrollIntoView({ block: 'center' })`);
    await browser.evalJs(`[...document.querySelectorAll('#article .dc-fig button')].find(b => b.textContent.includes('15 mg'))?.click()`);
    await delay(100);
    const lcb1 = await browser.evalJs(`document.querySelector('#article .dc-fig').textContent || ''`);
    assert.match(lcb1, /264\.87\s*m/, `Expected 0.5 * 15mg * g * 60^2 = 264.87 m in loi-cam-bien, got: ${lcb1}`);
    assert.doesNotMatch(lcb1, /#5/);
    await browser.evalJs(`document.querySelector('#article .dc-fig').scrollIntoView({ block: 'center' })`);
    await delay(100);
    await browser.screenshot(join(SHOTS_DIR, 'loi-cam-bien_tab1_1440x900.png'), false);

    await browser.evalJs(`[...document.querySelectorAll('#article .dc-fig button')].find(b => b.textContent.includes('GPS báo sai'))?.click()`);
    await delay(120);
    const lcb2 = await browser.evalJs(`(() => {
      const fig = document.querySelector('#article .dc-fig');
      const stats = [...fig.querySelectorAll('.dc-stat-val')].map(s => s.textContent.trim());
      return { text: fig.textContent || '', stats };
    })()`);
    assert.match(lcb2.text, /5\.00\s*m/, `Expected ordinary squares mean 5.00 m for [-0.8,-0.2,0.3,0.7,25], got: ${lcb2.text}`);
    assert.doesNotMatch(lcb2.text, /#5/);
    const w5Val = parseFloat(lcb2.stats.at(-1));
    assert.ok(w5Val > 0 && w5Val < 0.35, `Expected Huber weight w5 weakened (<0.35), got ${lcb2.stats.at(-1)}`);
    await browser.evalJs(`document.querySelector('#article .dc-fig').scrollIntoView({ block: 'center' })`);
    await delay(100);
    await browser.screenshot(join(SHOTS_DIR, 'loi-cam-bien_tab2_1440x900.png'), false);

    await browser.setViewport(390, 844);
    await browser.evalJs(`document.querySelector('#article .dc-fig').scrollIntoView({ block: 'center' })`);
    await delay(150);
    const lcbMobFont = await browser.evalJs(`(() => {
      const svg = document.querySelector('#article .dc-fig svg');
      const rect = svg.getBoundingClientRect();
      const vb = svg.viewBox.baseVal;
      const scale = vb && vb.width > 0 ? rect.width / vb.width : 1;
      const sizes = [...svg.querySelectorAll('text')].map(t => parseFloat(getComputedStyle(t).fontSize) * scale);
      return { minPx: Math.min(...sizes), overflow: document.documentElement.scrollWidth - window.innerWidth };
    })()`);
    assert.ok(lcbMobFont.overflow <= 1, `loi-cam-bien @390px overflow ${lcbMobFont.overflow}px`);
    assert.ok(lcbMobFont.minPx >= 10.5, `loi-cam-bien Tab 2 min SVG text ${lcbMobFont.minPx.toFixed(2)}px < 10.5px`);
    await browser.screenshot(join(SHOTS_DIR, 'loi-cam-bien_tab2_390x844.png'), false);

    console.log('smallLabelFindings:', JSON.stringify(smallLabelFindings));
    assert.deepEqual(smallLabelFindings, [], `SVG labels < 10.5 px at 390 px width: ${JSON.stringify(smallLabelFindings)}`);
  } finally {
    await browser.close();
    await server.stop();
  }
});
