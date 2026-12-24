// Bộ định tuyến và khung trang.
import { renderMarkdown, setContext, disposePage } from './markdown.js';
import { parseGlossary, renderGlossary } from './pages/glossary.js';
import { request, gateFetch, loginUrl, loadModule } from './net.js';
import { STATIC, toUrl, toRoute, staticFetch } from './site.js';

const SITE = 'Kết hợp IMU và GPS';
const $ = (id) => document.getElementById(id);
const PREPARING = (title) => `# ${title}\n\nNội dung phần này đang được chuẩn bị. Trong lúc chờ, bạn có thể xem thuật toán chạy từng bước ở trang [Quickstart](/quickstart).\n`;

let nav = { groups: [] };
let currentPath = null;
let token = 0;
let mounted = null;
let spy = null;

// Chế độ công khai: giới hạn thân yêu cầu do máy chủ nêu (limits.body_bytes) và đường về trang đăng nhập khi hết phiên.
let limits = null;
let leaving = false;
function toLogin() {
  if (leaving) return;
  leaving = true;
  location.replace(loginUrl(location.pathname + location.search));
}
window.fetch = gateFetch(STATIC ? staticFetch(window.fetch.bind(window)) : window.fetch.bind(window), toLogin);

export const api = (path, body) => request(window.fetch, path, body, { limit: limits?.body_bytes, onLogin: toLogin });

let toastTimer = 0;
export function toast(text, isError) {
  const el = $('toast');
  el.textContent = text;
  el.classList.toggle('error', !!isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
}

async function getText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Không tải được ${url}`);
  return res.text();
}

export function navigate(path) {
  const url = new URL(path, location.origin);
  history.pushState(null, '', toUrl(toRoute(url.pathname) + url.search + url.hash));
  show();
}

const norm = (p) => (p === '/' ? '/gioi-thieu' : p.replace(/\/+$/, '') || '/gioi-thieu');
const sections = () => nav.groups.flatMap((g) => g.items);
const pages = () => sections().flatMap((p) => [p, ...(p.children ?? [])]);

function link(href, text, current) {
  const a = document.createElement('a');
  a.href = toUrl(href);
  a.textContent = text;
  if (current) a.setAttribute('aria-current', 'page');
  return a;
}

function drawNav(path) {
  const section = '/' + path.split('/')[1];
  $('topnav').replaceChildren(...sections().map((p) => link(p.path, p.title, p.path === section)));
  const side = $('sidenav');
  side.replaceChildren();
  for (const group of nav.groups) {
    const h = document.createElement('h2');
    h.textContent = group.title;
    const ul = document.createElement('ul');
    for (const item of group.items) {
      const li = document.createElement('li');
      li.append(link(item.path, item.title, item.path === (item.children ? path : section)));
      if (item.children) {
        const sub = document.createElement('ul');
        sub.className = 'sub-tree';
        for (const child of item.children) {
          const row = document.createElement('li');
          row.append(link(child.path, child.title, child.path === path));
          sub.append(row);
        }
        li.append(sub);
      }
      ul.append(li);
    }
    side.append(h, ul);
  }
}

function drawPager(path) {
  const list = pages();
  const i = list.findIndex((p) => p.path === path);
  const make = (page, cls, label) => {
    const a = link(page.path, '', false);
    a.className = cls;
    const small = document.createElement('small');
    small.textContent = label;
    a.append(small, page.title);
    return a;
  };
  const out = [];
  if (i > 0) out.push(make(list[i - 1], 'prev', 'Bài trước'));
  if (i >= 0 && i < list.length - 1) out.push(make(list[i + 1], 'next', 'Bài sau'));
  $('pager').replaceChildren(...out);
}

function drawToc() {
  const toc = $('toc');
  toc.replaceChildren();
  if (spy) { removeEventListener('scroll', spy); spy = null; }
  const heads = [...$('article').querySelectorAll('h2[id], h3[id]')];
  if ($('layout').classList.contains('wide') || heads.length === 0 || currentPath === '/glossary') return;
  const title = document.createElement('h2');
  title.textContent = 'Trong trang này';
  const ul = document.createElement('ul');
  const links = heads.map((h) => {
    // KaTeX viết công thức hai lần (hình và MathML), mục lục chỉ lấy một.
    const copy = h.cloneNode(true);
    for (const extra of copy.querySelectorAll('.katex-mathml, .tip')) extra.remove();
    const a = link('#' + h.id, copy.textContent, false);
    if (h.tagName === 'H3') a.className = 'sub';
    const li = document.createElement('li');
    li.append(a);
    ul.append(li);
    return a;
  });
  toc.append(title, ul);
  spy = () => {
    let now = 0;
    heads.forEach((h, i) => { if (h.getBoundingClientRect().top < 120) now = i; });
    if (innerHeight + scrollY >= document.body.scrollHeight - 2) now = heads.length - 1;
    links.forEach((a, i) => a.classList.toggle('active', i === now));
  };
  addEventListener('scroll', spy, { passive: true });
  spy();
}

function setDrawer(open) {
  $('sidenav').classList.toggle('open', open);
  $('backdrop').hidden = !open;
  $('menu-btn').setAttribute('aria-expanded', String(open));
}

function scrollToHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  const el = id && document.getElementById(id);
  if (el) el.scrollIntoView();
  return !!el;
}

// Địa chỉ trang giữ tên tiếng Việt; tên file nội dung (tiếng Anh) nằm ở trường "file" của nav.json.
const fileOf = (path, fallback) => pages().find((p) => p.path === path)?.file ?? fallback;

async function renderPage(path, root, mine) {
  const ctx = { api, toast, navigate, renderMarkdown };
  if (path === '/gioi-thieu') {
    const text = await getText(`/content/${fileOf(path, 'introduction.md')}`);
    if (mine === token) root.append(renderMarkdown(text));
  } else if (path === '/quickstart') {
    try {
      const mod = await loadModule(new URL('./quickstart/index.js', import.meta.url).href);
      if (mine !== token) return;
      const box = document.createElement('div');
      root.append(box);
      mounted = mod;
      await mod.mount(box, ctx);
    } catch (err) {
      console.error(err);
      if (mine === token) root.replaceChildren(renderMarkdown('# Quickstart\n\nKhông mở được trang Quickstart. Hãy tải lại trang. Trong lúc đó bạn có thể đọc [Giới thiệu](/gioi-thieu).'));
    }
  } else if (path === '/documentation' || pages().some((p) => p.path === path && path.startsWith('/documentation/'))) {
    const text = await getText(`/content/documentation/${fileOf(path, path === '/documentation' ? 'index.md' : null)}`).catch(() => PREPARING(pages().find((p) => p.path === path).title));
    if (mine === token) root.append(renderMarkdown(text));
  } else if (path === '/mo-phong') {
    try {
      const mod = await loadModule(new URL('./sim/index.js', import.meta.url).href);
      if (mine !== token) return;
      const box = document.createElement('div');
      root.append(box);
      mounted = mod;
      await mod.mount(box, ctx);
    } catch (err) {
      console.error(err);
      if (mine === token) root.replaceChildren(renderMarkdown('# Mô phỏng\n\nKhông mở được trang Mô phỏng. Hãy tải lại trang. Trong lúc đó bạn có thể xem [Quickstart](/quickstart).'));
    }
  } else if (path === '/glossary') {
    await renderGlossary(root, ctx);
  } else {
    root.append(renderMarkdown('# Không tìm thấy trang\n\nĐịa chỉ này không có trong web. [Về trang đầu](/gioi-thieu).'));
  }
}

async function show() {
  const path = norm(toRoute(location.pathname));
  setDrawer(false);
  if (path === currentPath) {
    // Mô phỏng tự đọc lại địa chỉ, không cuộn đi đâu.
    if (path === '/mo-phong' && !location.hash) return mounted?.sync?.();
    if (!scrollToHash()) scrollTo(0, 0);
    if (path === '/glossary') dispatchEvent(new CustomEvent('glossary-hash'));
    return;
  }
  const first = currentPath === null;
  const mine = ++token;
  if (mounted) {
    try { mounted.unmount?.(); } catch (err) { console.error(err); }
    mounted = null;
  }
  disposePage();
  currentPath = path;
  $('layout').classList.toggle('wide', path === '/quickstart' || path === '/mo-phong');
  drawNav(path);
  const root = document.createElement('div');
  $('article').replaceChildren(root);
  $('pager').replaceChildren();
  $('toc').replaceChildren();
  try {
    await renderPage(path, root, mine);
  } catch (err) {
    console.error(err);
    if (mine === token) root.replaceChildren(renderMarkdown('# Không mở được trang\n\nHãy tải lại trang. [Về trang đầu](/gioi-thieu).'));
  }
  if (mine !== token) return;
  drawPager(path);
  drawToc();
  $('sidenav').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  const h1 = root.querySelector('h1');
  document.title = h1 ? `${h1.textContent} · ${SITE}` : SITE;
  if (!scrollToHash()) scrollTo(0, 0);
  if (h1 && !first) {
    h1.tabIndex = -1;
    h1.focus({ preventScroll: true });
  }
}

document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.('a[href]');
  if (!a || a.target || a.hasAttribute('download') || a.classList.contains('skip')) return;
  const url = new URL(a.getAttribute('href'), location.href);
  if (url.origin !== location.origin || /^\/(api|static|content)\//.test(toRoute(url.pathname))) return;
  e.preventDefault();
  navigate(url.pathname + url.search + url.hash);
});
addEventListener('popstate', show);
addEventListener('keydown', (e) => { if (e.key === 'Escape') setDrawer(false); });
$('menu-btn').addEventListener('click', () => setDrawer(!$('sidenav').classList.contains('open')));
$('backdrop').addEventListener('click', () => setDrawer(false));

// KaTeX chỉ được dùng khi máy chủ báo là đã có sẵn trong thư mục vendor.
function loadKatex() {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = toUrl('/static/vendor/katex/katex.min.css');
  if (globalThis.__boot?.css) css.onerror = () => globalThis.__boot.css(css);
  document.head.append(css);
  if (globalThis.__boot?.loadScript) return globalThis.__boot.loadScript(toUrl('/static/vendor/katex/katex.min.js')).then(() => window.katex, () => null);
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = toUrl('/static/vendor/katex/katex.min.js');
    s.onload = () => resolve(window.katex);
    s.onerror = () => resolve(null);
    document.head.append(s);
  });
}

// Nút Đăng xuất chỉ có ở chế độ công khai: ngắt trang đang chạy, báo máy chủ, xóa nơi lưu của trình duyệt
// rồi tải lại hẳn trang đăng nhập, nên các đường đã ghim và mọi trạng thái trong bộ nhớ đều mất.
function setupLogout() {
  const button = $('logout-btn');
  if (!button) return;
  button.hidden = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { mounted?.unmount?.(); } catch (err) { console.error(err); }
    mounted = null;
    leaving = true;
    try {
      await fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    } catch { /* dù không báo được máy chủ, phiên ở trình duyệt vẫn bị bỏ */ }
    try { sessionStorage.clear(); localStorage.clear(); } catch { /* bị chặn */ }
    location.replace('/dang-nhap');
  });
}

// Số liệu, thuật ngữ và trạng thái được tải một lần trước khi vẽ trang đầu.
async function start() {
  const [navData, status, run, glossary, fault, real, real2] = await Promise.all([
    getText('/content/nav.json').then(JSON.parse).catch(() => nav),
    api('/api/status').catch(() => null),
    api('/api/baseline/sample').catch(() => null),
    getText('/content/glossary.md').then(parseGlossary).catch(() => []),
    api('/api/fault-study').catch(() => null),
    api('/api/real-study').catch(() => null),
    api('/api/real-study-v2').catch(() => null),
  ]);
  nav = navData;
  limits = status?.limits ?? null;
  if (status?.public) setupLogout();
  const katex = status?.katex ? await loadKatex() : null;
  setContext({ run, glossary, katex, fault, real, real2 });
  await show();
}

// Báo cho khung khởi động (index.html) khi trang đã chạy hoặc đã hỏng.
start().then(() => globalThis.__boot?.started?.(), (err) => (globalThis.__boot?.fail ? globalThis.__boot.fail(err) : console.error(err)));
