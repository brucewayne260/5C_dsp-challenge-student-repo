// Bảng điều chỉnh, dựng hoàn toàn từ mô tả của /api/sim/parameters.
// Nửa đầu là phần tính toán không đụng DOM, nên kiểm thử được bằng Node.

import { toUrl } from '../site.js';

export const SLIDER_STEPS = 1000;

// Các nấc đếm từ min, nên cửa sổ 1, 3, 5 vẫn là số lẻ.
const roundTo = (value, step, from = 0) => (step > 0 ? Number((from + Math.round((value - from) / step) * step).toFixed(10)) : value);
const clamp = (value, p) => Math.min(p.max, Math.max(p.min, value));

// Đầu dưới của thang log: nếu min là 0 thì vị trí 0 nghĩa đúng là 0, phần còn lại log từ log_min.
const logFloor = (p) => (p.min > 0 ? p.min : p.log_min);

export function positionToValue(p, position) {
  const u = position / SLIDER_STEPS;
  if (p.scale !== 'log') return clamp(roundTo(p.min + u * (p.max - p.min), p.step, p.min), p);
  if (p.min <= 0 && position <= 0) return p.min;
  const lo = logFloor(p);
  const start = p.min > 0 ? 0 : 1 / SLIDER_STEPS;
  const share = Math.max(0, (u - start) / (1 - start));
  return clamp(roundTo(lo * (p.max / lo) ** share, p.step), p);
}

export function valueToPosition(p, value) {
  const v = clamp(value, p);
  if (p.scale !== 'log') return Math.round(((v - p.min) / (p.max - p.min)) * SLIDER_STEPS);
  if (p.min <= 0 && v <= 0) return 0;
  const lo = logFloor(p);
  const start = p.min > 0 ? 0 : 1;
  const share = Math.log(Math.max(v, lo) / lo) / Math.log(p.max / lo);
  return Math.round(start + share * (SLIDER_STEPS - start));
}

// Phím mũi tên đi tới giá trị khác gần nhất, không chỉ nhích một vị trí trong 1000.
export function nudge(p, value, direction) {
  for (let pos = valueToPosition(p, value) + direction; pos >= 0 && pos <= SLIDER_STEPS; pos += direction) {
    const next = positionToValue(p, pos);
    if ((next - value) * direction > 0) return next;
  }
  return value;
}

export const defaults = (parameters) => Object.fromEntries(parameters.map((p) => [p.key, p.default]));

export const changedKeys = (parameters, values) => parameters.filter((p) => values[p.key] !== p.default).map((p) => p.key);

// Đọc một giá trị từ ô nhập hoặc địa chỉ; null nếu không hợp lệ.
export function parseValue(p, text) {
  if (p.type === 'choice') return p.choices.find((c) => String(c.value) === String(text))?.value ?? null;
  const trimmed = String(text).trim();
  const value = Number(trimmed);
  if (!trimmed || !Number.isFinite(value) || value < p.min || value > p.max) return null;
  if (p.type !== 'integer') return value;
  return Number.isInteger(value) && (value - p.min) % (p.step || 1) === 0 ? value : null;
}

// Địa chỉ chỉ ghi những giá trị khác mặc định.
export function toQuery(parameters, values) {
  const query = new URLSearchParams(changedKeys(parameters, values).map((key) => [key, values[key]])).toString();
  return query ? `?${query}` : '';
}

export function fromQuery(parameters, search) {
  const given = new URLSearchParams(search);
  const values = defaults(parameters);
  const refused = [];
  for (const p of parameters) {
    if (!given.has(p.key)) continue;
    const value = parseValue(p, given.get(p.key));
    if (value === null) refused.push(p.key);
    else values[p.key] = value;
  }
  return { values, refused };
}

export const isShown = (p, values) => !p.only_when || p.only_when.values.includes(values[p.only_when.key]);

// Nhóm "Tình huống khó": mỗi lỗi một khối, cách chữa nằm ngay cạnh. Nhóm nhận ra nhờ có tham số offset_ax.
export const HARD = [
  { title: 'IMU bị lệch', keys: ['offset_ax', 'offset_ay', 'offset_gyro', 'estimate_offset'],
    note: 'Độ lệch cố định làm đường chỉ dùng IMU cong dần đi. Cách chữa: cho thuật toán tính thêm ba số lệch cùng lúc với đường đi.',
    short: 'độ lệch IMU', on: (v) => !!(v.offset_ax || v.offset_ay || v.offset_gyro) },
  { title: 'Mất GPS', keys: ['gap_start_s', 'gap_length_s'],
    note: 'Trong lúc không có GPS chỉ còn IMU dẫn đường. Nếu IMU bị lệch, bật tìm độ lệch ở khối trên để xem đoạn này có đỡ trôi không.',
    short: 'mất GPS', on: (v) => v.gap_length_s > 0 },
  { title: 'GPS báo sai', keys: ['wrong_share', 'wrong_min_m', 'wrong_max_m', 'huber', 'huber_limit'],
    note: 'Vài lần đo GPS nhảy đi hàng chục mét và có thể kéo lệch đường. Cách chữa: Huber, để điểm càng xa cũng không kéo mạnh thêm.',
    short: 'GPS báo sai', on: (v) => v.wrong_share > 0 },
];

export function hardStatus(values) {
  const on = HARD.filter((block) => block.on(values)).map((block) => block.short);
  return on.length ? `Đang bật: ${on.join(', ')}` : 'Chưa bật tình huống nào';
}

// Phần giao diện.

// Khoảng quá rộng (như seed) thì thanh trượt vô nghĩa: chỉ có ô số.
const hasSlider = (p) => p.type !== 'choice' && (p.max - p.min) / (p.step || 1) <= 100000;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

function sourceNode(source) {
  if (!source) return el('span', {}, 'Nguồn: nhóm tự chọn.');
  const label = source.page ? `${source.label} (${source.page})` : source.label;
  return el('span', {}, 'Nguồn: ', source.url ? el('a', { href: source.url, target: '_blank', rel: 'noopener' }, label) : label, '.');
}

export function createControls(root, { schema, values: given, onChange, narrow = false, release = false }) {
  const { parameters, groups, sets } = schema;
  let values = { ...defaults(parameters), ...given };
  let locked = false;
  const rows = new Map();

  function changed() {
    refresh();
    onChange({ ...values });
  }

  function set(key, value) {
    if (values[key] === value) return;
    values[key] = value;
    changed();
  }

  function row(p) {
    const id = `sim-${p.key}`;
    const name = p.unit ? `${p.name} (${p.unit})` : p.name;
    const mark = el('span', { className: 'sim-mark', hidden: true }, 'đã đổi');
    const reset = el('button', { type: 'button', className: 'sim-reset', hidden: true }, 'Đặt lại');
    reset.setAttribute('aria-label', `Đặt lại: ${p.name}`);
    reset.addEventListener('click', () => set(p.key, p.default));

    const help = el('div', { className: 'sim-help', id: `${id}-help`, hidden: true },
      el('p', {}, p.help), el('p', {}, p.doc ? el('a', { href: toUrl(p.doc) }, 'Đọc thêm trong Documentation') : null, p.doc ? '. ' : null, sourceNode(p.source)));
    const ask = el('button', { type: 'button', className: 'sim-ask' }, '?');
    ask.setAttribute('aria-label', `Giải thích: ${p.name}`);
    ask.setAttribute('aria-expanded', 'false');
    ask.setAttribute('aria-controls', help.id);
    ask.addEventListener('click', () => {
      help.hidden = !help.hidden;
      ask.setAttribute('aria-expanded', String(!help.hidden));
    });

    const head = el('div', { className: 'sim-head' }, el('label', { htmlFor: id }, name), ask, mark, reset);
    const error = el('p', { className: 'sim-error', id: `${id}-error`, hidden: true });
    let input;
    let slider = null;
    if (p.type === 'choice') {
      input = el('select', { id }, ...p.choices.map((c) => el('option', { value: String(c.value) }, c.label)));
      input.addEventListener('change', () => set(p.key, parseValue(p, input.value)));
    } else {
      input = el('input', { id, type: 'number', min: p.min, max: p.max, step: 'any', inputMode: 'decimal' });
      input.addEventListener('change', () => {
        const value = parseValue(p, input.value);
        if (value === null) return fail(p.key, `Hãy nhập số từ ${p.min} đến ${p.max}${p.type === 'integer' && p.step > 1 ? `, cách nhau ${p.step}` : ''}.`);
        set(p.key, value);
        refresh();
      });
      if (hasSlider(p)) {
        slider = el('input', { type: 'range', min: 0, max: SLIDER_STEPS, step: 1 });
        slider.setAttribute('aria-label', name);
        const fromSlider = () => positionToValue(p, Number(slider.value));
        slider.addEventListener('input', () => {
          if (!release) return set(p.key, fromSlider());
          input.value = String(Number(fromSlider().toPrecision(4)));
        });
        if (release) slider.addEventListener('change', () => set(p.key, fromSlider()));
        slider.addEventListener('keydown', (e) => {
          const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
          if (!direction) return;
          e.preventDefault();
          const next = nudge(p, release ? fromSlider() : values[p.key], direction);
          slider.value = valueToPosition(p, next);
          if (release) input.value = String(Number(next.toPrecision(4)));
          else set(p.key, next);
        });
        if (release) slider.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow')) set(p.key, fromSlider()); });
      }
    }
    const box = el('div', { className: 'sim-param' }, head, el('div', { className: 'sim-inputs' }, slider, input), help, error);
    rows.set(p.key, { p, box, input, slider, mark, reset, error });
    return box;
  }

  const isLocked = (key) => (Array.isArray(locked) ? locked.includes(key) : locked);

  function refresh() {
    const dirty = new Set(changedKeys(parameters, values));
    for (const [key, r] of rows) {
      r.box.hidden = !isShown(r.p, values);
      r.mark.hidden = r.reset.hidden = !dirty.has(key);
      r.error.hidden = true;
      r.input.removeAttribute('aria-invalid');
      const value = values[key];
      // Không ghi đè ô người đọc đang gõ.
      if (document.activeElement !== r.input) r.input.value = r.p.type === 'choice' ? String(value) : String(Number(value.toPrecision(12)) === value && String(value).length < 8 ? value : Number(value.toPrecision(4)));
      if (r.slider && document.activeElement !== r.slider) r.slider.value = valueToPosition(r.p, value);
      r.slider?.setAttribute('aria-valuetext', `${r.input.value} ${r.p.unit}`);
      r.input.disabled = r.reset.disabled = isLocked(key);
      if (r.slider) r.slider.disabled = isLocked(key);
    }
    for (const button of fixed) button.disabled = !!locked;
    if (hardNote) hardNote.textContent = hardStatus(values);
  }

  // Lỗi của máy chủ hoặc của ô nhập, hiện ngay dưới tham số được nêu tên.
  function fail(key, message) {
    const r = rows.get(key);
    if (!r) return false;
    r.error.textContent = message;
    r.error.hidden = false;
    r.input.setAttribute('aria-invalid', 'true');
    r.input.setAttribute('aria-describedby', r.error.id);
    r.box.closest('details').open = true;
    return true;
  }

  const fixed = [];
  const restore = el('button', { type: 'button' }, 'Về mặc định');
  restore.addEventListener('click', () => {
    values = defaults(parameters);
    changed();
  });
  fixed.push(restore);

  const hardKey = parameters.find((p) => p.key === 'offset_ax')?.group;
  let hardNote = null;
  const setButton = (s) => {
    const button = el('button', { type: 'button', title: s.source?.label ?? 'Nhóm tự chọn' }, s.title);
    button.addEventListener('click', () => {
      Object.assign(values, s.values);
      changed();
    });
    fixed.push(button);
    return button;
  };
  const faulty = (s) => Object.keys(s.values).some((key) => key.startsWith('offset_'));
  const sensorSets = el('fieldset', { className: 'sim-sets' }, el('legend', {}, 'Bộ cảm biến IMU'), ...sets.filter((s) => !faulty(s)).map(setButton));

  function hardRows(list) {
    const left = new Map(list.map((p) => [p.key, p]));
    const cheap = sets.filter(faulty);
    if (!cheap.length) cheap.push({ title: 'IMU rẻ như tuần 2', values: { offset_ax: 15, offset_ay: -10, offset_gyro: 0.25 } });
    const blocks = HARD.map((block, i) => el('section', { className: 'sim-fault' },
      el('h3', {}, block.title),
      el('p', { className: 'sim-fault-note' }, block.note),
      i === 0 ? el('div', { className: 'sim-sets' }, ...cheap.map(setButton)) : null,
      ...block.keys.filter((key) => left.has(key)).map((key) => {
        const p = left.get(key);
        left.delete(key);
        return row(p);
      })));
    return [...blocks, ...[...left.values()].map(row)];
  }

  const panels = groups.map((g) => {
    const list = parameters.filter((p) => p.group === g.key);
    if (g.key === hardKey) {
      hardNote = el('span', { className: 'sim-status' });
      return el('details', { className: 'sim-group' }, el('summary', {}, g.title, ' ', hardNote), ...hardRows(list));
    }
    return el('details', { className: 'sim-group', open: !narrow },
      el('summary', {}, g.title),
      g.key === 'imu' && sets.length ? sensorSets : null,
      ...list.map(row));
  });
  root.replaceChildren(el('div', { className: 'sim-controls' }, restore, ...panels));
  refresh();

  return {
    get values() { return { ...values }; },
    // Đặt nhiều giá trị một lần (thí nghiệm gợi ý, địa chỉ); các giá trị khác về mặc định.
    apply(next) {
      values = { ...defaults(parameters), ...next };
      changed();
    },
    lock(value) {
      locked = value;
      refresh();
    },
    // Khóa không có trong next (ví dụ lưu từ trước) nghĩa là giá trị mặc định, không phải giá trị đang hiện.
    show(next) {
      values = { ...defaults(parameters), ...next };
      refresh();
    },
    fail,
  };
}
