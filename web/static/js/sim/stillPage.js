// Trang Mô phỏng của bản tĩnh: ảnh và số của các lần chạy đã tính sẵn. Không cần máy chủ, MATLAB hay GTSAM.
import { REPO, toUrl, keepLive } from '../site.js';
import { stillIndex, stillUrl } from '../still.js';
import { fromQuery, toQuery } from './controls.js';
import { cards, pinTitle, matchSample, verdict, offsetRows } from './compare.js';
import { cards3d, refCards, summary3d, warnings3d, mergeSchema, storedAddress, NOTE_3D } from './cards3d.js';
import { tabs } from './index3d.js';
import { infoBox, realCards, toSchema, SCALE_SENTENCE } from './indexReal.js';

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

const setting = (title) => (title === 'Mặc định' ? 'Thiết lập: mặc định.' : `Khác với mặc định: ${title}.`);

function offsetTable(offset, caption) {
  const rows = offsetRows(offset);
  if (!rows.length) return null;
  const truth = rows.some((r) => r.truth);
  return el('table', { className: 'sim-offsets' }, el('caption', {}, caption),
    el('tr', {}, ...['', ...(truth ? ['Thật'] : []), 'Ước lượng'].map((text) => el('th', {}, text))),
    ...rows.map((r) => el('tr', {}, el('th', {}, r.name), truth ? el('td', {}, r.truth) : null, el('td', {}, r.estimate))));
}

const card2d = (run, metric) => (c) => ({
  title: c.title, metric, value: c.rmse ?? 'không chấm được',
  detail: [c.mean && `Sai số trung bình: ${c.mean}`, run.metrics?.gap?.[c.key] && `Trong đoạn mất GPS: ${run.metrics.gap[c.key].rmse.toFixed(2)} m`].filter(Boolean),
});

// Mỗi tab: danh sách ví dụ, cách chọn ví dụ từ địa chỉ, và nội dung của một ví dụ.
const SOURCES = {
  async '2d'(ctx) {
    const [schema, { samples }] = await Promise.all([ctx.api('/api/sim/parameters'), ctx.api('/api/sim/samples')]);
    return {
      items: samples,
      // Bài viết dẫn tới trang này bằng các thiết lập (?offset_ax=15...): mở ví dụ đúng với chúng, không có thì nói rõ.
      find(query) {
        if (!schema.parameters.some((p) => query.has(p.key))) return null;
        const { values, refused } = fromQuery(schema.parameters, query);
        return { name: refused.length ? undefined : matchSample(schema.parameters, samples, values)?.name };
      },
      async open(item) {
        const run = await ctx.api(`/api/sim/samples/${item.name}`);
        return {
          setting: setting(pinTitle(schema, item.params)),
          cards: cards(run).map(card2d(run, 'RMSE')),
          texts: [verdict(run), ...(run.warnings ?? [])],
          table: offsetTable(run.offset, 'Độ lệch của IMU: giá trị thật và thuật toán tìm được (kèm khoảng 3σ)'),
          live: keepLive(toQuery(schema.parameters, item.params), true),
        };
      },
    };
  },
  async '3d'(ctx) {
    const [answer, { samples }] = await Promise.all([ctx.api('/api/sim3d/parameters'), ctx.api('/api/sim3d/samples')]);
    const { schema, toControls } = mergeSchema(answer);
    return {
      head: el('p', { className: 'sim-notice' }, NOTE_3D),
      items: samples,
      async open(item) {
        const { data, fusion, options } = await ctx.api(`/api/sim3d/samples/${item.name}`);
        return {
          setting: setting(pinTitle(schema, toControls({ ...item.params, ...options }))),
          cards: [...cards3d(fusion), ...refCards(data)].map((c) => ({ title: c.title, value: c.value, detail: c.detail ? [c.detail] : [] })),
          texts: [summary3d(data, fusion, { options }), ...warnings3d(data, fusion)],
          live: keepLive(storedAddress(item, options), true),
        };
      },
    };
  },
  async real(ctx, stills) {
    const schema = toSchema(await ctx.api('/api/real/info'));
    return {
      head: infoBox(),
      items: stills.runs,
      async open(run) {
        return {
          setting: setting(pinTitle(schema, run.params)),
          cards: realCards(run).map(card2d(run, 'RMSE so với đường tham chiếu')),
          texts: [`Đoạn của bản ghi: giây ${run.block.start_s} đến ${run.block.end_s}. ${verdict(run)}`, ...run.warnings, SCALE_SENTENCE],
          table: offsetTable(run.offset, 'Phần lệch không đổi mà thuật toán tìm ra (không phải độ lệch đo được của cảm biến)'),
        };
      },
    };
  },
};

function picture(image) {
  const url = stillUrl(image.file);
  return el('a', { href: url, target: '_blank', rel: 'noopener' },
    el('img', { src: url, alt: image.alt, width: image.w, height: image.h, loading: 'lazy' }));
}

// Dựng tab; trả về hàm đọc lại địa chỉ (nút Back).
export async function mountStill(root, ctx, view, signal) {
  root.replaceChildren(el('h1', {}, 'Mô phỏng'), tabs(view), el('p', { role: 'status' }, 'Đang mở…'));
  const stills = (await stillIndex())[view];
  const source = await SOURCES[view](ctx, stills);
  if (signal.aborted) return null;
  const { items } = source;

  const choice = el('select', {}, ...items.map((item) => el('option', { value: item.name }, item.title)));
  choice.id = 'still-choice';
  const label = el('label', {}, 'Ví dụ');
  label.htmlFor = choice.id;
  const back = el('button', { type: 'button' }, 'Ví dụ trước');
  const next = el('button', { type: 'button' }, 'Ví dụ sau');
  const note = el('p', { className: 'sim-notice', hidden: true });
  note.setAttribute('role', 'status');
  const box = el('div', {});
  box.setAttribute('aria-live', 'polite');
  let turn = 0;

  async function show(name) {
    const mine = ++turn;
    const at = items.findIndex((item) => item.name === name);
    choice.value = name;
    back.disabled = at === 0;
    next.disabled = at === items.length - 1;
    let page;
    try {
      page = await source.open(items[at]);
    } catch (err) {
      console.error(err);
      if (mine === turn && !signal.aborted) box.replaceChildren(el('p', { className: 'sim-notice sim-failure' }, 'Không mở được ví dụ này. Hãy tải lại trang.'));
      return;
    }
    if (mine !== turn || signal.aborted) return;
    box.replaceChildren(
      el('p', { className: 'still-setting' }, page.setting),
      el('div', { className: 'sim-cards' }, ...page.cards.map((c) => el('section', { className: 'sim-card' },
        el('h3', {}, c.title), c.metric ? el('p', { className: 'sim-metric' }, c.metric) : null,
        el('p', { className: 'sim-number' }, c.value), ...c.detail.map((text) => el('p', {}, text))))),
      ...page.texts.map((text) => el('p', {}, text)),
      ...(page.table ? [page.table] : []),
      ...(page.live ? [el('p', { className: 'sim-actions' }, el('a', { className: 'still-live', href: `${toUrl('/mo-phong')}${page.live}` }, 'Xem chuyển động của ví dụ này'))] : []),
      el('div', { className: 'still-grid' }, ...(items[at].images ?? stills[name]).map(picture)));
  }

  function choose(name) {
    note.hidden = true;
    history.pushState(null, '', `${location.pathname}?${new URLSearchParams({ ...(view === '2d' ? {} : { view }), sample: name })}`);
    show(name);
  }
  choice.addEventListener('change', () => choose(choice.value));
  back.addEventListener('click', () => choose(items[choice.selectedIndex - 1].name));
  next.addEventListener('click', () => choose(items[choice.selectedIndex + 1].name));

  const follow = () => {
    const query = new URLSearchParams(location.search);
    const found = source.find?.(query) ?? null;
    const name = (found ? found.name : query.get('sample')) ?? items[0].name;
    const item = items.find((x) => x.name === name) ?? items[0];
    note.hidden = !found || found.name !== undefined;
    note.textContent = `Chưa có ví dụ tính sẵn cho thiết lập trong đường dẫn này. Đang hiện ví dụ “${item.title}”.`;
    return show(item.name);
  };

  root.replaceChildren(el('h1', {}, 'Mô phỏng'), tabs(view),
    el('p', {}, 'Đây là ảnh và số của các lần chạy đã tính sẵn. Bấm vào ảnh để xem cỡ lớn. Muốn tự chỉnh thông số, hãy chạy bản đầy đủ trên máy có MATLAB',
      ...(REPO ? [' (', el('a', { href: REPO, target: '_blank', rel: 'noopener' }, 'mã nguồn và hướng dẫn'), ').'] : ['.'])),
    ...(source.head ? [source.head] : []),
    el('div', { className: 'still-pick' }, label, choice, back, next), note, box);
  await follow();
  return follow;
}
