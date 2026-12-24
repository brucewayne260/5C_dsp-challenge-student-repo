// Tab "Không gian (3D)" của trang Mô phỏng. Đặt cạnh index.js khi chuyển vào web.
import { loadModule } from '../net.js';
import { STATIC, toUrl, isLive, keepLive } from '../site.js';
import { createControls, fromQuery, toQuery } from './controls.js';
import { createReference, addPin, pinTitle } from './compare.js';
import { createPlayback } from './playback.js';
import { createFlow } from './requests3d.js';
import { cards3d, refCards, summary3d, warnings3d, busyText, mergeSchema, storedAddress, NOTE_3D } from './cards3d.js';

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function tabs(current) {
  const row = el('nav', { className: 'sim-mode' }, ...[['2d', '/mo-phong', 'Mặt phẳng (2D)'], ['3d', '/mo-phong?view=3d', 'Không gian (3D)'], ['real', '/mo-phong?view=real', 'Dữ liệu thật (KITTI)']]
    .map(([key, href, title]) => {
      const a = el('a', { href: toUrl(href) }, title);
      if (key === current) a.setAttribute('aria-current', 'page');
      return a;
    }));
  // Đường dẫn tới bài hướng dẫn nằm ngay dưới hàng tab, ở cả ba tab.
  return el('div', { className: 'sim-top' }, row, el('p', { className: 'sim-guide' }, el('a', { href: toUrl('/documentation/huong-dan-mo-phong') }, 'Xem hướng dẫn dùng trang này'),
    ...(STATIC && isLive(location.search) ? [' · ', el('a', { href: toUrl(current === '3d' ? '/mo-phong?view=3d' : '/mo-phong') }, 'Về trang ảnh')] : [])));
}

// ctx.api ném lỗi có .key và .status (409: lời giải bị thay, 410: dữ liệu đã bỏ, 503: thiếu GTSAM). Trả về hàm dọn.
export async function mount3d(root, ctx, signal) {
  const cleanup = [];
  const unmount = () => { for (const stop of cleanup.splice(0)) stop(); };

  const [answer, status, draw] = await Promise.all([ctx.api('/api/sim3d/parameters'), ctx.api('/api/status'), loadModule(new URL('./draw3d/index.js', import.meta.url).href)]);
  // Đã rời tab trong lúc chờ thì không được đụng vào trang nữa.
  if (signal?.aborted) return unmount;
  const { schema, split, toControls, optionKeys, address } = mergeSchema(answer);
  // Bốn trường hợp của mục 7 điểm 5.
  const matlab = status.matlab === 'ready' || status.matlab === 'starting';
  // Không có MATLAB: dữ liệu là bốn bộ lưu sẵn; đường đi và cảm biến bị khóa.
  const samples = matlab ? [] : (await ctx.api('/api/sim3d/samples')).samples;
  if (signal?.aborted) return unmount;
  const gtsam = status.solver3d === 'ready' || status.solver3d === 'starting';

  const newName = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  let client = newName();
  const side = el('div', { className: 'sim-side' });
  const space = el('div', {});
  const map = el('div', {});
  const charts = el('div', {});
  const busy = el('p', { className: 'sim-busy' });
  busy.setAttribute('role', 'status');
  const failure = el('p', { className: 'sim-notice sim-failure', hidden: true });
  failure.setAttribute('role', 'alert');
  const cardBox = el('div', { className: 'sim-cards sim-cards3d' });
  const story = el('p', {});
  const warning = el('p', { className: 'sim-notice', hidden: true });
  const again = el('button', { type: 'button', hidden: true }, 'Thử lại');
  const results = el('div', { className: 'sim-views' }, space, map);

  const views = draw.createViews3d({ space, map, charts });
  cleanup.push(() => views.destroy());

  const reference = createReference();
  let fusionState = 'solving';
  let shownOptions = {};
  let data = null;
  let fusion = null;
  let stale = false;
  let pins = [];
  let shownValues = null;      // giá trị ứng với kết quả đang hiện
  const playback = createPlayback(views);

  const pinBox = el('div', { className: 'sim-pins' });
  const pinButton = el('button', { type: 'button' }, 'Ghim để so sánh');

  function draw3() {
    pinBox.replaceChildren(...pins.map((pin) => {
      const drop = el('button', { type: 'button' }, 'Bỏ ghim');
      drop.addEventListener('click', () => { pins = pins.filter((p) => p !== pin); draw3(); });
      return el('div', { className: 'sim-pin' }, el('span', {}, pin.title), drop);
    }));
    if (!data) return;
    playback.setEnd(data.truth.t.at(-1));
    views.setRun(data, fusion, { fusionState, stale, pinned: pins, keepTime: true });
  }
  // Chỉ ghim được kết quả đúng với bảng điều chỉnh.
  pinButton.addEventListener('click', () => {
    if (!fusion || stale || !shownValues) return;
    pins = addPin(pins, { title: pinTitle(schema, shownValues), data, fusion });
    draw3();
  });
  let since = 0;
  let phase = 'idle';
  const tick = setInterval(() => { busy.textContent = busyText(phase, (Date.now() - since) / 1000); }, 250);
  cleanup.push(() => clearInterval(tick));

  function drawResult() {
    cardBox.replaceChildren(...(fusion ? cards3d(fusion, reference.value) : []).map((c) => el('section', { className: 'sim-card' },
      el('h3', {}, c.title), el('p', { className: 'sim-number' }, c.value),
      el('p', { className: `sim-change ${c.change.kind}` }, c.change.text))),
    ...(data ? refCards(data) : []).map((c) => el('section', { className: 'sim-card' },
      el('h3', {}, c.title), el('p', { className: 'sim-number' }, c.value), el('p', {}, c.detail))));
    story.textContent = fusion ? summary3d(data, fusion, { options: shownOptions })
      : fusionState === 'unavailable' ? 'Máy này không có GTSAM nên không kết hợp được.' : '';
    warning.textContent = warnings3d(data, fusion).join(' ');
    warning.hidden = !warning.textContent;
    draw3();
  }

  const choice = el('select', {}, ...samples.map((x) => el('option', { value: x.name }, x.title)));
  choice.setAttribute('aria-label', 'Bộ dữ liệu lưu sẵn');

  async function getData(params, n) {
    if (matlab) return ctx.api('/api/sim3d/data', { request: n, params, client });
    const sample = await ctx.api(`/api/sim3d/samples/${params.sample}`);
    return { ...sample.data, data_id: sample.data.data_id, stored: sample.fusion, storedOptions: sample.options };
  }

  const flow = createFlow({
    getData,
    getFusion: (data_id, options, n) => ctx.api('/api/sim3d/solve', { request: n, data_id, options, client }),
    solver: gtsam,
    onData: (next) => {
      data = next;
      fusion = null;
      drawResult();
    },
    onFusion: (next, params, options) => {
      // Tiêu đề ghim cần đủ giá trị theo đơn vị của bảng điều chỉnh.
      const base = matlab ? params : samples.find((x) => x.name === params.sample).params;
      shownValues = toControls({ ...base, ...options });
      shownOptions = options;
      fusion = next;
      reference.first(next);
      drawResult();
      reference.rest(next);     // tab 3D chỉ tính khi thả tay, nên mỗi kết quả là một kết quả đứng yên
    },
    onState: (state) => {
      if (state.phase !== phase) since = Date.now();
      phase = state.phase;
      busy.textContent = busyText(phase, (Date.now() - since) / 1000);
      results.dataset.pending = String(state.dataStale);
      cardBox.dataset.pending = String(state.fusionStale);
      pinButton.disabled = state.fusionStale;
      // Kết quả đang hiện nhưng bảng điều chỉnh đã khác: giá trị cũ.
      const old = state.dataStale || (!!fusion && state.fusionStale);
      if (old !== stale || state.fusionState !== fusionState) {
        stale = old;
        fusionState = state.fusionState;
        drawResult();
      }
    },
    onError: (error) => {
      if (error.key) controls.fail(error.key, error.message);
      failure.textContent = `${error.message} Các đường đang hiện vẫn thuộc giá trị trước.`;
      failure.hidden = false;
      again.hidden = !!error.key;    // giá trị bị từ chối thì thử lại cũng vô ích
    },
  });
  cleanup.push(() => flow.destroy());
  // Rời tab, rời trang hay đóng cửa sổ: máy chủ bỏ việc đang chờ của lần mở này.
  cleanup.unshift(() => ctx.api('/api/sim3d/leave', { client }).catch(() => {}));
  // Tên đã rời không dùng lại được, nên trang được trình duyệt mở lại từ bộ nhớ phải có tên mới.
  const gone = () => {
    fetch('/api/sim3d/leave', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client }), keepalive: true }).catch(() => {});
    client = newName();
  };
  addEventListener('pagehide', gone);
  cleanup.push(() => removeEventListener('pagehide', gone));
  again.addEventListener('click', () => {
    failure.hidden = again.hidden = true;
    flow.retry();
  });

  // Địa chỉ ghi giá trị theo đơn vị của bộ giải.
  const readAddress = () => {
    const { values, refused } = fromQuery(address.parameters, location.search);
    return { values: toControls(values), refused };
  };
  const start = readAddress();
  const send = (values) => {
    const { params, options } = split(values);
    flow.want(matlab ? params : { sample: choice.value }, options);
  };
  // Địa chỉ luôn tả đúng cái đang xem, để chép, tải lại và Back đều ra như cũ.
  function writeAddress(values) {
    const { params, options } = split(values);
    const query = matlab ? `?view=3d${toQuery(address.parameters, { ...params, ...options }).replace('?', '&')}`
      : storedAddress(samples.find((x) => x.name === choice.value), options);
    history.replaceState(history.state, '', `${location.pathname}${keepLive(query)}`);
  }
  const controls = createControls(side, {
    // Các bộ ở đây là cả kịch bản tuần 2, không phải cảm biến IMU: tab tự vẽ nút cho chúng.
    schema: { ...schema, sets: [] }, values: start.values, narrow: matchMedia('(max-width: 900px)').matches,
    release: true,               // chỉ tính khi thả thanh trượt (xem move-notes)
    onChange: (values) => {
      failure.hidden = again.hidden = true;
      reference.change();
      writeAddress(values);
      send(values);
    },
  });
  if (start.refused.length) ctx.toast('Một vài giá trị trong đường dẫn không hợp lệ nên được thay bằng mặc định.', true);

  let follow;
  if (matlab) {
    follow = () => {
      controls.show(readAddress().values);
      failure.hidden = again.hidden = true;
      reference.change();
      writeAddress(controls.values);
      send(controls.values);
    };
    side.prepend(el('fieldset', { className: 'sim-sets' }, el('legend', {}, 'Kịch bản tuần 2'), ...schema.sets.map((set) => {
      const button = el('button', { type: 'button' }, set.title);
      button.addEventListener('click', () => controls.apply(toControls(set.values)));
      return button;
    })));
  } else {
    // Không GTSAM: khóa hết. Có GTSAM: chỉ tùy chọn của bộ giải còn đổi được.
    const locked = gtsam ? schema.parameters.map((p) => p.key).filter((key) => !optionKeys.has(key)) : true;
    const open = (chosen = {}) => {
      const sample = samples.find((x) => x.name === choice.value);
      controls.show({ ...toControls({ ...sample.params, ...sample.options }), ...chosen });
      writeAddress(controls.values);
      reference.change();
      send(controls.values);
    };
    const linkNote = el('p', { className: 'sim-notice', hidden: true });
    linkNote.setAttribute('role', 'status');
    choice.addEventListener('change', () => {
      linkNote.hidden = true;
      open();
    });
    side.prepend(el('p', { className: 'sim-notice' }, STATIC ? 'Bản web này phát lại các bộ đã tính sẵn nên các nút chỉnh bị khóa. Hãy chọn một bộ:'
      : 'Máy này không chạy được MATLAB nên hãy chọn một bộ dữ liệu lưu sẵn:'), choice, linkNote);
    controls.lock(locked);
    // Đường dẫn: chọn bộ được nêu; chỉ nhận các tùy chọn của bộ giải, thiết lập khác thì cần MATLAB.
    follow = () => {
      const query = new URLSearchParams(location.search);
      choice.value = (samples.find((x) => x.name === query.get('sample')) ?? samples[0]).name;
      const { values, refused } = readAddress();
      const given = schema.parameters.filter((p) => query.has(p.key));
      const usable = gtsam ? given.filter((p) => optionKeys.has(p.key) && !refused.includes(p.key)) : [];
      linkNote.hidden = usable.length === given.length;
      linkNote.textContent = `${STATIC ? 'Chưa có bộ tính sẵn cho thiết lập trong đường dẫn này.' : 'Đường dẫn này cần MATLAB vì không có bộ lưu sẵn đúng với nó.'} Đang hiện bộ “${samples.find((x) => x.name === choice.value).title}”.`;
      open(Object.fromEntries(usable.map((p) => [p.key, values[p.key]])));
    };
    follow();
  }

  root.replaceChildren(el('h1', {}, 'Mô phỏng'), tabs('3d'),
    el('div', { className: 'sim-layout' }, side, el('div', { className: 'sim-main' },
      el('p', { className: 'sim-notice' }, NOTE_3D), warning, failure, again, busy,
      results, playback.element, cardBox,
      el('div', { className: 'sim-actions' }, pinButton), pinBox, story, charts)));

  if (matlab) send(controls.values);
  unmount.sync = () => follow();
  return unmount;
}
