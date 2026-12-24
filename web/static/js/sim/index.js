// Trang Mô phỏng: nối bảng điều chỉnh, máy chủ và các hình vẽ.
import { loadModule } from '../net.js';
import { STATIC, toUrl, isLive, keepLive } from '../site.js';
import { createRequester } from './requests.js';
import { createControls, fromQuery, toQuery, defaults } from './controls.js';
import { cards, pinTitle, addPin, verdict, differing, matchSample, valueText, createReference, sinceText, offsetRows, EXPERIMENTS } from './compare.js';
import { mount3d, tabs as modeTabs } from './index3d.js';
import { mountReal } from './indexReal.js';
import { mountStill } from './stillPage.js';
import { FIGURE_WAIT, showFigure, showDownload, copyAddress, createSweep } from './dialogs.js';

let cleanup = [];
let resync = null;

const viewNow = () => ({ '3d': '3d', real: 'real' }[new URLSearchParams(location.search).get('view')] ?? '2d');
// Bản tĩnh: mỗi tab mở bằng ảnh; phần phát lại chuyển động có live=1 trong địa chỉ. Dữ liệu thật chỉ có ảnh.
const stillNow = () => STATIC && (viewNow() === 'real' || !isLive(location.search));
const screenNow = () => (stillNow() ? `still-${viewNow()}` : viewNow());
let shown = null;        // tab đang dựng, và chỗ dựng để đổi tab
let place = null;

// app.js gọi khi địa chỉ đổi mà vẫn ở trang này (nút Back, bấm lại mục Mô phỏng, đổi tab).
export const sync = () => {
  if (place && screenNow() !== shown) return mount(place.root, place.ctx);
  return resync?.();
};

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function unmount() {
  resync = null;
  place = null;
  for (const stop of cleanup.splice(0)) stop();
}

export async function mount(root, ctx) {
  unmount();
  place = { root, ctx };
  shown = screenNow();
  if (stillNow()) {
    const leaving = new AbortController();
    cleanup.push(() => leaving.abort());
    resync = await mountStill(root, ctx, viewNow(), leaving.signal);
    return;
  }
  if (shown !== '2d') {
    const [open, name] = shown === 'real' ? [mountReal, 'Dữ liệu thật (KITTI)'] : [mount3d, 'Không gian (3D)'];
    const leaving = new AbortController();
    let stop = null;
    cleanup.push(() => { leaving.abort(); stop?.(); });
    root.replaceChildren(el('h1', {}, 'Mô phỏng'), modeTabs(shown), el('p', { role: 'status' }, `Đang mở tab ${name}…`));
    try {
      const done = await open(root, ctx, leaving.signal);
      if (leaving.signal.aborted) done();
      else {
        stop = done;
        resync = done.sync;
      }
    } catch (error) {
      // Hết phiên: trang đang chuyển về đăng nhập, không cần báo gì.
      if (error?.status === 401) return;
      console.error(error);
      if (!leaving.signal.aborted) root.replaceChildren(el('h1', {}, 'Mô phỏng'), modeTabs(shown),
        el('p', { className: 'sim-notice' }, `Không mở được tab ${name}. Hãy tải lại trang; tab Mặt phẳng (2D) vẫn dùng được.`));
    }
    return;
  }
  let alive = true;
  cleanup.push(() => { alive = false; });
  const [schema, status, draw] = await Promise.all([ctx.api('/api/sim/parameters'), ctx.api('/api/status'), loadModule(new URL('./draw/index.js', import.meta.url).href)]);
  if (!alive) return;
  const online = status.matlab === 'ready' || status.matlab === 'starting';
  const narrow = matchMedia('(max-width: 900px)').matches;

  const side = el('div', { className: 'sim-side' });
  const map = el('div', { className: 'sim-map' });
  const space = el('div', { className: 'sim-space' });
  const charts = el('div', { className: 'sim-charts' });
  const failure = el('p', { className: 'sim-notice sim-failure', hidden: true });
  failure.setAttribute('role', 'alert');
  const notice = el('p', { className: 'sim-notice', hidden: true });
  const cardBox = el('div', { className: 'sim-cards' });
  const pinBox = el('div', { className: 'sim-pins' });
  const offsets = el('div', {});
  const story = el('p', { className: 'sim-story', hidden: true });
  story.setAttribute('aria-live', 'polite');

  // Trên điện thoại, bản đồ và hình 3D là hai thẻ; hình ẩn thì mô-đun vẽ không vẽ.
  const tabs = [['Bản đồ 2D', map], ['Hình 3D (trục đứng là thời gian)', space]].map(([title, panel], i) => {
    const button = el('button', { type: 'button' }, title);
    button.setAttribute('aria-pressed', String(i === 0));
    if (narrow) panel.hidden = i !== 0;
    button.addEventListener('click', () => {
      for (const t of tabs) {
        t.panel.hidden = t.button !== button;
        t.button.setAttribute('aria-pressed', String(t.button === button));
      }
    });
    return { button, panel };
  });

  const views = draw.createViews({ map, space, charts });
  cleanup.push(() => views.destroy());

  const play = el('button', { type: 'button' }, 'Phát');
  const time = el('input', { type: 'range', min: 0, max: 0, step: 0.01, value: 0 });
  time.setAttribute('aria-label', 'Thời gian');
  const clock = el('output', {}, '0.0 s');
  const speed = el('select', {}, ...[0.5, 1, 2, 4, 8].map((v) => el('option', { value: String(v), selected: v === 1 }, `${v}x`)));
  speed.setAttribute('aria-label', 'Tốc độ');
  let playing = false;
  const setPlaying = (value) => {
    playing = value;
    play.textContent = value ? 'Dừng' : 'Phát';
    if (value) views.play(Number(speed.value));
    else views.pause();
  };
  const stepBack = el('button', { type: 'button' }, 'Lùi 1 bước');
  const stepForward = el('button', { type: 'button' }, 'Tiến 1 bước');
  stepBack.setAttribute('aria-label', 'Lùi một bước (1 giây dữ liệu)');
  stepForward.setAttribute('aria-label', 'Tiến một bước (1 giây dữ liệu)');
  stepBack.addEventListener('click', () => { setPlaying(false); views.step(-1); });
  stepForward.addEventListener('click', () => { setPlaying(false); views.step(1); });
  play.addEventListener('click', () => setPlaying(!playing));
  speed.addEventListener('change', () => playing && views.play(Number(speed.value)));
  time.addEventListener('input', () => { setPlaying(false); views.setTime(Number(time.value)); clock.textContent = `${Number(time.value).toFixed(1)} s`; });
  views.onTime((t) => {
    time.value = t;
    clock.textContent = `${t.toFixed(1)} s`;
    if (playing && t >= Number(time.max)) setPlaying(false);
  });

  let current = null;       // { run, params }
  const reference = createReference();
  const since = el('p', { className: 'sim-since', hidden: true });
  let restTimer = null;
  let held = false;         // đang giữ thanh trượt thì chưa coi là đứng yên
  cleanup.push(() => clearTimeout(restTimer));
  side.addEventListener('pointerdown', () => { held = true; });
  for (const type of ['pointerup', 'pointercancel']) {
    const release = () => { held = false; };
    addEventListener(type, release);
    cleanup.push(() => removeEventListener(type, release));
  }
  function restSoon() {
    clearTimeout(restTimer);
    restTimer = setTimeout(() => (held ? restSoon() : reference.rest(current)), 1000);
  }
  let experiment = null;
  let pins = [];
  let pinWanted = false;
  let drawing = 0;        // số hình MATLAB đang vẽ
  const figureNote = el('p', { className: 'sim-notice', hidden: true }, FIGURE_WAIT);
  figureNote.setAttribute('role', 'status');
  let controls = null;
  let viewsBox = null;

  // Đánh dấu ngay khi đường đang hiện không còn khớp với bảng điều chỉnh.
  function mark(failed = false) {
    const stale = differing(schema.parameters, current?.run.params ?? current?.params, controls.values).length > 0;
    for (const node of [viewsBox, cardBox, charts]) {
      node.dataset.pending = String(stale);
      node.dataset.failed = String(stale && failed);
    }
    if (!failed) failure.hidden = true;
    return stale;
  }

  function pinCurrent() {
    pinWanted = false;
    pins = addPin(pins, { title: pinTitle(schema, current.params), run: current.run });
    redraw();
  }

  function drawCards() {
    if (!current) return;
    const ref = reference.value;
    since.hidden = !ref;
    if (ref) since.textContent = sinceText(schema.parameters, ref.run.params ?? ref.params, current.run.params ?? current.params);
    cardBox.replaceChildren(...cards(current.run, reference.value?.run).map((c) => el('section', { className: 'sim-card' },
      el('h3', {}, c.title),
      el('p', { className: 'sim-metric' }, 'RMSE'),
      el('p', { className: 'sim-number' }, c.rmse ?? 'không chấm được'),
      el('p', {}, c.mean ? `Sai số trung bình: ${c.mean}` : ''),
      el('p', { className: `sim-change ${c.change.kind}` }, c.change.text),
      current.run.metrics?.gap?.[c.key] ? el('p', {}, `Trong đoạn mất GPS: ${current.run.metrics.gap[c.key].rmse.toFixed(2)} m`) : '')));
    const rows = offsetRows(current.run.offset);
    offsets.replaceChildren(...(rows.length ? [el('table', { className: 'sim-offsets' },
      el('caption', {}, 'Độ lệch của IMU: giá trị thật và thuật toán tìm được (kèm khoảng 3σ)'),
      el('tr', {}, ...['', 'Thật', 'Ước lượng'].map((text) => el('th', {}, text))),
      ...rows.map((r) => el('tr', {}, el('th', {}, r.name), el('td', {}, r.truth), el('td', {}, r.estimate))))] : []));
  }

  function drawPins() {
    pinBox.replaceChildren(...pins.map((pin) => {
      const drop = el('button', { type: 'button' }, 'Bỏ ghim');
      drop.addEventListener('click', () => { pins = pins.filter((p) => p !== pin); redraw(); });
      return el('div', { className: 'sim-pin' }, el('span', {}, `${pin.title}: ${pin.run.metrics ? `${pin.run.metrics.fused.rmse.toFixed(2)} m` : 'không chấm được'}`), drop);
    }));
  }

  function redraw() {
    drawPins();
    if (current) views.setRun(current.run, { pinned: pins.map(({ title, run }) => ({ title, run })), keepTime: true });
  }

  function show(run, params) {
    current = { run, params };
    reference.first(current);
    notice.textContent = (run.warnings ?? []).join(' ');
    notice.hidden = !notice.textContent;
    time.max = run.truth?.t.at(-1) ?? run.signals.t.at(-1);
    views.setRun(run, { pinned: pins.map(({ title, run: r }) => ({ title, run: r })), keepTime: true });
    drawCards();
    if (mark()) return;
    restSoon();
    if (experiment) {
      story.hidden = false;
      story.textContent = `${experiment.look} ${verdict(run, reference.value?.run)}`;
      experiment = null;
    }
    if (pinWanted) pinCurrent();
  }

  const requester = createRequester({
    send: (params, n) => ctx.api('/api/sim/run', { request: n, params }),
    onAnswer: show,
    onError: (err) => {
      // Lỗi có tên tham số thì hiện ngay tại đó; đường cũ vẫn được giữ và được gọi tên.
      if (err.key) controls.fail(err.key, err.message);
      pinWanted = false;
      experiment = null;
      const old = differing(schema.parameters, current?.run.params ?? current?.params, controls.values);
      const kept = current ? ` Các đường đang hiện vẫn thuộc giá trị trước: ${old.map((p) => valueText(p, (current.run.params ?? current.params)[p.key] ?? p.default)).join(', ')}.` : '';
      mark(true);
      failure.textContent = err.message + kept;
      failure.hidden = false;
    },
  });
  cleanup.push(() => requester.destroy());

  let historyTimer = null;
  let fromHistory = false;
  let followAddress = null;   // chỉ có khi không có MATLAB
  cleanup.push(() => clearTimeout(historyTimer));
  const start = fromQuery(schema.parameters, location.search);
  controls = createControls(side, {
    schema, values: start.values, narrow,
    onChange: (params) => {
      // Lần dựng đầu chưa gọi vào đây, nên controls đã có.
      mark();
      figureNote.hidden = !drawing;
      clearTimeout(restTimer);
      reference.change();
      requester.request(params);
      clearTimeout(historyTimer);
      if (fromHistory) return;
      // Chờ người đọc dừng tay rồi mới thêm một bước vào lịch sử.
      historyTimer = setTimeout(() => history.pushState(null, '', `${location.pathname}${toQuery(schema.parameters, params)}`), 700);
    },
  });
  resync = () => {
    if (!online) return followAddress?.();
    const next = fromQuery(schema.parameters, location.search).values;
    if (!differing(schema.parameters, controls.values, next).length) return;
    clearTimeout(historyTimer);
    fromHistory = true;
    controls.apply(next);
    fromHistory = false;
  };
  if (start.refused.length) ctx.toast('Một vài giá trị trong đường dẫn không hợp lệ nên được thay bằng mặc định.', true);

  const pinButton = el('button', { type: 'button' }, 'Ghim để so sánh');
  pinButton.addEventListener('click', () => {
    // Đang cập nhật thì ghim sau khi đường khớp với bảng điều chỉnh.
    if (mark()) pinWanted = true;
    else if (current) pinCurrent();
  });
  const figure = el('button', { type: 'button' }, 'Xem hình do MATLAB vẽ');
  figure.addEventListener('click', () => showFigure(controls.values, (busy) => {
    drawing += busy ? 1 : -1;
    if (!drawing) figureNote.hidden = true;
  }));
  const download = el('button', { type: 'button' }, 'Tải dữ liệu');
  download.addEventListener('click', () => showDownload(ctx, controls.values));
  const copy = el('button', { type: 'button' }, 'Chép đường dẫn');
  copy.addEventListener('click', () => {
    // Địa chỉ phải theo bảng điều chỉnh, không chờ bước lịch sử; cả khi đang xem ví dụ lưu sẵn.
    history.replaceState(history.state, '', `${location.pathname}${keepLive(toQuery(schema.parameters, controls.values))}`);
    followAddress?.();
    copyAddress(ctx);
  });
  const sweep = createSweep({ ctx, getParams: () => controls.values, views });
  cleanup.push(() => sweep.destroy());
  (charts.querySelector('.sd-charts-grid')?.lastElementChild ?? charts).append(sweep.element);

  const experiments = el('section', { className: 'sim-experiments' }, el('h2', {}, 'Thử những điều này'),
    ...EXPERIMENTS.filter((e) => !e.needs || schema.parameters.some((p) => p.key === e.needs)).map((e) => {
      const button = el('button', { type: 'button', disabled: !online }, e.title);
      button.addEventListener('click', () => {
        experiment = e;
        controls.apply(e.values(defaults(schema.parameters)));
      });
      return button;
    }), story);

  viewsBox = el('div', { className: 'sim-views' }, map, space);
  root.replaceChildren(
    el('h1', {}, 'Mô phỏng'), modeTabs('2d'),
    el('div', { className: 'sim-layout' }, side, el('div', { className: 'sim-main' },
      notice,
      el('div', { className: 'sim-tabs' }, ...tabs.map((t) => t.button)),
      viewsBox,
      el('div', { className: 'sim-playback' }, stepBack, play, stepForward, time, clock, speed),
      figureNote, failure, since, cardBox, offsets,
      el('div', { className: 'sim-actions' }, pinButton, figure, download, copy),
      pinBox, experiments, charts,
      el('p', {}, el('a', { href: toUrl('/documentation/imu-va-nhieu-trang') }, 'Vì sao phổ của nhiễu nằm ở mức 2N²?')))));

  if (online) {
    requester.request(controls.values);
    return;
  }
  // Không có MATLAB: chọn trong các ví dụ lưu sẵn, khóa bảng điều chỉnh.
  controls.lock(true);
  sweep.lock(true);
  figure.disabled = download.disabled = true;
  const { samples } = await ctx.api('/api/sim/samples');
  if (!alive) return;
  const choice = el('select', {}, ...samples.map((s) => el('option', { value: s.name }, s.title)));
  choice.setAttribute('aria-label', 'Ví dụ lưu sẵn');
  const open = async () => {
    const sample = samples.find((s) => s.name === choice.value);
    try {
      const run = await ctx.api(`/api/sim/samples/${sample.name}`);
      if (!alive || choice.value !== sample.name) return;
      reference.change();
      controls.show(sample.params);
      show(run, sample.params);
      reference.rest(current);
    } catch (err) {
      ctx.toast(err.message, true);
    }
  };
  const linkNote = el('p', { className: 'sim-notice', hidden: true });
  linkNote.setAttribute('role', 'status');
  // Đường dẫn có thiết lập: chọn ví dụ đúng với nó; không có thì giữ ví dụ đang chọn và nói rõ.
  const pick = () => {
    const query = new URLSearchParams(location.search);
    const asked = schema.parameters.some((p) => query.has(p.key));
    const { values, refused } = fromQuery(schema.parameters, location.search);
    const match = refused.length ? undefined : matchSample(schema.parameters, samples, values);
    const kept = samples.some((s) => s.name === history.state?.sample) ? history.state.sample : choice.value;
    choice.value = match?.name ?? kept;
    history.replaceState({ sample: choice.value }, '', location.href);
    linkNote.hidden = !asked || !!match;
    linkNote.textContent = `${STATIC ? 'Chưa có ví dụ tính sẵn cho thiết lập trong đường dẫn này.' : 'Đường dẫn này cần MATLAB vì không có ví dụ lưu sẵn đúng với nó.'} Đang hiện ví dụ “${samples.find((s) => s.name === choice.value).title}”.`;
  };
  // Người đọc chọn ví dụ khác: địa chỉ ghi đúng thiết lập của ví dụ đang xem.
  choice.addEventListener('change', () => {
    const sample = samples.find((s) => s.name === choice.value);
    const shown = { ...defaults(schema.parameters), ...sample.params };
    history.pushState({ sample: sample.name }, '', `${location.pathname}${keepLive(toQuery(schema.parameters, shown))}`);
    linkNote.hidden = true;
    open();
  });
  followAddress = () => {
    const before = choice.value;
    pick();
    if (choice.value !== before) open();
  };
  if (STATIC) {
    // Những phần chỉ có khi MATLAB đang chạy thì không hiện ra, thay vì hiện rồi khóa.
    figure.hidden = download.hidden = sweep.element.hidden = experiments.hidden = true;
  }
  side.prepend(el('p', { className: 'sim-notice' }, STATIC ? 'Bản web này phát lại các ví dụ đã tính sẵn nên các nút chỉnh bị khóa. Hãy chọn một ví dụ:'
    : 'Máy này không chạy được MATLAB nên các nút chỉnh bị khóa. Hãy chọn một ví dụ lưu sẵn:'), choice, linkNote);
  pick();
  await open();
}
