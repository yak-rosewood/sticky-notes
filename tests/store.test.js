const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const NoteStore = require('../src/main/store.js')

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'))
  return path.join(dir, 'notes.json')
}

test('save 后 load 能还原', () => {
  const f = tmp()
  const s = new NoteStore(f)
  s.upsert({ id: 'a', html: '<p>hi</p>', pinned: true })
  s.save()
  const s2 = new NoteStore(f)
  assert.deepStrictEqual(s2.load(), [{ id: 'a', html: '<p>hi</p>', pinned: true }])
})

test('文件不存在时 load 返回空数组', () => {
  const s = new NoteStore(tmp())
  assert.deepStrictEqual(s.load(), [])
})

test('文件损坏时备份为 .bak 并返回空数组', () => {
  const f = tmp()
  fs.writeFileSync(f, '{not valid json')
  const s = new NoteStore(f)
  assert.deepStrictEqual(s.load(), [])
  assert.ok(fs.existsSync(f + '.bak'))
})

test('upsert 按 id 更新已有便签', () => {
  const s = new NoteStore(tmp())
  s.upsert({ id: 'a', html: 'x' })
  s.upsert({ id: 'a', html: 'y' })
  assert.strictEqual(s.notes.length, 1)
  assert.strictEqual(s.notes[0].html, 'y')
})

test('remove 按 id 删除便签', () => {
  const s = new NoteStore(tmp())
  s.upsert({ id: 'a' })
  s.upsert({ id: 'b' })
  s.remove('a')
  assert.deepStrictEqual(s.notes.map(n => n.id), ['b'])
})

test('文件结构异常（合法 JSON 但无 notes 数组）时备份并返回空数组', () => {
  const f = tmp()
  fs.writeFileSync(f, JSON.stringify({ foo: 1 }))
  const s = new NoteStore(f)
  assert.deepStrictEqual(s.load(), [])
  assert.ok(fs.existsSync(f + '.bak'))
})
