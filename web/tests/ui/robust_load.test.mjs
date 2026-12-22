// Stage 8 browser resilience tests (plan-stage8.md sections 3 & 4).
// Tests loading under flaky network conditions (CDP Fetch.failRequest ConnectionReset)
// against a public-mode server on port 8791 via public_https_harness.py (keep mode)
// and headless Edge on debug port 9361.
//
// Cases:
// A. Clean load (1440 px) + browser cache reuse on second load for app.js & site.css.
// B. Fail once each: markdown.js, site.css, marked.min.js, /content/introduction.md,
//    and one /content/img/guide/*.webp on /documentation/huong-dan-mo-phong.
// C. Documentation page with Plotly charts (/documentation/cham-diem): plotly.min.js fails once -> charts drawn.
// D. net.js always fails (390 px): #boot-error + "Tải lại trang" visible within 40 s,
//    body text never empty (sampled every 250 ms), exactly one automatic reload.
// E. /mo-phong (1440 px): draw/index.js fails once -> simulation page mounts.
// F. Login page (390 px) with login.js always failing: note + reload button visible within 10 s,
//    submit stays disabled, address never contains "password".

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createConnection } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..', '..', '..');
const PYTHON_EXE =
  process.env.INSGPS_PYTHON ||
  (process.env.USERPROFILE ? join(process.env.USERPROFILE, 'miniforge3', 'envs', 'ins_gps', 'python.exe') : 'python');
const EDGE_EXE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PUBLIC_HOST = 'thu-nghiem.vi-du.ts.net';
const SERVER_PORT = 8791;
const EDGE_DEBUG_PORT = 9361;

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function safeKill(proc) {
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    try { proc.kill(); } catch { /* ignore */ }
  }
}

async function waitPort(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise((res) => {
      const s = createConnection({ host: '127.0.0.1', port });
      s.once('connect', () => { s.destroy(); res(true); });
      s.once('error', () => { s.destroy(); res(false); });
    });
    if (ok) return;
    await delay(120);
  }
  throw new Error(`Port 127.0.0.1:${port} did not open within ${timeoutMs} ms`);
}

function cleanPublicEnv(overrides) {
  const env = { ...process.env };
  for (const k of ['INSGPS_PASSWORD', 'INSGPS_PASSWORD_FILE', 'INSGPS_PUBLIC_HOST', 'INSGPS_PUBLIC_PORT', 'INSGPS_WEB_PORT']) {
    delete env[k];
  }
  return { ...env, ...overrides };
}

async function startPublicServer(port) {
  const tmpDir = mkdtempSync(join(tmpdir(), 'insgps_s8_pub_'));
  const pwFile = join(tmpDir, 'secret.txt');
  const password = randomBytes(18).toString('base64url'); // >= 24 chars, never logged
  writeFileSync(pwFile, `${password}\n`, 'utf8');

  const env = cleanPublicEnv({
    INSGPS_PUBLIC_PORT: String(port),
    INSGPS_PUBLIC_HOST: PUBLIC_HOST,
    INSGPS_PASSWORD_FILE: pwFile,
  });

  const proc = spawn(PYTHON_EXE, [join(PROJECT_ROOT, 'web', 'server.py'), '--public', '--no-matlab'], {
    cwd: PROJECT_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  proc.stdout.on('data', (d) => { logs += d.toString(); });
  proc.stderr.on('data', (d) => { logs += d.toString(); });

  try {
    await waitPort(port, 15000);
  } catch (err) {
    safeKill(proc);
    try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    throw new Error(`${err.message}\n${logs}`);
  }

  return {
    port,
    password,
    getLogs: () => logs,
    async stop() {
      safeKill(proc);
      if (proc.exitCode === null) {
        await Promise.race([new Promise((r) => proc.once('exit', r)), delay(3000)]);
      }
      try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    },
  };
}

async function startHttpsHarness(backendPort) {
  const proc = spawn(
    PYTHON_EXE,
    [
      join(PROJECT_ROOT, 'web', 'tests', 'ui', 'public_https_harness.py'),
      '--backend-port', String(backendPort),
      '--public-host', PUBLIC_HOST,
      '--host-mode', 'keep',
    ],
    { cwd: PROJECT_ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let errBuf = '';
  proc.stderr.on('data', (d) => { errBuf += d.toString(); });

  const info = await new Promise((resolveInfo, rejectInfo) => {
    let buf = '';
    const timer = setTimeout(() => rejectInfo(new Error(`HTTPS harness timeout. stderr=${errBuf}`)), 15000);
    proc.stdout.on('data', (d) => {
      buf += d.toString();
      const nl = buf.indexOf('\n');
      if (nl !== -1) {
        clearTimeout(timer);
        try { resolveInfo(JSON.parse(buf.slice(0, nl))); }
        catch (e) { rejectInfo(e); }
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      rejectInfo(new Error(`HTTPS harness exited early (${code}). stderr=${errBuf}`));
    });
  });

  return {
    ...info,
    origin: `https://${PUBLIC_HOST}:${info.https_port}`,
    async stop() {
      safeKill(proc);
      if (proc.exitCode === null) {
        await Promise.race([new Promise((r) => proc.once('exit', r)), delay(3000)]);
      }
    },
  };
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve: res, reject: rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(`CDP ${m.error.code}: ${m.error.message}`));
        else res(m.result);
      } else if (m.method) {
        const list = this.listeners.get(m.method);
        if (list) {
          for (const fn of [...list]) fn(m.params);
        }
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolveReq, rejectReq) => {
      this.pending.set(id, { resolve: resolveReq, reject: rejectReq });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'Eval error');
    return r.result ? r.result.value : undefined;
  }
  async waitFor(expr, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const v = await this.eval(expr);
        if (v) return v;
      } catch { /* page may be navigating */ }
      await delay(100);
    }
    throw new Error(`waitFor timeout (${timeoutMs} ms): ${expr}`);
  }
}

class FaultInjector {
  constructor(cdp) {
    this.cdp = cdp;
    this.enabled = false;
    this.rules = [];
    this.off = cdp.on('Fetch.requestPaused', (params) => {
      this._handlePaused(params).catch(() => {});
    });
  }
  async _handlePaused(params) {
    const { requestId, request } = params;
    const url = request?.url || '';
    for (const rule of this.rules) {
      if (rule.remaining > 0 && rule.match(url)) {
        rule.remaining -= 1;
        rule.failedCount += 1;
        rule.failedUrls.push(url);
        await this.cdp.send('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' });
        return;
      }
    }
    await this.cdp.send('Fetch.continueRequest', { requestId });
  }
  async setRules(ruleSpecs) {
    this.rules = ruleSpecs.map((r) => ({
      name: r.name,
      match: r.match,
      remaining: r.times ?? 1,
      failedCount: 0,
      failedUrls: [],
    }));
    if (!this.enabled) {
      await this.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
      this.enabled = true;
    }
    return this.rules;
  }
  async disable() {
    this.rules = [];
    if (this.enabled) {
      this.enabled = false;
      try { await this.cdp.send('Fetch.disable'); } catch { /* ignore */ }
    }
  }
  destroy() {
    if (this.off) this.off();
  }
}

async function launchEdge(spkiPin, debugPort) {
  const profDir = mkdtempSync(join(tmpdir(), 'insgps_edge_s8_'));
  const edge = spawn(
    EDGE_EXE,
    [
      '--headless=new',
      '--disable-gpu',
      '--do-not-de-elevate',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profDir}`,
      `--host-resolver-rules=MAP ${PUBLIC_HOST} 127.0.0.1, EXCLUDE 127.0.0.1, MAP * ~NOTFOUND`,
      `--ignore-certificate-errors-spki-list=${spkiPin}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  await waitPort(debugPort, 15000);
  const targets = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json());
  const pageTarget = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  const faults = new FaultInjector(cdp);

  return {
    cdp,
    faults,
    async setViewport(width, height, mobile = false) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    },
    async navigate(url) {
      await cdp.send('Page.navigate', { url });
    },
    async submitLogin(password) {
      await cdp.waitFor('document.readyState === "complete" && !!document.getElementById("password") && !!document.getElementById("submit") && !document.getElementById("submit").disabled', 15000);
      await delay(80);
      await cdp.eval(`(() => {
        const inp = document.getElementById('password');
        inp.value = ${JSON.stringify(password)};
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('submit').click();
      })()`);
    },
    async stop() {
      await faults.disable();
      faults.destroy();
      try { ws.close(); } catch { /* ignore */ }
      safeKill(edge);
      if (edge.exitCode === null) {
        await Promise.race([new Promise((r) => edge.once('exit', r)), delay(3000)]);
      }
      try { rmSync(profDir, { recursive: true, force: true }); } catch { /* Windows Edge profile lock */ }
    },
  };
}

function urlPath(url) {
  try { return new URL(url).pathname; } catch { return url; }
}

test('Stage 8 robust loading under flaky network (cases A through F)', { timeout: 180000 }, async (t) => {
  const srv = await startPublicServer(SERVER_PORT);
  let harness;
  let browser;

  try {
    harness = await startHttpsHarness(srv.port);
    browser = await launchEdge(harness.spki_pin, EDGE_DEBUG_PORT);
    const { cdp, faults } = browser;

    // Authenticate once so cases A..E run with a valid public-mode session
    await browser.setViewport(1440, 1000, false);
    await browser.navigate(`${harness.origin}/`);
    await cdp.waitFor('location.pathname === "/dang-nhap"', 15000);
    await browser.submitLogin(srv.password);
    await cdp.waitFor('location.pathname !== "/dang-nhap" && window.__boot?.state === "started"', 20000);

    // =========================================================================
    // Case A: Clean load (1440 px) + second load serves app.js & site.css from cache
    // =========================================================================
    await t.test('A. Clean load and browser cache reuse on second load (1440 px)', async () => {
      await faults.disable();
      await browser.setViewport(1440, 1000, false);

      const first = await cdp.eval(`(() => {
        const h1 = document.querySelector('#article h1, main h1, h1');
        const boot = document.getElementById('boot');
        const h1Rect = h1 ? h1.getBoundingClientRect() : null;
        return {
          h1Text: h1 ? h1.textContent.trim() : '',
          h1Visible: !!(h1 && h1Rect && h1Rect.width > 0 && h1Rect.height > 0),
          bootHidden: !boot || boot.hidden || getComputedStyle(boot).display === 'none',
          bootState: window.__boot ? window.__boot.state : null,
        };
      })()`);
      assert.ok(first.h1Visible && first.h1Text.length > 0, `Case A: h1 must be visible, got ${JSON.stringify(first)}`);
      assert.equal(first.bootHidden, true, 'Case A: #boot must be hidden once started');
      assert.equal(first.bootState, 'started', 'Case A: __boot.state must be "started"');

      // Second load: track network cache hits and server logs
      const cachedReqIds = new Set();
      const urlByReqId = new Map();
      const diskCachedPaths = new Set();
      const offReq = cdp.on('Network.requestWillBeSent', (p) => {
        urlByReqId.set(p.requestId, urlPath(p.request?.url || ''));
      });
      const offMem = cdp.on('Network.requestServedFromCache', (p) => {
        cachedReqIds.add(p.requestId);
      });
      const offRes = cdp.on('Network.responseReceived', (p) => {
        const path = urlPath(p.response?.url || '');
        if (p.response?.fromDiskCache || p.response?.fromPrefetchCache || cachedReqIds.has(p.requestId)) {
          diskCachedPaths.add(path);
        }
      });

      const logOffset = srv.getLogs().length;
      try {
        await browser.navigate('about:blank');
        await cdp.waitFor('location.href === "about:blank"', 5000);
        await browser.navigate(`${harness.origin}/gioi-thieu`);
        await cdp.waitFor('location.pathname === "/gioi-thieu" && window.__boot?.state === "started" && !!document.querySelector("#article h1")', 20000);
        await delay(250);
      } finally {
        offReq();
        offMem();
        offRes();
      }

      for (const reqId of cachedReqIds) {
        const p = urlByReqId.get(reqId);
        if (p) diskCachedPaths.add(p);
      }
      const newServerLogs = srv.getLogs().slice(logOffset);
      for (const target of ['/static/js/app.js', '/static/css/site.css']) {
        const hitCache = diskCachedPaths.has(target);
        const hitServer = newServerLogs.includes(`GET ${target} `) || newServerLogs.includes(`GET ${target}?`);
        assert.ok(
          hitCache || !hitServer,
          `Case A: ${target} should come from browser cache on second load (hitCache=${hitCache}, hitServer=${hitServer})`,
        );
      }
    });

    // =========================================================================
    // Case B: Fail once each: markdown.js, site.css, marked.min.js,
    //         /content/introduction.md, and one /content/img/guide/*.webp
    // =========================================================================
    await t.test('B. Fail once each (nested module, CSS, marked, markdown content, guide webp)', async () => {
      await browser.setViewport(1440, 1000, false);
      await browser.navigate('about:blank');
      await cdp.waitFor('location.href === "about:blank"', 5000);
      await cdp.send('Network.clearBrowserCache');

      const rules = await faults.setRules([
        { name: 'markdown.js', times: 1, match: (u) => urlPath(u) === '/static/js/markdown.js' },
        { name: 'site.css', times: 1, match: (u) => urlPath(u) === '/static/css/site.css' },
        { name: 'marked.min.js', times: 1, match: (u) => urlPath(u) === '/static/vendor/marked.min.js' },
        { name: 'introduction.md', times: 1, match: (u) => urlPath(u) === '/content/introduction.md' || urlPath(u) === '/content/gioi-thieu.md' },
        { name: 'guide-webp', times: 1, match: (u) => /^\/content\/img\/guide\/.+\.webp$/i.test(urlPath(u)) },
      ]);

      try {
        await browser.navigate(`${harness.origin}/gioi-thieu`);
        await cdp.waitFor('location.pathname === "/gioi-thieu" && window.__boot?.state === "started" && !!document.querySelector("#article h1")', 30000);
        // Wait briefly for CSS retry to finish applying
        await cdp.waitFor(`(() => {
          const sheets = [...document.styleSheets];
          return sheets.some((s) => (s.href || '').includes('/static/css/site.css'));
        })()`, 15000);

        const stateB1 = await cdp.eval(`(() => {
          const h1 = document.querySelector('#article h1');
          const r = h1 ? h1.getBoundingClientRect() : null;
          const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
          return {
            h1Text: h1 ? h1.textContent.trim() : '',
            h1Visible: !!(h1 && r && r.width > 0 && r.height > 0),
            accent,
            retries: window.__boot ? window.__boot.retries : 0,
            bootState: window.__boot ? window.__boot.state : null,
          };
        })()`);
        assert.equal(stateB1.bootState, 'started');
        assert.ok(stateB1.h1Visible && stateB1.h1Text.length > 0, `Case B: h1 missing on /gioi-thieu: ${JSON.stringify(stateB1)}`);
        assert.ok(stateB1.accent.length > 0, 'Case B: site.css must be applied after retry');
        assert.ok(stateB1.retries > 0, `Case B: __boot.retries must be > 0, got ${stateB1.retries}`);
        for (const name of ['markdown.js', 'site.css', 'marked.min.js', 'introduction.md']) {
          const r = rules.find((x) => x.name === name);
          assert.equal(r.failedCount, 1, `Case B: expected ${name} to fail once, got ${r.failedCount}`);
        }

        // Navigate to /documentation/huong-dan-mo-phong so one guide WebP fails once and retries
        await browser.navigate(`${harness.origin}/documentation/huong-dan-mo-phong`);
        await cdp.waitFor('location.pathname === "/documentation/huong-dan-mo-phong" && window.__boot?.state === "started" && document.querySelectorAll("#article img[src*=\'/content/img/guide/\']").length > 0', 30000);
        await cdp.waitFor(`(() => {
          const imgs = [...document.querySelectorAll('#article img[src*="/content/img/guide/"]')];
          return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
        })()`, 25000);

        const webpRule = rules.find((x) => x.name === 'guide-webp');
        assert.equal(webpRule.failedCount, 1, `Case B: expected one guide WebP to fail once, got ${webpRule.failedCount}`);
        const imgCheck = await cdp.eval(`(() => {
          const imgs = [...document.querySelectorAll('#article img[src*="/content/img/guide/"]')];
          return { total: imgs.length, loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length };
        })()`);
        assert.ok(imgCheck.total > 0 && imgCheck.loaded === imgCheck.total, `Case B: all guide images must load after retry: ${JSON.stringify(imgCheck)}`);
      } finally {
        await faults.disable();
      }
    });

    // =========================================================================
    // Case C: Documentation page with Plotly charts: plotly.min.js fails once -> charts drawn
    // =========================================================================
    await t.test('C. Documentation page with Plotly charts recovers when plotly.min.js fails once', async () => {
      await browser.setViewport(1440, 1000, false);
      await browser.navigate('about:blank');
      await cdp.waitFor('location.href === "about:blank"', 5000);
      await cdp.send('Network.clearBrowserCache');

      const rules = await faults.setRules([
        { name: 'plotly.min.js', times: 1, match: (u) => urlPath(u) === '/static/vendor/plotly.min.js' },
      ]);

      try {
        await browser.navigate(`${harness.origin}/documentation/cham-diem`);
        await cdp.waitFor('location.pathname === "/documentation/cham-diem" && window.__boot?.state === "started"', 30000);
        await cdp.waitFor(`(() => {
          const svgs = [...document.querySelectorAll('.js-plotly-plot .main-svg')];
          return svgs.length > 0 && svgs.some((s) => s.getBoundingClientRect().width > 100 && s.getBoundingClientRect().height > 100);
        })()`, 30000);

        assert.equal(rules[0].failedCount, 1, `Case C: expected plotly.min.js to fail once, got ${rules[0].failedCount}`);
      } finally {
        await faults.disable();
      }
    });

    // =========================================================================
    // Case D: net.js always fails (390 px) -> #boot-error + reload button within 40 s,
    //         body text never empty (sampled every 250 ms), exactly one automatic reload
    // =========================================================================
    await t.test('D. net.js always fails shows #boot-error, never blank, exactly one auto-reload (390 px)', async () => {
      await browser.setViewport(390, 844, true);
      // Clear sessionStorage on origin before starting
      await browser.navigate(`${harness.origin}/gioi-thieu`);
      await cdp.waitFor('location.pathname === "/gioi-thieu"', 15000);
      await cdp.eval('sessionStorage.removeItem("insgps-boot-retry")');

      await browser.navigate('about:blank');
      await cdp.waitFor('location.href === "about:blank"', 5000);
      await cdp.send('Network.clearBrowserCache');

      const rules = await faults.setRules([
        { name: 'net.js', times: Infinity, match: (u) => urlPath(u) === '/static/js/net.js' },
      ]);

      let topNavCount = 0;
      const offNav = cdp.on('Page.frameNavigated', (p) => {
        if (!p.frame?.parentId && (p.frame?.url || '').startsWith(harness.origin)) {
          topNavCount += 1;
        }
      });

      const emptySamples = [];
      let totalSamples = 0;
      let bootErrorVisible = false;

      try {
        await browser.navigate(`${harness.origin}/gioi-thieu`);
        const deadline = Date.now() + 40000;
        while (Date.now() < deadline) {
          await delay(250);
          try {
            const snap = await cdp.eval(`(() => {
              if (!document.body || location.href === 'about:blank') return null;
              const txt = (document.body.innerText || '').trim();
              const errEl = document.getElementById('boot-error');
              const btnEl = document.getElementById('boot-reload');
              const errVis = !!(errEl && !errEl.hidden && getComputedStyle(errEl).display !== 'none' && errEl.getBoundingClientRect().height > 0);
              const btnVis = !!(btnEl && !btnEl.hidden && getComputedStyle(btnEl).display !== 'none');
              return {
                txtLen: txt.length,
                errVis,
                errText: errEl ? errEl.textContent.trim() : '',
                btnVis,
                btnText: btnEl ? btnEl.textContent.trim() : '',
                bootState: window.__boot ? window.__boot.state : null,
              };
            })()`);
            if (snap) {
              totalSamples += 1;
              if (snap.txtLen === 0) emptySamples.push(totalSamples);
              if (snap.errVis && snap.btnVis) {
                bootErrorVisible = true;
                assert.match(snap.errText, /chưa tải xong/i, `Case D: unexpected #boot-error text: ${snap.errText}`);
                assert.match(snap.btnText, /Tải lại trang/i, `Case D: unexpected #boot-reload text: ${snap.btnText}`);
                break;
              }
            }
          } catch { /* transient during automatic reload */ }
        }

        // Wait a moment to make sure no second automatic reload happens
        await delay(1500);

        assert.equal(bootErrorVisible, true, 'Case D: #boot-error with Tải lại trang button must appear within 40 s');
        assert.ok(totalSamples > 0, 'Case D: must have sampled body text');
        assert.equal(emptySamples.length, 0, `Case D: body text was empty on samples ${JSON.stringify(emptySamples)}`);
        assert.ok(rules[0].failedCount >= 2, `Case D: net.js must have failed repeatedly, got ${rules[0].failedCount}`);
        assert.equal(topNavCount, 2, `Case D: expected initial load + exactly 1 automatic reload (2 navigations), got ${topNavCount}`);
      } finally {
        offNav();
        await faults.disable();
      }
    });

    // =========================================================================
    // Case E: /mo-phong: draw/index.js fails once -> simulation page mounts (1440 px)
    // =========================================================================
    await t.test('E. /mo-phong recovers when draw/index.js fails once (1440 px)', async () => {
      await browser.setViewport(1440, 1000, false);
      await browser.navigate('about:blank');
      await cdp.waitFor('location.href === "about:blank"', 5000);
      await cdp.send('Network.clearBrowserCache');

      const rules = await faults.setRules([
        { name: 'draw/index.js', times: 1, match: (u) => urlPath(u) === '/static/js/sim/draw/index.js' },
      ]);

      try {
        await browser.navigate(`${harness.origin}/mo-phong?sample=baseline`);
        await cdp.waitFor(`location.pathname === "/mo-phong" && window.__boot?.state === "started" && document.querySelectorAll('.sim-views canvas').length >= 1 && (document.querySelector('.sd-readout')?.textContent || '').includes('t=')`, 30000);

        assert.equal(rules[0].failedCount, 1, `Case E: expected draw/index.js to fail once, got ${rules[0].failedCount}`);
      } finally {
        await faults.disable();
      }
    });

    // =========================================================================
    // Case F: Login page (390 px) with login.js always failing ->
    //         note and reload button visible within 10 s, submit disabled,
    //         address never gets "password"
    // =========================================================================
    await t.test('F. Login page with login.js always failing stays safe and shows reload prompt (390 px)', async () => {
      await browser.setViewport(390, 844, true);
      await browser.navigate('about:blank');
      await cdp.waitFor('location.href === "about:blank"', 5000);
      await cdp.send('Network.clearBrowserCache');
      await cdp.send('Network.clearBrowserCookies');

      const rules = await faults.setRules([
        { name: 'login.js', times: Infinity, match: (u) => urlPath(u) === '/static/login.js' },
      ]);
      const probeSecret = randomBytes(12).toString('base64url'); // never printed
      const seenUrls = [];
      const offReqF = cdp.on('Network.requestWillBeSent', (p) => {
        if (p.request?.url) seenUrls.push(p.request.url);
      });

      try {
        await browser.navigate(`${harness.origin}/dang-nhap`);
        await cdp.waitFor('location.pathname === "/dang-nhap" && !!document.getElementById("password") && !!document.getElementById("submit")', 10000);

        // Immediately verify submit is disabled and pressing Enter / clicking submit cannot put password in URL or any request
        const initialDisabled = await cdp.eval('document.getElementById("submit").disabled');
        assert.equal(initialDisabled, true, 'Case F: #submit must be disabled in HTML before login.js runs');

        await cdp.eval(`(() => {
          const inp = document.getElementById('password');
          inp.focus();
          inp.value = ${JSON.stringify(probeSecret)};
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          document.getElementById('submit').click();
        })()`);
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await delay(300);

        const urlCheck = await cdp.eval('({ href: location.href, search: location.search, disabled: document.getElementById("submit").disabled })');
        assert.equal(urlCheck.disabled, true, 'Case F: #submit must remain disabled');
        const hasSecret = (s) => s.includes(probeSecret) || s.includes(encodeURIComponent(probeSecret)) || s.includes('password=');
        assert.equal(hasSecret(urlCheck.href) || hasSecret(urlCheck.search), false, 'Case F: final address must never contain the typed password');
        assert.equal(seenUrls.some(hasSecret), false, 'Case F: no Network.requestWillBeSent URL may contain the typed password');

        // Wait up to 10 s for the inline fallback note ("Trang đăng nhập chưa tải xong.") and "Tải lại trang" button (type="button")
        const fallback = await cdp.waitFor(`(() => {
          const txt = (document.body?.innerText || '');
          const btns = [...document.querySelectorAll('button')].filter((b) => !b.hidden && getComputedStyle(b).display !== 'none' && /Tải lại trang/i.test(b.textContent || ''));
          if (/Trang đăng nhập chưa tải xong/i.test(txt) && btns.length > 0) {
            return {
              ok: true,
              disabled: document.getElementById('submit')?.disabled === true,
              href: location.href,
              btnType: btns[0].getAttribute('type'),
            };
          }
          return null;
        })()`, 10500);

        assert.equal(fallback.disabled, true, 'Case F: #submit must still be disabled after fallback note appears');
        assert.equal(fallback.btnType, 'button', `Case F: reload button must have type="button", got ${JSON.stringify(fallback.btnType)}`);
        assert.equal(hasSecret(fallback.href), false, 'Case F: address must never contain the typed password after fallback');
        assert.equal(seenUrls.some(hasSecret), false, 'Case F: no request URL may contain the typed password after fallback');
        assert.ok(rules[0].failedCount >= 1, `Case F: login.js must have failed at least once, got ${rules[0].failedCount}`);
      } finally {
        offReqF();
        await faults.disable();
      }
    });

    // Ensure generated test password never leaked to server logs
    assert.ok(!srv.getLogs().includes(srv.password), 'Server logs must never contain the test password');
  } finally {
    if (browser) await browser.stop();
    if (harness) await harness.stop();
    await srv.stop();
  }
});
