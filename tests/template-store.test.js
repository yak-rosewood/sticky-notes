const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const TemplateStore = require('../src/main/template-store.js')

function tmpPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-store-'))
  return path.join(dir, 'templates.json')
}

test('save 后 load 能完整还原模板', () => {
  const p = tmpPath()
  const s = new TemplateStore(p)
  s.load()
  s.upsert({ id: 'a', name: '论文阅读笔记', html: '<p>hi</p>' })
  s.save()

  const s2 = new TemplateStore(p)
  s2.load()
  assert.strictEqual(s2.templates.length, 1)
  assert.strictEqual(s2.templates[0].name, '论文阅读笔记')
  assert.strictEqual(s2.templates[0].html, '<p>hi</p>')
  assert.strictEqual(s2.isNew, false)
})

test('文件不存在时返回空数组且 isNew 为 true', () => {
  const s = new TemplateStore(tmpPath())
  assert.deepStrictEqual(s.load(), [])
  assert.strictEqual(s.isNew, true)
})

test('文件损坏时备份成 .bak 并重置为空', () => {
  const p = tmpPath()
  fs.writeFileSync(p, '{不是合法json', 'utf8')
  const s = new TemplateStore(p)
  assert.deepStrictEqual(s.load(), [])
  assert.ok(fs.existsSync(p + '.bak'))
})

test('upsert 按 id 更新而不是追加', () => {
  const s = new TemplateStore(tmpPath())
  s.load()
  s.upsert({ id: 'a', name: '旧名', html: '<p>1</p>' })
  s.upsert({ id: 'a', name: '新名' })
  assert.strictEqual(s.templates.length, 1)
  assert.strictEqual(s.templates[0].name, '新名')
  assert.strictEqual(s.templates[0].html, '<p>1</p>')
})

test('remove 按 id 删除', () => {
  const s = new TemplateStore(tmpPath())
  s.load()
  s.upsert({ id: 'a', name: 'A', html: '' })
  s.upsert({ id: 'b', name: 'B', html: '' })
  s.remove('a')
  assert.deepStrictEqual(s.templates.map(t => t.id), ['b'])
})

test('load 会剔除没有 id 的脏数据', () => {
  const p = tmpPath()
  fs.writeFileSync(p, JSON.stringify({ version: 1, templates: [{ name: '无id' }, { id: 'ok', name: '正常' }] }), 'utf8')
  const s = new TemplateStore(p)
  s.load()
  assert.deepStrictEqual(s.templates.map(t => t.id), ['ok'])
})

test('内置模板包含「论文阅读笔记」且含用户要求的六行栏目', () => {
  const list = TemplateStore.DEFAULT_TEMPLATES
  assert.ok(Array.isArray(list) && list.length >= 1)
  const paper = list.find(t => t.name === '论文阅读笔记')
  assert.ok(paper, '缺少论文阅读笔记模板')
  for (const key of ['【标题】', '【要解决】', '【核心方法】', '【关键结果】', '【遗留问题】', '【我的疑问】']) {
    assert.ok(paper.html.includes(key), `模板缺少 ${key}`)
  }
})
