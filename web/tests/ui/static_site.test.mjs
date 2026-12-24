// Bản web tĩnh: tạo bằng web/tools/build_static.py, đặt trong thư mục con như GitHub Pages, rồi mở bằng trình duyệt.
// Máy chủ ở đây chỉ gửi file: không có MATLAB, không có /api nào được tính.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { PROJECT_ROOT, PYTHON_EXE, delay, launchBrowser } from './cdp_helper.mjs';

// STATIC_BASE=/ thử bản nằm ở gốc tên miền; STATIC_URL=https://... thử trang đang ở trên mạng (so với bản vừa tạo ở máy).
const LIVE = process.env.STATIC_URL && new URL(process.env.STATIC_URL);
const BASE = LIVE ? LIVE.pathname : process.env.STATIC_BASE ?? '/ins-gps-5c/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.md': 'text/markdown', '.csv': 'text/csv', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const json = (...path) => JSON.parse(readFileSync(join(PROJECT_ROOT, 'web', ...path), 'utf8'));

// Như GitHub Pages: thư mục thiếu dấu "/" thì chuyển hướng (giữ phần sau dấu ?), không có file thì gửi 404.html kèm mã 404.
function serve(root) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const path = decodeURIComponent(url.pathname);
    const send = (file, status = 200) => {
      res.writeHead(status, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
      createReadStream(file).pipe(res);
    };
    if (req.method !== 'GET' || !path.startsWith(BASE)) { res.writeHead(req.method === 'GET' ? 404 : 405).end(); return; }
    const file = join(root, normalize(path.slice(BASE.length)));
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!path.endsWith('/')) { res.writeHead(301, { Location: `${path}/${url.search}` }).end(); return; }
      if (existsSync(join(file, 'index.html'))) { send(join(file, 'index.html')); return; }
    } else if (existsSync(file)) { send(file); return; }
    send(join(root, '404.html'), 404);
  });
  return new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server)); });
}

test('Bản web tĩnh: mọi trang, ảnh, đường dẫn và phần phát lại chạy được khi chỉ có file', { timeout: 400000 }, async (t) => {
  const out = mkdtempSync(join(tmpdir(), 'insgps_static_'));
  execFileSync(PYTHON_EXE, [join(PROJECT_ROOT, 'web', 'tools', 'build_static.py'), out, '--base', BASE], { stdio: 'pipe' });
  const server = LIVE ? null : await serve(out);
  const origin = LIVE ? LIVE.origin : `http://127.0.0.1:${server.address().port}`;
  const browser = await launchBrowser();
  const { evalJs, waitFor } = browser;
  await browser.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, browser.sessionId);
  const open = async (path) => {
    browser.resetLogs();
    browser.allRequests.length = 0;
    await browser.navigate(origin + BASE + path);
    await waitFor("Boolean(document.querySelector('#article h1')?.textContent.trim())");
  };
  const clean = (where) => {
    assert.deepEqual(browser.failedRequests, [], `${where}: yêu cầu lỗi`);
    assert.deepEqual(browser.pageExceptions, [], where);
    assert.deepEqual(browser.consoleErrors, [], where);
    for (const url of browser.allRequests) {
      if (/^(data|blob|about):/.test(url)) continue;
      assert.ok(url.startsWith(origin + BASE), `${where}: yêu cầu ra ngoài ${url}`);
    }
  };
  // Tải mọi ảnh (kể cả ảnh chờ cuộn tới) và xem trang có tràn ngang không.
  const images = async (where) => {
    const bad = await evalJs(`(async () => {
      const list = [...document.querySelectorAll('#article img')];
      for (const img of list) img.loading = 'eager';
      await Promise.all(list.map((img) => img.decode().catch(() => {})));
      return { count: list.length, bad: list.filter((img) => !img.naturalWidth).map((img) => img.src), over: document.documentElement.scrollWidth - innerWidth };
    })()`);
    assert.deepEqual(bad.bad, [], where);
    assert.ok(bad.over <= 0, `${where}: tràn ngang ${bad.over}px`);
    return bad.count;
  };
  try {
    const nav = json('content', 'nav.json').groups.flatMap((g) => g.items).flatMap((p) => [p, ...(p.children ?? [])]);
    await t.test('mọi trang trong mục lục, máy tính và điện thoại', async () => {
      const links = new Set();
      for (const [width, height] of [[1440, 900], [390, 844]]) {
        await browser.setViewport(width, height);
        for (const { path } of nav) {
          await open(path.slice(1));
          await waitFor("document.querySelector('#pager a') !== null");
          await waitFor("![...document.querySelectorAll('.block-missing')].some((e) => e.textContent.startsWith('Đang tải'))");
          await delay(250);
          await images(`${path} @${width}`);
          assert.equal(await evalJs("document.querySelectorAll('.plot-missing, .block-missing').length"), 0, `${path}: có hình hoặc khối không mở được`);
          for (const href of await evalJs("[...document.querySelectorAll('a[href]')].map((a) => new URL(a.getAttribute('href'), location.href).href)")) links.add(href);
          clean(`${path} @${width}`);
        }
      }
      // Mọi đường dẫn trong web phải trỏ tới một file có thật của bản tĩnh.
      const missing = [...links].filter((href) => href.startsWith(origin)).filter((href) => {
        const path = decodeURIComponent(new URL(href).pathname);
        return !path.startsWith(BASE) || !existsSync(join(out, path.slice(BASE.length)));
      });
      assert.deepEqual(missing, []);
    });
    await browser.setViewport(1440, 900);

    await t.test('hình trong bài là ảnh, không nạp Plotly', async () => {
      await open('gioi-thieu/');
      await waitFor("document.querySelectorAll('.plot.still img').length === 3");
      assert.ok(!browser.allRequests.some((url) => url.includes('plotly')));
    });

    await t.test('Mô phỏng 2D: mỗi ví dụ có số đúng với kết quả đã lưu và đủ ảnh', async () => {
      const { samples } = json('sample', 'sim', 'samples.json');
      const stills = json('content', 'still.json')['2d'];
      assert.deepEqual(Object.keys(stills), samples.map((s) => s.name));
      await open('mo-phong/');
      for (const { name, title } of samples) {
        const { metrics } = JSON.parse(readFileSync(join(out, 'api', 'sim', 'samples', `${name}.json`), 'utf8'));
        await waitFor(`document.querySelector('.still-grid img')?.src.includes('/2d-${name}-1.webp')`);
        assert.equal(await evalJs("document.querySelector('#still-choice').selectedOptions[0].textContent"), title);
        assert.equal(await evalJs("document.querySelector('.sim-number').textContent"), `${metrics.fused.rmse.toFixed(2)} m`);
        assert.equal(await images(name), stills[name].length);
        if (name !== samples.at(-1).name) await evalJs("[...document.querySelectorAll('.still-pick button')].at(-1).click()");
      }
      clean('mô phỏng 2D');
    });

    await t.test('đường dẫn có thiết lập mở đúng ví dụ; không có thì nói rõ; nút Back quay lại', async () => {
      await open('mo-phong?gap_length_s=15');
      await waitFor("document.querySelector('.still-grid img')?.src.includes('/2d-mat-gps-')");
      await evalJs("(() => { const s = document.querySelector('#still-choice'); s.value = 'tat-ca'; s.dispatchEvent(new Event('change')); })()");
      await waitFor("document.querySelector('.still-grid img')?.src.includes('/2d-tat-ca-')");
      await evalJs('history.back()');
      await waitFor("document.querySelector('.still-grid img')?.src.includes('/2d-mat-gps-')");
      await open('mo-phong?gps_sigma=3');
      await waitFor("document.querySelector('.still-grid img')?.src.includes('/2d-baseline-')");
      assert.ok(await evalJs("[...document.querySelectorAll('.sim-notice')].some((n) => !n.hidden && n.textContent.startsWith('Chưa có ví dụ tính sẵn'))"));
    });

    await t.test('tab 3D và tab dữ liệu thật', async () => {
      for (const { name } of JSON.parse(readFileSync(join(out, 'api', 'sim3d', 'samples.json'), 'utf8')).samples) {
        const { fusion } = JSON.parse(readFileSync(join(out, 'api', 'sim3d', 'samples', `${name}.json`), 'utf8'));
        await open(`mo-phong?view=3d&sample=${name}`);
        await waitFor(`document.querySelector('.still-grid img')?.src.includes('/3d-${name}-1.webp')`);
        assert.equal(await evalJs("document.querySelector('.sim-number').textContent"), `${fusion.metrics.rmse_h.toFixed(2)} m`);
        assert.ok(await images(name) >= 5);
        clean(name);
      }
      const { runs } = json('content', 'still.json').real;
      for (const run of runs) {
        await open(`mo-phong?view=real&sample=${run.name}`);
        await waitFor(`document.querySelector('.still-grid img')?.src.includes('/real-${run.name}-1.webp')`);
        assert.equal(await evalJs("document.querySelector('.sim-cards .sim-number').textContent"), `${run.metrics.fused.rmse.toFixed(2)} m`);
        assert.match(await evalJs("document.querySelector('.sim-real-box').textContent"), /Creative Commons BY-NC-SA 3\.0/);
        await images(run.name);
        clean(run.name);
      }
    });

    await t.test('phần phát lại chuyển động 2D và 3D chạy trong trình duyệt', async () => {
      for (const [path, name] of [['mo-phong?sample=tat-ca', 'tat-ca'], ['mo-phong?view=3d&sample=S3', 'S3']]) {
        await open(path);
        await waitFor("document.querySelector('.still-live') !== null");
        await evalJs("document.querySelector('.still-live').click()");
        await waitFor("document.querySelector('.sim-playback') !== null && Number(document.querySelector('.sim-playback input').max) > 10");
        assert.equal(await evalJs("document.querySelector('.sim-side select').value"), name);
        await evalJs("(() => { const s = document.querySelector('.sim-playback select'); s.value = '8'; s.dispatchEvent(new Event('change')); [...document.querySelectorAll('.sim-playback button')].find((b) => b.textContent === 'Phát').click(); })()");
        await waitFor("parseFloat(document.querySelector('.sim-playback output').textContent) > 8");
        assert.ok(!(await evalJs("document.querySelector('#article').innerText")).includes('Máy này không'), name);
        clean(`phát lại ${name}`);
        await open(`${(await evalJs('location.pathname + location.search')).slice(BASE.length)}`);
        await waitFor("document.querySelector('.sim-playback') !== null");
      }
    });

    await t.test('Quickstart phát được và tải được file; địa chỉ lạ có trang báo', async () => {
      await open('quickstart/');
      await waitFor("document.querySelector('.qs-frame-counter')?.textContent.match(/^[1-9]\\d* \\/ [1-9]/) !== null");
      assert.ok(!(await evalJs("document.querySelector('#article').innerText")).includes('đang tắt'));
      const files = await evalJs("Promise.all([...document.querySelectorAll('.qs-dl-btn')].map(async (a) => (await fetch(a.href)).status))");
      assert.deepEqual(files, [200, 200, 200, 200, 200]);
      clean('quickstart');
      await open('khong-co-trang-nay');
      assert.match(await evalJs("document.querySelector('#article h1').textContent"), /Không tìm thấy/);
    });
  } finally {
    await browser.close();
    server?.close();
    rmSync(out, { recursive: true, force: true });
  }
});
