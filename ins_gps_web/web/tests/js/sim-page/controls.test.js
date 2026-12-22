import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchSample } from '../../../static/js/sim/compare.js';
import { defaults, positionToValue, valueToPosition, parseValue, toQuery, fromQuery, changedKeys, isShown, SLIDER_STEPS, nudge, hardStatus } from '../../../static/js/sim/controls.js';

// Mô tả thay thế cho sim_parameters.json.
const gps = { key: 'gps_sigma', type: 'number', min: 0.05, max: 30, step: 0.01, scale: 'log', default: 2.12 };
const accel = { key: 'accel_density', type: 'number', min: 0, max: 40000, step: 1, scale: 'log', log_min: 10, default: 400 };
const hz = { key: 'imu_hz', type: 'choice', choices: [{ value: 25 }, { value: 50 }], default: 50 };
const win = { key: 'filter_window', type: 'integer', min: 3, max: 25, step: 2, default: 5, only_when: { key: 'filter_type', values: ['moving_average'] } };
const all = [gps, accel, hz, win];

test('thanh trượt log đi và về', () => {
  for (const p of [gps, accel]) {
    assert.equal(positionToValue(p, 0), p.min);
    assert.equal(positionToValue(p, SLIDER_STEPS), p.max);
    const back = positionToValue(p, valueToPosition(p, p.default));
    assert.ok(Math.abs(back / p.default - 1) < 0.01, `${p.key}: ${back}`);
  }
  assert.equal(valueToPosition(accel, 0), 0);
  assert.equal(positionToValue(accel, 1), 10);
  assert.equal(parseValue(accel, '5'), 5, 'ô nhập số nhận mọi giá trị trong khoảng');
  assert.equal(valueToPosition(accel, 5), 1);
});

test('nấc đếm từ min và số nguyên đúng nấc', () => {
  for (let pos = 0; pos <= SLIDER_STEPS; pos += 37) assert.equal(positionToValue(win, pos) % 2, 1);
  assert.equal(parseValue(win, '4'), null);
});

test('giá trị ngoài khoảng bị từ chối', () => {
  assert.equal(parseValue(gps, '31'), null);
  assert.equal(parseValue(gps, ''), null);
  assert.equal(parseValue(win, '4.5'), null);
  assert.equal(parseValue(hz, '50'), 50);
  assert.equal(parseValue(hz, '60'), null);
});

test('địa chỉ chỉ giữ giá trị đã đổi và đọc lại được', () => {
  const values = { gps_sigma: 5, accel_density: 400, imu_hz: 25, filter_window: 5 };
  assert.deepEqual(changedKeys(all, values), ['gps_sigma', 'imu_hz']);
  assert.equal(toQuery(all, values), '?gps_sigma=5&imu_hz=25');
  assert.deepEqual(fromQuery(all, toQuery(all, values)), { values, refused: [] });
  assert.equal(toQuery(all, { ...values, gps_sigma: 2.12, imu_hz: 50 }), '');
  assert.deepEqual(fromQuery(all, '?gps_sigma=999&la=1').refused, ['gps_sigma']);
});

test('tham số chỉ hiện đúng lúc', () => {
  assert.equal(isShown(win, { filter_type: 'butterworth' }), false);
  assert.equal(isShown(win, { filter_type: 'moving_average' }), true);
  assert.equal(isShown(gps, {}), true);
});

test('mỗi lần bấm mũi tên đổi đúng một giá trị', () => {
  const wide = { min: 10, max: 200, step: 5, scale: 'linear' };
  assert.equal(nudge(wide, 50, 1), 55);
  assert.equal(nudge(wide, 50, -1), 45);
  assert.equal(nudge(wide, 200, 1), 200);
  assert.equal(nudge(win, 5, 1), 7);
  assert.ok(nudge(gps, 0.05, 1) > 0.05);
  assert.equal(nudge(accel, 0, 1), 10);
  assert.equal(nudge(accel, 10, -1), 0);
});

test('nhóm tình huống khó nói đang bật gì', () => {
  assert.equal(hardStatus({ offset_ax: 0, gap_length_s: 0, wrong_share: 0 }), 'Chưa bật tình huống nào');
  assert.equal(hardStatus({ offset_gyro: 1, gap_length_s: 15, wrong_share: 0 }), 'Đang bật: độ lệch IMU, mất GPS');
});

test('địa chỉ chép từ một ví dụ lưu sẵn mở lại đúng ví dụ đó', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8'));
  const { parameters } = read('matlab/sim_parameters.json');
  const { samples } = read('sample/sim/samples.json');
  for (const sample of samples) {
    const address = toQuery(parameters, { ...defaults(parameters), ...sample.params });
    assert.equal(matchSample(parameters, samples, fromQuery(parameters, address).values)?.name, sample.name, `${sample.name}: ${address}`);
  }
});
