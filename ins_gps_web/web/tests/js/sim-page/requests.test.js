import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequester } from '../../../static/js/sim/requests.js';

// Máy chủ giả: mỗi yêu cầu chỉ được trả lời khi bài kiểm thử gọi.
function setup(options = {}) {
  const sent = [];
  const answers = [];
  const errors = [];
  const requester = createRequester({
    send: (params, n) => new Promise((resolve, reject) => sent.push({ params, n, resolve: (request = n) => resolve({ request, params }), reject })),
    onAnswer: (a) => answers.push(a.params.v),
    onError: (e, p) => errors.push([e.message, p.v]),
    ...options,
  });
  return { requester, sent, answers, errors };
}
const tick = () => new Promise((r) => setImmediate(r));

test('chỉ một yêu cầu chạy, giá trị cuối luôn được gửi', async () => {
  const t = setup();
  for (let v = 1; v <= 5; v++) t.requester.request({ v });
  assert.equal(t.sent.length, 1);
  t.sent[0].resolve();
  await tick();
  assert.deepEqual(t.sent.map((s) => s.params.v), [1, 5]);
  t.sent[1].resolve();
  await tick();
  assert.deepEqual(t.answers, [1, 5]);
});

test('sửa đối tượng sau khi gửi không đổi yêu cầu', () => {
  const t = setup();
  const params = { v: 1 };
  t.requester.request(params);
  params.v = 2;
  assert.equal(t.sent[0].params.v, 1);
});

test('câu trả lời bị vượt vẫn được hiện khi còn yêu cầu đang chờ', async () => {
  const t = setup();
  t.requester.request({ v: 1 });
  t.requester.request({ v: 2 });
  t.sent[0].resolve();
  await tick();
  assert.deepEqual(t.answers, [1]);
});

test('câu trả lời mang số cũ bị bỏ', async () => {
  const t = setup();
  t.requester.request({ v: 1 });
  t.sent[0].resolve(0);
  await tick();
  assert.deepEqual(t.answers, []);
});

test('lỗi được báo, và không báo khi đã có giá trị mới', async () => {
  const t = setup();
  t.requester.request({ v: 1 });
  t.requester.request({ v: 2 });
  t.sent[0].reject(new Error('sai 1'));
  await tick();
  assert.deepEqual(t.errors, []);
  t.sent[1].reject(new Error('sai 2'));
  await tick();
  assert.deepEqual(t.errors, [['sai 2', 2]]);
  t.requester.request({ v: 3 });
  t.sent[2].resolve();
  await tick();
  assert.deepEqual(t.answers, [3]);
});

test('cancel bỏ câu trả lời đang trên đường', async () => {
  const t = setup();
  t.requester.request({ v: 1 });
  t.requester.request({ v: 2 });
  t.requester.cancel();
  t.sent[0].resolve();
  await tick();
  assert.equal(t.sent.length, 1);
  assert.deepEqual(t.answers, []);
  t.requester.request({ v: 3 });
  t.sent[1].resolve();
  await tick();
  assert.deepEqual(t.answers, [3]);
});

test('sau destroy không còn gọi lại', async () => {
  const t = setup();
  t.requester.request({ v: 1 });
  t.requester.destroy();
  t.sent[0].resolve();
  await tick();
  assert.deepEqual(t.answers, []);
});
