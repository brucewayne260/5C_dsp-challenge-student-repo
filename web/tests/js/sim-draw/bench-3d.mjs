// Headless Edge CDP benchmark & visual verification for web/static/js/sim/draw3d/**
// Tests the longest 300 s run (600 truth/signal points, 301 estimate/error nodes, gap, wrong GPS, offsets)
// at 1440 px and 390 px, measuring 5 s playback FPS, max frame pause, and setRun speed.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '../../..');
const OUT = path.join(process.env.TEMP || 'C:\\Temp', 'sim3d_draw_bench');
fs.mkdirSync(OUT, { recursive: true });

const HTTP_PORT = 8777;
const EDGE_PORT = 9342;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Build realistic 300 s longest run (600 reduced truth/signals, 301 complete nodes/estimate/errors)
function build300sRun() {
  const N600 = 600;
  const t600 = Array.from({ length: N600 }, (_, i) => (300 * i) / (N600 - 1));
  const x600 = t600.map((s) => 60 * Math.sin(s / 24));
  const y600 = t600.map((s) => 35 * Math.sin(s / 12));
  const z600 = t600.map((s) => 12 + 8 * Math.sin(s / 30));
  const yaw600 = t600.map((s) => (Math.atan2(35 / 12 * Math.cos(s / 12), 60 / 24 * Math.cos(s / 24)) * 180) / Math.PI);

  const N301 = 301;
  const t301 = Array.from({ length: N301 }, (_, i) => i);
  const x301 = t301.map((s) => 60 * Math.sin(s / 24) + 0.35 * Math.sin(s / 7));
  const y301 = t301.map((s) => 35 * Math.sin(s / 12) - 0.25 * Math.cos(s / 9));
  const z301 = t301.map((s) => 12 + 8 * Math.sin(s / 30) + 0.4 * Math.sin(s / 11));
  const yaw301 = t301.map((s) => (Math.atan2(35 / 12 * Math.cos(s / 12), 60 / 24 * Math.cos(s / 24)) * 180) / Math.PI + 1.1 * Math.sin(s / 15));

  const gpsIdx = t301.filter((s) => s < 100 || s > 150);
  const data = {
    request: 1,
    data_id: 'bench-300s',
    seconds: 0.35,
    truth: { t: t600, x: x600, y: y600, z: z600, yaw_deg: yaw600 },
    gps: {
      t: gpsIdx,
      x: gpsIdx.map((s, i) => 60 * Math.sin(s / 24) + (i % 19 === 0 ? 22 : 1.1 * Math.sin(i))),
      y: gpsIdx.map((s, i) => 35 * Math.sin(s / 12) + (i % 19 === 0 ? -18 : 1.1 * Math.cos(i))),
      z: gpsIdx.map((s, i) => 12 + 8 * Math.sin(s / 30) + (i % 19 === 0 ? 12 : 1.5 * Math.sin(i * 2))),
      wrong: gpsIdx.map((_, i) => i % 19 === 0),
    },
    imu_only: { t: t600, x: t600.map((s) => 60 * Math.sin(s / 24) + 0.04 * s * s), y: t600.map((s) => 35 * Math.sin(s / 12) - 0.02 * s * s), z: z600 },
    signals: {
      t: t600,
      stride: 50,
      acc: [t600.map((s) => 0.4 * Math.sin(s / 6)), t600.map((s) => 0.3 * Math.cos(s / 6)), t600.map(() => 9.81)],
      acc_true: [t600.map((s) => 0.35 * Math.sin(s / 6)), t600.map((s) => 0.3 * Math.cos(s / 6)), t600.map(() => 9.81)],
      gyro: [t600.map((s) => 2 * Math.sin(s / 10)), t600.map((s) => 1.5 * Math.cos(s / 10)), t600.map((s) => 8 * Math.sin(s / 12))],
      gyro_true: [t600.map((s) => 2 * Math.sin(s / 10)), t600.map((s) => 1.5 * Math.cos(s / 10)), t600.map((s) => 8 * Math.sin(s / 12))],
    },
    gap: { start: 100, end: 150 },
    height: { min: 4, max: 20 },
    refs: { gps_only: { rmse_h: 2.8, rmse_3d: 3.4 }, imu_only: { rmse_h: 850, rmse_3d: 920 } },
  };
  const fusion = {
    request: 1,
    data_id: 'bench-300s',
    seconds: 3.7,
    estimate: { t: t301, x: x301, y: y301, z: z301, yaw_deg: yaw301 },
    errors: { t: t301, h: t301.map((s) => 0.3 + (s >= 100 && s <= 150 ? 0.9 * Math.sin(((s - 100) / 50) * Math.PI) : 0.1 * Math.abs(Math.sin(s / 8)))), v: t301.map(() => 0.4) },
    metrics: { rmse_h: 0.48, rmse_3d: 0.65, max_h: 1.25, rmse_gap: 0.88, vel: 0.11, roll_deg: 0.25, pitch_deg: 0.32, yaw_deg: 0.95 },
    offset: {
      t: t301,
      acc: [t301.map((s) => 0.145 * (1 - Math.exp(-s / 25))), t301.map((s) => -0.095 * (1 - Math.exp(-s / 25))), t301.map(() => 0.01)],
      gyro: [t301.map((s) => 0.24 * (1 - Math.exp(-s / 20))), t301.map(() => -0.08), t301.map(() => 0.12)],
      acc_true: [t301.map(() => 0.147), t301.map(() => -0.098), t301.map(() => 0.0)],
      gyro_true: [t301.map(() => 0.25), t301.map(() => -0.08), t301.map(() => 0.12)],
    },
    offset_reason: null,
    start: { yaw_deg: 55.2, yaw_true_deg: 54.8, position_error_m: 0.35 },
    start_reason: null,
  };
  return { data, fusion };
}

const payloadJson = JSON.stringify(build300sRun());

const HTML = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/static/css/site.css"><link rel="stylesheet" href="/static/css/sim-draw.css">
<style>body{margin:0;padding:16px;background:var(--bg,#fff)}.top{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}@media(max-width:900px){.top{grid-template-columns:1fr}}</style>
</head><body class="article"><div class="top"><div id="space"></div><div id="map"></div></div><div id="charts"></div>
<script type="module">
import { createViews3d } from '/static/js/sim/draw3d/index.js';
const { data, fusion } = await fetch('/__b/run.json').then(r => r.json());
const views = createViews3d({ space: document.getElementById('space'), map: document.getElementById('map'), charts: document.getElementById('charts') });
views.setRun(data, fusion, { stale: false, pinned: [{ title: 'Ghim 300 s', data, fusion }], keepTime: true });
window.__B3D = { views, data, fusion };
</script></body></html>`;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' };
const server = http.createServer((req, res) => {
  const u = (req.url || '/').split('?')[0];
  if (u === '/' || u === '/b') { res.writeHead(200, { 'Content-Type': MIME['.html'] }); return res.end(HTML); }
  if (u === '/__b/run.json') { res.writeHead(200, { 'Content-Type': MIME['.json'] }); return res.end(payloadJson); }
  if (u.startsWith('/static/')) {
    const fp = path.join(WEB_DIR, u.replace(/^\/+/, ''));
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
      return fs.createReadStream(fp).pipe(res);
    }
  }
  res.writeHead(404); res.end('not found');
});

async function waitHttp(url) {
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    const ok = await new Promise((r) => { const q = http.get(url, (res) => { res.resume(); r(res.statusCode < 500); }); q.on('error', () => r(false)); });
    if (ok) return;
    await wait(200);
  }
  throw new Error('Timeout ' + url);
}
async function getJson(url) {
  return new Promise((res, rej) => http.get(url, (r) => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d))); }).on('error', rej));
}
class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id);
        if (m.error) reject(new Error(m.error.message)); else resolve(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') this.errors.push(m.params.exceptionDetails.text || 'err');
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result ? r.result.value : undefined;
  }
}

await new Promise((r) => server.listen(HTTP_PORT, '127.0.0.1', r));
let edge;
try {
  edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
    '--headless=new', '--disable-gpu', '--do-not-de-elevate',
    `--remote-debugging-port=${EDGE_PORT}`, `--user-data-dir=${path.join(OUT, 'prof')}`, 'about:blank',
  ], { stdio: 'ignore' });
  await waitHttp(`http://127.0.0.1:${EDGE_PORT}/json/version`);
  const targets = await getJson(`http://127.0.0.1:${EDGE_PORT}/json/list`);
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable');

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${HTTP_PORT}/b` });
  await wait(1200);
  const s1440 = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(OUT, 'sim3d_300s_1440.png'), Buffer.from(s1440.data, 'base64'));

  const bench = await cdp.eval(`(async () => {
    const { views, data, fusion } = window.__B3D;
    const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] || 0; };
    views.setTime(0); views.play(8);
    const dts = [];
    await new Promise((resolve) => {
      let last = performance.now(); const t0 = last;
      const tick = (now) => { dts.push(now - last); last = now; if (now - t0 >= 5000) return resolve(); requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    const setRunMs = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      views.setRun({ ...data }, { ...fusion }, { stale: false, keepTime: true });
      setRunMs.push(performance.now() - t0);
      await new Promise((r) => setTimeout(r, 100));
    }
    views.pause(); views.setTime(300);
    const med = pct(dts.slice(2), 50);
    return {
      overflowX1440: document.documentElement.scrollWidth > window.innerWidth + 1,
      playbackFrames: dts.length,
      medianDtMs: Number(med.toFixed(2)),
      p95DtMs: Number(pct(dts.slice(2), 95).toFixed(2)),
      maxDtMs: Number(Math.max(...dts.slice(2)).toFixed(2)),
      medianFps: Number((1000 / Math.max(med, 0.1)).toFixed(1)),
      setRunMedianMs: Number(pct(setRunMs, 50).toFixed(3)),
      setRunMaxMs: Number(Math.max(...setRunMs).toFixed(3)),
    };
  })()`);
  console.log('BENCH_3D_300S_1440:', JSON.stringify(bench));

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await wait(400);
  const ov390 = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth + 1`);
  const s390 = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(OUT, 'sim3d_300s_390.png'), Buffer.from(s390.data, 'base64'));
  console.log('OVERFLOW_3D_390:', ov390);
  console.log('CONSOLE_ERRORS:', cdp.errors.length);
  ws.close();
} finally {
  if (edge && edge.exitCode === null && edge.signalCode === null) { try { edge.kill(); } catch {} }
  server.close();
}
