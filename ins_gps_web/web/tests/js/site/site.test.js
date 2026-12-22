import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { slugify, uniqueSlug, fillValues, cleanHtml, takeMath, plainMath, NO_DATA } from '../../../static/js/markdown.js';
import { parseGlossary, searchTerms, LEVELS } from '../../../static/js/pages/glossary.js';

const web = fileURLToPath(new URL('../../../', import.meta.url));
const content = join(web, 'content');
const markdownFiles = readdirSync(content, { recursive: true }).filter((f) => f.endsWith('.md'));
const read = (f) => readFileSync(join(content, f), 'utf8');
const terms = parseGlossary(read('glossary.md'));

test('id tiêu đề bỏ dấu và đánh số khi trùng', () => {
  assert.equal(slugify('Vì sao khó'), 'vi-sao-kho');
  assert.equal(slugify('6. Gộp các mẫu IMU: đo'), '6-gop-cac-mau-imu-do');
  const seen = new Set();
  assert.deepEqual(['Đo', 'Đo', 'Đo'].map((t) => uniqueSlug(t, seen)), ['do', 'do-2', 'do-3']);
});

test('thay {{...}} bằng số của lần chạy', () => {
  const run = { metrics: { fused: { rmse: 0.4567 } }, source: 'sample' };
  assert.equal(fillValues('{{metrics.fused.rmse|2}} m', run), '0.46 m');
  assert.equal(fillValues('{{ source }}', run), 'sample');
});

test('thiếu số liệu thì báo chưa có', () => {
  assert.equal(fillValues('{{metrics.fused.rmse|2}}', null), NO_DATA);
  assert.equal(fillValues('{{metrics.fused.rmse|2}}', { metrics: null }), NO_DATA);
});

test('bỏ script và thuộc tính sự kiện', () => {
  const out = cleanHtml('<p>a</p><script>alert(1)</script><img src="x" onerror="alert(1)"><a href="javascript:alert(1)">b</a>');
  assert.doesNotMatch(out, /script|onerror|alert/i);
  assert.match(out, /<p>a<\/p>/);
  assert.equal(cleanHtml('<p>on = 1</p>'), '<p>on = 1</p>');
});

test('công thức được tách ra, trừ trong code, và đọc được bằng chữ', () => {
  const { text, math } = takeMath('`$a$` và $x_{1}$ rồi\n$$\\frac{1}{2}$$');
  assert.equal(math.length, 2);
  assert.match(text, /`\$a\$`/);
  assert.equal(plainMath('\\sqrt{\\frac{1}{K}\\sum x}'), '√( 1 / K Σ x)');
  for (const file of markdownFiles) {
    for (const m of takeMath(read(file)).math) assert.doesNotMatch(plainMath(m.tex), /[\\{}]|frac/, `${file}: ${m.tex}`);
  }
});

test('đọc glossary', () => {
  assert.ok(terms.length >= 45, `${terms.length} thuật ngữ`);
  assert.equal(new Set(terms.map((t) => t.id)).size, terms.length);
  assert.equal(read('glossary.md').match(/^###/gm).length, terms.length, 'có tiêu đề sai định dạng');
  for (const t of terms) {
    assert.ok(t.group && t.plain, t.id);
    assert.ok(t.level in LEVELS, t.id);
  }
  assert.equal(terms.at(-1).group, 'Phần mở rộng');
});

test('tìm không phân biệt dấu và hoa thường, lọc theo mức', () => {
  assert.equal(searchTerms(terms, { query: 'NHIEU TRANG' })[0].id, 'nhieu-trang');
  assert.equal(searchTerms(terms, { query: 'rmse' })[0].id, 'rmse');
  assert.ok(searchTerms(terms, { level: 'co-ban' }).every((t) => t.level === 'co-ban'));
  assert.deepEqual(searchTerms(terms, { query: 'khongcotunay' }), []);
});

test('mọi liên kết thuat-ngu trỏ tới thuật ngữ có thật', () => {
  const ids = new Set(terms.map((t) => t.id));
  for (const file of markdownFiles) {
    for (const [, id] of read(file).matchAll(/\]\(thuat-ngu:([^)]*)\)/g)) assert.ok(ids.has(id), `${file}: ${id}`);
  }
});

test('mọi hình được nhắc tới đều có', () => {
  for (const file of markdownFiles) {
    for (const [, src] of read(file).matchAll(/!\[[^\]]*\]\(\/content\/([^)]*)\)/g)) assert.ok(existsSync(join(content, src)), `${file}: ${src}`);
  }
});

test('nav.json chỉ có đường dẫn hợp lệ', () => {
  const nav = JSON.parse(read('nav.json'));
  const routes = ['/gioi-thieu', '/quickstart', '/documentation', '/mo-phong', '/glossary'];
  assert.deepEqual(nav.groups.flatMap((g) => g.items.map((i) => i.path)).sort(), [...routes].sort());
});
