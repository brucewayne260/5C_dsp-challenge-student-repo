import test from 'node:test';
import assert from 'node:assert/strict';
import { fillValues, NO_DATA } from '../../../static/js/markdown.js';

const real = { sets: { k20: { imu_noise_scale: 20, clean: { runs: 40, summary: { mean_rmse: { gps: 3.1 }, ratios: { offset_over_gps: 0.4123 } } } } }, grid: { chosen_k: 20, per_k: { 20: { median_cost_ratio: 1.09 } } } };

test('số của bảng dữ liệu thật đọc từ real_study', () => {
  assert.equal(fillValues('{{real:k20.clean.mean_rmse.gps|2}} m', null, null, real), '3.10 m');
  assert.equal(fillValues('{{real:k20.clean.ratios.offset_over_gps|2}}', null, null, real), '0.41');
  assert.equal(fillValues('{{real:k20.imu_noise_scale}}', null, null, real), '20');
  assert.equal(fillValues('{{real:grid.per_k.20.median_cost_ratio|2}}', null, null, real), '1.09');
});

test('chưa có bảng thì ghi chưa có số liệu', () => {
  assert.equal(fillValues('{{real:k1.clean.mean_rmse.gps|2}}', null, null, null), NO_DATA);
  assert.equal(fillValues('{{real:k20.clean.mean_rmse.nope|2}}', null, null, real), NO_DATA);
});

test('lần tính 2 cho trung bình và lớn nhất, thiếu thì ghi chưa có số liệu', () => {
  const real2 = { sets: { k1: { clean: { summary: { mean_mean: { gps: 2.5 }, mean_max: { gps: 6.25 } } } } } };
  assert.equal(fillValues('{{real2:k1.clean.mean_mean.gps|2}} / {{real2:k1.clean.mean_max.gps|2}}', null, null, null, real2), '2.50 / 6.25');
  assert.equal(fillValues('{{real2:k1.clean.mean_mean.gps|2}}', null, null, null, null), NO_DATA);
});
