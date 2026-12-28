const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const clipExport = require('../src/main/clip-export.js')

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AHh9SjJAAAAAElFTkSuQmCC'

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'clip-export-'))
}

test('writeRichClipboard：图片落成文件、HTML 换成 file:///、第一张写位图兜底', () => {
  const root = tmpRoot()
  const written = []
  let bitmapFrom = null
  const fakeClipboard = { write: (data) => written.push(data) }
  const fakeNativeImage = {
    createFromBuffer: (buf) => {
      bitmapFrom = buf
      return { isEmpty: () => false }
    }
  }
  const r = clipExport.writeRichClipboard(
    {
      text: '甲\n乙',
      htmlTemplate: '<p>甲</p><p><img src="__STICKY_IMG_0__"></p><p>乙</p><p><img src="__STICKY_IMG_1__"></p>',
      srcs: [PNG, PNG]
    },
    { clipboard: fakeClipboard, nativeImage: fakeNativeImage, rootDir: root }
  )
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.imageCount, 2)
  assert.strictEqual(r.hasBitmap, true)
  assert.strictEqual(written.length, 1)
  const data = written[0]
  assert.strictEqual(data.text, '甲\n乙')
  assert.ok(data.image, '应带位图兜底')
  assert.ok(bitmapFrom && bitmapFrom.slice(1, 4).toString('latin1') === 'PNG')
  assert.ok(!data.html.includes('__STICKY_IMG_'), '占位符应全部替换')
  assert.ok(!data.html.includes('data:image'), 'HTML 里不应再有 data: 地址')
  assert.strictEqual((data.html.match(/file:\/\/\//g) || []).length, 2)
  assert.strictEqual(r.files.length, 2)
  for (const f of r.files) {
    assert.ok(fs.existsSync(f), `文件应存在：${f}`)
    assert.strictEqual(fs.readFileSync(f).slice(1, 4).toString('latin1'), 'PNG')
  }
  assert.ok(data.html.includes(clipExport.fileUrl(r.files[0])))
  assert.ok(data.html.includes(clipExport.fileUrl(r.files[1])))
  clipExport.cleanupDir(r.dir)
  assert.ok(!fs.existsSync(r.dir), 'cleanupDir 应删掉临时目录')
})

test('writeRichClipboard：解析不了的 src 回退原地址，不产生空 src，位图跳过', () => {
  const root = tmpRoot()
  const written = []
  const r = clipExport.writeRichClipboard(
    {
      text: '',
      htmlTemplate: '<p><img src="__STICKY_IMG_0__"></p><p><img src="__STICKY_IMG_1__"></p>',
      srcs: [PNG, 'https://example.com/a.png']
    },
    {
      clipboard: { write: (d) => written.push(d) },
      nativeImage: { createFromBuffer: () => ({ isEmpty: () => false }) },
      rootDir: root
    }
  )
  assert.strictEqual(r.imageCount, 1)
  assert.ok(written[0].html.includes(clipExport.fileUrl(r.files[0])))
  assert.ok(written[0].html.includes('src="https://example.com/a.png"'))
  clipExport.cleanupDir(r.dir)
})

test('saveDataUrlsToDir：按顺序命名、跳过坏图、重名自动加序号、清理文件名字符', () => {
  const dir = tmpRoot()
  const out1 = clipExport.saveDataUrlsToDir([PNG, PNG, 'not-an-image', 'https://x/y.png'], dir, 'my:note*?')
  assert.strictEqual(out1.length, 2)
  assert.strictEqual(path.basename(out1[0]), 'mynote-1.png')
  assert.strictEqual(path.basename(out1[1]), 'mynote-2.png')
  const out2 = clipExport.saveDataUrlsToDir([PNG], dir, 'mynote')
  assert.strictEqual(path.basename(out2[0]), 'mynote-1-2.png')
  for (const f of [...out1, ...out2]) {
    assert.strictEqual(fs.readFileSync(f).slice(1, 4).toString('latin1'), 'PNG')
  }
})

test('saveDataUrlsToDir：不给 baseName 时用带时间戳的默认前缀', () => {
  const dir = tmpRoot()
  const out = clipExport.saveDataUrlsToDir([PNG], dir)
  assert.strictEqual(out.length, 1)
  assert.match(path.basename(out[0]), /^便签图片-\d{8}-\d{6}-1\.png$/)
})
