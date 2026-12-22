// Thẻ kết quả, so với lần trước, ghim và các thí nghiệm gợi ý. Mọi câu về kết quả được ghép từ số của lần chạy.
export const METHODS = [['fused', 'Kết hợp IMU + GPS'], ['gps_only', 'Chỉ dùng GPS'], ['imu_only', 'Chỉ dùng IMU']];
export const MAX_PINS = 3;

const m = (value) => `${value.toFixed(2)} m`;

// Lệch dưới 1 % được coi là như cũ.
export function change(before, now) {
  if (before == null || now == null) return { kind: 'none', text: '' };
  const diff = now - before;
  if (Math.abs(diff) <= 0.01 * before) return { kind: 'same', text: 'gần như lần trước' };
  const share = before > 0 ? ` (${Math.round((Math.abs(diff) / before) * 100)} %)` : '';
  return diff < 0
    ? { kind: 'better', text: `tốt hơn lần trước ${m(-diff)}${share}` }
    : { kind: 'worse', text: `kém hơn lần trước ${m(diff)}${share}` };
}

export function cards(run, previous) {
  return METHODS.map(([key, title]) => {
    const now = run.metrics?.[key];
    if (!now) return { key, title, rmse: null, mean: null, change: change() };
    return { key, title, rmse: m(now.rmse), mean: m(now.mean), change: change(previous?.metrics?.[key]?.rmse, now.rmse) };
  });
}

// Các tham số mà câu trả lời đang hiện khác với bảng điều chỉnh (A7 điểm 1).
export function differing(parameters, shown, values) {
  const same = (a, b) => a === b || (typeof a === 'number' && Math.abs(a - b) <= 1e-9 * Math.abs(a));
  return parameters.filter((p) => !shown || !same(shown[p.key] ?? p.default, values[p.key] ?? p.default));
}

// Ví dụ lưu sẵn đúng với bộ giá trị (khóa không có thì tính là mặc định), hoặc undefined.
export const matchSample = (parameters, samples, values) => samples.find((s) => !differing(parameters, s.params, values).length);

export function valueText(p, value) {
  const text = p.type === 'choice' ? p.choices.find((c) => c.value === value)?.label : Number(Number(value).toPrecision(3));
  return `${p.name}: ${text}${p.unit ? ` ${p.unit}` : ''}`;
}

// Kết quả để so sánh là kết quả lúc đứng yên gần nhất trước khi bắt đầu đổi, không phải câu trả lời ngay trước đó.
export function createReference() {
  let rested = null;
  let reference = null;
  let moving = false;
  return {
    change() {
      if (!moving) reference = rested;
      moving = true;
    },
    first(result) { rested ??= result; },
    rest(result) {
      rested = result;
      moving = false;
    },
    get value() { return reference; },
  };
}

export function sinceText(parameters, before, now) {
  const changed = differing(parameters, before, now);
  if (!changed.length) return 'So với lần trước (cùng giá trị).';
  if (changed.length > 1) return `So với lần trước (${changed.length} thông số khác).`;
  const [p] = changed;
  const short = (v) => (p.type === 'choice' ? p.choices.find((o) => o.value === v)?.label : Number(Number(v).toPrecision(3)));
  return `So với trước khi đổi ${p.name} (${short(before[p.key] ?? p.default)} → ${short(now[p.key] ?? p.default)}${p.unit ? ` ${p.unit}` : ''}).`;
}

export function pinTitle(schema, params) {
  // Khóa không có (ví dụ cũ) tính là mặc định; số lệch vì làm tròn không tính là đã đổi.
  const changed = differing(schema.parameters, params, {});
  if (!changed.length) return 'Mặc định';
  return changed.map((p) => valueText(p, params[p.key])).join(', ');
}

export function addPin(pins, pin) {
  return [...pins.filter((other) => other.title !== pin.title), pin].slice(-MAX_PINS);
}

// Độ lệch của một IMU rẻ như dữ liệu tuần 2.
const CHEAP = { offset_ax: 15, offset_ay: -10, offset_gyro: 0.25 };

export const EXPERIMENTS = [
  { key: 'gps10', title: 'GPS nhiễu gấp 10', values: (d) => ({ gps_sigma: d.gps_sigma * 10 }),
    look: 'Trên bản đồ, điểm GPS văng xa hơn. Xem đường kết hợp xấu đi bao nhiêu so với các điểm GPS.' },
  { key: 'imu100', title: 'IMU nhiễu gấp 100', values: (d) => ({ accel_density: d.accel_density * 100, gyro_density: d.gyro_density * 100 }),
    look: 'Xem tín hiệu IMU rung mạnh và đường chỉ dùng IMU. GPS vẫn giữ đường kết hợp lại.' },
  { key: 'nofilter', title: 'Tắt bộ lọc', values: () => ({ filter_type: 'none' }),
    look: 'Xem tín hiệu và phổ tần số thay đổi, rồi xem vị trí cuối đổi nhiều hay ít.' },
  { key: 'trustgps', title: 'Thuật toán quá tin GPS', values: () => ({ believed_gps_noise: 0.1 }),
    look: 'Đường kết hợp bám theo từng điểm GPS và ngoằn ngoèo hơn. Lần này tính lâu hơn và có cảnh báo, vì tổng độ lệch lớn hơn nhiều so với mức thuật toán chờ đợi.' },
  { key: 'gps10hz', title: 'GPS đo 10 lần mỗi giây', values: () => ({ gps_hz: 10 }),
    look: 'Số chấm tăng. Xem sai số đổi ra sao khi có nhiều điểm GPS hơn.' },
  { key: 'offset', title: 'IMU bị lệch', needs: 'offset_ax', values: () => ({ ...CHEAP }),
    look: 'Đường chỉ dùng IMU cong đi. Xem đường kết hợp có bị kéo lệch theo không.' },
  { key: 'findoffset', title: 'Cho thuật toán tự tìm độ lệch', needs: 'offset_ax', values: () => ({ ...CHEAP, estimate_offset: 'on' }),
    look: 'So ba độ lệch ước lượng với giá trị thật trong bảng.' },
  { key: 'gap', title: 'Mất GPS 15 giây', needs: 'gap_length_s', values: () => ({ gap_start_s: 20, gap_length_s: 15 }),
    look: 'Trên bản đồ, đoạn không có GPS được vẽ khác đi. Xem đường trong đoạn đó.' },
  { key: 'wrong', title: 'GPS báo sai 10 %', needs: 'wrong_share', values: () => ({ wrong_share: 10 }),
    look: 'Những lần đo sai được khoanh tròn. Xem đường có bị kéo lệch không và sai số đổi bao nhiêu.' },
  { key: 'huber', title: 'Bật Huber', needs: 'wrong_share', values: () => ({ wrong_share: 10, huber: 'on' }),
    look: 'Vẫn những lần đo sai đó, nhưng chúng được kéo yếu hơn. So sai số với lúc chưa bật.' },
  { key: 'all', title: 'Tất cả cùng lúc', needs: 'offset_ax', values: () => ({ ...CHEAP, gap_start_s: 20, gap_length_s: 15, wrong_share: 10, estimate_offset: 'on', huber: 'on' }),
    look: 'Ba lỗi và hai cách chữa cùng bật. Tắt từng cách chữa để xem nó giúp được gì.' },
  { key: 'nofault', title: 'Tìm độ lệch khi không có độ lệch', needs: 'estimate_offset', values: () => ({ estimate_offset: 'on' }),
    look: 'IMU không hề bị lệch mà thuật toán vẫn đi tìm: xem cách chữa thừa đổi kết quả ra sao.' },
];

// Câu nói về kết quả của một thí nghiệm, so với lần chạy trước khi bấm.
const DEG = 180 / Math.PI;
const G = 9.81;

// Bảng độ lệch thật và ước lượng; câu trả lời cũ không có trường này.
export function offsetRows(offset) {
  if (!offset?.est) return [];
  return [['ax', 'Gia tốc hướng trước', 1000 / G, 'mg', 1], ['ay', 'Gia tốc hướng trái', 1000 / G, 'mg', 1], ['gyro', 'Tốc độ quay', DEG, '°/s', 3]]
    .map(([key, name, factor, unit, digits]) => ({
      name,
      // Với dữ liệu thật không có độ lệch thật.
      truth: offset.true ? `${(offset.true[key] * factor).toFixed(digits)} ${unit}` : null,
      estimate: `${(offset.est[key] * factor).toFixed(digits)} ± ${(3 * offset.sigma[key] * factor).toFixed(digits)} ${unit}`,
    }));
}

export function verdict(run, before) {
  const now = run.metrics;
  if (!now) return 'Lần chạy này không có đường thật nên không chấm được.';
  const parts = [`Sai số của cách kết hợp là ${m(now.fused.rmse)}, của GPS một mình là ${m(now.gps_only.rmse)}.`];
  const moved = change(before?.metrics?.fused?.rmse, now.fused.rmse);
  if (moved.text) parts.push(`Cách kết hợp ${moved.text}.`);
  if (now.fused.rmse >= now.gps_only.rmse) parts.push('Lần này cách kết hợp không tốt hơn dùng GPS một mình.');
  const gap = now.gap?.fused;
  if (gap) parts.push(`Trong đoạn mất GPS, sai số của cách kết hợp là ${m(gap.rmse)}.`);
  if (run.converged === false) parts.push('Bộ giải chưa hội tụ nên kết quả có thể chưa tốt.');
  return parts.join(' ');
}
