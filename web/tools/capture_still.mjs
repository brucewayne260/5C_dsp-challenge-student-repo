// Chụp các ảnh của bản web tĩnh. Chạy lại khi kết quả lưu sẵn hoặc cách vẽ thay đổi; cần Edge, MATLAB và môi trường ins_gps.
//   node web/tools/capture_still.mjs
// Ảnh ghi vào web/content/img/still/, danh sách ảnh ghi vào web/content/still.json. Hình được vẽ bằng chính các mô-đun của trang.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_ROOT, delay, launchBrowser, startServer, waitForMatlabReady } from '../tests/ui/cdp_helper.mjs';

const OUT = join(PROJECT_ROOT, 'web', 'content', 'img', 'still');
const PORT = 8791;
const PANEL = 480;                                   // bề rộng một ô hình (px); ảnh gấp đôi để nét trên màn hình đặc
const VIEW = 3600;                                   // chiều cao khung hình khi chụp (px)
const FIGURES = { wide: 760, narrow: 358 };          // cột bài viết trên máy tính và trên điện thoại
// Hai lần chạy KITTI: đoạn B4 không dùng để chọn hệ số nhiễu (web/sample/real_study_v2.json, nhóm "clean").
const REAL = [['k1', 'Hệ số nhiễu IMU 1 (giá trị trong file mô tả)', 1], ['k20', 'Hệ số nhiễu IMU 20 (nhóm chọn)', 20]];
const REAL_START = 180;

const began = Date.now();
const log = (...text) => console.log(`${((Date.now() - began) / 1000).toFixed(0)} s`, ...text);
const server = await startServer({ noMatlab: false, port: PORT });
let browser;
try {
  await waitForMatlabReady(server.baseUrl, 180000);
  // Trang phải luôn được coi là đang hiện, nếu không trình duyệt ngừng vẽ.
  browser = await launchBrowser({ extraArgs: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion'] });
  const { cdp, sessionId } = browser;
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
  const within = (ms, work, what) => {
    let timer;
    return Promise.race([work, new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(`quá ${ms / 1000} giây: ${what}`)), ms); })]).finally(() => clearTimeout(timer));
  };
  const evalJs = (code) => within(60000, browser.evalJs(code), code.slice(0, 200));
  // Trình duyệt ẩn có thể cho trang "ngủ" sau một lúc không làm gì; khi đó không có khung hình mới nên lệnh vẽ và chụp đứng im.
  const wake = async () => {
    await cdp.send('Page.setWebLifecycleState', { state: 'active' }, sessionId);
    await cdp.send('Page.bringToFront', {}, sessionId);
  };
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  // Khung hình đủ cao cho mọi ô, để không phải chụp ra ngoài khung: khi đó trình duyệt đổi cỡ khung giữa chừng và có lúc cho ra ảnh lặp.
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: VIEW, deviceScaleFactor: 2, mobile: false }, sessionId);
  await browser.navigate(`${server.baseUrl}/documentation`);
  await browser.waitFor("document.querySelector('#article h1') !== null");
  // Các nút, số đọc theo chuột và câu chỉ cách kéo chuột không có nghĩa trong ảnh.
  await evalJs(`(() => {
    const css = document.createElement('style');
    css.textContent = '.sd-btn-group, .sd-readout, .sd-note { display: none !important; } .sd-charts-grid { display: block; } .sd-panel { margin-bottom: 12px; }';
    document.head.append(css);
    window.__json = async (path, body) => {
      const res = await fetch(path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(path + ' ' + res.status + ' ' + await res.text());
      return res.json();
    };
    window.__frames = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };
    window.__stage = (width) => {
      document.body.innerHTML = '<div class="article" id="stage" style="margin:0;background:#fff"></div>';
      const stage = document.getElementById('stage');
      stage.style.width = width + 'px';
      return stage;
    };
    window.__panels = (stage) => {
      const base = stage.getBoundingClientRect();
      return [...stage.querySelectorAll('.sd-panel')].filter((p) => p.getBoundingClientRect().height > 4).map((p) => {
        const r = p.getBoundingClientRect();
        const text = [p.querySelector('.sd-title')?.textContent, p.querySelector('.sd-sr-only')?.textContent].filter(Boolean).join('. ');
        return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height, alt: text.replace(/\\s+/g, ' ').trim() };
      });
    };
  })()`);

  async function shoot(file, box) {
    if (box.y + box.h > VIEW) throw new Error(`${file}: ô hình nằm ngoài khung ${VIEW} px`);
    const take = () => within(5000, cdp.send('Page.captureScreenshot', {
      format: 'webp', quality: 82, clip: { x: box.x, y: box.y, width: box.w, height: box.h, scale: 1 },
    }, sessionId), file);
    const again = async () => { await wake(); return take(); };
    // Chỉ nhận ảnh khi hai lần chụp liền nhau giống hệt.
    let data = null;
    for (let n = 0, last; data === null; n++) {
      if (n === 8) throw new Error(`${file}: ảnh không đứng yên`);
      const shot = (await take().catch(again).catch(again)).data;
      if (shot === last) data = shot;
      last = shot;
    }
    writeFileSync(join(OUT, file), Buffer.from(data, 'base64'));
    return { file, w: Math.round(box.w), h: Math.round(box.h) };
  }
  // empty: đầu tiêu đề của những ô không có gì để vẽ (chỉ có một câu nhắc).
  async function shootPanels(prefix, empty = []) {
    const out = [];
    for (const box of await evalJs("window.__panels(document.getElementById('stage'))")) {
      if (empty.some((head) => box.alt.startsWith(head))) continue;
      out.push({ ...(await shoot(`${prefix}-${out.length + 1}.webp`, box)), alt: box.alt });
    }
    if (out.length < 5) throw new Error(`${prefix}: chỉ có ${out.length} hình`);
    return out;
  }
  // draw: 'draw' cho 2D và dữ liệu thật, 'draw3d' cho 3D. Con trỏ thời gian đặt ở cuối để hiện trọn đường.
  const render = async (load, module, create, setRun, end) => {
    await wake();
    return evalJs(`(async () => {
    window.__views?.destroy();
    const result = await (${load})();
    const draw = await import('/static/js/sim/${module}/index.js');
    const stage = window.__stage(${PANEL});
    const boxes = {};
    for (const key of ['map', 'space', 'charts']) stage.append(boxes[key] = document.createElement('div'));
    const views = window.__views = draw.${create}(boxes);
    (${setRun})(views, result);
    views.setTime((${end})(result));
    await window.__frames();
    // Tín hiệu IMU: hiện cả đường chạy thay cho 5 giây cuối.
    for (const b of stage.querySelectorAll('.sd-btn')) if (b.textContent === 'Cả đường chạy') b.click();
    await window.__frames();
    return { noOffset: result.fusion ? !result.fusion.offset : undefined, metrics: result.metrics, offset: result.offset, block: result.block, warnings: result.warnings ?? [], converged: result.converged };
  })()`);
  };

  const still = { figures: {}, '2d': {}, '3d': {}, real: { runs: [] } };
  const get = async (path) => (await fetch(server.baseUrl + path)).json();
  const { samples } = await get('/api/sim/samples');

  // Hình do MATLAB vẽ cho cùng thiết lập của mỗi ví dụ: MATLAB vẽ trong lúc trình duyệt chụp các hình khác.
  const defaults = Object.fromEntries((await get('/api/sim/parameters')).parameters.map((p) => [p.key, p.default]));
  const matlabFigures = (async () => {
    const out = {};
    for (const { name, params } of samples) {
      const res = await fetch(`${server.baseUrl}/api/sim/figure`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ params: { ...defaults, ...params } }) });
      if (!res.ok) throw new Error(`${name}: ${await res.text()}`);
      out[name] = Buffer.from(await res.arrayBuffer()).toString('base64');
    }
    return out;
  })();
  matlabFigures.catch(() => {});                     // lỗi được báo ở chỗ chờ kết quả bên dưới

  for (const name of ['ban-do', 'tin-hieu-imu', 'sai-so-theo-thoi-gian', 'sai-so-theo-muc-nhieu']) {
    still.figures[name] = {};
    for (const [size, width] of Object.entries(FIGURES)) {
      const box = await evalJs(`(async () => {
        const run = await window.__json('/api/baseline/sample');
        const { drawFigure } = await import('/static/js/figures.js');
        const stage = window.__stage(${width});
        await drawFigure(stage, ${JSON.stringify(name)}, run);
        await window.__frames();
        const plot = stage.querySelector('.plot');
        if (!plot.querySelector('.main-svg')) throw new Error('${name}');
        const r = plot.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      })()`);
      still.figures[name][size] = await shoot(`fig-${name}-${size}.webp`, box);
    }
  }

  for (const { name } of samples) {
    await render(`() => window.__json('/api/sim/samples/${name}')`, 'draw', 'createViews', '(v, run) => v.setRun(run)', '(run) => run.truth.t.at(-1)');
    still['2d'][name] = await shootPanels(`2d-${name}`, ['6. ']);
    log(name, still['2d'][name].length);
  }

  const list3d = await get('/api/sim3d/samples');
  for (const { name } of list3d.samples) {
    const { noOffset } = await render(`() => window.__json('/api/sim3d/samples/${name}')`, 'draw3d', 'createViews3d',
      "(v, s) => v.setRun(s.data, s.fusion, { fusionState: 'solving' })", '(s) => s.data.truth.t.at(-1)');
    still['3d'][name] = await shootPanels(`3d-${name}`, noOffset ? ['4. '] : []);
    log(name, still['3d'][name].length);
  }

  // Đổi hình MATLAB từ PNG sang WebP trong trình duyệt.
  for (const [name, png] of Object.entries(await matlabFigures)) {
    const figure = await evalJs(`(async () => {
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,${png}')).blob());
      const canvas = new OffscreenCanvas(image.width, image.height);
      canvas.getContext('2d').drawImage(image, 0, 0);
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })).arrayBuffer());
      let text = '';
      for (const b of bytes) text += String.fromCharCode(b);
      return { data: btoa(text), w: image.width, h: image.height };
    })()`);
    const file = `2d-${name}-matlab.webp`;
    writeFileSync(join(OUT, file), Buffer.from(figure.data, 'base64'));
    still['2d'][name].push({ file, w: figure.w, h: figure.h, alt: 'Hình do MATLAB vẽ: đường đi, sai số theo thời gian và phổ tần số.' });
  }

  log('hình MATLAB xong');
  const info = await get('/api/real/info');
  if (!info.available || !info.hashes_ok) throw new Error(`KITTI: ${info.reason}`);
  for (const [name, title, scale] of REAL) {
    const params = { ...Object.fromEntries(info.parameters.map((p) => [p.key, p.default])), start_s: REAL_START, imu_noise_scale: scale };
    const run = await render(`() => window.__json('/api/real/run', ${JSON.stringify({ request: 1, params })})`, 'draw', 'createViews', '(v, run) => v.setRun(run)', '(run) => run.truth.t.at(-1)');
    // Chỉ lưu ảnh và sai số; không có số đo nào của bản ghi.
    const block = { start_s: run.block.start_s, end_s: run.block.end_s };
    still.real.runs.push({ name, title, params, ...run, block, images: await shootPanels(`real-${name}`, ['6. ']) });
    log(name, run.metrics.fused.rmse, run.metrics.gps_only.rmse);
  }

  if (browser.pageExceptions.length) throw new Error(browser.pageExceptions.join('\n'));
  writeFileSync(join(PROJECT_ROOT, 'web', 'content', 'still.json'), `${JSON.stringify(still, null, 1)}\n`);
  log('ảnh:', readdirSync(OUT).length);
} finally {
  await browser?.close();
  await server.stop();
}
