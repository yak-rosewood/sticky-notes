const test = require('node:test')
const assert = require('node:assert')
const { parseDataUrl, defaultImageName, extFromMime, SUPPORTED_MIMES } = require('../src/main/image-utils.js')

// 1x1 透明 PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AHh9SjJAAAAAElFTkSuQmCC'

test('解析 data:image PNG，给出扩展名与字节内容', () => {
  const r = parseDataUrl(PNG)
  assert.ok(r, '应能解析')
  assert.strictEqual(r.mime, 'image/png')
  assert.strictEqual(r.ext, 'png')
  assert.ok(r.buffer.length > 0)
  assert.strictEqual(r.buffer.slice(1, 4).toString('latin1'), 'PNG')
})

test('换行/空格包裹的 base64 也能解析（Quill 有时会折行）', () => {
  const wrapped = 'data:image/jpeg;base64,/9j/4A\n  AQSkZJRg=='
  const r = parseDataUrl(wrapped)
  assert.ok(r)
  assert.strictEqual(r.ext, 'jpg')
})

test('非图片、外链、空值一律拒绝', () => {
  assert.strictEqual(parseDataUrl('data:text/plain;base64,aGVsbG8='), null)
  assert.strictEqual(parseDataUrl('https://example.com/a.png'), null)
  assert.strictEqual(parseDataUrl('file:///C:/a.png'), null)
  assert.strictEqual(parseDataUrl(''), null)
  assert.strictEqual(parseDataUrl(null), null)
  assert.strictEqual(parseDataUrl(undefined), null)
  assert.strictEqual(parseDataUrl(123), null)
})

test('data:image 但内容为空时返回 null（避免存出 0 字节文件）', () => {
  assert.strictEqual(parseDataUrl('data:image/png;base64,'), null)
})

test('未收录的图片格式（如 tiff）返回 null，避免另存为给出错误扩展名', () => {
  assert.strictEqual(parseDataUrl('data:image/tiff;base64,SUkqAAgAAAAAAA=='), null)
})

test('mime → 扩展名映射，未知时退回 png', () => {
  assert.strictEqual(extFromMime('image/jpeg'), 'jpg')
  assert.strictEqual(extFromMime('IMAGE/WEBP'), 'webp')
  assert.strictEqual(extFromMime('image/tiff'), 'png')
  assert.strictEqual(extFromMime(''), 'png')
})

test('默认文件名带时间戳且扩展名正确', () => {
  const name = defaultImageName(new Date(2026, 8, 12, 15, 30, 7), 'jpg')
  assert.strictEqual(name, '便签图片-20260912-153007.jpg')
})

test('默认文件名会清掉非法扩展名字符', () => {
  const name = defaultImageName(new Date(2026, 8, 12, 9, 5, 3), '../evil')
  assert.ok(!name.includes('/'), '不应包含斜杠')
  assert.ok(!name.includes('..'), '不应包含上跳目录')
  assert.ok(name.startsWith('便签图片-20260912-090503.'))
})

test('支持列表覆盖常见图片格式', () => {
  for (const m of ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']) {
    assert.ok(SUPPORTED_MIMES.includes(m), `缺少 ${m}`)
  }
})
