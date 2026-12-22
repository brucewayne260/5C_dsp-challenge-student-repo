// Đọc glossary.md, tìm kiếm và hiển thị.
export const LEVELS = { 'co-ban': 'Cơ bản', 'trung-cap': 'Trung cấp', 'nang-cao': 'Nâng cao' };

export function stripDiacritics(text) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
}

const toPlain = (md) => md.replace(/\*\*/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`/g, '').replace(/\s+/g, ' ').trim();

export function parseGlossary(text) {
  const terms = [];
  let group = '';
  let term = null;
  for (const raw of text.split(/\r?\n/)) {
    let m;
    if ((m = raw.match(/^##\s+(.+)$/))) {
      group = m[1].trim();
      term = null;
    } else if ((m = raw.match(/^###\s+(.+?)\s*\{#([\w-]+)\s+\.([\w-]+)\}\s*$/))) {
      term = { name: m[1], id: m[2], level: m[3], group, lines: [] };
      terms.push(term);
    } else if (term) {
      term.lines.push(raw);
    }
  }
  return terms.map(({ lines, ...t }) => {
    const body = lines.join('\n').trim();
    return {
      ...t,
      // Mỗi dòng "**...:**" thành một đoạn riêng.
      body: body.replace(/\n(?=\*\*)/g, '\n\n'),
      plain: toPlain(body.split(/\n(?=\*\*)/)[0]),
    };
  });
}

export function searchTerms(terms, { query = '', level = '', group = '' } = {}) {
  const words = stripDiacritics(query).split(/\s+/).filter(Boolean);
  const found = terms.filter((t) => {
    if (level && t.level !== level) return false;
    if (group && t.group !== group) return false;
    const hay = stripDiacritics(`${t.name} ${toPlain(t.body)}`);
    return words.every((w) => hay.includes(w));
  });
  if (words.length === 0) return found;
  // Thuật ngữ có từ khóa trong tên được xếp trước.
  const inName = (t) => words.every((w) => stripDiacritics(t.name).includes(w));
  return [...found.filter(inName), ...found.filter((t) => !inName(t))];
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

let onHash = null;

export async function renderGlossary(root, ctx) {
  const res = await fetch('/content/glossary.md');
  if (!res.ok) throw new Error('glossary');
  const terms = parseGlossary(await res.text());
  const groups = [...new Set(terms.map((t) => t.group))];

  const search = el('input', { type: 'search', placeholder: 'Ví dụ: nhieu trang, RMSE' });
  const level = el('select', {}, el('option', { value: '' }, 'Mọi mức độ'),
    ...Object.entries(LEVELS).map(([v, t]) => el('option', { value: v }, t)));
  const group = el('select', {}, el('option', { value: '' }, 'Mọi nhóm'), ...groups.map((g) => el('option', { value: g }, g)));
  const count = el('p', { className: 'gl-count' });
  count.setAttribute('aria-live', 'polite');
  const list = el('div');

  root.append(
    el('h1', {}, 'Glossary'),
    el('p', {}, 'Giải nghĩa các thuật ngữ dùng trong web. Gõ có dấu hay không dấu đều tìm được.'),
    el('div', { className: 'gl-tools' },
      el('label', { className: 'grow' }, 'Tìm thuật ngữ', search),
      el('label', {}, 'Mức độ', level),
      el('label', {}, 'Nhóm', group)),
    count, list);

  // Mỗi thuật ngữ được dựng một lần, lọc chỉ sắp xếp lại.
  const cards = new Map(terms.map((t) => {
    const card = el('section', { className: 'gl-term' },
      el('h3', { id: t.id }, t.name, el('span', { className: 'badge' }, LEVELS[t.level] ?? t.level)));
    card.append(ctx.renderMarkdown(t.body));
    return [t.id, card];
  }));

  const draw = () => {
    const found = searchTerms(terms, { query: search.value, level: level.value, group: group.value });
    count.textContent = found.length ? `${found.length} / ${terms.length} thuật ngữ` : '';
    const out = [];
    let last = null;
    for (const t of found) {
      if (!search.value.trim() && t.group !== last) {
        out.push(el('h2', {}, t.group));
        last = t.group;
      }
      out.push(cards.get(t.id));
    }
    if (!found.length) out.push(el('p', {}, 'Không có thuật ngữ nào khớp. Thử từ khác hoặc bỏ bớt bộ lọc.'));
    list.replaceChildren(...out);
  };

  const mark = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    for (const [key, card] of cards) card.classList.toggle('hit', key === id);
    if (!cards.has(id)) return;
    if (!cards.get(id).isConnected) {
      search.value = level.value = group.value = '';
      draw();
    }
    document.getElementById(id)?.scrollIntoView();
  };

  for (const control of [search, level, group]) control.addEventListener('input', draw);
  if (onHash) removeEventListener('glossary-hash', onHash);
  onHash = mark;
  addEventListener('glossary-hash', onHash);
  draw();
  requestAnimationFrame(mark);
}
