// Stage 2 documentation page browser checks:
// All 13 Documentation pages + /documentation start page at 1440x900 and 390x844 (--no-matlab):
// menu/direct/Prev/Next in approved order, 8 sections, real code & line numbers, ma-gia on 7 pages,
// 0 KaTeX errors, every glossary link lands on an entry, unknown doc page 404, no external requests,
// and screenshots for visual inspection.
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

const SHOTS_DIR = join(tmpdir(), 'tester_doc_shots');
const NAV_JSON = JSON.parse(readFileSync(join(PROJECT_ROOT, 'web', 'content', 'nav.json'), 'utf8'));
const DOC_PAGES = NAV_JSON.groups.flatMap((g) => g.items).find((i) => i.path === '/documentation').children;
const MA_GIA_SLUGS = new Set([
  'buc-tranh-chung',
  'factor-graph',
  'chi-dung-imu',
  'loc-nhieu',
  'gop-so-do-imu',
  'bo-giai',
  'cham-diem',
]);

const REQUIRED_SECTIONS = [
  'Ví dụ đời thường',
  'Lý thuyết',
  'Thử ngay',
  'Trong dự án này',
  'Tham số cần lưu ý',
  'Câu hỏi hay gặp',
  'Nguồn',
];

function assertOnlyLocalRequests(urls) {
  for (const u of urls) {
    if (u.startsWith('data:') || u.startsWith('blob:') || u === 'about:blank') continue;
    const parsed = new URL(u);
    assert.equal(parsed.hostname, '127.0.0.1', `Unexpected non-127.0.0.1 request: ${u}`);
  }
}

test('Stage 2 Point 3: Documentation pages at 1440x900 and 390x844 (order, 8 parts, code, ma-gia, KaTeX, glossary)', async () => {
  const server = await startServer({ noMatlab: true });
  const browser = await launchBrowser();

  try {
    // Collect valid glossary term IDs from /glossary once
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/glossary`);
    await browser.waitFor(`document.querySelectorAll('.gl-term h3[id]').length >= 50`);
    const glossaryIds = new Set(await browser.evalJs(`[...document.querySelectorAll('.gl-term h3[id]')].map(h => h.id)`));

    const allDocRoutes = [{ title: 'Documentation', path: '/documentation' }, ...DOC_PAGES];

    // 1. Check direct visits at both 1440x900 and 390x844
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await browser.setViewport(width, height);
      for (const page of allDocRoutes) {
        browser.resetLogs();
        await browser.navigate(`${BASE_URL}${page.path}`);
        await browser.waitFor(`Boolean(document.querySelector('#article h1')?.textContent.trim())`);
        await browser.waitFor(`!document.querySelector('.block-missing')?.textContent.includes('Đang tải')`, 10000);
        if (page.path === '/documentation/cham-diem') {
          await browser.waitFor(`document.querySelectorAll('#article .js-plotly-plot').length >= 1`, 10000);
        }
        await delay(250);

        const slug = page.path.split('/').pop();
        const check = await browser.evalJs(`(() => {
          const h1 = document.querySelector('#article h1')?.textContent?.trim() || '';
          const overflow = document.documentElement.scrollWidth - window.innerWidth;
          const h2s = [...document.querySelectorAll('#article h2')].map(h => h.textContent.trim());
          const articleText = document.querySelector('#article')?.textContent || '';
          const hasDetails = Boolean(document.querySelector('#article details summary'));
          const katexErrors = document.querySelectorAll('#article .katex-error').length;
          const imgs = [...document.querySelectorAll('#article img')].map(img => ({
            src: img.getAttribute('src'),
            ok: img.complete && img.naturalWidth > 0,
          }));
          const codeBoxes = [...document.querySelectorAll('#article .code-box:not(.ma-gia)')].map(box => ({
            title: box.querySelector('.code-title')?.textContent?.trim() || '',
            text: box.textContent || '',
            lns: [...box.querySelectorAll('.ln')].map(n => Number(n.textContent)),
          }));
          const maGiaBoxes = [...document.querySelectorAll('#article .code-box.ma-gia')].map(box => ({
            lines: box.querySelectorAll('.mg-line').length,
            text: box.textContent || '',
            kws: [...box.querySelectorAll('.mg-line b')].map(k => k.textContent.trim()),
          }));
          const missingBlocks = [...document.querySelectorAll('#article .block-missing')].map(b => b.textContent);
          const termLinks = [...document.querySelectorAll('#article a[href^="/glossary#"], #article a.term')].map(a => a.getAttribute('href') || '');
          const hasUnreplaced = articleText.includes('{{') || articleText.includes('Chưa có số liệu');
          return { h1, overflow, h2s, articleText, hasDetails, katexErrors, imgs, codeBoxes, maGiaBoxes, missingBlocks, termLinks, hasUnreplaced };
        })()`);

        assert.ok(check.h1.includes(page.title), `${page.path} @${width}: h1 "${check.h1}" != "${page.title}"`);
        assert.ok(check.overflow <= 1, `${page.path} @${width}: sideways scroll ${check.overflow}px`);
        assert.equal(check.katexErrors, 0, `${page.path} @${width}: KaTeX error marks found`);
        assert.equal(check.hasUnreplaced, false, `${page.path} @${width}: unreplaced {{...}} placeholder`);
        assert.deepEqual(check.missingBlocks, [], `${page.path} @${width}: failed block(s): ${check.missingBlocks}`);
        for (const img of check.imgs) {
          assert.ok(img.ok, `${page.path} @${width}: broken image ${img.src}`);
        }

        if (page.path !== '/documentation') {
          assert.match(check.articleText, /Nói ngắn gọn:/, `${page.path}: missing Nói ngắn gọn`);
          assert.equal(check.h2s.length, REQUIRED_SECTIONS.length, `${page.path}: unexpected h2 list ${JSON.stringify(check.h2s)}`);
          for (let i = 0; i < REQUIRED_SECTIONS.length; i++) {
            assert.equal(check.h2s[i], REQUIRED_SECTIONS[i], `${page.path}: section ${i} "${check.h2s[i]}" != "${REQUIRED_SECTIONS[i]}"`);
          }
          assert.ok(check.hasDetails, `${page.path}: missing <details><summary>Phần nâng cao</summary>`);
          for (const cb of check.codeBoxes) {
            assert.match(cb.title, /\.m,\s*dòng\s+\d+\s+đến\s+\d+/, `${page.path}: bad ma-nguon title "${cb.title}"`);
            assert.ok(cb.lns.length > 0 && cb.lns[0] >= 1, `${page.path}: missing real line numbers in ma-nguon`);
            assert.doesNotMatch(cb.text, /%\s*(>>>|<<<)\s*[a-z-]+/, `${page.path}: marker line leaked into ma-nguon`);
          }
          if (MA_GIA_SLUGS.has(slug)) {
            assert.ok(check.maGiaBoxes.length >= 1, `${page.path}: missing ma-gia block`);
            for (const mg of check.maGiaBoxes) {
              assert.ok(mg.lines >= 3, `${page.path}: ma-gia block too short`);
            }
            if (slug === 'buc-tranh-chung') {
              const allKws = new Set(check.maGiaBoxes.flatMap(mg => mg.kws));
              for (const kw of ['Until', 'AND', 'OR', 'NOT']) {
                assert.ok(allKws.has(kw), `${page.path}: expected "${kw}" in bold pseudocode keywords (.mg-line b), got ${[...allKws]}`);
              }
            }
            if (slug === 'bo-giai') {
              const allKws = new Set(check.maGiaBoxes.flatMap(mg => mg.kws));
              assert.ok(allKws.has('AND'), `${page.path}: expected "AND" in bold pseudocode keywords (.mg-line b), got ${[...allKws]}`);
            }
          }
        }

        for (const href of check.termLinks) {
          const id = href.split('#')[1];
          assert.ok(id && glossaryIds.has(id), `${page.path}: broken glossary link "${href}"`);
        }

        assert.deepEqual(browser.consoleErrors, [], `${page.path} @${width}: console errors`);
        assert.deepEqual(browser.pageExceptions, [], `${page.path} @${width}: page exceptions`);
        assert.deepEqual(browser.failedRequests, [], `${page.path} @${width}: failed requests`);

        if (width === 1440 || width === 390) {
          await browser.screenshot(join(SHOTS_DIR, `${slug}_${width}x${height}.png`), false);
        }
      }
    }

    // 2. Menu navigation + Previous / Next in approved order across /documentation -> 13 pages
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/gioi-thieu`);
    await browser.waitFor(`Boolean(document.querySelector('#topnav a[href="/documentation"]'))`);
    await browser.evalJs(`document.querySelector('#topnav a[href="/documentation"]').click()`);
    await browser.waitFor(`location.pathname === '/documentation'`);

    // Walk forward through all 13 pages via "Bài sau"
    for (let i = 0; i < DOC_PAGES.length; i++) {
      await browser.waitFor(`document.querySelector('#pager a.next')?.getAttribute('href') === '${DOC_PAGES[i].path}'`);
      await browser.evalJs(`document.querySelector('#pager a.next')?.click()`);
      await browser.waitFor(`location.pathname === '${DOC_PAGES[i].path}'`);
      await browser.waitFor(`document.querySelector('#article h1')?.textContent.includes('${DOC_PAGES[i].title}')`);
    }
    // Walk back through all 13 pages via "Bài trước"
    for (let i = DOC_PAGES.length - 2; i >= 0; i--) {
      await browser.waitFor(`document.querySelector('#pager a.prev')?.getAttribute('href') === '${DOC_PAGES[i].path}'`);
      await browser.evalJs(`document.querySelector('#pager a.prev')?.click()`);
      await browser.waitFor(`location.pathname === '${DOC_PAGES[i].path}'`);
    }
    await browser.waitFor(`document.querySelector('#pager a.prev')?.getAttribute('href') === '/documentation'`);
    await browser.evalJs(`document.querySelector('#pager a.prev')?.click()`);
    await browser.waitFor(`location.pathname === '/documentation'`);

    // 3. Unknown documentation route -> 404 + site shows not-found page
    await browser.navigate(`${BASE_URL}/documentation/khong-co-trang-nay`);
    await browser.waitFor(`document.querySelector('#article h1')?.textContent.includes('Không tìm thấy trang')`);
    const resp404 = await fetch(`${BASE_URL}/documentation/khong-co-trang-nay`, { headers: { Accept: 'text/html' } });
    assert.equal(resp404.status, 404, `Expected 404 for unknown /documentation/khong-co-trang-nay, got ${resp404.status}`);

    assertOnlyLocalRequests(browser.allRequests);
  } finally {
    await browser.close();
    await server.stop();
  }
});
