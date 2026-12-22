// Stage 2 documentation page browser checks:
// All 13 Documentation pages + /documentation start page at 1440x900 and 390x844 (--no-matlab):
// menu/direct/Prev/Next in approved order, 8 sections, real code & line numbers, ma-gia on 7 pages,
// 0 KaTeX errors, every glossary link lands on an entry, unknown doc page 404, no external requests,
// and screenshots for visual inspection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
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

// Bài hướng dẫn trang Mô phỏng: các mục theo thứ tự và số mục của danh sách sau mỗi hình (01 đến 10).
const GUIDE_SECTIONS = ['Bước 1. Mở trang và làm quen (tab Mặt phẳng 2D)', 'Bước 2. Chỉnh thông số và phát lại', 'Bước 3. Thử lỗi cảm biến và cách chữa', 'Bước 4. Đọc các biểu đồ', 'Bước 5. Tính đường sai số theo mức nhiễu', 'Bước 6. Tab Không gian (3D)', 'Bước 7. Tab Dữ liệu thật (KITTI)', 'Bước 8. Dùng trên điện thoại', 'Khi trang báo trạng thái', 'Câu hỏi hay gặp', 'Nguồn'];
const GUIDE_MARKERS = [9, 9, 5, 6, 5, 6, 5, 7, 4, 3];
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
    assert.equal(DOC_PAGES.length, 15, `Expected 15 doc pages in nav.json, got ${DOC_PAGES.length}`);
    assert.ok(DOC_PAGES.some((p) => p.path === '/documentation/huong-dan-mo-phong'));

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
            alt: img.getAttribute('alt') || '',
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
        if (slug === 'huong-dan-mo-phong') {
          assert.ok(check.imgs.length >= 10, `${page.path} @${width}: expected >= 10 images, got ${check.imgs.length}`);
          let totalBytes = 0;
          const seen = new Set();
          for (const img of check.imgs) {
            assert.ok(img.src && img.src.endsWith('.webp'), `Expected .webp src, got ${img.src}`);
            assert.ok(img.alt.trim().length > 0, `Missing alt text for ${img.src}`);
            const diskPath = join(PROJECT_ROOT, 'web', ...img.src.replace(/^\//, '').split('/'));
            const st = statSync(diskPath);
            const hdr = readFileSync(diskPath).subarray(0, 12);
            assert.equal(hdr.subarray(0, 4).toString('ascii'), 'RIFF', `${img.src} not RIFF`);
            assert.equal(hdr.subarray(8, 12).toString('ascii'), 'WEBP', `${img.src} not WEBP`);
            assert.ok(st.size <= 150 * 1024, `${img.src} too large: ${st.size} bytes > 150 KB`);
            if (!seen.has(diskPath)) {
              seen.add(diskPath);
              totalBytes += st.size;
            }
            const res = await fetch(`${BASE_URL}${img.src}`);
            assert.equal(res.status, 200);
            assert.equal(res.headers.get('content-type'), 'image/webp');
          }
          assert.ok(totalBytes <= 2.5 * 1024 * 1024, `Total image bytes ${totalBytes} > 2.5 MB`);
        }

        if (slug === 'huong-dan-mo-phong') {
          // Bài hướng dẫn từng bước: khung riêng (kế hoạch giai đoạn 7, điểm 3).
          const g = await browser.evalJs(`(() => {
            const art = document.querySelector('#article');
            const flow = [...art.querySelectorAll('h1, h2, p')];
            const firstH2 = flow.findIndex((n) => n.tagName === 'H2');
            const intro = flow.slice(0, firstH2).filter((n) => n.tagName === 'P' && !n.closest('blockquote') && n.textContent.trim().length > 20).length;
            const lists = [...art.querySelectorAll('img')].map((img) => {
              let n = img.closest('figure') ?? img.closest('p'); n = n && n.nextElementSibling;
              return n && n.tagName === 'OL' ? [...n.children].map((li) => li.firstElementChild?.tagName === 'STRONG' || li.firstChild?.nodeName === 'STRONG') : null;
            });
            return { intro, h2s: [...art.querySelectorAll('h2')].map((h) => h.textContent.trim()), lists,
              notes: art.querySelectorAll('blockquote.note').length, warns: art.querySelectorAll('blockquote.warn').length,
              tables: art.querySelectorAll('table').length, h1: art.querySelectorAll('h1').length };
          })()`);
          assert.equal(g.h1, 1);
          assert.ok(g.intro >= 1, `${page.path} @${width}: thiếu câu giới thiệu trước mục đầu`);
          assert.deepEqual(g.h2s, GUIDE_SECTIONS, `${page.path} @${width}: danh sách mục`);
          assert.deepEqual(g.lists.map((l) => (l ? l.length : -1)), GUIDE_MARKERS, `${page.path} @${width}: số mục danh sách theo từng hình`);
          for (const l of g.lists) assert.ok(l.every(Boolean), `${page.path} @${width}: có mục không mở đầu bằng chữ đậm`);
          assert.ok(g.notes >= 1 && g.warns >= 1, `${page.path} @${width}: thiếu khối Lưu ý hoặc Cảnh báo`);
          assert.equal(g.tables, 0, 'bài hướng dẫn không dùng bảng');
        }

        if (page.path !== '/documentation' && slug !== 'huong-dan-mo-phong') {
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

    // 4. /mo-phong shows visible link "Xem hướng dẫn dùng trang này" -> /documentation/huong-dan-mo-phong
    await browser.setViewport(1440, 900);
    await browser.navigate(`${BASE_URL}/mo-phong`);
    await browser.waitFor(`Boolean(document.querySelector('.sim-guide a[href="/documentation/huong-dan-mo-phong"]'))`);
    const simLink = await browser.evalJs(`(() => {
      const a = document.querySelector('.sim-guide a[href="/documentation/huong-dan-mo-phong"]');
      return a ? { text: a.textContent.trim(), rect: a.getBoundingClientRect().toJSON() } : null;
    })()`);
    assert.ok(simLink && simLink.text.includes('Xem hướng dẫn dùng trang này') && simLink.rect.width > 0 && simLink.rect.height > 0, JSON.stringify(simLink));

    assertOnlyLocalRequests(browser.allRequests);
  } finally {
    await browser.close();
    await server.stop();
  }
});
