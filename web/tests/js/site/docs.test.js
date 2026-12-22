import test from 'node:test';
import { fillValues } from '../../../static/js/markdown.js';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { codeLines, formatValue, lineOf, pseudoLines } from '../../../static/js/blocks.js';
import { sweepNotes } from '../../../static/js/figures.js';

const web = fileURLToPath(new URL('../../../', import.meta.url));
const content = join(web, 'content');
const docs = join(content, 'documentation');
const nav = JSON.parse(readFileSync(join(content, 'nav.json'), 'utf8'));
const names = nav.groups.flatMap((g) => g.items).find((i) => i.path === '/documentation').children.map((c) => c.path.split('/').pop());
const files = ['index', ...names].map((n) => join(docs, `${n}.md`)).filter(existsSync);
const read = (f) => readFileSync(f, 'utf8');
const blocks = (kind) => files.flatMap((f) => [...read(f).matchAll(new RegExp('```' + kind + '\\r?\\n([\\s\\S]*?)```', 'g'))].map((m) => [f, m[1].trim()]));
const STEPS = ['doc-du-lieu', 'loc-nhieu', 'khoi-tao', 'gop-imu', 'dat-cham', 'tinh-do-lech', 'giai-he', 'cap-nhat', 'cham-diem'];
const core = join(web, '..', 'ins_gps_2d');

test('mỗi trang trong nav.json có file và đủ các phần', () => {
  assert.equal(names.length, 15);
  for (const name of ['index', ...names]) assert.ok(existsSync(join(docs, `${name}.md`)), `thiếu ${name}.md`);
  // Bài hướng dẫn từng bước có khung riêng, kiểm ở tests/ui/doc_pages.test.mjs và ở bài kiểm tra bên dưới.
  for (const name of names.filter((n) => n !== 'huong-dan-mo-phong')) {
    const s = read(join(docs, `${name}.md`));
    for (const part of [/^# /m, /Nói ngắn gọn/, /^## Ví dụ đời thường/m, /^## Lý thuyết/m, /<details>/, /^## Thử ngay/m, /^## Trong dự án này/m, /^## Tham số cần lưu ý/m, /^## Câu hỏi hay gặp/m, /^## Nguồn/m]) {
      assert.match(s, part, `${name}.md thiếu ${part}`);
    }
  }
});

test('mỗi hình bấm thử có file', () => {
  for (const [f, name] of blocks('tuong-tac')) assert.ok(existsSync(join(web, 'static/js/docs', `${name}.js`)), `${f}: ${name}`);
});

test('mỗi khối mã nguồn trỏ tới bước hoặc file có thật', () => {
  for (const [f, target] of blocks('ma-nguon')) {
    if (target.startsWith('file:')) assert.ok(existsSync(join(core, target.slice(5))), `${f}: ${target}`);
    else assert.ok(STEPS.includes(target), `${f}: ${target}`);
  }
});

test('mỗi tham số có thật và dòng code đúng', () => {
  const params = JSON.parse(read(join(docs, 'tham-so.json')));
  for (const [f, keys] of blocks('tham-so')) {
    for (const key of keys.split(/\s+/)) assert.ok(params.some((p) => p.key === key), `${f}: ${key}`);
  }
  for (const p of params) {
    const code = { files: { [p.file]: read(join(core, p.file)) } };
    assert.ok(lineOf(code, p.file, p.find) > 0, p.key);
  }
});

test('liên kết giữa các trang đều đúng', () => {
  for (const f of [...files, join(content, 'gioi-thieu.md')]) {
    for (const [, name] of read(f).matchAll(/\]\(\/documentation\/([^)#]*)/g)) assert.ok(names.includes(name), `${f}: ${name}`);
  }
});

test('chọn dòng mã và viết số', () => {
  const code = { files: { 'a.m': 'x\r\n% >>> gop-imu\r\ny\r\n% <<< gop-imu\r\nz\r\n' }, steps: { 'gop-imu': { file: 'a.m', start: 3, end: 3 } } };
  assert.deepEqual(codeLines(code, 'gop-imu').lines, [{ number: 3, text: 'y' }]);
  assert.deepEqual(codeLines(code, 'file:a.m').lines.map((l) => l.number), [1, 3, 5]);
  assert.equal(codeLines(code, 'file:khong.m'), null);
  assert.deepEqual([50, 2.123322575165619, 8.726646259971648e-05, 1000, 'butterworth'].map(formatValue), ['50', '2.123', '0.00008727', '1000', 'butterworth']);
});

test('chú thích đường sai số đếm theo dữ liệu', () => {
  const level = (extra) => ({ factor: 8, runs: 50, not_converged: 0, ...extra });
  const note = (l) => sweepNotes({ sweeps: [{ vary: 'gps', levels: [l] }] });
  assert.match(note(level({ not_converged: 12 })), /Chưa có số liệu về số lần phải giải lại.*GPS nhiễu gấp 8: 12 trên 50 lần/);
  assert.match(note(level({ restarted: 12 })), /giải lại từ hướng khác \(GPS nhiễu gấp 8: 12 trên 50 lần\).*đều hội tụ/);
  assert.match(note(level({ restarted: 0 })), /Không lần nào phải giải lại.*đều hội tụ/);
});

test('mỗi khối mã giả có tên đúng và có dòng', () => {
  const data = JSON.parse(read(join(content, 'quickstart', 'steps.json')));
  for (const [f, name] of blocks('ma-gia')) {
    assert.ok(name === 'tat-ca' || STEPS.includes(name), `${f}: ${name}`);
    assert.ok(pseudoLines(data, name).length, `${f}: steps.json chưa có dòng cho ${name}`);
  }
});

test('{{fault:...}} đọc bảng thử lỗi, thiếu thì nói chưa có', () => {
  const fault = { cases: { offset: { first: { plain: 1.234 } } } };
  assert.equal(fillValues('{{fault:offset.first.plain|2}} m', null, fault), '1.23 m');
  assert.equal(fillValues('{{fault:offset.first.plain|2}}', null, null), 'chưa có số liệu');
});

test('bài hướng dẫn trang Mô phỏng: mỗi hình có file WebP đủ nhỏ, có chữ thay thế, trong giới hạn tổng', () => {
  const text = read(join(docs, 'huong-dan-mo-phong.md'));
  const pics = [...text.matchAll(/!\[([^\]]*)\]\((\/content\/img\/huong-dan\/[^)]+)\)/g)];
  assert.ok(pics.length >= 10);
  let total = 0;
  for (const [, alt, path] of pics) {
    assert.ok(alt.trim().length > 10, `thiếu chữ thay thế: ${path}`);
    assert.ok(path.endsWith('.webp'), path);
    const file = join(web, path.slice(1));
    assert.ok(existsSync(file), `thiếu hình ${path}`);
    const bytes = readFileSync(file);
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'RIFF', path);
    assert.equal(bytes.subarray(8, 12).toString('latin1'), 'WEBP', path);
    assert.ok(bytes.length <= 150 * 1024, `${path} quá 150 KB`);
    total += bytes.length;
  }
  assert.ok(total <= 2.5 * 1024 * 1024, 'tổng các hình quá 2.5 MB');
});
