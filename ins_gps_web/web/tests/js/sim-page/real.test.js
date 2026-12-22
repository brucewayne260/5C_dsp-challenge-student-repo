import test from 'node:test';
import assert from 'node:assert/strict';
import { toSchema, realCards, unavailableText, SCALE_SENTENCE, CHOSEN_SCALE } from '../../../static/js/sim/indexReal.js';

test('mô tả tham số: mảng hoặc {parameters, groups}', () => {
  const p = [{ key: 'a', group: 'g1' }, { key: 'b', group: 'g2' }, { key: 'c', group: 'g1' }];
  assert.deepEqual(toSchema({ parameters: p }).groups.map((g) => g.key), ['g1', 'g2']);
  assert.equal(toSchema({ parameters: { parameters: p, groups: [{ key: 'x', title: 'X' }] } }).groups[0].title, 'X');
});

test('thẻ GPS nói rõ nhiễu là của nhóm', () => {
  const run = { metrics: { fused: { rmse: 3, mean: 2 }, gps_only: { rmse: 2, mean: 2 } } };
  assert.match(realCards(run).find((c) => c.key === 'gps_only').title, /do nhóm cộng/);
});

test('câu về hệ số nhiễu nói 1 là giả định và 20 chọn không nhìn đường tham chiếu', () => {
  assert.equal(CHOSEN_SCALE, 20);
  assert.match(SCALE_SENTENCE, /giả định, chưa kiểm chứng/);
  assert.match(SCALE_SENTENCE, /không dùng đường tham chiếu/);
});

test('câu khi thiếu MATLAB hay thiếu file không nói giấy phép cấm lưu', () => {
  const missing = unavailableText({ available: false, reason: 'Máy này chưa có gói gtsam.' }, true);
  const noMatlab = unavailableText({ available: true, reason: '' }, false);
  assert.match(missing, /Máy này chưa có gói gtsam/);
  assert.match(noMatlab, /cần MATLAB/);
  for (const text of [missing, noMatlab]) {
    assert.match(text, /chọn không đóng gói/);
    assert.doesNotMatch(text, /giấy phép không cho|vì giấy phép/);
  }
});

test('câu cảnh báo khi file khác bản đã kiểm', async () => {
  const { CHANGED_TEXT } = await import('../../../static/js/sim/indexReal.js');
  assert.match(CHANGED_TEXT, /khác với bản/);
  assert.match(CHANGED_TEXT, /bảng kiểm chứng .* không áp dụng/);
});
