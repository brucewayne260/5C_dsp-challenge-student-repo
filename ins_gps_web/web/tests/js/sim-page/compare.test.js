import test from 'node:test';
import assert from 'node:assert/strict';
import { change, cards, pinTitle, addPin, verdict, differing, matchSample, createReference, sinceText, offsetRows, EXPERIMENTS } from '../../../static/js/sim/compare.js';

const run = (fused, gps = 3) => ({ converged: true, metrics: { fused: { rmse: fused, mean: fused }, gps_only: { rmse: gps, mean: gps }, imu_only: { rmse: 9, mean: 8 } } });

test('so với lần trước bằng chữ và số', () => {
  assert.equal(change(2, 1).kind, 'better');
  assert.match(change(2, 1).text, /tốt hơn lần trước 1\.00 m \(50 %\)/);
  assert.equal(change(1, 2).kind, 'worse');
  assert.equal(change(1, 1.005).kind, 'same');
  assert.equal(change(undefined, 1).text, '');
});

test('thẻ kết quả, kể cả khi không có đường thật', () => {
  assert.equal(cards(run(0.5), null)[0].rmse, '0.50 m');
  assert.equal(cards({ metrics: null }, run(1))[0].rmse, null);
});

test('câu kết quả đúng cả khi kết hợp không tốt hơn', () => {
  assert.doesNotMatch(verdict(run(0.5), run(1)), /không tốt hơn/);
  assert.match(verdict(run(4), run(1)), /kém hơn lần trước.*không tốt hơn dùng GPS/);
  assert.match(verdict({ metrics: null }), /không chấm được/);
});

test('tối đa ba ghim, tiêu đề là các giá trị đã đổi', () => {
  const schema = { parameters: [{ key: 'gps_hz', name: 'Tần số GPS', unit: 'Hz', type: 'number', default: 2 }] };
  assert.equal(pinTitle(schema, { gps_hz: 2 }), 'Mặc định');
  assert.equal(pinTitle(schema, { gps_hz: 10 }), 'Tần số GPS: 10 Hz');
  let pins = [];
  for (const title of ['a', 'b', 'c', 'd', 'b']) pins = addPin(pins, { title });
  assert.deepEqual(pins.map((p) => p.title), ['c', 'd', 'b']);
});

test('thí nghiệm của phần A tính giá trị từ mặc định', () => {
  assert.equal(EXPERIMENTS.filter((e) => !e.needs).length, 5);
  assert.deepEqual(EXPERIMENTS[1].values({ accel_density: 400, gyro_density: 0.005 }), { accel_density: 40000, gyro_density: 0.5 });
});

test('giá trị khác nhau giữa đường đang hiện và bảng điều chỉnh', () => {
  const list = [{ key: 'gps_sigma' }, { key: 'filter_type' }];
  const values = { gps_sigma: 2.123322575165619, filter_type: 'fir' };
  assert.deepEqual(differing(list, { gps_sigma: 2.12332257516562, filter_type: 'fir' }, values), []);
  assert.deepEqual(differing(list, { ...values, gps_sigma: 2.2 }, values).map((p) => p.key), ['gps_sigma']);
  assert.equal(differing(list, null, values).length, 2);
});

test('so với kết quả lúc đứng yên trước khi đổi, không phải câu trả lời ngay trước', () => {
  const ref = createReference();
  ref.change();
  assert.equal(ref.value, null);
  ref.first('a');
  ref.rest('a');
  ref.change();
  ref.first('b');
  ref.change();
  assert.equal(ref.value, 'a');
  ref.rest('c');
  assert.equal(ref.value, 'a', 'câu so sánh còn nguyên khi đã đứng yên');
  ref.change();
  assert.equal(ref.value, 'c');
});

test('câu nói đã đổi gì', () => {
  const list = [{ key: 'gps_sigma', name: 'Nhiễu GPS', unit: 'm' }, { key: 'gps_hz', name: 'Tần số GPS', unit: 'Hz' }];
  const before = { gps_sigma: 2.123322575165619, gps_hz: 2 };
  assert.equal(sinceText(list, before, { ...before, gps_sigma: 9 }), 'So với trước khi đổi Nhiễu GPS (2.12 → 9 m).');
  assert.equal(sinceText(list, before, { gps_sigma: 9, gps_hz: 5 }), 'So với lần trước (2 thông số khác).');
});

test('tình huống khó: bảy thí nghiệm, bảng độ lệch, câu trả lời cũ', () => {
  assert.equal(EXPERIMENTS.filter((e) => e.needs).length, 7);
  assert.deepEqual(offsetRows(undefined), []);
  assert.deepEqual(offsetRows({ true: { ax: 0 }, est: null }), []);
  const offset = { true: { ax: 0.14715, ay: -0.0981, gyro: Math.PI / 720 }, est: { ax: 0.14715, ay: -0.0981, gyro: 0 }, sigma: { ax: 0.00981, ay: 0.00981, gyro: 0 } };
  assert.deepEqual(offsetRows(offset)[0], { name: 'Gia tốc hướng trước', truth: '15.0 mg', estimate: '15.0 ± 3.0 mg' });
  assert.equal(offsetRows(offset)[2].truth, '0.250 °/s');
  assert.deepEqual(differing([{ key: 'huber', default: 'off' }], { gps_hz: 2 }, { huber: 'off' }), []);
});

test('đường dẫn trùng ví dụ nào thì chọn ví dụ đó', () => {
  const list = [{ key: 'gps_hz', default: 2 }, { key: 'huber', default: 'off' }];
  const samples = [{ name: 'baseline', params: { gps_hz: 2 } }, { name: 'huber', params: { gps_hz: 2, huber: 'on' } }];
  assert.equal(matchSample(list, samples, { gps_hz: 2, huber: 'on' }).name, 'huber');
  assert.equal(matchSample(list, samples, { gps_hz: 2, huber: 'off' }).name, 'baseline');
  assert.equal(matchSample(list, samples, { gps_hz: 5, huber: 'on' }), undefined);
});

test('tiêu đề ghim: ví dụ cũ thiếu khóa mới và số lệch vì làm tròn không tính là đã đổi', () => {
  const schema = { parameters: [{ key: 'gps_sigma', name: 'Nhiễu GPS', unit: 'm', type: 'number', default: 2.123322575165619 }, { key: 'huber', name: 'Huber', unit: '', type: 'choice', default: 'off', choices: [{ value: 'on', label: 'Bật' }] }] };
  assert.equal(pinTitle(schema, { gps_sigma: 2.12332257516562 }), 'Mặc định');
  assert.equal(pinTitle(schema, { gps_sigma: 2.12332257516562, huber: 'on' }), 'Huber: Bật');
});

test('độ lệch của dữ liệu thật: có ước lượng, không có giá trị thật', () => {
  const rows = offsetRows({ true: null, est: { ax: 0.1, ay: 0.2, gyro: 0.001 }, sigma: { ax: 0.01, ay: 0.01, gyro: 0.0001 } });
  assert.equal(rows.length, 3);
  assert.equal(rows[0].truth, null);
  assert.match(rows[0].estimate, /±/);
});
