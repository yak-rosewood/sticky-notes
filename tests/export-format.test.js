const test = require('node:test')
const assert = require('node:assert')
const zlib = require('zlib')
const exportFormat = require('../src/main/export-format.js')

// 1×1 有效 PNG（nativeImage 能解码的那种）
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

function sampleOps() {
  return [
    { insert: '标题文字' },
    { insert: '\n' },
    { insert: '加粗', attributes: { bold: true } },
    { insert: '普通' },
    { insert: '\n' },
    { insert: { image: PNG }, attributes: { width: '120' } },
    { insert: '\n' },
    { insert: { taskBox: true } },
    { insert: '任务一' },
    { insert: '\n', attributes: { task: 'todo' } },
    { insert: { taskBox: true } },
    { insert: '已完成', attributes: { size: '18px' } },
    { insert: '\n', attributes: { task: 'done' } }
  ]
}

test('parseParagraphs：任务状态在换行 op 上，taskBox 嵌件不单独输出', () => {
  const ps = exportFormat.parseParagraphs(sampleOps())
  assert.strictEqual(ps.length, 5)
  assert.strictEqual(ps[0].runs[0].text, '标题文字')
  assert.strictEqual(ps[1].runs[0].bold, true)
  assert.strictEqual(ps[2].runs[0].type, 'image')
  assert.strictEqual(ps[3].task, 'todo')
  assert.deepStrictEqual(ps[3].runs.map((r) => r.text), ['任务一'])
  assert.strictEqual(ps[4].task, 'done')
  assert.strictEqual(ps[4].runs[0].size, '18px')
})

test('deltaToTxt：任务前缀、图片占位、行结构保留', () => {
  const txt = exportFormat.deltaToTxt(sampleOps())
  assert.strictEqual(txt, '标题文字\n加粗普通\n[图片1]\n[ ] 任务一\n[x] 已完成\n')
})

test('deltaToTxt：空 delta / 多行字符串 / 连续空段落', () => {
  assert.strictEqual(exportFormat.deltaToTxt([]), '')
  assert.strictEqual(exportFormat.deltaToTxt([{ insert: '甲\n乙\n\n丙\n' }]), '甲\n乙\n\n丙\n')
  assert.strictEqual(exportFormat.deltaToTxt([{ insert: 'a' }, { insert: '\n', attributes: { task: 'done' } }]), '[x] a\n')
})

test('deltaToMarkdown：加粗转 **、任务转列表、图片占位', () => {
  const md = exportFormat.deltaToMarkdown(sampleOps())
  assert.strictEqual(md, '标题文字\n**加粗**普通\n[图片1]\n- [ ] 任务一\n- [x] 已完成\n')
  assert.strictEqual(exportFormat.deltaToMarkdown([]), '')
})

test('buildPdfHtml：白底 A4、带任务方块与浮动图样式、标题转义', () => {
  const html = exportFormat.buildPdfHtml('<p>正文</p>', '<标题&"x">')
  assert.ok(html.includes('<p>正文</p>'))
  assert.ok(html.includes('&lt;标题&amp;&quot;x&quot;&gt;'))
  assert.ok(html.includes('@page { size: A4; }'))
  assert.ok(html.includes('.task-box'))
  assert.ok(html.includes('img[data-float="free"]'))
  assert.ok(html.includes('p[data-task="done"]'))
})

// 极简 zip 读取：从 docx Buffer 里解出某个条目的文本（测试用，不引入新依赖）
function unzipEntry(buf, name) {
  let off = 0
  while (off + 30 <= buf.length) {
    if (buf.readUInt32LE(off) !== 0x04034b50) {
      off += 1
      continue
    }
    const comp = buf.readUInt16LE(off + 8)
    const compSize = buf.readUInt32LE(off + 18)
    const nameLen = buf.readUInt16LE(off + 26)
    const extraLen = buf.readUInt16LE(off + 28)
    const fname = buf.slice(off + 30, off + 30 + nameLen).toString('utf8')
    const dataStart = off + 30 + nameLen + extraLen
    const data = buf.slice(dataStart, dataStart + compSize)
    if (fname === name) {
      if (comp === 0) return data
      if (comp === 8) return zlib.inflateRawSync(data)
    }
    off = comp ? dataStart + compSize : off + 1
  }
  return null
}

test('buildDocxBuffer：生成真 docx（含文字/加粗/字号/任务方块/图片）', async () => {
  const fakeNativeImage = {
    createFromBuffer: () => ({ isEmpty: () => false, getSize: () => ({ width: 40, height: 20 }), toPNG: () => Buffer.from('png') })
  }
  const buf = await exportFormat.buildDocxBuffer(sampleOps(), { nativeImage: fakeNativeImage })
  assert.ok(Buffer.isBuffer(buf) && buf.length > 1000)
  assert.strictEqual(buf.readUInt32LE(0), 0x04034b50, '应是 zip（docx）')
  const names = buf.toString('latin1')
  assert.ok(names.includes('word/document.xml'))
  assert.ok(names.includes('word/media/'), '应内嵌图片 media')
  const xml = unzipEntry(buf, 'word/document.xml').toString('utf8')
  assert.ok(xml.includes('标题文字'))
  assert.ok(xml.includes('加粗'))
  assert.ok(xml.includes('w:b'), '应有加粗 run')
  assert.ok(xml.includes('w:val="27"'), '18px → 27 半磅字号')
  assert.ok(xml.includes('☐'), '未完成任务方块')
  assert.ok(xml.includes('☑'), '已完成任务方块')
  assert.ok(xml.includes('<w:drawing'), '应有内嵌图片')
  assert.ok(xml.includes('888888'), '已完成段落用灰色')
})

test('buildDocxBuffer：空便签也能生成合法 docx', async () => {
  const buf = await exportFormat.buildDocxBuffer([], {})
  assert.strictEqual(buf.readUInt32LE(0), 0x04034b50)
  assert.ok(unzipEntry(buf, 'word/document.xml').length > 0)
})

test('buildDocxBuffer：解析不了的图片跳过、外链跳过，不炸', async () => {
  const ops = [
    { insert: '看图' },
    { insert: { image: 'https://example.com/a.png' } },
    { insert: { image: 'data:image/tiff;base64,SUkqAA==' } },
    { insert: '\n' }
  ]
  const buf = await exportFormat.buildDocxBuffer(ops, { nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) } })
  const xml = unzipEntry(buf, 'word/document.xml').toString('utf8')
  assert.ok(xml.includes('看图'))
  assert.ok(!xml.includes('<w:drawing'))
})
