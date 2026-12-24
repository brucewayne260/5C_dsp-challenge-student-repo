// Bản web tĩnh: đổi địa chỉ khi trang nằm trong thư mục con, và đọc câu trả lời đã lưu thành file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STATIC, BASE, toUrl, toRoute, dataUrl, staticFetch, isLive, keepLive } from '../../../static/js/site.js';

const SUB = '/ins-gps-5c/';

test('không có __site thì là bản chạy trên máy và địa chỉ giữ nguyên', () => {
  assert.equal(STATIC, false);
  assert.equal(BASE, '/');
  for (const path of ['/', '/mo-phong?view=3d#x', '/api/status', '#muc', 'https://a.b/c']) assert.equal(toUrl(path), path);
  assert.equal(toRoute('/documentation/bo-giai'), '/documentation/bo-giai');
  assert.equal(isLive(''), true);
  assert.equal(keepLive('?a=1'), '?a=1');
});

test('trong thư mục con: đổi đi rồi đổi lại ra như cũ, địa chỉ ngoài không đổi', () => {
  for (const path of ['/', '/mo-phong', '/documentation/bo-giai/']) assert.equal(toRoute(toUrl(path, SUB), SUB), path);
  assert.equal(toRoute('/ins-gps-5c', SUB), '/');
  assert.equal(toUrl('/mo-phong?view=3d#x', SUB), '/ins-gps-5c/mo-phong?view=3d#x');
  for (const path of ['//a.b/c', 'https://a.b/c', '#muc', 'thuat-ngu:gps']) assert.equal(toUrl(path, SUB), path);
});

test('địa chỉ /api thành file JSON, file tải về giữ tên', () => {
  assert.equal(dataUrl('/api/sim/samples', SUB), '/ins-gps-5c/api/sim/samples.json');
  assert.equal(dataUrl('/api/baseline/files/sample/imu.csv', SUB), '/ins-gps-5c/api/baseline/files/sample/imu.csv');
  assert.equal(dataUrl('/content/nav.json', SUB), '/ins-gps-5c/content/nav.json');
});

test('fetch của bản tĩnh: GET đọc file, POST bị từ chối tại chỗ và không ra mạng', async () => {
  const seen = [];
  const get = staticFetch(async (url) => { seen.push(url); return new Response('{}'); }, SUB);
  await get('/api/status');
  const answer = await get('/api/sim/run', { method: 'POST', body: '{}' });
  assert.equal(answer.status, 501);
  assert.match((await answer.json()).error, /đã tính sẵn/);
  assert.deepEqual(seen, ['/ins-gps-5c/api/status.json']);
});

test('địa chỉ của phần phát lại giữ live=1', () => {
  assert.equal(keepLive('', true), '?live=1');
  assert.equal(keepLive('?view=3d&sample=S3', true), '?view=3d&sample=S3&live=1');
});
