// Ba khối riêng của trang Documentation: hình bấm thử, mã nguồn và bảng tham số.
import { loadModule } from './net.js';

let cleanups = [];
let page = 0;

// Gọi khi rời trang: dừng mọi hình đang chạy.
export function disposePage() {
  page++;
  for (const stop of cleanups.splice(0)) {
    try { stop(); } catch (err) { console.error(err); }
  }
}

function missing(host, text) {
  const note = document.createElement('p');
  note.className = 'block-missing';
  note.textContent = text;
  host.replaceChildren(note);
}

const cache = new Map();
function getJson(url) {
  if (!cache.has(url)) {
    cache.set(url, fetch(url).then((res) => {
      if (!res.ok) throw new Error(url);
      return res.json();
    }).catch((err) => {
      cache.delete(url);
      throw err;
    }));
  }
  return cache.get(url);
}

async function api(path, body) {
  const { api: call } = await loadModule(new URL('./app.js', import.meta.url).href);
  return call(path, body);
}

export async function mountWidget(host, name, run) {
  const mine = page;
  try {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error(name);
    const mod = await loadModule(new URL(`./docs/${name}.js`, import.meta.url).href);
    await new Promise((r) => requestAnimationFrame(r));
    if (mine !== page) return;
    const stop = await mod.mount(host, { run, api });
    if (typeof stop !== 'function') return;
    if (mine !== page) stop();
    else cleanups.push(stop);
  } catch (err) {
    console.error(err);
    missing(host, 'Hình bấm thử này chưa mở được. Phần còn lại của trang vẫn đọc được.');
  }
}

const MARKER = /^\s*%\s*(>>>|<<<)\s*[a-z-]+\s*$/;

// Chọn các dòng cần hiện từ kết quả của /api/code; target là tên bước hoặc "file:<tên>.m".
export function codeLines(code, target) {
  const step = target.startsWith('file:') ? null : code.steps[target];
  const file = step ? step.file : target.slice('file:'.length);
  const text = code.files[file];
  if (text === undefined) return null;
  const lines = text.replace(/\r/g, '').replace(/\n$/, '').split('\n')
    .map((line, i) => ({ number: i + 1, text: line }))
    .filter((l) => !MARKER.test(l.text) && (!step || (l.number >= step.start && l.number <= step.end)));
  return { file, lines };
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export async function drawCode(host, target) {
  missing(host, 'Đang tải mã nguồn...');
  try {
    const found = codeLines(await getJson('/api/code'), target);
    if (!found) throw new Error(target);
    const { file, lines } = found;
    const pre = el('pre', { tabIndex: 0 }, el('code', {}, ...lines.flatMap((l) => [el('span', { className: 'ln' }, String(l.number)), l.text + '\n'])));
    const range = `dòng ${lines[0].number} đến ${lines.at(-1).number}`;
    host.className = 'code-box';
    host.replaceChildren(el('div', { className: 'code-title' }, `${file}, ${range}`), pre);
  } catch (err) {
    console.error(err);
    missing(host, 'Chưa hiện được đoạn mã này.');
  }
}

export function formatValue(value) {
  if (typeof value !== 'number') return String(value);
  if (value === 0) return '0';
  const digits = Math.min(20, Math.max(0, 3 - Math.floor(Math.log10(Math.abs(value)))));
  const text = value.toFixed(digits);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

export function lineOf(code, file, find) {
  const i = code?.files[file]?.split('\n').findIndex((line) => line.includes(find)) ?? -1;
  return i < 0 ? null : i + 1;
}

function sourceCell(source) {
  if (!source) return 'Nhóm tự chọn';
  const label = source.page ? `${source.label} (${source.page})` : source.label;
  return source.url ? el('a', { href: source.url, target: '_blank', rel: 'noopener' }, label) : label;
}

// Ký hiệu trong parameters.json viết kiểu công thức, hiện giống như trong bài.
export async function drawParams(host, keys, symbolHtml) {
  missing(host, 'Đang tải bảng tham số...');
  try {
    const [all, code] = await Promise.all([getJson('/content/documentation/parameters.json'), getJson('/api/code').catch(() => null)]);
    const rows = keys.map((key) => {
      const p = all.find((item) => item.key === key);
      if (!p) return el('tr', {}, el('td', { colSpan: 5 }, `Chưa có tham số “${key}”.`));
      const line = lineOf(code, p.file, p.find);
      return el('tr', {}, el('td', {}, p.name), el('td', { innerHTML: p.symbol ? symbolHtml(p.symbol) : '' }),
        el('td', {}, `${formatValue(p.value)} ${p.unit}`.trim()),
        el('td', {}, el('code', {}, line ? `${p.file}:${line}` : p.file)),
        el('td', {}, sourceCell(p.source)));
    });
    const head = el('tr', {}, ...['Tham số', 'Ký hiệu', 'Giá trị', 'Trong code', 'Nguồn'].map((t) => el('th', {}, t)));
    host.className = 'table-box';
    host.tabIndex = 0;
    host.replaceChildren(el('table', {}, el('thead', {}, head), el('tbody', {}, ...rows)));
  } catch (err) {
    console.error(err);
    missing(host, 'Chưa hiện được bảng tham số.');
  }
}

// Mã giả lấy từ steps.json của Quickstart, để chỉ có một nguồn.
export function pseudoLines(data, name) {
  const lines = (data?.lines ?? []).filter((l) => name === 'tat-ca' || l.id === name);
  const base = Math.min(...lines.map((l) => l.indent));
  return lines.map((l) => ({ ...l, indent: l.indent - base }));
}

const KEYWORDS = /\b(Function|Procedure|End|For|Each|In|To|If|Then|Else|Do|While|Until|Return|Display|Read|From|Between|And|Or|Not|AND|OR|NOT)\b/;

export async function drawPseudo(host, name) {
  missing(host, 'Đang tải mã giả...');
  try {
    const lines = pseudoLines(await getJson('/content/quickstart/steps.json'), name);
    if (!lines.length) throw new Error(name);
    const rows = lines.map((l) => {
      const row = el('div', { className: l.kind === 'comment' ? 'mg-line mg-comment' : 'mg-line' });
      row.style.setProperty('--indent', l.indent);
      // Tách theo từ khóa: các phần ở vị trí lẻ là từ khóa.
      if (l.kind === 'comment') row.textContent = l.text;
      else row.append(...l.text.split(new RegExp(KEYWORDS, 'g')).map((part, i) => (i % 2 ? el('b', {}, part) : part)));
      return row;
    });
    host.className = 'code-box ma-gia';
    host.replaceChildren(el('div', { className: 'code-title' }, 'Mã giả'), el('div', { className: 'mg-body', tabIndex: 0 }, ...rows));
  } catch (err) {
    console.error(err);
    missing(host, 'Chưa hiện được mã giả.');
  }
}
