// Headless Edge CDP benchmark & visual verification for web/static/js/sim/draw/**
// Measures:
//  1. 5 seconds of playback with 2D map, 3D view, and all 6 charts visible at 1440 px
//     (goal: median >= 50 fps, no pause > 100 ms).
//  2. setRun called 10 times/second while playing (goal: setRun < 8 ms, no pause > 100 ms).
//  3. Mobile 390 px layout & hidden-tab ResizeObserver redraw.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const WEB_DIR = path.join(REPO_ROOT, 'web');
const OUT_DIR = path.join(process.env.TEMP || 'C:\\Temp', 'sim_draw_bench');
fs.mkdirSync(OUT_DIR, { recursive: true });

const HTTP_PORT = 8774;
const EDGE_PORT = 9336;

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

function loadSampleRunJson() {
  const candidates = [
    path.join(REPO_ROOT, 'web/sample/sim/baseline.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  }
  throw new Error('No sample sim run JSON found');
}

const sampleRunText = loadSampleRunJson();
const noiseSweepText = fs.readFileSync(path.join(REPO_ROOT, 'web/sample/noise_sweep.json'), 'utf8');

const HARNESS_HTML = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Sim Draw Benchmark</title>
  <link rel="stylesheet" href="/static/css/site.css">
  <link rel="stylesheet" href="/static/css/sim-draw.css">
  <style>
    body { margin: 0; padding: 16px; background: var(--bg, #fff); }
    .bench-top { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; }
    @media (max-width: 900px) { .bench-top { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <div class="bench-top">
    <div id="map"></div>
    <div id="space"></div>
  </div>
  <div id="charts"></div>
  <script type="module">
    import { createViews } from '/static/js/sim/draw/index.js';
    const [run, sweep] = await Promise.all([
      fetch('/__bench/run.json').then((r) => r.json()),
      fetch('/__bench/sweep.json').then((r) => r.json()),
    ]);
    const views = createViews({
      map: document.getElementById('map'),
      space: document.getElementById('space'),
      charts: document.getElementById('charts'),
    });
    const pinned = [{ title: 'Mẫu lưu sẵn', run }];
    views.setRun(run, { pinned, keepTime: false });
    views.setNoiseCurve(sweep.sweeps[0].levels, 'gps');
    views.setTime(24);
    window.__BENCH = { views, run, pinned, sweep };
  </script>
</body>
</html>`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/' || url === '/bench') {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(HARNESS_HTML);
    return;
  }
  if (url === '/__bench/run.json') {
    res.writeHead(200, { 'Content-Type': MIME['.json'] });
    res.end(sampleRunText);
    return;
  }
  if (url === '/__bench/sweep.json') {
    res.writeHead(200, { 'Content-Type': MIME['.json'] });
    res.end(noiseSweepText);
    return;
  }
  if (url.startsWith('/static/')) {
    const filePath = path.join(WEB_DIR, url.replace(/^\/+/, ''));
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }
  }
  res.writeHead(404);
  res.end('not found');
});

async function waitForHttp(url, timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const ok = await new Promise((resolve) => {
        const req = http.get(url, (res) => { res.resume(); resolve(res.statusCode < 500); });
        req.on('error', () => resolve(false));
      });
      if (ok) return;
    } catch {}
    await wait(200);
  }
  throw new Error('Timeout waiting for ' + url);
}

async function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => data += c);
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(msg.params.exceptionDetails.text || 'exception');
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const res = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
    return res.result ? res.result.value : undefined;
  }
}

await new Promise((resolve) => server.listen(HTTP_PORT, '127.0.0.1', resolve));

let edge;
try {
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  edge = spawn(edgePath, [
    '--headless=new',
    '--disable-gpu',
    '--do-not-de-elevate',
    `--remote-debugging-port=${EDGE_PORT}`,
    `--user-data-dir=${path.join(OUT_DIR, 'edge_prof')}`,
    'about:blank',
  ], { stdio: 'ignore' });

  await waitForHttp(`http://127.0.0.1:${EDGE_PORT}/json/version`);
  const targets = await getJson(`http://127.0.0.1:${EDGE_PORT}/json/list`);
  const pageTarget = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  // 1. Desktop 1440 px: screenshot + 5 s playback + 10 Hz setRun benchmark
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${HTTP_PORT}/bench` });
  await wait(1200);

  const shot1440 = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(OUT_DIR, 'sim_draw_1440.png'), Buffer.from(shot1440.data, 'base64'));

  const benchResult = await cdp.eval(`(async () => {
    const { views, run, pinned } = window.__BENCH;
    const pct = (arr, p) => {
      const s = [...arr].sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] || 0;
    };

    // Phase A: 5 seconds of smooth playback with all charts visible
    views.setTime(0);
    views.play(4);
    const frameDts = [];
    await new Promise((resolve) => {
      let last = performance.now();
      const tStart = last;
      function tick(now) {
        frameDts.push(now - last);
        last = now;
        if (now - tStart >= 5000) return resolve();
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });

    // Phase B: setRun called 10 times/second (every 100 ms for 2.5 s) while playing
    const setRunMs = [];
    const dragFrameDts = [];
    let reqNum = 1;
    let lastDrag = performance.now();
    let dragRunning = true;
    const dragRaf = (now) => {
      dragFrameDts.push(now - lastDrag);
      lastDrag = now;
      if (dragRunning) requestAnimationFrame(dragRaf);
    };
    requestAnimationFrame(dragRaf);

    for (let i = 0; i < 25; i++) {
      const copy = { ...run, request: ++reqNum };
      const t0 = performance.now();
      views.setRun(copy, { pinned, keepTime: true });
      setRunMs.push(performance.now() - t0);
      await new Promise((r) => setTimeout(r, 100));
    }
    dragRunning = false;
    views.pause();

    const medDt = pct(frameDts.slice(2), 50);
    return {
      overflowX1440: document.documentElement.scrollWidth > window.innerWidth + 1,
      playbackFrames: frameDts.length,
      medianDtMs: Number(medDt.toFixed(2)),
      p95DtMs: Number(pct(frameDts.slice(2), 95).toFixed(2)),
      maxDtMs: Number(Math.max(...frameDts.slice(2)).toFixed(2)),
      medianFps: Number((1000 / Math.max(medDt, 0.1)).toFixed(1)),
      setRunMedianMs: Number(pct(setRunMs, 50).toFixed(3)),
      setRunP95Ms: Number(pct(setRunMs, 95).toFixed(3)),
      setRunMaxMs: Number(Math.max(...setRunMs).toFixed(3)),
      dragMaxPauseMs: Number(Math.max(...dragFrameDts.slice(2)).toFixed(2)),
    };
  })()`);

  // 2. Mobile 390 px: hidden tab check + screenshot
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await wait(400);
  const mobileResult = await cdp.eval(`(async () => {
    const space = document.getElementById('space');
    space.hidden = true;
    await new Promise((r) => setTimeout(r, 150));
    space.hidden = false;
    await new Promise((r) => setTimeout(r, 250));
    const cv = space.querySelector('canvas');
    return {
      overflowX390: document.documentElement.scrollWidth > window.innerWidth + 1,
      spaceVisibleW: Math.round(cv.getBoundingClientRect().width),
    };
  })()`);

  const shot390 = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT_DIR, 'sim_draw_390.png'), Buffer.from(shot390.data, 'base64'));

  console.log('BENCH_1440:', JSON.stringify(benchResult));
  console.log('BENCH_390:', JSON.stringify(mobileResult));
  console.log('CONSOLE_ERRORS:', cdp.errors.length);
  ws.close();
} finally {
  if (edge && edge.exitCode === null && edge.signalCode === null) { try { edge.kill(); } catch {} }
  server.close();
}
