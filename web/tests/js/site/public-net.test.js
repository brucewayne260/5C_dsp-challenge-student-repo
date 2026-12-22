import test from 'node:test';
import assert from 'node:assert/strict';
import { loginUrl, explain, isReplaced, uploadTooLarge, bodyBytes, gateFetch, request } from '../../../static/js/net.js';
import { safeNext, sentence } from '../../../static/login.js';

const ORIGIN = 'https://thu-nghiem.vi-du.ts.net';
const reply = (status, data, headers = {}) => ({ status, ok: status >= 200 && status < 300, json: async () => { if (data === undefined) throw new Error('no json'); return data; }, headers: { get: (k) => headers[k] ?? null } });

test('địa chỉ quay lại: chỉ đường dẫn của trang này', () => {
  for (const good of ['/', '/documentation/cham-diem', '/mo-phong?view=real&start_s=120', '/mo-phong?view=3d&sample=S2&robust=none', '/x%20y']) assert.equal(safeNext(good, ORIGIN), good === '/' ? '/' : good);
  const bad = ['//x', '/\\x', '/%2F%2Fx', '/%5Cx', '/%2fx', 'https://x', 'javascript:alert(1)', '/a\tb', '/a\nb', '/a b', '/a%0Ab', '/%', '/%zz', '', null, 5, '/' + 'a'.repeat(512), '/dang-nhap', '/dang-nhap?next=/', '/a#b', '/a:b', '/%E0%A4%A'];
  for (const b of bad) assert.equal(safeNext(b, ORIGIN), '/', String(b).slice(0, 30));
});

test('đường dẫn mã hóa hai lần không lọt', () => {
  assert.equal(safeNext('/%252F%252Fx', ORIGIN), '/');
  assert.equal(safeNext('/%255Cx', ORIGIN), '/');
});

test('địa chỉ đăng nhập mang theo đường dẫn hiện tại', () => {
  assert.equal(loginUrl('/mo-phong?view=3d&seed=7'), '/dang-nhap?next=%2Fmo-phong%3Fview%3D3d%26seed%3D7');
  assert.equal(loginUrl('/'), '/dang-nhap');
  for (const bad of ['//evil.example', 'https://evil.example/', '/\\evil', null, undefined]) assert.equal(loginUrl(bad), '/dang-nhap');
  // đường dẫn có ký tự ngoài bảng cho phép thì quay về trang chủ, không đoán
  assert.equal(loginUrl('/mo-phong?a=b#c'), '/dang-nhap');
});

test('câu của trang đăng nhập', () => {
  assert.equal(sentence(401, { error: 'Mật khẩu không đúng.' }), 'Mật khẩu không đúng.');
  assert.match(sentence(423, { retry_after_s: 601 }), /11 phút/);
  assert.match(sentence(423, {}, 120), /2 phút/);
  assert.match(sentence(503, null), /quá nhiều người/);
  assert.match(sentence(429, null), /chờ vài giây/);
  assert.doesNotMatch(sentence(401, null), /undefined|null/);
});

test('câu lỗi chung và 409 im lặng', () => {
  assert.match(explain(503, null, '5'), /bận.*khoảng 5 giây/);
  assert.equal(explain(503, { error: 'Đang bận. Hãy thử lại sau 3 giây.' }, '3'), 'Đang bận. Hãy thử lại sau 3 giây.');
  assert.match(explain(413, null), /quá lớn/);
  assert.match(explain(500, null), /\(500\)/);
  assert.ok(isReplaced({ status: 409 }));
  assert.ok(!isReplaced({ status: 503 }));
});

test('thân yêu cầu quá giới hạn bị chặn trước khi gửi', async () => {
  const limit = 5 * 1024 * 1024;
  assert.equal(uploadTooLarge(limit, limit), null);
  assert.equal(uploadTooLarge(1000, undefined), null);
  assert.match(uploadTooLarge(12.34 * 1024 * 1024, limit), /12\.3 MB.*giới hạn 5 MB/);
  assert.equal(bodyBytes({ a: 'ă' }), 10);
  let sent = 0;
  const fake = async () => { sent += 1; return reply(200, {}); };
  await assert.rejects(request(fake, '/api/baseline/run-files', { imu: 'x'.repeat(limit + 10) }, { limit }), (e) => e.status === 413 && /giới hạn 5 MB/.test(e.message));
  assert.equal(sent, 0);
  await request(fake, '/api/x', { a: 1 }, { limit });
  assert.equal(sent, 1);
});

test('mã trả lời của mọi luồng yêu cầu', async () => {
  let logins = 0;
  const go = () => { logins += 1; };
  const ask = (res) => request(async () => res, '/api/x', { a: 1 }, { onLogin: go });
  await assert.rejects(ask(reply(401, { error: 'Cần đăng nhập.' })), (e) => e.status === 401);
  assert.equal(logins, 1);
  await assert.rejects(ask(reply(409, { error: 'Đã có việc mới hơn.', key: null })), (e) => isReplaced(e));
  await assert.rejects(ask(reply(413, { error: 'Quá lớn.' })), (e) => e.status === 413 && e.message === 'Quá lớn.');
  await assert.rejects(ask(reply(423, { error: 'Đã khóa.', retry_after_s: 90 }, { 'Retry-After': '90' })), (e) => e.status === 423 && e.retryAfter === 90);
  await assert.rejects(ask(reply(429, undefined, { 'Retry-After': '4' })), (e) => e.status === 429 && /khoảng 4 giây/.test(e.message));
  await assert.rejects(ask(reply(503, { error: 'Máy chủ đang bận.' }, { 'Retry-After': '7' })), (e) => e.status === 503 && /Máy chủ đang bận\. Hãy thử lại sau khoảng 7 giây/.test(e.message));
  await assert.rejects(ask(reply(400, { error: 'Sai tham số.', key: 'seed' })), (e) => e.key === 'seed');
  await assert.rejects(request(async () => { throw new Error('mạng'); }, '/api/x'), /Không kết nối được/);
  assert.equal(logins, 1);
});

test('fetch bọc lại đưa về đăng nhập khi 401, trừ chính việc đăng nhập', async () => {
  let logins = 0;
  const wrapped = gateFetch(async (url) => reply(401, {}), () => { logins += 1; });
  await wrapped('/content/glossary.md');
  await wrapped('/api/sim/figure', { method: 'POST' });
  assert.equal(logins, 2);
  await wrapped('/api/login', { method: 'POST' });
  await wrapped('/dang-nhap');
  await wrapped('https://khac.example/x');
  assert.equal(logins, 2);
  const ok = gateFetch(async () => reply(200, {}), () => { logins += 1; });
  await ok('/content/x');
  assert.equal(logins, 2);
});
