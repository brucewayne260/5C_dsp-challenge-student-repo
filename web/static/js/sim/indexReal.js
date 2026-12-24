// Tab "Dữ liệu thật (KITTI)" của trang Mô phỏng: chuyển động và tín hiệu IMU thật, GPS do nhóm tự cộng nhiễu.
import { loadModule } from '../net.js';
import { STATIC } from '../site.js';
import { createRequester } from './requests.js';
import { createControls, fromQuery, toQuery } from './controls.js';
import { cards, pinTitle, addPin, differing, valueText, createReference, sinceText, offsetRows } from './compare.js';
import { createPlayback } from './playback.js';
import { tabs } from './index3d.js';

const REFERENCE = 'Đường tham chiếu (GPS chính xác)';
const KITTI_SITE = 'https://www.cvlibs.net/datasets/kitti/';
const KITTI_PAPER = 'https://www.cvlibs.net/publications/Geiger2013IJRR.pdf';

// Hệ số nhiễu IMU: giá trị 1 là giả định, 20 do nhóm chọn bằng một quy tắc không nhìn đường tham chiếu.
export const NOISE_KEY = 'imu_noise_scale';
export const CHOSEN_SCALE = 20;
export const SCALE_SENTENCE = '1 là các giá trị nhiễu mà GTSAM ghi trong file mô tả đi kèm (được giả định, chưa kiểm chứng cho cảm biến này). Số lớn hơn nghĩa là thuật toán tin IMU ít đi. Số 20 do nhóm chọn trên các phút đã xem trước: lấy số làm cho tổng chênh lệch cuối gần nhất với mức n/2 mà mô hình nhiễu mong đợi. Cách chọn này chỉ dùng GPS có nhiễu và IMU, không dùng đường tham chiếu.';

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener' }, text);

const GROUP_TITLES = { window: 'Đoạn của bản ghi', gps: 'GPS do nhóm cộng nhiễu', filter: 'Bộ lọc', solver: 'Bộ giải', hard: 'Cách chữa' };

// Mô tả của máy chủ có thể là một mảng tham số hoặc đủ {parameters, groups}.
export function toSchema(info) {
  const given = info.parameters;
  const parameters = Array.isArray(given) ? given : given.parameters;
  let groups = Array.isArray(given) ? info.groups : given.groups;
  if (!groups) groups = [...new Set(parameters.map((p) => p.group))].map((key) => ({ key, title: GROUP_TITLES[key] ?? key }));
  return { parameters, groups, sets: [] };
}

export const realCards = (run, previous) => cards(run, previous).map((c) => (c.key === 'gps_only'
  ? { ...c, title: 'Chỉ dùng GPS (có nhiễu do nhóm cộng)' } : c));

// Hộp cố định: hai câu đầu luôn hiện; nguồn, giấy phép, cái gì thật và của nhóm nằm trong phần mở ra được bằng bàn phím.
export function infoBox(open = false) {
  const more = el('details', { open },
    el('summary', {}, 'Xem nguồn, giấy phép và giới hạn'),
    el('p', {}, 'Bản ghi một chiếc ô tô chạy ngoài đường từ bộ KITTI (Geiger, Lenz, Stiller, Urtasun, ', link(KITTI_PAPER, '“Vision meets Robotics: The KITTI Dataset”, IJRR 2013'), '; trang của bộ dữ liệu: ', link(KITTI_SITE, 'cvlibs.net/datasets/kitti'), ').'),
    el('p', {}, 'Giấy phép: Creative Commons BY-NC-SA 3.0, “chỉ dùng cho học thuật” (', link('https://creativecommons.org/licenses/by-nc-sa/3.0/', 'nội dung giấy phép'), '). ', STATIC ? 'Web này chỉ có hình vẽ và sai số đã tính, không chứa và không cho tải số liệu KITTI. Các hình vẽ từ bản ghi này dùng cùng giấy phép đó.'
      : 'Web này không chứa và không cho tải số liệu KITTI. Chương trình đọc chúng từ gói GTSAM đã cài trên máy và chỉ cho tải kết quả ước lượng của nhóm.'),
    el('p', {}, 'Số liệu đến tay nhóm qua GTSAM, trong một file có tên “EquivBiasedImu”. GTSAM không ghi cách chuyển từ bản ghi gốc sang file này, nên nhóm không khẳng định đó là tín hiệu thô của cảm biến.'),
    el('h3', {}, 'Cái gì thật, cái gì của nhóm'),
    el('ul', {},
      el('li', {}, 'Thật: chuyển động của xe, tín hiệu IMU trong file, và đường tham chiếu.'),
      el('li', {}, 'Của nhóm: nhiễu cộng vào GPS (nhiễu ngẫu nhiên kiểu Gauss, không có phản xạ tín hiệu như GPS thật) và mọi phép tính ước lượng.'),
      el('li', {}, `${REFERENCE} là GPS chính xác của bản ghi. Bài báo KITTI nêu độ phân giải 0.02 m của thiết bị đó; đó không phải độ chính xác đã được chứng minh cho các file đã chuyển, và đường này không phải sự thật độc lập. Thuật toán không được xem nó, chỉ dùng để chấm điểm.`),
      el('li', {}, 'Chỉ trong mặt phẳng: tiến, trái và tốc độ quay. Khi xe nghiêng hay lên dốc, một phần trọng lực lọt vào gia tốc ngang và dọc. Độ lệch cố định thuật toán tìm ra (“phần lệch không đổi mà thuật toán tìm ra”) chỉ bắt được phần trung bình của nó, và không phải độ lệch đo được của cảm biến.')));
  return el('section', { className: 'sim-notice sim-real-box' },
    el('p', {}, 'Chuyển động của xe và tín hiệu IMU là thật, từ bản ghi KITTI qua GTSAM. Nhiễu cộng vào GPS và mọi phép tính là của nhóm.'),
    el('p', {}, `${REFERENCE} là GPS chính xác của bản ghi, không phải một sự thật độc lập.`),
    more);
}

export const CHANGED_TEXT = 'Các file KITTI trên máy này khác với bản mà nhóm đã kiểm, nên bảng kiểm chứng trên trang Chấm điểm không áp dụng cho chúng. Tab vẫn chạy, nhưng hãy xem kết quả ở đây như thử nghiệm riêng.';

// Một câu khi thiếu MATLAB hoặc thiếu file. Không đóng gói số liệu là lựa chọn của dự án, không phải điều giấy phép cấm.
export function unavailableText(info, matlab) {
  const why = !info.available && info.reason ? info.reason : 'Tab này cần MATLAB và gói GTSAM có các file của bộ KITTI. Máy này chưa có đủ nên không có gì để hiện.';
  return `${why} Dự án này đọc các file KITTI đã cài sẵn trên máy và chọn không đóng gói hay cho tải số liệu đó, nên không có kết quả lưu sẵn để thay thế.`;
}

// Mở tab. signal báo người đọc đã rời tab: từ lúc đó không được đụng vào trang nữa.
export async function mountReal(root, ctx, signal) {
  const cleanup = [];
  const unmount = () => { for (const stop of cleanup.splice(0)) stop(); };
  const gone = () => signal?.aborted;

  const [info, status, draw] = await Promise.all([ctx.api('/api/real/info'), ctx.api('/api/status'), loadModule(new URL('./draw/index.js', import.meta.url).href)]);
  if (gone()) return unmount;
  const heading = [el('h1', {}, 'Mô phỏng'), tabs('real')];

  // Không có MATLAB hay không có file: một câu, không có dữ liệu thay thế.
  const matlab = status.matlab === 'ready' || status.matlab === 'starting';
  if (!info.available || !matlab) {
    root.replaceChildren(...heading, infoBox(true), el('p', { className: 'sim-notice sim-failure' }, unavailableText(info, matlab)));
    return unmount;
  }

  const schema = toSchema(info);
  const side = el('div', { className: 'sim-side' });
  const map = el('div', { className: 'sim-map' });
  const space = el('div', { className: 'sim-space' });
  const charts = el('div', { className: 'sim-charts' });
  // File đọc được nhưng khác bản đã kiểm: tab vẫn chạy, kèm cảnh báo, và bảng kiểm chứng không áp dụng cho chúng.
  const changed = el('p', { className: 'sim-notice sim-failure', hidden: info.hashes_ok !== false && info.state !== 'changed_ok' }, CHANGED_TEXT, info.warning ? ` ${info.warning}` : '');
  changed.setAttribute('role', 'status');
  const failure = el('p', { className: 'sim-notice sim-failure', hidden: true });
  failure.setAttribute('role', 'alert');
  const notice = el('p', { className: 'sim-notice', hidden: true });
  notice.setAttribute('role', 'status');
  const cardBox = el('div', { className: 'sim-cards' });
  const pinBox = el('div', { className: 'sim-pins' });
  const offsets = el('div', {});
  const diagnosis = el('p', { hidden: true });
  const block = el('p', { className: 'sim-since', hidden: true });
  const since = el('p', { className: 'sim-since', hidden: true });

  const views = draw.createViews({ map, space, charts });
  cleanup.push(() => views.destroy());
  const playback = createPlayback(views);

  let current = null;       // { run, params }
  let pins = [];
  let pinWanted = false;
  const reference = createReference();
  let controls = null;
  let viewsBox = null;

  function mark(failed = false) {
    const stale = differing(schema.parameters, current?.params, controls.values).length > 0;
    for (const node of [viewsBox, cardBox, charts]) {
      node.dataset.pending = String(stale);
      node.dataset.failed = String(stale && failed);
    }
    if (!failed) failure.hidden = true;
    return stale;
  }

  function drawPins() {
    pinBox.replaceChildren(...pins.map((pin) => {
      const drop = el('button', { type: 'button' }, 'Bỏ ghim');
      drop.addEventListener('click', () => { pins = pins.filter((p) => p !== pin); redraw(); });
      return el('div', { className: 'sim-pin' }, el('span', {}, `${pin.title}: ${pin.run.metrics?.fused ? `${pin.run.metrics.fused.rmse.toFixed(2)} m` : 'không chấm được'}`), drop);
    }));
  }
  const pinned = () => pins.map(({ title, run }) => ({ title, run }));
  function redraw() {
    drawPins();
    if (current) views.setRun(current.run, { pinned: pinned(), keepTime: true });
  }

  function drawCards() {
    if (!current) return;
    const ref = reference.value;
    since.hidden = !ref;
    if (ref) since.textContent = sinceText(schema.parameters, ref.params, current.params);
    cardBox.replaceChildren(...realCards(current.run, ref?.run).map((c) => el('section', { className: 'sim-card' },
      el('h3', {}, c.title),
      el('p', { className: 'sim-metric' }, 'RMSE so với đường tham chiếu'),
      el('p', { className: 'sim-number' }, c.rmse ?? 'không chấm được'),
      el('p', {}, c.mean ? `Sai số trung bình: ${c.mean}` : ''),
      el('p', { className: `sim-change ${c.change.kind}` }, c.change.text))));
    const rows = offsetRows(current.run.offset);
    offsets.replaceChildren(...(rows.length ? [el('table', { className: 'sim-offsets' },
      el('caption', {}, 'Phần lệch không đổi mà thuật toán tìm ra (không phải độ lệch đo được của cảm biến)'),
      el('tr', {}, ...['', 'Ước lượng'].map((text) => el('th', {}, text))),
      ...rows.map((r) => el('tr', {}, el('th', {}, r.name), el('td', {}, r.estimate))))] : []));
    const d = current.run.diagnosis;
    diagnosis.hidden = !d;
    if (d) {
      diagnosis.textContent = `Tổng chênh lệch cuối cùng của bộ giải là ${Number(d.final_cost).toFixed(1)}, còn mức n/2 mà mô hình nhiễu mong đợi là ${Number(d.half_n).toFixed(1)}. Hai số gần nhau nghĩa là nhiễu mà thuật toán tin khớp với dữ liệu. Đây chỉ là gợi ý, không phải một phép kiểm định đúng: dữ liệu đã lọc, là dữ liệu thật và có thêm ẩn số độ lệch.`;
    }
    const b = current.run.block;
    block.hidden = !b;
    if (b) block.textContent = `Đoạn của bản ghi: giây ${b.start_s} đến ${b.end_s} (tính từ lúc bắt đầu bản ghi). Gốc thời gian của các hình là đầu đoạn.`;
  }

  function show(run, params) {
    current = { run, params };
    reference.first(current);
    notice.textContent = (run.warnings ?? []).join(' ');
    notice.hidden = !notice.textContent;
    playback.setEnd(run.truth?.t.at(-1) ?? run.signals.t.at(-1));
    views.setRun(run, { pinned: pinned(), keepTime: true });
    drawCards();
    if (mark()) return;
    reference.rest(current);
    if (pinWanted) pinCurrent();
  }
  function pinCurrent() {
    pinWanted = false;
    pins = addPin(pins, { title: pinTitle(schema, current.params), run: current.run });
    redraw();
  }

  const requester = createRequester({
    send: (params, n) => ctx.api('/api/real/run', { request: n, params }),
    onAnswer: show,
    onError: (err) => {
      if (err.key) controls.fail(err.key, err.message);
      pinWanted = false;
      const old = differing(schema.parameters, current?.params, controls.values);
      const kept = current ? ` Các đường đang hiện vẫn thuộc giá trị trước: ${old.map((p) => valueText(p, current.params[p.key] ?? p.default)).join(', ')}.` : '';
      mark(true);
      failure.textContent = err.message + kept;
      failure.hidden = false;
    },
  });
  cleanup.push(() => requester.destroy());

  // Địa chỉ: view=real và các giá trị; Back và Forward đọc lại địa chỉ.
  const writeAddress = (values) => history.replaceState(history.state, '', `${location.pathname}?view=real${toQuery(schema.parameters, values).replace('?', '&')}`);
  const start = fromQuery(schema.parameters, location.search);
  controls = createControls(side, {
    schema, values: start.values, narrow: matchMedia('(max-width: 900px)').matches,
    onChange: (params) => {
      mark();
      reference.change();
      writeAddress(params);
      requester.request(params);
    },
  });
  if (start.refused.length) ctx.toast('Một vài giá trị trong đường dẫn không hợp lệ nên được thay bằng mặc định.', true);

  // Nút đặt hệ số nhiễu IMU và câu giải thích cách chọn.
  if (schema.parameters.some((p) => p.key === NOISE_KEY)) {
    const set = el('button', { type: 'button' }, `Đặt hệ số nhiễu IMU là ${CHOSEN_SCALE}`);
    set.addEventListener('click', () => controls.apply({ ...controls.values, [NOISE_KEY]: CHOSEN_SCALE }));
    side.append(el('section', { className: 'sim-fault' }, el('h3', {}, 'Nhiễu IMU mà thuật toán tin'), el('p', { className: 'sim-fault-note' }, SCALE_SENTENCE), set));
  }

  const pinButton = el('button', { type: 'button' }, 'Ghim để so sánh');
  pinButton.addEventListener('click', () => {
    if (mark()) pinWanted = true;
    else if (current) pinCurrent();
  });
  // Chỉ ước lượng của nhóm được tải; số liệu KITTI thì không.
  const download = el('button', { type: 'button' }, 'Tải ước lượng của nhóm (CSV)');
  download.addEventListener('click', async () => {
    try {
      const { run_id: id } = await ctx.api('/api/real/download', { params: controls.values });
      const a = el('a', { href: `/api/baseline/files/${id}/estimate.csv`, download: 'estimate.csv' });
      document.body.append(a);
      a.click();
      a.remove();
    } catch (err) {
      ctx.toast(err.message, true);
    }
  });
  const copy = el('button', { type: 'button' }, 'Chép đường dẫn');
  copy.addEventListener('click', async () => {
    writeAddress(controls.values);
    try {
      await navigator.clipboard.writeText(location.href);
      ctx.toast('Đã chép đường dẫn.');
    } catch {
      ctx.toast('Không chép được. Hãy chép địa chỉ trên thanh địa chỉ.', true);
    }
  });

  const narrow = matchMedia('(max-width: 900px)').matches;
  const panels = [['Bản đồ 2D', map], ['Hình 3D (trục đứng là thời gian)', space]].map(([title, panel], i) => {
    const button = el('button', { type: 'button' }, title);
    button.setAttribute('aria-pressed', String(i === 0));
    if (narrow) panel.hidden = i !== 0;
    return { button, panel };
  });
  for (const t of panels) {
    t.button.addEventListener('click', () => {
      for (const u of panels) {
        u.panel.hidden = u.button !== t.button;
        u.button.setAttribute('aria-pressed', String(u.button === t.button));
      }
    });
  }
  viewsBox = el('div', { className: 'sim-views' }, map, space);
  const follow = () => {
    const next = fromQuery(schema.parameters, location.search).values;
    if (!differing(schema.parameters, controls.values, next).length) return;
    controls.show(next);
    mark();
    reference.change();
    requester.request(next);
  };
  root.replaceChildren(...heading,
    el('div', { className: 'sim-layout' }, side, el('div', { className: 'sim-main' },
      infoBox(), changed, notice, el('div', { className: 'sim-tabs' }, ...panels.map((t) => t.button)),
      viewsBox, playback.element, failure, block, since, cardBox, diagnosis, offsets,
      el('div', { className: 'sim-actions' }, pinButton, download, copy), pinBox, charts)));
  requester.request(controls.values);
  unmount.sync = follow;
  return unmount;
}
