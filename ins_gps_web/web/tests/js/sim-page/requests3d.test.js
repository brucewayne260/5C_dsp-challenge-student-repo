import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlow } from '../../../static/js/sim/requests3d.js';

// Máy chủ giả: chỉ trả lời khi bài kiểm thử gọi.
function setup(extra = {}) {
  const calls = [];
  const shown = [];
  const errors = [];
  let state = null;
  const open = (kind, extra) => new Promise((resolve, reject) => calls.push({ kind, ...extra, resolve, reject }));
  const flow = createFlow({
    getData: (params) => open('data', { params }),
    getFusion: (id, options) => open('solve', { id, options }),
    onData: (a) => shown.push(`data ${a.data_id}`),
    onFusion: (a) => shown.push(`fusion ${a.tag}`),
    onState: (s) => { state = s; },
    onError: (e, step) => errors.push(`${step}: ${e.message}`),
    ...extra,
  });
  return { flow, calls, shown, errors, state: () => state, kinds: () => calls.map((c) => c.kind) };
}
const tick = () => new Promise((r) => setImmediate(r));
const answer = async (call, value) => { call.resolve(value); await tick(); };

test('dữ liệu trước, kết hợp sau, rồi đứng yên', async () => {
  const t = setup();
  t.flow.want({ size: 1 }, { bias: 'on' });
  assert.deepEqual(t.kinds(), ['data']);
  assert.equal(t.state().phase, 'data');
  await answer(t.calls[0], { data_id: 'A' });
  assert.equal(t.state().phase, 'solve');
  await answer(t.calls[1], { tag: 1 });
  assert.deepEqual(t.shown, ['data A', 'fusion 1']);
  assert.deepEqual(t.state(), { phase: 'idle', dataStale: false, fusionStale: false, fusionState: 'solving' });
});

test('chỉ đổi tùy chọn bộ giải thì không tạo lại dữ liệu', async () => {
  const t = setup();
  t.flow.want({ size: 1 }, { bias: 'on' });
  await answer(t.calls[0], { data_id: 'A' });
  await answer(t.calls[1], { tag: 1 });
  t.flow.want({ size: 1 }, { bias: 'off' });
  assert.deepEqual(t.kinds(), ['data', 'solve', 'solve']);
  assert.equal(t.state().fusionStale, true);
  assert.equal(t.state().dataStale, false);
});

test('đổi dữ liệu khi đang giải: kết quả cũ bị bỏ, giá trị cuối luôn được giải', async () => {
  const t = setup();
  t.flow.want({ size: 1 }, {});
  await answer(t.calls[0], { data_id: 'A' });
  t.flow.want({ size: 2 }, {});
  t.flow.want({ size: 3 }, {});
  assert.deepEqual(t.kinds(), ['data', 'solve', 'data']);
  await answer(t.calls[2], { data_id: 'B' });       // dữ liệu của size 2
  await answer(t.calls[1], { tag: 'cũ' });          // lời giải của A
  assert.deepEqual(t.calls[3].params, { size: 3 });
  await answer(t.calls[3], { data_id: 'C' });
  const solve = t.calls.at(-1);
  assert.equal(solve.id, 'C');
  await answer(solve, { tag: 'mới' });
  assert.deepEqual(t.shown, ['data A', 'data B', 'data C', 'fusion mới']);
});

test('quay về giá trị cũ thì câu trả lời đang tới bị bỏ', async () => {
  const t = setup();
  t.flow.want({ size: 1 }, {});
  await answer(t.calls[0], { data_id: 'A' });
  await answer(t.calls[1], { tag: 1 });
  t.flow.want({ size: 2 }, {});
  t.flow.want({ size: 1 }, {});
  await answer(t.calls[2], { data_id: 'B' });
  assert.deepEqual(t.shown, ['data A', 'fusion 1']);
  assert.equal(t.state().phase, 'idle');
});

test('410: xin lại dữ liệu một lần, lần nữa thì báo lỗi', async () => {
  const t = setup();
  const gone = () => Object.assign(new Error('máy chủ đã bỏ dữ liệu'), { status: 410 });
  t.flow.want({ size: 1 }, {});
  await answer(t.calls[0], { data_id: 'A' });
  t.calls[1].reject(gone());
  await tick();
  assert.equal(t.calls[2].kind, 'data');
  await answer(t.calls[2], { data_id: 'B' });
  t.calls[3].reject(gone());
  await tick();
  assert.equal(t.calls.length, 4);
  assert.deepEqual(t.errors, ['solve: máy chủ đã bỏ dữ liệu']);
});

test('lỗi được báo một lần, không tự lặp; đổi lại thì thử lại', async () => {
  const t = setup();
  t.flow.want({ size: 1 }, {});
  t.calls[0].reject(new Error('sai'));
  await tick();
  assert.equal(t.calls.length, 1);
  assert.deepEqual(t.errors, ['data: sai']);
  t.flow.want({ size: 1 }, {});
  assert.equal(t.calls.length, 2);
});

test('409: lời giải bị thay thì bỏ im lặng, giá trị mới hơn vẫn được giải', async () => {
  const t = setup();
  const replaced = () => Object.assign(new Error('đã thay'), { status: 409 });
  t.flow.want({ size: 1 }, { bias: 'on' });
  await answer(t.calls[0], { data_id: 'A' });
  t.flow.want({ size: 1 }, { bias: 'off' });
  t.calls[1].reject(replaced());
  await tick();
  assert.deepEqual(t.calls[2].options, { bias: 'off' });
  t.calls[2].reject(replaced());
  await tick();
  assert.equal(t.calls.length, 3);
  assert.deepEqual(t.errors, []);
});

test('kết quả mang data_id khác không được vẽ', async () => {
  const t = setup();
  t.flow.want({ size: 1 }, {});
  await answer(t.calls[0], { data_id: 'A' });
  await answer(t.calls[1], { tag: 'lạc', data_id: 'B' });
  assert.deepEqual(t.shown, ['data A']);
});

test('không có GTSAM: có dữ liệu, không giải, không nói đang kết hợp', async () => {
  const t = setup({ solver: false });
  t.flow.want({ size: 1 }, {});
  await answer(t.calls[0], { data_id: 'A' });
  assert.deepEqual(t.kinds(), ['data']);
  assert.equal(t.state().fusionState, 'unavailable');
});

test('ví dụ lưu sẵn: dùng kết quả kèm theo, đổi tùy chọn mới giải', async () => {
  const t = setup();
  t.flow.want({ name: 'S2' }, { bias: 'on' });
  await answer(t.calls[0], { data_id: 'S', stored: { tag: 'lưu' }, storedOptions: { bias: 'on' } });
  assert.deepEqual(t.shown, ['data S', 'fusion lưu']);
  assert.equal(t.calls.length, 1);
  t.flow.want({ name: 'S2' }, { bias: 'off' });
  assert.deepEqual(t.kinds(), ['data', 'solve']);
});

test('lỗi 500: không tự lặp, chỉ thử lại khi bấm', async () => {
  const t = setup();
  t.flow.want({ size: 1 }, {});
  await answer(t.calls[0], { data_id: 'A' });
  t.calls[1].reject(Object.assign(new Error('bộ giải dừng'), { status: 500 }));
  await tick();
  assert.equal(t.calls.length, 2);
  assert.equal(t.state().fusionState, 'none');
  t.flow.retry();
  assert.deepEqual(t.kinds(), ['data', 'solve', 'solve']);
});
