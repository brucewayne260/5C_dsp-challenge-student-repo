// Capture script for Stage 7 user manual screenshots (plan-stage7.md sections 1 & 2).
// - Starts a throw-away local server with live MATLAB on port 8788 (never 8766 or 8767).
// - Enforces rules 2.1-2.6 before every capture:
//     * No open dialog, toast, help bubble, progress bar, stop button, pending/busy state, or "So với lần trước" line
//     * No host/port/address/path anywhere in visible text
//     * Fresh navigation for each state, whole-element cropping (nothing cut at edges)
//     * Strict marker placement via TreeWalker Range.getClientRects + interactive/canvas/svg obstacle check:
//       fails with an error naming picture and marker if no overlap-free spot inside the crop exists.
//     * WebP quality ~80, each <= 150 KB, total <= 2.5 MB, stops only its own server & Edge handles.

import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..', '..', '..');
const OUT_DIR = join(PROJECT_ROOT, 'web', 'content', 'img', 'huong-dan');
const PYTHON_EXE =
  process.env.INSGPS_PYTHON ||
  (process.env.USERPROFILE ? join(process.env.USERPROFILE, 'miniforge3', 'envs', 'ins_gps', 'python.exe') : 'python');
const EDGE_EXE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const PORT = 8788; // Never 8766 or 8767
const EDGE_PORT = 9358;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const MAX_SINGLE_BYTES = 150 * 1024;
const MAX_TOTAL_BYTES = Math.floor(2.5 * 1024 * 1024);

const TAT_CA_QUERY =
  'offset_ax=15&offset_ay=-10&offset_gyro=0.25&estimate_offset=on&gap_start_s=20&gap_length_s=15&wrong_share=10&wrong_min_m=15&wrong_max_m=40&huber=on&huber_limit=2.5';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function safeKill(proc) {
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    try { proc.kill(); } catch { /* ignore */ }
  }
}

async function waitPort(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise((res) => {
      const s = createConnection({ host: '127.0.0.1', port });
      s.once('connect', () => { s.destroy(); res(true); });
      s.once('error', () => { s.destroy(); res(false); });
    });
    if (ok) return;
    await delay(150);
  }
  throw new Error(`Port 127.0.0.1:${port} did not open within ${timeoutMs} ms`);
}

async function waitMatlabReady(timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${BASE_URL}/api/status`);
      if (r.ok) {
        const st = await r.json();
        if (st.matlab === 'ready') return st;
        if (st.matlab === 'unavailable' || st.matlab === 'off') {
          throw new Error(`MATLAB not ready: ${st.matlab}`);
        }
      }
    } catch (e) {
      if (String(e.message || '').startsWith('MATLAB not ready')) throw e;
    }
    await delay(800);
  }
  throw new Error('Timed out waiting for MATLAB ready');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve: res, reject: rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message));
        else res(m.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'Eval error');
    return r.result ? r.result.value : undefined;
  }
  async waitFor(expr, timeoutMs = 25000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const v = await this.eval(expr);
        if (v) return v;
      } catch { /* navigating */ }
      await delay(140);
    }
    throw new Error(`waitFor timeout: ${expr}`);
  }
}

async function freshNavigate(cdp, url) {
  await cdp.send('Page.navigate', { url: 'about:blank' });
  await cdp.waitFor('location.href === "about:blank"', 8000);
  await cdp.send('Page.navigate', { url });
}

// Rule 2.1 & 2.2: assert no open dialog, toast, help bubble, progress, stop button, pending/busy, comparison line, or address
async function assertCleanState(cdp, filename) {
  await cdp.eval(`(() => {
    if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
  })()`);
  const issues = await cdp.eval(`(() => {
    const bad = [];
    const vis = (el) => {
      if (!el || el.hidden) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    if (document.querySelector('dialog[open]')) bad.push('dialog[open] is visible');
    const toast = document.getElementById('toast');
    if (vis(toast)) bad.push('toast is visible: ' + toast.textContent);
    for (const h of document.querySelectorAll('.sim-help')) {
      if (vis(h)) bad.push('help bubble .sim-help is visible');
    }
    for (const p of document.querySelectorAll('[data-pending="true"]')) {
      if (vis(p)) bad.push('element has data-pending=true');
    }
    for (const b of document.querySelectorAll('.sim-busy')) {
      if (vis(b) && (b.textContent || '').trim()) bad.push('busy indicator visible: ' + b.textContent.trim());
    }
    for (const pr of document.querySelectorAll('progress')) {
      if (vis(pr)) bad.push('progress bar is visible');
    }
    for (const btn of document.querySelectorAll('button')) {
      if (vis(btn) && btn.textContent.trim() === 'Dừng') bad.push('sweep stop button Dừng is visible');
    }
    const mainTxt = (document.querySelector('.sim-main')?.innerText || document.body.innerText || '');
    if (mainTxt.includes('So với lần trước')) bad.push('comparison line "So với lần trước" is visible');
    if (/127\\.0\\.0\\.1|localhost:\\d|\\.ts\\.net|C:\\\\Users/i.test(mainTxt)) bad.push('address/host/path text leaked in visible DOM');
    return bad;
  })()`);
  if (issues.length > 0) {
    throw new Error(`[${filename}] Clean-state rule 2.1/2.2 failed: ${issues.join('; ')}`);
  }
}

// Rule 2.5: place numbered badges strictly without overlapping ANY visible text, input, select, button, canvas, svg, or other badge
async function placeMarkersStrict(cdp, filename, clip, specs) {
  const placed = await cdp.eval(`(() => {
    document.getElementById('__hd-markers')?.remove();
    const clip = ${JSON.stringify(clip)};
    const specs = ${JSON.stringify(specs)};
    const B = 22; // badge diameter px
    const MARGIN = 4; // Rule 2.5: at least 4 px clear of every text, swatch, and control border

    const isVisibleEl = (el) => {
      if (!el || el.nodeType !== 1) return false;
      if (el.closest('[hidden], .sd-sr-only, #__hd-markers')) return false;
      const det = el.closest('details');
      if (det && det !== el && !det.open && !el.closest('summary')) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0.5 && r.height > 0.5;
    };

    const toAbs = (r) => ({
      left: r.left + window.scrollX,
      top: r.top + window.scrollY,
      right: r.right + window.scrollX,
      bottom: r.bottom + window.scrollY,
      width: r.width,
      height: r.height,
    });

    const inClip = (r) =>
      r.right >= clip.x - 10 && r.left <= clip.x + clip.width + 10 &&
      r.bottom >= clip.y - 10 && r.top <= clip.y + clip.height + 10;

    // Collect all obstacles inside/near clip: text rects (TreeWalker + Range.getClientRects) + controls/canvases/svgs
    const obstacles = [];
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let tn;
    while ((tn = tw.nextNode())) {
      if (!tn.nodeValue || !tn.nodeValue.trim()) continue;
      const par = tn.parentElement;
      if (!isVisibleEl(par)) continue;
      range.selectNodeContents(tn);
      for (const cr of range.getClientRects()) {
        if (cr.width < 1 || cr.height < 1) continue;
        const ar = toAbs(cr);
        if (inClip(ar)) obstacles.push({ ...ar, tag: 'text:' + tn.nodeValue.trim().slice(0, 18) });
      }
    }
    for (const el of document.querySelectorAll('input, select, button, canvas, svg, sub, sup, .sd-swatch, .sd-legend-item, .sd-title')) {
      if (!isVisibleEl(el)) continue;
      const ar = toAbs(el.getBoundingClientRect());
      if (inClip(ar)) obstacles.push({ ...ar, tag: el.tagName + ':' + (el.textContent || '').trim().slice(0, 14) });
    }
    // Rule (B): forbid placing any badge in the narrow gutter between .sim-side and .sim-main on desktop
    const sideEl = document.querySelector('.sim-side');
    const mainEl = document.querySelector('.sim-main');
    if (sideEl && mainEl && isVisibleEl(sideEl) && isVisibleEl(mainEl)) {
      const sr = toAbs(sideEl.getBoundingClientRect());
      const mr = toAbs(mainEl.getBoundingClientRect());
      if (mr.left >= sr.right - 4) {
        obstacles.push({
          left: sr.right - 2,
          right: mr.left + 2,
          top: Math.min(sr.top, mr.top) - 40,
          bottom: Math.max(sr.bottom, mr.bottom) + 40,
          tag: 'side-main-gutter',
        });
      }
    }

    const overlaps = (x, y) => {
      if (x < clip.x + 2 || y < clip.y + 2 || x + B > clip.x + clip.width - 2 || y + B > clip.y + clip.height - 2) {
        return 'out-of-clip';
      }
      const bx0 = x - MARGIN, by0 = y - MARGIN, bx1 = x + B + MARGIN, by1 = y + B + MARGIN;
      for (const ob of obstacles) {
        if (bx0 < ob.right && bx1 > ob.left && by0 < ob.bottom && by1 > ob.top) return ob.tag || 'ob';
      }
      return '';
    };

    const findEl = (sp) => {
      if (sp.textMatch) {
        const list = [...document.querySelectorAll(sp.selector)].filter(isVisibleEl);
        const rx = new RegExp(sp.textMatch, 'i');
        return list.find((e) => rx.test(e.textContent || '')) || null;
      }
      const list = [...document.querySelectorAll(sp.selector)].filter(isVisibleEl);
      return sp.index !== undefined ? list[sp.index] || null : list[0] || null;
    };

    const firstTextRectOf = (el) => {
      // Merge ALL text rects on the first visual line of el (including <sub>/<sup> inside headings)
      const tw2 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const rg2 = document.createRange();
      let lineBox = null;
      let n;
      while ((n = tw2.nextNode())) {
        if (!n.nodeValue || !n.nodeValue.trim()) continue;
        if (!isVisibleEl(n.parentElement)) continue;
        rg2.selectNodeContents(n);
        for (const cr of rg2.getClientRects()) {
          if (cr.width < 1 || cr.height < 1) continue;
          const ar = toAbs(cr);
          if (!lineBox) {
            lineBox = { ...ar };
          } else if (Math.abs((ar.top + ar.bottom) / 2 - (lineBox.top + lineBox.bottom) / 2) <= 12) {
            lineBox.left = Math.min(lineBox.left, ar.left);
            lineBox.top = Math.min(lineBox.top, ar.top);
            lineBox.right = Math.max(lineBox.right, ar.right);
            lineBox.bottom = Math.max(lineBox.bottom, ar.bottom);
            lineBox.width = lineBox.right - lineBox.left;
            lineBox.height = lineBox.bottom - lineBox.top;
          } else {
            return lineBox;
          }
        }
      }
      return lineBox;
    };

    const root = document.createElement('div');
    root.id = '__hd-markers';
    root.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:0;pointer-events:none;z-index:99999;';
    document.body.appendChild(root);

    const results = [];
    for (const sp of specs) {
      const el = findEl(sp);
      if (!el) return { error: 'Element not found for marker #' + sp.num + ' (' + sp.selector + ')' };
      const r = toAbs(el.getBoundingClientRect());
      const ft = firstTextRectOf(el);
      const pref = sp.prefer || 'left';

      const baseCandidates = [];
      const add = (x, y) => baseCandidates.push([Math.round(x), Math.round(y)]);

      // Order candidates by preference
      const leftPts = [
        [r.left - B - 6, r.top + 1],
        [r.left - B - 6, r.top + (r.height - B) / 2],
        [r.left - B - 4, r.top - 4],
      ];
      const rightTextPts = ft
        ? [
            [ft.right + 8, ft.top + (ft.height - B) / 2],
            [ft.right + 12, ft.top + (ft.height - B) / 2],
            [ft.left - B - 6, ft.top + (ft.height - B) / 2],
          ]
        : [];
      const abovePts = [
        [r.left, r.top - B - 4],
        [r.left, r.top - B - 10],
        [r.left + (r.width - B) / 2, r.top - B - 4],
        [r.left + (r.width - B) / 2, r.top - B - 10],
        [r.right - B, r.top - B - 4],
        [r.left + 8, r.top - B - 6],
      ];
      const belowPts = [
        [r.left, r.bottom + 4],
        [r.left + (r.width - B) / 2, r.bottom + 4],
        [r.right - B, r.bottom + 4],
      ];
      const rightPts = [
        [r.right + 6, r.top + (r.height - B) / 2],
        [r.right + 6, r.top + 1],
        [r.right - B - 4, r.top + 4],
      ];

      const groups =
        pref === 'rightText'
          ? [rightTextPts, leftPts, abovePts, rightPts, belowPts]
          : pref === 'above'
            ? [abovePts, leftPts, rightTextPts, rightPts, belowPts]
            : pref === 'below'
              ? [belowPts, abovePts, leftPts, rightPts, rightTextPts]
              : pref === 'right'
                ? [rightPts, rightTextPts, abovePts, leftPts, belowPts]
                : [leftPts, rightTextPts, abovePts, rightPts, belowPts];

      for (const g of groups) for (const [x, y] of g) add(x, y);

      // Add small local nudges around primary candidates
      const expanded = [];
      for (const [bx, by] of baseCandidates) {
        expanded.push([bx, by]);
        for (const [dx, dy] of [[0, -6], [0, 6], [-6, 0], [6, 0], [-10, -4], [10, -4], [0, -12], [0, 12]]) {
          expanded.push([bx + dx, by + dy]);
        }
      }

      let chosen = null;
      let firstReason = '';
      for (const [cx, cy] of expanded) {
        const why = overlaps(cx, cy);
        if (!why) {
          chosen = { x: cx, y: cy };
          break;
        }
        if (!firstReason) firstReason = why + '@(' + cx + ',' + cy + ')';
      }
      if (!chosen) {
        return {
          error:
            'No overlap-free spot for marker #' + sp.num +
            ' (' + sp.selector + ') firstWhy=' + firstReason +
            ' inside clip ' + JSON.stringify(clip) +
            ' target=' + JSON.stringify({ l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }),
        };
      }

      obstacles.push({ left: chosen.x, top: chosen.y, right: chosen.x + B, bottom: chosen.y + B });
      const badge = document.createElement('div');
      badge.textContent = String(sp.num);
      badge.style.cssText = [
        'position:absolute',
        'left:' + chosen.x + 'px',
        'top:' + chosen.y + 'px',
        'width:' + B + 'px',
        'height:' + B + 'px',
        'border-radius:50%',
        'background:#b91c1c',
        'color:#ffffff',
        'border:2px solid #ffffff',
        'box-shadow:0 1px 5px rgba(0,0,0,0.35)',
        'font:700 13px/18px "Segoe UI",system-ui,sans-serif',
        'text-align:center',
        'box-sizing:border-box',
      ].join(';');
      root.appendChild(badge);
      results.push({ num: sp.num, x: chosen.x, y: chosen.y });
    }
    return { ok: true, results };
  })()`);

  if (!placed || !placed.ok) {
    throw new Error(`[${filename}] Marker placement failed (rule 2.5): ${placed?.error || 'unknown error'}`);
  }
  return placed.results;
}

async function clearMarkers(cdp) {
  await cdp.eval(`document.getElementById('__hd-markers')?.remove()`);
}

// Rule 2.4: check every clip edge against all visible text, controls, canvases, and bordered boxes;
// adjust edges cleanly (prefer inward, never exceed maxH), then assert zero crossings.
async function cleanAndVerifyClip(cdp, filename, rawClip, { maxH = 1300, ignoreOpenDetails = false } = {}) {
  const res = await cdp.eval(`(() => {
    const clip = { ...${JSON.stringify(rawClip)} };
    const maxH = ${maxH};
    const ignoreOpenDetails = ${ignoreOpenDetails};
    const isVisibleEl = (el) => {
      if (!el || el.nodeType !== 1) return false;
      if (el.closest('[hidden], .sd-sr-only, #__hd-markers')) return false;
      const det = el.closest('details');
      if (det && det !== el && !det.open && !el.closest('summary')) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const toAbs = (r) => ({
      left: r.left + window.scrollX,
      top: r.top + window.scrollY,
      right: r.right + window.scrollX,
      bottom: r.bottom + window.scrollY,
      width: r.width,
      height: r.height,
    });
    const items = [];
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let tn;
    while ((tn = tw.nextNode())) {
      if (!tn.nodeValue || !tn.nodeValue.trim()) continue;
      if (!isVisibleEl(tn.parentElement)) continue;
      range.selectNodeContents(tn);
      for (const cr of range.getClientRects()) {
        if (cr.width < 1 || cr.height < 1) continue;
        items.push({ ...toAbs(cr), tag: 'text:' + tn.nodeValue.trim().slice(0, 20) });
      }
    }
    const sel = ignoreOpenDetails
      ? 'input, select, button, canvas, svg, .sd-panel, .sim-card, details:not([open]), .sim-real-box, .sim-offsets'
      : 'input, select, button, canvas, svg, .sd-panel, .sim-card, details, .sim-real-box, .sim-offsets';
    for (const el of document.querySelectorAll(sel)) {
      if (!isVisibleEl(el)) continue;
      items.push({ ...toAbs(el.getBoundingClientRect()), tag: el.tagName + (el.className ? '.' + String(el.className).split(' ')[0] : '') });
    }

    const findCrossings = () => {
      const cL = clip.x, cT = clip.y, cR = clip.x + clip.width, cB = clip.y + clip.height;
      const out = [];
      for (const it of items) {
        const hOver = it.right > cL + 1 && it.left < cR - 1;
        const vOver = it.bottom > cT + 1 && it.top < cB - 1;
        if (hOver && it.top < cT - 1 && it.bottom > cT + 1) {
          out.push({ edge: 'top', it, insideFrac: (it.bottom - cT) / it.height });
        }
        if (hOver && it.top < cB - 1 && it.bottom > cB + 1) {
          out.push({ edge: 'bottom', it, insideFrac: (cB - it.top) / it.height });
        }
        if (vOver && it.left < cL - 1 && it.right > cL + 1) {
          out.push({ edge: 'left', it, insideFrac: (it.right - cL) / it.width });
        }
        if (vOver && it.left < cR - 1 && it.right > cR + 1) {
          out.push({ edge: 'right', it, insideFrac: (cR - it.left) / it.width });
        }
      }
      return out;
    };

    for (let pass = 0; pass < 6; pass++) {
      const cr = findCrossings();
      if (cr.length === 0) break;
      let cL = clip.x, cT = clip.y, cR = clip.x + clip.width, cB = clip.y + clip.height;
      for (const { edge, it, insideFrac } of cr) {
        if (edge === 'top') {
          if (insideFrac < 0.5) cT = Math.max(cT, Math.ceil(it.bottom + 2));
          else cT = Math.min(cT, Math.max(0, Math.floor(it.top - 4)));
        } else if (edge === 'bottom') {
          const wouldExceed = Math.ceil(it.bottom + 4) - cT > maxH;
          if (insideFrac < 0.5 || wouldExceed) cB = Math.min(cB, Math.floor(it.top - 2));
          else cB = Math.max(cB, Math.ceil(it.bottom + 4));
        } else if (edge === 'left') {
          if (insideFrac < 0.5) cL = Math.max(cL, Math.ceil(it.right + 2));
          else cL = Math.min(cL, Math.max(0, Math.floor(it.left - 4)));
        } else if (edge === 'right') {
          if (insideFrac < 0.5) cR = Math.min(cR, Math.floor(it.left - 2));
          else cR = Math.max(cR, Math.ceil(it.right + 4));
        }
      }
      clip.x = Math.max(0, Math.floor(cL));
      clip.y = Math.max(0, Math.floor(cT));
      clip.width = Math.max(120, Math.ceil(cR - clip.x));
      clip.height = Math.max(120, Math.ceil(cB - clip.y));
    }

    if (clip.height > maxH) {
      return { ok: false, clip, rem: ['height:' + clip.height + '>' + maxH] };
    }
    const rem = findCrossings();
    if (rem.length > 0) {
      return { ok: false, clip, rem: rem.slice(0, 6).map((x) => x.edge + ':' + x.it.tag) };
    }
    return { ok: true, clip };
  })()`);
  if (!res.ok) {
    throw new Error(`[${filename}] Rule 2.4 edge check failed: ${res.rem.join(', ')} (clip=${JSON.stringify(res.clip)})`);
  }
  return res.clip;
}

async function captureWebp(cdp, filename, rawClip, markers, clipOpts = {}) {
  await assertCleanState(cdp, filename);
  const clip = await cleanAndVerifyClip(cdp, filename, rawClip, clipOpts);
  const placed = await placeMarkersStrict(cdp, filename, clip, markers);
  await delay(80);
  let buf = null;
  let usedQ = 80;
  try {
    for (const q of [80, 72, 64, 55]) {
      const res = await cdp.send('Page.captureScreenshot', {
        format: 'webp',
        quality: q,
        clip: { ...clip, scale: 1 },
        captureBeyondViewport: true,
      });
      buf = Buffer.from(res.data, 'base64');
      usedQ = q;
      if (buf.length <= MAX_SINGLE_BYTES) break;
    }
  } finally {
    await clearMarkers(cdp);
  }
  if (!buf || buf.slice(0, 4).toString('ascii') !== 'RIFF' || buf.slice(8, 12).toString('ascii') !== 'WEBP') {
    throw new Error(`${filename}: invalid WebP header`);
  }
  if (buf.length > MAX_SINGLE_BYTES) {
    throw new Error(`${filename}: ${buf.length} bytes exceeds 150 KB limit`);
  }
  writeFileSync(join(OUT_DIR, filename), buf);
  const posSummary = placed.map((p) => `#${p.num}@(${p.x},${p.y})`).join(' ');
  console.log(`  saved ${filename}: ${(buf.length / 1024).toFixed(1)} KB (q=${usedQ}, ${clip.width}x${clip.height}, ${placed.length} markers: ${posSummary})`);
  return buf.length;
}

// Whole-element union bounding box with padding so badges fit inside and nothing is cut at edges
async function wholeClip(cdp, selectors, { padL = 32, padR = 16, padT = 28, padB = 18 } = {}) {
  return cdp.eval(`(() => {
    const sels = ${JSON.stringify(selectors)};
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of sels) {
      for (const el of document.querySelectorAll(s)) {
        if (el.closest('[hidden]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        minX = Math.min(minX, r.left + window.scrollX);
        minY = Math.min(minY, r.top + window.scrollY);
        maxX = Math.max(maxX, r.right + window.scrollX);
        maxY = Math.max(maxY, r.bottom + window.scrollY);
      }
    }
    const x = Math.max(0, Math.floor(minX - ${padL}));
    const y = Math.max(0, Math.floor(minY - ${padT}));
    const maxW = Math.max(document.documentElement.scrollWidth, window.innerWidth);
    const width = Math.min(maxW - x, Math.ceil(maxX - minX + ${padL + padR}));
    const height = Math.ceil(maxY - minY + ${padT + padB});
    return { x, y, width: Math.max(200, width), height: Math.max(150, height) };
  })()`);
}

// Helper to fold/open details groups in .sim-side so left column never gets cut mid-group
async function setGroupsOpen(cdp, openRegexes) {
  await cdp.eval(`(() => {
    const regs = ${JSON.stringify(openRegexes)}.map((s) => new RegExp(s, 'i'));
    for (const d of document.querySelectorAll('.sim-side details')) {
      const sum = d.querySelector('summary')?.textContent || '';
      d.open = regs.some((rx) => rx.test(sum));
    }
  })()`);
  await delay(120);
}

mkdirSync(OUT_DIR, { recursive: true });
const profDir = mkdtempSync(join(tmpdir(), 'insgps_chup_hd7_'));

const server = spawn(PYTHON_EXE, [join(PROJECT_ROOT, 'web', 'server.py')], {
  cwd: PROJECT_ROOT,
  env: { ...process.env, INSGPS_WEB_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let edge;
let totalBytes = 0;

try {
  console.log(`Starting local test server on 127.0.0.1:${PORT} with live MATLAB...`);
  await waitPort(PORT, 20000);
  const st = await waitMatlabReady(120000);
  console.log(`Server ready (matlab=${st.matlab}, solver3d=${st.solver3d}, real=${st.real})`);

  edge = spawn(
    EDGE_EXE,
    [
      '--headless=new',
      '--disable-gpu',
      '--do-not-de-elevate',
      `--remote-debugging-port=${EDGE_PORT}`,
      `--user-data-dir=${profDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  await waitPort(EDGE_PORT, 15000);
  const targets = await fetch(`http://127.0.0.1:${EDGE_PORT}/json/list`).then((r) => r.json());
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  const setDesktop = async () => {
    await cdp.send('Emulation.setScrollbarsHidden', { hidden: false });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1400, deviceScaleFactor: 1, mobile: false });
  };
  const setMobile = async () => {
    await cdp.send('Emulation.setScrollbarsHidden', { hidden: true });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 2200, deviceScaleFactor: 1, mobile: false });
  };

  // =========================================================================
  // 01. Tong quan 2D (1440 px, 9 markers)
  // =========================================================================
  await setDesktop();
  await freshNavigate(cdp, `${BASE_URL}/mo-phong`);
  await cdp.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.querySelectorAll('.sd-charts-grid canvas').length >= 6`);
  await setGroupsOpen(cdp, ['^Đường đi']);
  await delay(250);
  const clip01 = await wholeClip(cdp, ['.sim-top', '.sim-side', '.sim-views', '.sim-playback', '.sim-cards', '.sim-actions', '.sim-experiments'], { padL: 34, padR: 20, padT: 8, padB: 10 });
  totalBytes += await captureWebp(cdp, '01-tong-quan-2d.webp', clip01, [
    { num: 1, selector: '.sim-mode a:last-child', prefer: 'right' },
    { num: 2, selector: '.sim-guide', prefer: 'rightText' },
    { num: 3, selector: '.sim-side', prefer: 'left' },
    { num: 4, selector: '.sim-map .sd-title', prefer: 'rightText' },
    { num: 5, selector: '.sim-space .sd-title', prefer: 'rightText' },
    { num: 6, selector: '.sim-playback select', prefer: 'above' },
    { num: 7, selector: '.sim-cards .sim-card', index: 0, prefer: 'rightText' },
    { num: 8, selector: '.sim-actions button:last-child', prefer: 'right' },
    { num: 9, selector: '.sim-experiments', prefer: 'rightText' },
  ]);

  // =========================================================================
  // 02. Dieu khien & phat lai (1440 px, 9 markers, NO open dialog / NO address)
  // =========================================================================
  await freshNavigate(cdp, `${BASE_URL}/mo-phong`);
  await cdp.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false'`);
  await setGroupsOpen(cdp, ['^Đường đi']);
  await cdp.eval(`(() => {
    const pb = document.querySelector('.sim-playback');
    if (pb) pb.style.marginTop = '26px';
    const a = document.querySelector('.sim-actions');
    if (a) a.style.marginTop = '28px';
  })()`);
  await delay(200);
  const clip02 = await wholeClip(cdp, ['.sim-side', '.sim-views', '.sim-playback', '.sim-cards', '.sim-actions'], { padL: 34, padR: 20, padT: 8, padB: 8 });
  totalBytes += await captureWebp(cdp, '02-dieu-khien-va-phat-lai.webp', clip02, [
    { num: 1, selector: '.sim-side button', textMatch: 'Về mặc định', prefer: 'left' },
    { num: 2, selector: '.sim-param', index: 1, prefer: 'left' },
    { num: 3, selector: '.sim-ask', index: 1, prefer: 'above' },
    { num: 4, selector: '.sim-playback button', prefer: 'above' },
    { num: 5, selector: '.sim-playback select', prefer: 'above' },
    { num: 6, selector: '.sim-actions button', textMatch: 'Ghim', prefer: 'above' },
    { num: 7, selector: '.sim-actions button', textMatch: 'MATLAB', prefer: 'above' },
    { num: 8, selector: '.sim-actions button', textMatch: 'Tải dữ liệu', prefer: 'above' },
    { num: 9, selector: '.sim-actions button', textMatch: 'Chép đường dẫn', prefer: 'above' },
  ]);

  // =========================================================================
  // 03. Loi & khac phuc 2D (fresh load via URL query -> zero "So với lần trước", <= 1300 px, clean bottom on both columns)
  // =========================================================================
  await freshNavigate(cdp, `${BASE_URL}/mo-phong?${TAT_CA_QUERY}`);
  await cdp.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.querySelector('.sim-offsets')?.textContent?.includes('15.0')`, 30000);
  await setGroupsOpen(cdp, ['Tình huống khó']);
  await cdp.eval(`(() => {
    const c = document.querySelector('.sim-cards');
    if (c) c.style.marginTop = '28px';
    const exp = document.querySelector('.sim-experiments');
    if (exp) exp.style.marginTop = '140px';
    const params = [...document.querySelectorAll('.sim-side details[open] .sim-param')];
    const remedy = params.find((p) => /ước lượng độ lệch/i.test(p.textContent || ''));
    const matGps = [...document.querySelectorAll('.sim-side details[open] *')].find(
      (e) => e.children.length === 0 && e.textContent.trim() === 'Mất GPS',
    );
    if (matGps) {
      const box = matGps.closest('.sim-sub, section, div') || matGps;
      box.style.marginTop = '56px';
    } else if (remedy && remedy.nextElementSibling) {
      remedy.nextElementSibling.style.marginTop = '56px';
    }
  })()`);
  await delay(250);
  // End in clean white space on BOTH columns: below Chữa: ước lượng độ lệch IMU (above Mất GPS) & below .sim-actions (above Thử những điều này)
  const clip03 = await cdp.eval(`(() => {
    const side = document.querySelector('.sim-side');
    const views = document.querySelector('.sim-views');
    const act = document.querySelector('.sim-actions');
    const params = [...document.querySelectorAll('.sim-side details[open] .sim-param')];
    const remedy = params.find((p) => /ước lượng độ lệch/i.test(p.textContent || ''));
    const sr = side.getBoundingClientRect();
    const vr = views.getBoundingClientRect();
    const minX = Math.min(sr.left, vr.left) + window.scrollX;
    const minY = Math.min(sr.top, vr.top) + window.scrollY;
    const maxX = Math.max(sr.right, vr.right) + window.scrollX;
    const remB = remedy ? remedy.getBoundingClientRect().bottom + window.scrollY : 0;
    const actB = act ? act.getBoundingClientRect().bottom + window.scrollY : 0;
    const maxY = Math.max(remB, actB) + 8;
    const x = Math.max(0, Math.floor(minX - 34));
    const y = Math.max(0, Math.floor(minY - 6));
    return { x, y, width: Math.ceil(maxX - x + 20), height: Math.ceil(maxY - y) };
  })()`);
  totalBytes += await captureWebp(cdp, '03-loi-va-khac-phuc-2d.webp', clip03, [
    { num: 1, selector: '.sim-side details[open] summary', prefer: 'left' },
    { num: 2, selector: '.sim-side details[open] .sim-param', textMatch: 'ước lượng độ lệch', prefer: 'left' },
    { num: 3, selector: '.sim-map .sd-title', prefer: 'rightText' },
    { num: 4, selector: '.sim-cards .sim-card', index: 0, prefer: 'rightText' },
    { num: 5, selector: '.sim-offsets', prefer: 'rightText' },
  ], { maxH: 1300, ignoreOpenDetails: true });

  // =========================================================================
  // 04. Bieu do 2D (Charts 1..6 whole, 6 markers — padL/padT <= gap so no sliver of left panel or buttons above)
  // =========================================================================
  await freshNavigate(cdp, `${BASE_URL}/mo-phong`);
  await cdp.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.querySelectorAll('.sd-charts-grid .sd-panel').length >= 6`);
  await cdp.eval(`(() => {
    const panels = document.querySelectorAll('.sd-charts-grid .sd-panel');
    for (const idx of [1, 4]) {
      const rd = panels[idx]?.querySelector('.sd-readout');
      if (rd) rd.style.marginLeft = '34px';
    }
  })()`);
  await delay(200);
  const clip04 = await wholeClip(cdp, ['.sd-charts-grid'], { padL: 6, padR: 8, padT: 6, padB: 8 });
  totalBytes += await captureWebp(cdp, '04-bieu-do-2d.webp', clip04, [
    { num: 1, selector: '.sd-charts-grid .sd-panel .sd-title', index: 0, prefer: 'rightText' },
    { num: 2, selector: '.sd-charts-grid .sd-panel .sd-title', index: 1, prefer: 'rightText' },
    { num: 3, selector: '.sd-charts-grid .sd-panel .sd-title', index: 2, prefer: 'rightText' },
    { num: 4, selector: '.sd-charts-grid .sd-panel .sd-title', index: 3, prefer: 'rightText' },
    { num: 5, selector: '.sd-charts-grid .sd-panel .sd-title', index: 4, prefer: 'rightText' },
    { num: 6, selector: '.sd-charts-grid .sd-panel .sd-title', index: 5, prefer: 'rightText' },
  ]);

  // =========================================================================
  // 05. Quet nhieu 2D (Chart 6 — wait until sweep is 100% FINISHED, 5 markers)
  // =========================================================================
  await cdp.eval(`(() => {
    const p = document.querySelectorAll('.sd-charts-grid .sd-panel')[5];
    const sels = p.querySelectorAll('select');
    if (sels[1] && sels[1].options.length > 0) {
      sels[1].selectedIndex = 0; // smallest runs-per-level (10)
      sels[1].dispatchEvent(new Event('change', { bubbles: true }));
    }
    const btn = [...p.querySelectorAll('button')].find((b) => /Tính đường sai số/i.test(b.textContent || ''));
    if (btn) btn.click();
  })()`);
  await cdp.waitFor(`(() => {
    const p = document.querySelectorAll('.sd-charts-grid .sd-panel')[5];
    if (!p) return false;
    const vis = (el) => el && !el.hidden && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
    const stopBtn = [...p.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Dừng' && vis(b));
    const prog = [...p.querySelectorAll('progress')].find(vis);
    const rd = p.querySelector('.sd-readout')?.textContent || '';
    return !stopBtn && !prog && rd.includes('mức') && !rd.includes('Chưa') && !rd.includes('Đang');
  })()`, 90000);
  await delay(350);
  await cdp.eval(`(() => {
    const p = document.querySelectorAll('.sd-charts-grid .sd-panel')[5];
    const sel = p?.querySelector('select');
    if (sel?.parentElement) sel.parentElement.style.marginTop = '26px';
  })()`);
  await delay(100);
  const clip05 = await cdp.eval(`(() => {
    const p = document.querySelectorAll('.sd-charts-grid .sd-panel')[5];
    const r = p.getBoundingClientRect();
    return {
      x: Math.max(0, Math.floor(r.left + window.scrollX - 6)),
      y: Math.max(0, Math.floor(r.top + window.scrollY - 6)),
      width: Math.ceil(r.width + 12),
      height: Math.ceil(r.height + 12),
    };
  })()`);
  totalBytes += await captureWebp(cdp, '05-quet-nhieu-2d.webp', clip05, [
    { num: 1, selector: '.sd-charts-grid .sd-panel:last-child select', index: 0, prefer: 'above' },
    { num: 2, selector: '.sd-charts-grid .sd-panel:last-child select', index: 1, prefer: 'right' },
    { num: 3, selector: '.sd-charts-grid .sd-panel:last-child button', textMatch: 'Tính đường sai số', prefer: 'right' },
    { num: 4, selector: '.sd-charts-grid .sd-panel:last-child .sd-title', prefer: 'rightText' },
    { num: 5, selector: '.sd-charts-grid .sd-panel:last-child .sd-readout', prefer: 'rightText' },
  ]);

  // =========================================================================
  // 06. Tab 3D tong quan (S3, 1440 px, 6 markers, <= 1300 px, no unmarked charts or cut bottom)
  // =========================================================================
  await freshNavigate(cdp, `${BASE_URL}/mo-phong?view=3d&sample=S3`);
  await cdp.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.querySelectorAll('.sd-charts-grid canvas').length >= 5`, 25000);
  await setGroupsOpen(cdp, []);
  await delay(300);
  const clip06 = await wholeClip(cdp, ['.sim-top', '.sim-side', '.sim-views', '.sim-playback', '.sim-cards3d', '.sim-actions'], { padL: 34, padR: 20, padT: 8, padB: 8 });
  totalBytes += await captureWebp(cdp, '06-tab-3d-tong-quan.webp', clip06, [
    { num: 1, selector: '.sim-sets', prefer: 'rightText' },
    { num: 2, selector: '.sim-controls', prefer: 'left' },
    { num: 3, selector: '.sim-views .sd-panel .sd-title', index: 0, prefer: 'rightText' },
    { num: 4, selector: '.sim-views .sd-panel .sd-btn-group', index: 0, prefer: 'right' },
    { num: 5, selector: '.sim-views .sd-panel .sd-title', index: 1, prefer: 'rightText' },
    { num: 6, selector: '.sim-cards3d .sim-card', index: 0, prefer: 'rightText' },
  ], { maxH: 1300 });

  // =========================================================================
  // 07. Tab 3D bieu do (Charts 1..5 on S3, 5 markers — give Chart 1 & 5 title-readout gap for clean badges)
  // =========================================================================
  await cdp.eval(`(() => {
    const panels = document.querySelectorAll('.sd-charts-grid .sd-panel');
    for (const idx of [0, 4]) {
      const rd = panels[idx]?.querySelector('.sd-readout');
      if (rd) rd.style.marginLeft = '32px';
    }
  })()`);
  await delay(100);
  const clip07 = await wholeClip(cdp, ['.sd-charts-grid'], { padL: 6, padR: 8, padT: 6, padB: 8 });
  totalBytes += await captureWebp(cdp, '07-tab-3d-bieu-do.webp', clip07, [
    { num: 1, selector: '.sd-charts-grid .sd-panel .sd-title', index: 0, prefer: 'rightText' },
    { num: 2, selector: '.sd-charts-grid .sd-panel .sd-title', index: 1, prefer: 'rightText' },
    { num: 3, selector: '.sd-charts-grid .sd-panel .sd-title', index: 2, prefer: 'rightText' },
    { num: 4, selector: '.sd-charts-grid .sd-panel .sd-title', index: 3, prefer: 'rightText' },
    { num: 5, selector: '.sd-charts-grid .sd-panel .sd-title', index: 4, prefer: 'rightText' },
  ], { maxH: 1300 });

  // =========================================================================
  // 08. Tab du lieu that (KITTI, start_s=0, 1440 px, 7 markers, whole button row & k=20 button visible)
  // =========================================================================
  await freshNavigate(cdp, `${BASE_URL}/mo-phong?view=real`);
  await cdp.waitFor(`document.querySelector('.sim-real-box') && document.querySelector('.sim-cards')?.dataset?.pending === 'false'`, 30000);
  await setGroupsOpen(cdp, ['Đoạn dữ liệu', '^GPS']);
  await cdp.eval(`(() => {
    const c = document.querySelector('.sim-cards');
    if (c) c.style.marginTop = '26px';
    const a = document.querySelector('.sim-actions');
    if (a) a.style.marginTop = '34px';
  })()`);
  await delay(250);
  const clip08 = await wholeClip(cdp, ['.sim-real-box', '.sim-side', '.sim-views', '.sim-playback', '.sim-cards', '.sim-actions'], { padL: 34, padR: 20, padT: 8, padB: 8 });
  totalBytes += await captureWebp(cdp, '08-tab-du-lieu-that.webp', clip08, [
    { num: 1, selector: '.sim-real-box', prefer: 'right' },
    { num: 2, selector: '.sim-side details', textMatch: 'Đoạn dữ liệu', prefer: 'left' },
    { num: 3, selector: '.sim-side details', textMatch: '^GPS', prefer: 'left' },
    { num: 4, selector: '.sim-side button', textMatch: '20', prefer: 'left' },
    { num: 5, selector: '.sim-map .sd-title', prefer: 'rightText' },
    { num: 6, selector: '.sim-cards .sim-card', index: 0, prefer: 'rightText' },
    { num: 7, selector: '.sim-actions button', textMatch: 'Tải ước lượng', prefer: 'above' },
  ]);

  // =========================================================================
  // 09. Dien thoai 2D (390 px, 4 markers, whole cards included, no h1 sliver at top)
  // =========================================================================
  await setMobile();
  await freshNavigate(cdp, `${BASE_URL}/mo-phong`);
  await cdp.waitFor(`document.querySelector('.sim-cards')?.dataset?.pending === 'false' && document.querySelectorAll('.sim-map canvas').length >= 1`, 20000);
  await delay(350);
  await cdp.eval(`(() => {
    const t = document.querySelector('.sim-tabs');
    if (t) t.style.marginTop = '32px';
    const c = document.querySelector('.sim-cards');
    if (c) c.style.marginBottom = '48px';
  })()`);
  await delay(100);
  const clip09 = await wholeClip(cdp, ['.sim-top', '.sim-side', '.sim-tabs', '.sim-views', '.sim-playback', '.sim-cards'], { padL: 6, padR: 6, padT: 6, padB: 28 });
  totalBytes += await captureWebp(cdp, '09-dien-thoai-2d.webp', clip09, [
    { num: 1, selector: '.sim-mode a:last-child', prefer: 'right' },
    { num: 2, selector: '.sim-side details', index: 0, prefer: 'rightText' },
    { num: 3, selector: '.sim-tabs button', index: 0, prefer: 'above' },
    { num: 4, selector: '.sim-cards .sim-card', index: 0, prefer: 'rightText' },
  ], { maxH: 1650 });

  // =========================================================================
  // 10. Dien thoai 3D (390 px, 3 markers, whole 3D view + full 2-line caption at bottom)
  // =========================================================================
  await freshNavigate(cdp, `${BASE_URL}/mo-phong?view=3d&sample=S3`);
  await cdp.waitFor(`document.querySelector('.sim-cards3d')?.dataset?.pending === 'false' && document.querySelectorAll('.sim-cards3d .sim-card').length >= 4 && document.querySelectorAll('.sd-charts-grid canvas').length >= 5`, 25000);
  await cdp.eval(`(() => {
    const p = document.querySelector('.sim-views > div:first-child .sd-panel');
    if (p) p.style.marginBottom = '48px';
  })()`);
  await delay(600);
  const clip10 = await wholeClip(cdp, ['.sim-sets', '.sim-side', '.sim-views > div:first-child .sd-panel', '.sim-views > div:first-child .sd-note'], { padL: 6, padR: 6, padT: 6, padB: 28 });
  totalBytes += await captureWebp(cdp, '10-dien-thoai-3d.webp', clip10, [
    { num: 1, selector: '.sim-sets', prefer: 'rightText' },
    { num: 2, selector: '.sim-side details', index: 0, prefer: 'rightText' },
    { num: 3, selector: '.sim-views > div:first-child .sd-panel .sd-title', prefer: 'rightText' },
  ], { maxH: 1600 });

  if (totalBytes > MAX_TOTAL_BYTES) {
    throw new Error(`Total WebP size ${totalBytes} exceeds 2.5 MB limit`);
  }
  console.log(`ALL 10 Stage 7 WebP screenshots saved cleanly! Total = ${(totalBytes / 1024).toFixed(1)} KB (<= 2560 KB).`);
  ws.close();
} finally {
  safeKill(edge);
  safeKill(server);
  if (edge && edge.exitCode === null) await Promise.race([new Promise((r) => edge.once('exit', r)), delay(3000)]);
  if (server.exitCode === null) await Promise.race([new Promise((r) => server.once('exit', r)), delay(4000)]);
  try { rmSync(profDir, { recursive: true, force: true }); } catch { /* Windows Edge profile lock */ }
}
