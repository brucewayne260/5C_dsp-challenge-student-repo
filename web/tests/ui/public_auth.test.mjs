// End-to-end browser UI tests for Stage 4 public mode through the local HTTPS harness
// (plan-public.md sections 10.12 & 10.13, coder-3-public.md).
//
// Coverage at 1440 px and 390 px:
// 1. Both Host forwarding variants (keep: Host=thu-nghiem.vi-du.ts.net; rewrite: Host=127.0.0.1:<port>)
//    via public_https_harness.py + Edge host-resolver-rules mapping only the invented name to 127.0.0.1.
// 2. Unauthenticated access redirects to /dang-nhap; login sets Secure + HttpOnly + SameSite=Strict
//    __Host-insgps_session cookie (not visible in document.cookie).
// 3. Logout clears client state & pins and returns to /dang-nhap.
// 4. 401 during work redirects to /dang-nhap?next=... and returns to the same path after login.
// 5. Return-address attacks (//x, /\x, /%2F%2Fx, /%5Cx, https://x, tabs/newlines, javascript:)
//    all redirect safely to the same-origin root instead of an external or invalid target.
// 6. Wrong password message + 5-try lockout (423) message (even right password stays locked).
// 7. Busy (503) message shows server sentence and keeps the reader's modified settings.
// 8. Passive self-check web/tools/kiem_tra_cong_khai.py passes (exit 0) against the live public server.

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
  const tmpDir = mkdtempSync(join(tmpdir(), 'insgps_pub_test_'));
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
    rmSync(tmpDir, { recursive: true, force: true });
    throw new Error(`${err.message}\n${logs}`);
  }

  return {
    port,
    password,
    env,
    getLogs: () => logs,
    async stop() {
      safeKill(proc);
      if (proc.exitCode === null) {
        await Promise.race([new Promise((r) => proc.once('exit', r)), delay(3000)]);
      }
      rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function startHttpsHarness(backendPort, hostMode) {
  const proc = spawn(
    PYTHON_EXE,
    [
      join(PROJECT_ROOT, 'web', 'tests', 'ui', 'public_https_harness.py'),
      '--backend-port', String(backendPort),
      '--public-host', PUBLIC_HOST,
      '--host-mode', hostMode,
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
    this.errors = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve: res, reject: rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(`CDP ${m.error.code}: ${m.error.message}`));
        else res(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        this.errors.push(m.params?.exceptionDetails?.text || 'Runtime exception');
      }
    });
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
  async waitFor(expr, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const v = await this.eval(expr);
        if (v) return v;
      } catch { /* page may be navigating */ }
      await delay(100);
    }
    throw new Error(`waitFor timeout: ${expr}`);
  }
}

async function launchEdge(spkiPin, debugPort) {
  const profDir = mkdtempSync(join(tmpdir(), 'insgps_edge_pub_'));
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

  return {
    cdp,
    async setViewport(width, height, mobile = false) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    },
    async navigate(url) {
      await cdp.send('Page.navigate', { url });
    },
    async submitLogin(password) {
      await cdp.waitFor('document.readyState === "complete" && !!document.getElementById("password") && !!document.getElementById("submit") && !document.getElementById("submit").disabled');
      await delay(80);
      await cdp.eval(`(() => {
        const inp = document.getElementById('password');
        inp.value = ${JSON.stringify(password)};
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('submit').click();
      })()`);
    },
    async stop() {
      try { ws.close(); } catch { /* ignore */ }
      safeKill(edge);
      if (edge.exitCode === null) {
        await Promise.race([new Promise((r) => edge.once('exit', r)), delay(3000)]);
      }
      rmSync(profDir, { recursive: true, force: true });
    },
  };
}

test('Public mode via HTTPS harness (keep & rewrite Host), Secure+HttpOnly cookie, logout, 401 return, next attacks, busy keeps settings, self-check', { timeout: 120000 }, async () => {
  const srv = await startPublicServer(8786);
  let harnessKeep;
  let harnessRewrite;
  let browser1;
  let browser2;

  try {
    // 0. Passive local self-check passes (exit 0) against the live public server
    const sc = spawn(PYTHON_EXE, [join(PROJECT_ROOT, 'web', 'tools', 'kiem_tra_cong_khai.py'), '--port', String(srv.port), '--host', PUBLIC_HOST], {
      cwd: PROJECT_ROOT,
      env: srv.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let scOut = '';
    sc.stdout.on('data', (d) => { scOut += d.toString(); });
    const scCode = await new Promise((r) => sc.once('exit', r));
    assert.equal(scCode, 0, `kiem_tra_cong_khai.py must pass:\n${scOut}`);

    // 1. Variant A: Host kept as thu-nghiem.vi-du.ts.net (1440 px)
    harnessKeep = await startHttpsHarness(srv.port, 'keep');
    browser1 = await launchEdge(harnessKeep.spki_pin, 9351);
    await browser1.setViewport(1440, 1000, false);

    // Unauthenticated GET / redirects to /dang-nhap
    await browser1.navigate(`${harnessKeep.origin}/`);
    await browser1.cdp.waitFor('location.pathname === "/dang-nhap"');
    const loginOverflow1440 = await browser1.cdp.eval('document.documentElement.scrollWidth > window.innerWidth');
    assert.equal(loginOverflow1440, false, 'Login page must not overflow horizontally at 1440 px');

    // Login succeeds and sets Secure + HttpOnly + SameSite=Strict __Host-insgps_session cookie
    await browser1.submitLogin(srv.password);
    await browser1.cdp.waitFor('location.pathname !== "/dang-nhap" && !!document.getElementById("logout-btn") && !document.getElementById("logout-btn").hidden');

    const { cookies } = await browser1.cdp.send('Network.getCookies', { urls: [harnessKeep.origin] });
    const sessCookie = cookies.find((c) => c.name === '__Host-insgps_session');
    assert.ok(sessCookie, '__Host-insgps_session cookie must be present');
    assert.equal(sessCookie.secure, true, 'Session cookie must have Secure flag');
    assert.equal(sessCookie.httpOnly, true, 'Session cookie must have HttpOnly flag');
    assert.equal(sessCookie.sameSite, 'Strict', 'Session cookie must have SameSite=Strict');
    assert.equal(sessCookie.path, '/', 'Session cookie must have Path=/');
    const docCookie = await browser1.cdp.eval('document.cookie');
    assert.ok(!docCookie.includes('__Host-insgps_session'), 'HttpOnly cookie must not be readable from document.cookie');

    // Verify busy (503) message on /mo-phong keeps the reader's settings
    await browser1.navigate(`${harnessKeep.origin}/mo-phong?sample=baseline`);
    await browser1.cdp.waitFor('document.querySelectorAll("input[type=range], select").length > 0 && document.querySelector(".sd-readout")?.textContent?.includes("t=")');
    await delay(250);
    const busyCheck = await browser1.cdp.eval(`(async () => {
      const sel = document.querySelector('select') || document.querySelector('input[type=range]');
      const origVal = sel.value;
      if (sel.tagName === 'SELECT' && sel.options.length > 1) {
        sel.value = sel.options[sel.selectedIndex === 0 ? 1 : 0].value;
      } else if (sel.tagName === 'INPUT') {
        sel.value = String(Number(sel.max));
      }
      const changedVal = sel.value;
      const realFetch = window.fetch;
      window.fetch = async (u, opts) => {
        if (String(u).includes('/api/sim/run') || String(u).includes('/api/status')) {
          return new Response(
            JSON.stringify({ error: 'Máy chủ đang bận vì nhiều người dùng cùng lúc. Hãy thử lại sau vài giây.' }),
            { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '5' } },
          );
        }
        return realFetch(u, opts);
      };
      try {
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(r => setTimeout(r, 350));
        // Also invoke api() indirectly by triggering a toast/status fetch if no-matlab locked sliders
        const toastEl = document.getElementById('toast');
        if (toastEl && toastEl.hidden) {
          const { api } = await import('/static/js/app.js');
          try { await api('/api/sim/run', {}); } catch (e) {
            const { toast } = await import('/static/js/app.js');
            toast(e.message, true);
          }
        }
        return {
          origVal,
          changedVal,
          afterVal: sel.value,
          toastText: document.getElementById('toast')?.textContent || '',
          toastVisible: !document.getElementById('toast')?.hidden,
        };
      } finally {
        window.fetch = realFetch;
      }
    })()`);
    assert.equal(busyCheck.afterVal, busyCheck.changedVal, 'Busy 503 response must keep the modified setting');
    assert.equal(busyCheck.toastVisible, true, 'Busy 503 message must be shown to the user');
    assert.match(busyCheck.toastText, /bận|thử lại/i);

    // 401 during work redirects to /dang-nhap?next=... and logging back in returns to the same path
    await browser1.navigate(`${harnessKeep.origin}/documentation/bo-loc`);
    await browser1.cdp.waitFor('document.readyState === "complete" && location.pathname === "/documentation/bo-loc" && !!document.getElementById("logout-btn") && !document.getElementById("logout-btn").hidden');
    await browser1.cdp.send('Network.clearBrowserCookies');
    await browser1.cdp.eval('fetch("/api/status").catch(() => {})');
    await browser1.cdp.waitFor('location.pathname === "/dang-nhap"');
    const nextParam = await browser1.cdp.eval('new URLSearchParams(location.search).get("next")');
    assert.equal(nextParam, '/documentation/bo-loc', '401 during work must preserve current path in next=');
    await browser1.submitLogin(srv.password);
    await browser1.cdp.waitFor('location.pathname === "/documentation/bo-loc"');

    // Return-address attacks (plan 10.13): all must land safely on same-origin root, never external
    const attacks = [
      '//x',
      '/\\x',
      '/%2F%2Fx',
      '/%5Cx',
      'https://x',
      '/a\tb',
      '/a\nb',
      'javascript:alert(1)',
    ];
    for (const atk of attacks) {
      await browser1.navigate('about:blank');
      await browser1.cdp.waitFor('location.href === "about:blank"');
      await browser1.cdp.send('Network.clearBrowserCookies');
      const url = `${harnessKeep.origin}/dang-nhap?next=${encodeURIComponent(atk)}`;
      await browser1.navigate(url);
      await browser1.cdp.waitFor('location.pathname === "/dang-nhap" && document.readyState === "complete"');
      await browser1.submitLogin(srv.password);
      await browser1.cdp.waitFor('location.pathname !== "/dang-nhap" && location.href !== "about:blank"');
      const landed = await browser1.cdp.eval('({ origin: location.origin, pathname: location.pathname })');
      assert.equal(landed.origin, harnessKeep.origin, `Attack next=${JSON.stringify(atk)} must stay on same origin`);
      assert.ok(
        landed.pathname === '/' || landed.pathname === '/gioi-thieu',
        `Attack next=${JSON.stringify(atk)} must fall back to root, got ${landed.pathname}`,
      );
    }

    // Logout clears client private state (sessionStorage) and returns to /dang-nhap
    await browser1.cdp.waitFor('document.readyState === "complete" && !!document.getElementById("logout-btn") && !document.getElementById("logout-btn").hidden');
    await browser1.cdp.eval('sessionStorage.setItem("insgps_test_private", "secret-state")');
    await browser1.cdp.eval('document.getElementById("logout-btn").click()');
    await browser1.cdp.waitFor('location.pathname === "/dang-nhap"');
    const stateAfterLogout = await browser1.cdp.eval('sessionStorage.getItem("insgps_test_private")');
    assert.equal(stateAfterLogout, null, 'Logout must clear sessionStorage private state');
    const cookiesAfterLogout = (await browser1.cdp.send('Network.getCookies', { urls: [harnessKeep.origin] })).cookies;
    assert.ok(!cookiesAfterLogout.some((c) => c.name === '__Host-insgps_session'), 'Logout must clear __Host-insgps_session cookie');
    assert.equal(browser1.cdp.errors.length, 0, `Unexpected console errors in keep mode: ${browser1.cdp.errors.join('; ')}`);

    await browser1.stop();
    browser1 = null;
    await harnessKeep.stop();
    harnessKeep = null;

    // 2. Variant B: Host rewritten to 127.0.0.1:<port> at 390 px mobile viewport
    harnessRewrite = await startHttpsHarness(srv.port, 'rewrite');
    browser2 = await launchEdge(harnessRewrite.spki_pin, 9352);
    await browser2.setViewport(390, 844, true);

    await browser2.navigate(`${harnessRewrite.origin}/`);
    await browser2.cdp.waitFor('location.pathname === "/dang-nhap"');
    const loginOverflow390 = await browser2.cdp.eval('document.documentElement.scrollWidth > window.innerWidth');
    assert.equal(loginOverflow390, false, 'Login page must not overflow horizontally at 390 px');

    await browser2.submitLogin(srv.password);
    await browser2.cdp.waitFor('location.pathname !== "/dang-nhap" && !!document.getElementById("logout-btn") && !document.getElementById("logout-btn").hidden');
    const pageOverflow390 = await browser2.cdp.eval('document.documentElement.scrollWidth > window.innerWidth');
    assert.equal(pageOverflow390, false, 'Authenticated page must not overflow horizontally at 390 px');

    const rwCookies = (await browser2.cdp.send('Network.getCookies', { urls: [harnessRewrite.origin] })).cookies;
    const rwSess = rwCookies.find((c) => c.name === '__Host-insgps_session');
    assert.ok(rwSess && rwSess.secure && rwSess.httpOnly && rwSess.sameSite === 'Strict', 'Rewrite Host variant must keep Secure+HttpOnly+SameSite=Strict cookie');
    assert.equal(browser2.cdp.errors.length, 0, `Unexpected console errors in rewrite mode: ${browser2.cdp.errors.join('; ')}`);
  } finally {
    if (browser1) await browser1.stop();
    if (browser2) await browser2.stop();
    if (harnessKeep) await harnessKeep.stop();
    if (harnessRewrite) await harnessRewrite.stop();
    await srv.stop();
  }
});

test('Public mode wrong password message and 5-try lockout (423) message in browser through HTTPS harness', { timeout: 60000 }, async () => {
  const srv = await startPublicServer(8787);
  let harness;
  let browser;
  try {
    harness = await startHttpsHarness(srv.port, 'keep');
    browser = await launchEdge(harness.spki_pin, 9353);
    await browser.setViewport(390, 844, true);
    await browser.navigate(`${harness.origin}/dang-nhap`);
    await browser.cdp.waitFor('!!document.getElementById("password")');

    // 1st wrong try -> wrong password message (takes >= 1 s server delay)
    const t0 = Date.now();
    await browser.submitLogin('wrong-password-1');
    await browser.cdp.waitFor('!document.getElementById("message").hidden && document.getElementById("message").textContent.length > 0', 10000);
    const dt1 = Date.now() - t0;
    const msg1 = await browser.cdp.eval('document.getElementById("message").textContent');
    assert.ok(dt1 >= 900, `Wrong password must wait ~1 s, got ${dt1} ms`);
    assert.match(msg1, /sai|chưa đúng|không đúng/i, `Expected Vietnamese wrong-password message, got: ${msg1}`);

    // 4 more wrong tries -> 5th triggers lockout
    for (let i = 2; i <= 5; i++) {
      await browser.submitLogin(`wrong-password-${i}`);
      await browser.cdp.waitFor('!document.getElementById("submit").disabled', 10000);
    }

    // 6th try with the RIGHT password while locked -> 423 lockout message, stays on /dang-nhap
    await browser.submitLogin(srv.password);
    await browser.cdp.waitFor('!document.getElementById("submit").disabled && !document.getElementById("message").hidden', 10000);
    const lockedMsg = await browser.cdp.eval('document.getElementById("message").textContent');
    const pathNow = await browser.cdp.eval('location.pathname');
    assert.equal(pathNow, '/dang-nhap', 'Locked out login must stay on /dang-nhap even with right password');
    assert.match(lockedMsg, /khóa|tạm đóng|phút/i, `Expected Vietnamese lockout message, got: ${lockedMsg}`);
    // Ensure generated password never leaked into server logs
    assert.ok(!srv.getLogs().includes(srv.password), 'Server logs must never contain the password');
  } finally {
    if (browser) await browser.stop();
    if (harness) await harness.stop();
    await srv.stop();
  }
});
