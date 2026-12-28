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

test('每天首次打开会创建当日快照，且当天后续保存不覆盖它', () => {
  const f = tmp()
  const s = new NoteStore(f)
  s.upsert({ id: 'a', html: 'first' })
  s.save()

  const s2 = new NoteStore(f)
  s2.load() // 当天首次读取 → 创建每日快照
  const snapshots = fs.readdirSync(path.join(path.dirname(f), 'backups'))
  assert.strictEqual(snapshots.length, 1)
  assert.match(snapshots[0], /^notes-\d{8}\.json$/)

  s2.upsert({ id: 'a', html: 'second' })
  s2.save()
  const snap = JSON.parse(fs.readFileSync(path.join(path.dirname(f), 'backups', snapshots[0]), 'utf8'))
  assert.strictEqual(snap.notes[0].html, 'first')
})

test('主文件损坏时自动从每日快照恢复，并保留损坏原件', () => {
  const f = tmp()
  const s = new NoteStore(f)
  s.upsert({ id: 'a', html: 'ok' })
  s.save()
  new NoteStore(f).load() // 生成当日快照
  fs.writeFileSync(f, 'garbage!') // 模拟断电写坏

  const s3 = new NoteStore(f)
  assert.deepStrictEqual(s3.load(), [{ id: 'a', html: 'ok' }])
  assert.ok(s3.recoveredFrom && s3.recoveredFrom.includes('backups'))
  const dirFiles = fs.readdirSync(path.dirname(f))
  assert.ok(dirFiles.some(n => n.startsWith('notes.json.corrupt-')))
})

test('主文件损坏且无每日快照时，能回退到旧的 .bak-* 文件', () => {
  const f = tmp()
  fs.writeFileSync(f, '{broken')
  fs.writeFileSync(f + '.bak-20261016', JSON.stringify({ version: 1, notes: [{ id: 'old', html: 'saved' }] }))

  const s = new NoteStore(f)
  assert.deepStrictEqual(s.load(), [{ id: 'old', html: 'saved' }])
  assert.ok(s.recoveredFrom.endsWith('.bak-20261016'))
})
