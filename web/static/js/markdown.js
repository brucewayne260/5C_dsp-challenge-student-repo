// Đổi Markdown thành phần tử HTML. Phần xử lý chữ được tách riêng để kiểm thử bằng Node.
import { stripDiacritics } from './pages/glossary.js';
import { drawFigure } from './figures.js';
import { mountWidget, drawCode, drawParams, drawPseudo, disposePage } from './blocks.js';
import { toUrl } from './site.js';
export { disposePage };

const context = { run: null, glossary: [], katex: null };
export function setContext(values) { Object.assign(context, values); }

export function slugify(text) {
  return stripDiacritics(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'muc';
}

export function uniqueSlug(text, seen) {
  const base = slugify(text);
  let id = base;
  for (let n = 2; seen.has(id); n++) id = `${base}-${n}`;
  seen.add(id);
  return id;
}

export const NO_DATA = 'chưa có số liệu';

// Bảng kiểm chứng bằng dữ liệu thật: real:grid.<...> hoặc real:<k1|k20>.<looked|clean|partly_seen>.<trường của summary>.
function realValue(real, path) {
  const [first, second, ...rest] = path.split('.');
  if (first === 'grid') return [second, ...rest].reduce((v, key) => (v == null ? undefined : v[key]), real?.grid);
  const group = real?.sets?.[first]?.[second];
  const base = group?.summary && rest[0] in group.summary ? group.summary : group;
  return rest.reduce((v, key) => (v == null ? undefined : v[key]), base);
}

// {{a.b|2}} đọc lượt chạy lưu sẵn; {{fault:<case>.<set>.<field>|2}} đọc bảng thử lỗi; {{real:...|2}} đọc bảng dữ liệu thật (lần tính 1), {{real2:...}} lần tính 2 có thêm trung bình và lớn nhất.
export function fillValues(text, run, fault, real, real2) {
  return text.replace(/\{\{\s*(fault:|real2:|real:)?([\w.]+)\s*(?:\|\s*(\d+)\s*)?\}\}/g, (_, kind, path, digits) => {
    let v;
    if (kind === 'real:') v = realValue(real, path);
    else if (kind === 'real2:') v = realValue(real2, path);
    else {
      v = kind ? fault?.cases : run;
      for (const key of path.split('.')) v = v == null ? undefined : v[key];
    }
    if (typeof v === 'number' && Number.isFinite(v)) return digits === undefined ? String(v) : v.toFixed(Number(digits));
    return typeof v === 'string' ? v : NO_DATA;
  });
}

export function cleanHtml(html) {
  return html
    .replace(/<script\b[\s\S]*?(<\/script\s*>|$)/gi, '')
    .replace(/<[a-z](?:"[^"]*"|'[^']*'|[^'">])*>/gi, (tag) => tag
      .replace(/(\s|\/)on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '$1')
      .replace(/(href|src)\s*=\s*(["']?)\s*javascript:[^"'\s>]*\2/gi, '$1="#"'));
}

// Tách công thức ra trước khi marked đọc, để dấu _ và \ không bị hiểu nhầm.
export function takeMath(text) {
  const math = [];
  const out = text.replace(/(```[\s\S]*?```|`[^`\n]*`)|\$\$([\s\S]+?)\$\$|\$([^$\n]+)\$/g, (all, code, block, inline) => {
    if (code) return code;
    math.push({ tex: (block ?? inline).trim(), block: block !== undefined });
    return `@@MATH${math.length - 1}@@`;
  });
  return { text: out, math };
}

const SYMBOLS = {
  sum: 'Σ', sqrt: '√', cdot: '·', times: '×', approx: '≈', le: '≤', ge: '≥', theta: 'θ', sigma: 'σ',
  Delta: 'Δ', lVert: '‖', rVert: '‖', '|': '‖', quad: '  ', ',': ' ', ';': ' ', ':': ' ', top: 'ᵀ',
};

// Viết công thức thành chữ thường đọc được khi chưa có KaTeX.
export function plainMath(tex) {
  let t = tex;
  const part = (s) => (/^[\w.]+$/.test(s) ? s : `(${s})`);
  const group = '\\{((?:[^{}]|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*)\\}';
  for (let i = 0; i < 4; i++) {
    t = t.replace(new RegExp(`\\\\frac${group}${group}`, 'g'), (_, a, b) => ` ${part(a)} / ${part(b)} `)
      .replace(new RegExp(`\\\\sqrt${group}`, 'g'), '√($1)')
      .replace(new RegExp(`\\\\(?:text|mathrm|mathbf)${group}`, 'g'), '$1');
  }
  return t.replace(/\\([A-Za-z]+|\||,|;|:)/g, (_, name) => SYMBOLS[name] ?? name)
    .replace(/_\{([^{}]*)\}/g, '_$1').replace(/\^\{([^{}]*)\}/g, '^$1')
    .replace(/\^2/g, '²').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function mathHtml({ tex, block }, katex) {
  const cls = block ? 'math-block' : 'math-inline';
  if (katex) return `<span class="${cls}">${katex.renderToString(tex, { displayMode: block, throwOnError: false })}</span>`;
  return `<span class="${cls}">${escapeHtml(plainMath(tex))}</span>`;
}

let tipCount = 0;

export function renderMarkdown(source) {
  const { text, math } = takeMath(fillValues(source, context.run, context.fault, context.real, context.real2));
  let html = cleanHtml(globalThis.marked.parse(text, { gfm: true }));
  html = html.replace(/@@MATH(\d+)@@/g, (_, i) => mathHtml(math[i], context.katex));
  const root = document.createElement('div');
  root.innerHTML = html;

  const seen = new Set();
  for (const h of root.querySelectorAll('h1, h2, h3, h4')) h.id = uniqueSlug(h.textContent, seen);

  for (const code of root.querySelectorAll('code.language-hinh')) {
    const figure = document.createElement('figure');
    code.closest('pre').replaceWith(figure);
    drawFigure(figure, code.textContent.trim(), context.run);
  }

  for (const code of root.querySelectorAll('code.language-tuong-tac, code.language-ma-nguon, code.language-ma-gia, code.language-tham-so')) {
    const host = document.createElement('div');
    code.closest('pre').replaceWith(host);
    const body = code.textContent.trim();
    if (code.classList.contains('language-tuong-tac')) mountWidget(host, body, context.run);
    else if (code.classList.contains('language-ma-nguon')) drawCode(host, body);
    else if (code.classList.contains('language-ma-gia')) drawPseudo(host, body);
    else drawParams(host, body.split(/\s+/), (tex) => mathHtml({ tex, block: false }, context.katex));
  }

  for (const img of root.querySelectorAll('img[src^="/content/img/"]')) {
    const p = img.parentElement;
    img.setAttribute('src', toUrl(img.getAttribute('src')));
    const figure = document.createElement('figure');
    const caption = document.createElement('figcaption');
    caption.textContent = img.alt;
    (p.tagName === 'P' && p.childNodes.length === 1 ? p : img).replaceWith(figure);
    figure.append(img, caption);
  }

  for (const quote of root.querySelectorAll('blockquote')) {
    if (quote.querySelector('strong')?.textContent.startsWith('Lưu ý')) quote.classList.add('note');
    if (quote.querySelector('strong')?.textContent.startsWith('Cảnh báo')) quote.classList.add('warn');
  }

  for (const table of root.querySelectorAll('table')) {
    const box = document.createElement('div');
    box.className = 'table-box';
    box.tabIndex = 0;
    table.replaceWith(box);
    box.append(table);
  }

  for (const a of root.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    if (/^https?:/i.test(href)) {
      a.target = '_blank';
      a.rel = 'noopener';
    } else if (href.startsWith('thuat-ngu:')) {
      const id = href.slice('thuat-ngu:'.length);
      a.setAttribute('href', toUrl(`/glossary#${id}`));
      a.className = 'term';
      const term = context.glossary.find((t) => t.id === id);
      if (!term) continue;
      const wrap = document.createElement('span');
      wrap.className = 'term-wrap';
      const tip = document.createElement('span');
      tip.className = 'tip';
      tip.setAttribute('role', 'tooltip');
      tip.id = `tip-${++tipCount}`;
      tip.textContent = term.plain;
      a.setAttribute('aria-describedby', tip.id);
      a.replaceWith(wrap);
      wrap.append(a, tip);
    } else a.setAttribute('href', toUrl(href));
  }
  return root;
}
