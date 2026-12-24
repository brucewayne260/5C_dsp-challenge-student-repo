// Minimal Chrome DevTools Protocol (CDP) + server launcher helper using Node 22 built-in WebSocket.
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const PYTHON_EXE =
  process.env.INSGPS_PYTHON ||
  (process.env.USERPROFILE ? join(process.env.USERPROFILE, 'miniforge3', 'envs', 'ins_gps', 'python.exe') : 'python');
export const EDGE_EXE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
export const TEST_PORT = Number(process.env.INSGPS_TEST_PORT) || 8774;   // đặt cổng khác nhau để chạy nhiều bài thử cùng lúc
export const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

export function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForPort(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise((resolvePort) => {
      const sock = createConnection({ host: '127.0.0.1', port });
      sock.once('connect', () => {
        sock.destroy();
        resolvePort(true);
      });
      sock.once('error', () => {
        sock.destroy();
        resolvePort(false);
      });
    });
    if (ok) return;
    await delay(150);
  }
  throw new Error(`Server did not listen on 127.0.0.1:${port} within ${timeoutMs} ms`);
}

export async function startServer({ noMatlab = true, port = TEST_PORT } = {}) {
  const args = [join(PROJECT_ROOT, 'web', 'server.py')];
  if (noMatlab) args.push('--no-matlab');
  const proc = spawn(PYTHON_EXE, args, {
    cwd: PROJECT_ROOT,
    env: { ...process.env, INSGPS_WEB_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  proc.stdout.on('data', (d) => { logs += d.toString(); });
  proc.stderr.on('data', (d) => { logs += d.toString(); });

  try {
    await waitForPort(port, 15000);
  } catch (err) {
    proc.kill();
    throw new Error(`${err.message}\nServer logs:\n${logs}`);
  }

  return {
    proc,
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    getLogs: () => logs,
    async stop() {
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await Promise.race([
          new Promise((r) => proc.once('exit', r)),
          delay(3000),
        ]);
        if (proc.exitCode === null) {
          proc.kill('SIGKILL');
        }
      }
    },
  };
}

export async function waitForMatlabReady(baseUrl = BASE_URL, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`${baseUrl}/api/status`);
      if (resp.ok) {
        const st = await resp.json();
        if (st.matlab === 'ready') return st;
        if (st.matlab === 'unavailable' || st.matlab === 'off') {
          throw new Error(`MATLAB status is ${st.matlab}: ${st.matlab_error}`);
        }
      }
    } catch (err) {
      if (err.message.startsWith('MATLAB status')) throw err;
    }
    await delay(1000);
  }
  throw new Error(`MATLAB did not become ready within ${timeoutMs} ms`);
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    await new Promise((resolveConn, rejectConn) => {
      this.ws.addEventListener('open', resolveConn, { once: true });
      this.ws.addEventListener('error', (ev) => rejectConn(new Error(`WS error: ${ev.message || 'failed'}`)), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
          else p.resolve(msg.result);
        }
      } else if (msg.method) {
        const key = `${msg.sessionId || ''}:${msg.method}`;
        for (const fn of this.listeners.get(key) || []) fn(msg.params);
        for (const fn of this.listeners.get(`*:${msg.method}`) || []) fn(msg.params, msg.sessionId);
      }
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
    return new Promise((resolveSend, rejectSend) => {
      this.pending.set(id, { resolve: resolveSend, reject: rejectSend });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, fn, sessionId = '') {
    const key = `${sessionId}:${method}`;
    if (!this.listeners.has(key)) this.listeners.set(key, []);
    this.listeners.get(key).push(fn);
    return () => {
      const arr = this.listeners.get(key);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    };
  }

  close() {
    for (const p of this.pending.values()) p.reject(new Error('CDP closed'));
    this.pending.clear();
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

export async function launchBrowser({ headless = true, extraArgs = [] } = {}) {
  const userDataDir = mkdtempSync(join(tmpdir(), 'edge_cdp_'));
  const args = [
    ...(headless ? ['--headless=new'] : ['--window-size=1480,960']),
    '--do-not-de-elevate',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    ...extraArgs,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];
  const proc = spawn(
    EDGE_EXE,
    args,
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let stderrBuf = '';
  const wsUrl = await new Promise((resolveUrl, rejectUrl) => {
    const timer = setTimeout(() => rejectUrl(new Error(`Edge CDP timeout. stderr:\n${stderrBuf}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString();
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(timer);
        resolveUrl(m[1]);
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      rejectUrl(new Error(`Edge exited early (${code}). stderr:\n${stderrBuf}`));
    });
  });

  const cdp = new CDPClient(wsUrl);
  await cdp.connect();
  const { targetInfos } = await cdp.send('Target.getTargets');
  let pageTarget = targetInfos.find((t) => t.type === 'page');
  if (!pageTarget) {
    const created = await cdp.send('Target.createTarget', { url: 'about:blank' });
    pageTarget = { targetId: created.targetId };
  }
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId: pageTarget.targetId,
    flatten: true,
  });

  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Page.bringToFront', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  await cdp.send('Network.enable', {}, sessionId);
  await cdp.send('DOM.enable', {}, sessionId);

  const consoleErrors = [];
  const pageExceptions = [];
  const failedRequests = [];
  const allRequests = [];
  const responseStatuses = new Map();

  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') {
      const txt = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      consoleErrors.push(txt);
    }
  }, sessionId);

  cdp.on('Runtime.exceptionThrown', (p) => {
    const desc = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'Unknown exception';
    pageExceptions.push(desc);
  }, sessionId);

  cdp.on('Network.requestWillBeSent', (p) => {
    allRequests.push(p.request.url);
  }, sessionId);

  cdp.on('Network.responseReceived', (p) => {
    responseStatuses.set(p.requestId, { url: p.response.url, status: p.response.status });
    if (p.response.status >= 400 && !p.response.url.includes('/khong-co') && !p.response.url.includes('/api/baseline/run-files')) {
      failedRequests.push(`${p.response.status} ${p.response.url}`);
    }
  }, sessionId);

  cdp.on('Network.loadingFailed', (p) => {
    if (!p.canceled) {
      failedRequests.push(`FAILED ${p.type} ${p.errorText}`);
    }
  }, sessionId);

  async function evalJs(expression) {
    const res = await cdp.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    }, sessionId);
    if (res.exceptionDetails) {
      const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text;
      throw new Error(`Browser eval error: ${msg}`);
    }
    return res.result?.value;
  }

  async function setViewport(width, height) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 600,
    }, sessionId);
  }

  async function setReducedMotion(enabled) {
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: enabled ? 'reduce' : 'no-preference' }],
    }, sessionId);
  }

  async function navigate(url) {
    await cdp.send('Page.bringToFront', {}, sessionId);
    let settled = false;
    let off = null;
    const loadP = new Promise((resLoad) => {
      off = cdp.on('Page.loadEventFired', () => {
        if (!settled) { settled = true; off(); resLoad(); }
      }, sessionId);
    });
    const navRes = await cdp.send('Page.navigate', { url }, sessionId);
    // Same-document hash navigations do not produce a loaderId or Page.loadEventFired
    if (!navRes?.loaderId) {
      settled = true;
      off?.();
    } else {
      await Promise.race([loadP, delay(15000)]);
      off?.();
    }
    await delay(250);
    return navRes;
  }

  async function waitFor(fnExpr, timeoutMs = 15000, pollMs = 100) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = await evalJs(fnExpr);
      if (val) return val;
      await delay(pollMs);
    }
    throw new Error(`Timed out waiting for: ${fnExpr}`);
  }

  async function screenshot(outPath, fullPage = false) {
    mkdirSync(dirname(outPath), { recursive: true });
    let clip;
    if (fullPage) {
      const metrics = await cdp.send('Page.getLayoutMetrics', {}, sessionId);
      const cs = metrics.cssContentSize || metrics.contentSize;
      clip = { x: 0, y: 0, width: cs.width, height: Math.min(cs.height, 4000), scale: 1 };
    }
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      ...(clip ? { clip, captureBeyondViewport: true } : {}),
    }, sessionId);
    writeFileSync(outPath, Buffer.from(data, 'base64'));
  }

  async function setFiles(selector, files) {
    if (!files || files.length === 0) {
      await evalJs(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (el) el.value = '';
      })()`);
      return;
    }
    const { root } = await cdp.send('DOM.getDocument', {}, sessionId);
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector,
    }, sessionId);
    if (!nodeId) throw new Error(`Element not found for file input: ${selector}`);
    await cdp.send('DOM.setFileInputFiles', { nodeId, files }, sessionId);
  }

  async function pressKey(key, code = key, keyCode = 0) {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
    }, sessionId);
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
    }, sessionId);
  }

  async function dragMouse(x1, y1, x2, y2, steps = 10, stepDelayMs = 16) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1 }, sessionId);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1 }, sessionId);
    for (let i = 1; i <= steps; i++) {
      const x = x1 + ((x2 - x1) * i) / steps;
      const y = y1 + ((y2 - y1) * i) / steps;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 }, sessionId);
      if (stepDelayMs > 0) await delay(stepDelayMs);
    }
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1 }, sessionId);
  }

  async function enableDelayOnMatchingRequest({ urlSubstring, shouldDelay, delayMs = 900 }) {
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: `*${urlSubstring}*`, requestStage: 'Request' }] }, sessionId);
    let hitCount = 0;
    const off = cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
      try {
        if (shouldDelay({ url: request.url, postData: request.postData || '', hitCount })) {
          hitCount += 1;
          await delay(delayMs);
        }
        await cdp.send('Fetch.continueRequest', { requestId }, sessionId);
      } catch {
        try { await cdp.send('Fetch.continueRequest', { requestId }, sessionId); } catch { /* ignore */ }
      }
    }, sessionId);
    return {
      getHitCount: () => hitCount,
      async stop() {
        off();
        await cdp.send('Fetch.disable', {}, sessionId);
      },
    };
  }

  function resetLogs() {
    consoleErrors.length = 0;
    pageExceptions.length = 0;
    failedRequests.length = 0;
  }

  return {
    cdp,
    sessionId,
    launchArgs: args,
    consoleErrors,
    pageExceptions,
    failedRequests,
    allRequests,
    responseStatuses,
    evalJs,
    setViewport,
    setReducedMotion,
    navigate,
    waitFor,
    screenshot,
    setFiles,
    pressKey,
    dragMouse,
    enableDelayOnMatchingRequest,
    resetLogs,
    async close() {
      cdp.close();
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await Promise.race([
          new Promise((r) => proc.once('exit', r)),
          delay(3000),
        ]);
        if (proc.exitCode === null) proc.kill('SIGKILL');
      }
      try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
    },
  };
}
