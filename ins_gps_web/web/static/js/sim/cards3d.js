// Thẻ kết quả, các câu và trạng thái bận của tab 3D. Mọi câu ghép từ số của lần chạy.
import { change } from './compare.js';

export const NOTE_3D = 'Đây là dữ liệu 3D của tuần 2, với tần số và loại nhiễu khác. Không so các số ở đây với số của tab 2D.';

const m = (v) => (v == null ? null : `${v.toFixed(2)} m`);

// Sai số ngang đứng đầu (số chính của tuần 2). previous là kết quả lúc đứng yên trước khi đổi.
export function cards3d(fusion, previous) {
  const now = fusion.metrics;
  if (!now) return [];
  const before = previous?.metrics;
  const card = (key, title, format) => ({
    key, title,
    value: now[key] == null ? null : format(now[key]),
    change: change(before?.[key], now[key]),
  });
  return [
    card('rmse_h', 'Sai số ngang (RMSE)', m),
    card('rmse_3d', 'Sai số 3D (RMSE)', m),
    card('rmse_gap', 'Trong đoạn mất GPS', m),
    { key: 'yaw_deg', title: 'Sai số hướng', value: now.yaw_deg == null ? null : `${now.yaw_deg.toFixed(1)}°`, change: { kind: 'none', text: '' } },
  ].filter((c) => c.value !== null);
}

// Góc tính bằng độ; hiệu hai góc đưa về khoảng từ -180 đến 180.
export const wrapDeg = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

// Lý do một trường để trống, do máy chủ nêu.
export const REASONS = {
  not_estimated: 'Độ lệch của IMU không được ước lượng vì đang tắt.',
  not_saved: 'không có trong dữ liệu tuần 2.',
  from_truth: 'Cách kết hợp xuất phát từ trạng thái đúng nên không tự đoán hướng.',
};
const reason = (what, code) => (code === 'not_saved' ? `${what}: ${REASONS.not_saved}` : REASONS[code]);

export const IMU_NAME = 'Chỉ dùng IMU, bắt đầu từ trạng thái đúng';
export const IMU_WHY = 'Ở tab này cách chỉ dùng IMU được cho biết trạng thái đầu đúng như ở tuần 2, còn ở tab 2D thì không, nên hai số không so với nhau được.';
export const GPS_NAME = 'Chỉ dùng GPS (gồm cả khoảng lệch ăng-ten)';

// Hai cách để đối chiếu, chấm trên máy chủ.
export function refCards(data) {
  return [['gps_only', GPS_NAME], ['imu_only', IMU_NAME]]
    .filter(([key]) => data.refs?.[key])
    .map(([key, title]) => ({ key, title, value: m(data.refs[key].rmse_h), detail: `Sai số 3D: ${m(data.refs[key].rmse_3d)}` }));
}

export const warnings3d = (data, fusion) => [...new Set([...(data?.warnings ?? []), ...(fusion?.warnings ?? [])])];

export function summary3d(data, fusion, { options = {} } = {}) {
  const now = fusion?.metrics;
  if (!now) return 'Chưa có kết quả kết hợp.';
  const gps = data.refs?.gps_only?.rmse_h;
  const imu = data.refs?.imu_only?.rmse_h;
  const parts = [`Sai số ngang của cách kết hợp là ${m(now.rmse_h)}.`];
  if (gps != null) {
    parts.push(`Chỉ dùng GPS là ${m(gps)}, ${now.rmse_h < gps ? 'kết hợp tốt hơn' : 'lần này kết hợp không tốt hơn'}.`);
  }
  if (imu != null) parts.push(`${IMU_NAME}, là ${m(imu)}. ${IMU_WHY}`);
  if (fusion.start) {
    parts.push(`Hướng xuất phát tự đoán lệch ${Math.abs(wrapDeg(fusion.start.yaw_deg - fusion.start.yaw_true_deg)).toFixed(1)}°.`);
  }
  if (!fusion.offset && fusion.offset_reason) parts.push(reason('Độ lệch ước lượng của IMU', fusion.offset_reason));
  if (!fusion.start && fusion.start_reason) parts.push(reason('Hướng xuất phát tự đoán', fusion.start_reason));
  const used = fusion.start?.heading_from_t;
  if (options.solver === 'fixedlag' && used?.length) {
    parts.push(`Kết quả chỉ là tức thời từ giây ${Number(used.at(-1).toFixed(1))} trở đi, vì lúc xuất phát đã dùng các số đo GPS tới đó.`);
  }
  return parts.join(' ');
}

export function busyText(phase, seconds) {
  if (phase === 'idle') return '';
  const passed = seconds >= 1 ? `, đã ${Math.floor(seconds)} giây` : '';
  const slow = seconds >= 5 ? '. Cấu hình này tính lâu hơn bình thường; bạn vẫn đổi được thiết lập bất cứ lúc nào' : '';
  return `${phase === 'data' ? 'Đang tạo dữ liệu' : 'Đang kết hợp'}${passed}${slow}`;
}

// Bảng điều chỉnh dùng chung một mô tả; khi gửi thì tách tham số dữ liệu và tùy chọn của bộ giải.
const PERCENT = ['outlierProb'];
const round = (v) => Number(v.toPrecision(12));

export function mergeSchema(answer) {
  const scale = (values, factor) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, PERCENT.includes(k) ? round(v * factor) : v]));
  const parameters = answer.parameters.map((p) => (PERCENT.includes(p.key)
    ? { ...p, name: 'Tỉ lệ GPS báo sai', unit: '%', min: p.min * 100, max: round(p.max * 100), step: round(p.step * 100), default: round(p.default * 100) }
    : p));
  const options = (answer.options ?? []).map((o) => ({ ...o, group: o.group ?? 'solve3d' }));
  const groups = [...answer.groups];
  if (options.some((o) => o.group === 'solve3d') && !groups.some((g) => g.key === 'solve3d')) {
    groups.push({ key: 'solve3d', title: 'Cách kết hợp' });
  }
  const optionKeys = new Set(options.map((o) => o.key));
  return {
    schema: { parameters: [...parameters, ...options], groups, sets: answer.sets ?? [] },
    optionKeys,
    toControls: (values) => scale(values, 100),
    // Mô tả theo đơn vị gốc, để đọc và ghi địa chỉ.
    address: { parameters: [...answer.parameters, ...options], groups, sets: [] },
    split(values) {
      const params = {};
      const chosen = {};
      for (const [key, value] of Object.entries(scale(values, 0.01))) (optionKeys.has(key) ? chosen : params)[key] = value;
      return { params, options: chosen };
    },
  };
}

// Địa chỉ của một bộ lưu sẵn: tên bộ và những tùy chọn khác với tùy chọn đã lưu cùng nó.
export function storedAddress(sample, options) {
  const query = new URLSearchParams({ view: '3d', sample: sample.name });
  for (const [key, value] of Object.entries(options)) if (value !== sample.options[key]) query.set(key, value);
  return `?${query}`;
}
