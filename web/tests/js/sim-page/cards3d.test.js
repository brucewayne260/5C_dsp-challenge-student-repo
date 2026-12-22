import test from 'node:test';
import assert from 'node:assert/strict';
import { fromQuery, toQuery } from '../../../static/js/sim/controls.js';
import { cards3d, summary3d, busyText, mergeSchema, wrapDeg, refCards, warnings3d, storedAddress } from '../../../static/js/sim/cards3d.js';

const fusion = (h, gap = null) => ({ metrics: { rmse_h: h, rmse_3d: h + 1, rmse_gap: gap, yaw_deg: 1.25 }, start: null });

test('thẻ: sai số ngang đứng đầu, không có đoạn mất thì không có thẻ đó', () => {
  assert.deepEqual(cards3d(fusion(1), null).map((c) => c.key), ['rmse_h', 'rmse_3d', 'yaw_deg']);
  const [first, , gap] = cards3d(fusion(1, 2), fusion(2));
  assert.equal(first.value, '1.00 m');
  assert.equal(first.change.kind, 'better');
  assert.equal(gap.value, '2.00 m');
  assert.deepEqual(cards3d({ metrics: null }), []);
});

test('câu kết quả đúng cả khi kết hợp không tốt hơn GPS', () => {
  const data = { refs: { gps_only: { rmse_h: 5 }, imu_only: { rmse_h: 900 } } };
  assert.match(summary3d(data, fusion(1)), /kết hợp tốt hơn.*900\.00 m/);
  assert.match(summary3d(data, fusion(7)), /không tốt hơn/);
});

test('trạng thái bận', () => {
  assert.equal(busyText('idle', 9), '');
  assert.equal(busyText('data', 0.2), 'Đang tạo dữ liệu');
  assert.equal(busyText('solve', 2.7), 'Đang kết hợp, đã 2 giây');
});

test('gộp mô tả cho bảng điều chỉnh rồi tách lại', () => {
  const { schema, split } = mergeSchema({ parameters: [{ key: 'size', group: 'path' }], options: [{ key: 'bias' }], groups: [{ key: 'path', title: 'Đường' }] });
  assert.deepEqual(schema.groups.map((g) => g.key), ['path', 'solve3d']);
  assert.deepEqual(split({ size: 3, bias: 'on' }), { params: { size: 3 }, options: { bias: 'on' } });
});

test('góc được đưa về nửa vòng; bộ dữ liệu tuần 2 nói rõ thứ không có', () => {
  assert.equal(wrapDeg(359), -1);
  assert.equal(wrapDeg(-359), 1);
  const near = { metrics: { rmse_h: 1 }, start: { yaw_deg: 179, yaw_true_deg: -179 } };
  assert.match(summary3d({ refs: {} }, near), /lệch 2\.0°/);
  assert.match(summary3d({ refs: {} }, { ...fusion(1), start_reason: 'not_saved' }), /Hướng xuất phát tự đoán: không có trong dữ liệu tuần 2/);
  assert.match(summary3d({ refs: {} }, { ...fusion(1), offset_reason: 'not_estimated', start_reason: 'from_truth' }), /đang tắt.*trạng thái đúng/);
  assert.doesNotMatch(summary3d({ refs: {} }, fusion(1)), /tuần 2/);
});

test('tên thật của hai cách đối chiếu, cảnh báo, cửa sổ trượt', () => {
  const data = { refs: { gps_only: { rmse_h: 1, rmse_3d: 2 }, imu_only: { rmse_h: 3, rmse_3d: 4 } }, warnings: ['a'] };
  assert.match(refCards(data)[0].title, /lệch ăng-ten/);
  assert.match(refCards(data)[1].title, /trạng thái đúng/);
  assert.deepEqual(warnings3d(data, { warnings: ['a', 'b'] }), ['a', 'b']);
  const start = { yaw_deg: 0, yaw_true_deg: 0, heading_from_t: [1, 2, 7.04] };
  assert.match(summary3d(data, { ...fusion(1), start }, { options: { solver: 'fixedlag' } }), /từ giây 7 trở đi/);
  assert.doesNotMatch(summary3d(data, { ...fusion(1), start }, { options: { solver: 'batch' } }), /tức thời/);
});

test('tỉ lệ GPS sai hiện thành phần trăm, gửi đi như cũ', () => {
  const answer = { parameters: [{ key: 'outlierProb', group: 'gps', min: 0, max: 0.3, step: 0.01, default: 0.03 }], options: [], groups: [{ key: 'gps' }] };
  const { schema, split, toControls } = mergeSchema(answer);
  assert.deepEqual([schema.parameters[0].max, schema.parameters[0].default, schema.parameters[0].unit], [30, 3, '%']);
  assert.equal(split({ outlierProb: 3 }).params.outlierProb, 0.03);
  assert.equal(toControls({ outlierProb: 0.1 }).outlierProb, 10);
});

test('sau 5 giây thì nói cấu hình này tính lâu', () => {
  assert.doesNotMatch(busyText('solve', 4.9), /lâu hơn/);
  assert.match(busyText('solve', 5), /đã 5 giây\. Cấu hình này tính lâu hơn bình thường/);
});

test('địa chỉ của bộ lưu sẵn nêu tên bộ và tùy chọn đã đổi', () => {
  const sample = { name: 'S2', options: { robust: 'huber', robust_k: 2.5 } };
  assert.equal(storedAddress(sample, { robust: 'huber', robust_k: 2.5 }), '?view=3d&sample=S2');
  assert.equal(storedAddress(sample, { robust: 'none', robust_k: 2.5 }), '?view=3d&sample=S2&robust=none');
});

test('địa chỉ ghi tỉ lệ 0..0.3, bảng điều chỉnh hiện phần trăm', () => {
  const answer = { parameters: [{ key: 'outlierProb', group: 'gps', type: 'number', min: 0, max: 0.3, step: 0.01, default: 0.03 }], options: [], groups: [{ key: 'gps' }] };
  const { address, split, toControls } = mergeSchema(answer);
  for (const share of [0.1, 0.3]) {
    const written = toQuery(address.parameters, split({ outlierProb: share * 100 }).params);
    assert.equal(written, `?outlierProb=${share}`);
    const back = toControls(fromQuery(address.parameters, written).values);
    assert.equal(back.outlierProb, Number((share * 100).toFixed(6)));
    assert.equal(split(back).params.outlierProb, share);
  }
});
