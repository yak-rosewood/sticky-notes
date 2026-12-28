const fs = require('fs')
const path = require('path')

// 每日快照保留份数（按天一份，对应约 30 天）
const BACKUP_KEEP_DAYS = 30

function validShape(data) {
  return !!(data && Array.isArray(data.notes))
}

function dateStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
}

class NoteStore {
  constructor(filePath) {
    this.filePath = filePath
    this.backupDir = path.join(path.dirname(filePath), 'backups')
    this.notes = []
    this.recoveredFrom = null // 本次 load 若从备份恢复，记下来源路径
  }

  _readValid(file) {
    try {
      const raw = fs.readFileSync(file, 'utf8')
      const data = JSON.parse(raw)
      if (!validShape(data)) return null
      return { raw, notes: data.notes }
    } catch (err) {
      return null
    }
  }

  // 在覆盖主文件前，保证「今天」有一份当天首次打开时的快照（每天只写一次）。
  // 主文件本身损坏时绝不把它写进备份。
  _ensureDailyBackup() {
    try {
      const dest = path.join(this.backupDir, `notes-${dateStamp()}.json`)
      if (fs.existsSync(dest)) return
      if (!fs.existsSync(this.filePath)) return
      const good = this._readValid(this.filePath)
      if (!good) return
      fs.mkdirSync(this.backupDir, { recursive: true })
      const tmp = dest + '.tmp'
      fs.writeFileSync(tmp, good.raw, 'utf8')
      fs.renameSync(tmp, dest)
      this._pruneBackups()
    } catch (err) {
      console.error('创建每日备份失败:', err.message)
    }
  }

  _pruneBackups() {
    try {
      const files = fs.readdirSync(this.backupDir)
        .filter(f => /^notes-\d{8}\.json$/.test(f))
        .sort()
      while (files.length > BACKUP_KEEP_DAYS) {
        const f = files.shift()
        try { fs.unlinkSync(path.join(this.backupDir, f)) } catch (e) { /* 忽略 */ }
      }
    } catch (err) { /* 目录不存在等，忽略 */ }
  }

  // 可供恢复的备份，新的在前：每日快照 → 旧版本 .bak-* → .bak
  _candidateBackups() {
    const out = []
    try {
      const daily = fs.readdirSync(this.backupDir)
        .filter(f => /^notes-\d{8}\.json$/.test(f))
        .sort()
        .reverse()
      for (const f of daily) out.push(path.join(this.backupDir, f))
    } catch (err) { /* 目录不存在，忽略 */ }
    try {
      const dir = path.dirname(this.filePath)
      const base = path.basename(this.filePath)
      const legs = fs.readdirSync(dir)
        .filter(f => f.startsWith(base + '.bak-'))
        .sort()
        .reverse()
      for (const f of legs) out.push(path.join(dir, f))
      const bak = path.join(dir, base + '.bak')
      if (fs.existsSync(bak)) out.push(bak)
    } catch (err) { /* 忽略 */ }
    return out
  }

  load() {
    this.recoveredFrom = null
    let raw
    try {
      raw = fs.readFileSync(this.filePath, 'utf8')
    } catch (err) {
      if (err.code === 'ENOENT') { this.notes = []; return this.notes }
      console.error('读取便签文件失败:', err.message)
      this.notes = []
      return this.notes
    }
    try {
      const data = JSON.parse(raw)
      if (!validShape(data)) throw new Error('bad shape')
      this.notes = data.notes
      this._ensureDailyBackup()
    } catch (err) {
      this._recoverFromBackup()
    }
    return this.notes
  }

  // 主文件解析失败：先保留损坏原件，再按时间倒序找最近的有效备份恢复，而不是直接当空库
  _recoverFromBackup() {
    try {
      const now = new Date()
      const p = (n) => String(n).padStart(2, '0')
      const ts = `${dateStamp(now)}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
      // 用带时间戳的新文件名，绝不覆盖可能还有用的旧 .bak
      fs.copyFileSync(this.filePath, `${this.filePath}.corrupt-${ts}`)
    } catch (e) { console.error('保留损坏文件失败:', e.message) }
    try {
      // 兼容旧行为：没有 .bak 时也留一份
      if (!fs.existsSync(this.filePath + '.bak')) fs.copyFileSync(this.filePath, this.filePath + '.bak')
    } catch (e) { console.error('备份损坏文件失败:', e.message) }

    for (const cand of this._candidateBackups()) {
      const good = this._readValid(cand)
      if (good) {
        this.notes = good.notes
        this.recoveredFrom = cand
        console.warn(`便签文件损坏，已从备份恢复：${cand}（共 ${good.notes.length} 条）`)
        return
      }
    }
    this.notes = []
    console.error('便签文件损坏，且没有可用的备份')
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    this._ensureDailyBackup()
    const data = JSON.stringify({ version: 1, notes: this.notes }, null, 2)
    const write = () => {
      const tmp = this.filePath + '.tmp'
      const fd = fs.openSync(tmp, 'w')
      try {
        fs.writeSync(fd, data, null, 'utf8')
        // 断电时保证内容真正落到磁盘（11-09 notes.json 全零事故的根因就是没有 fsync）
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
      fs.renameSync(tmp, this.filePath)
      this._fsyncDir()
    }
    try { write() } catch (err) { try { write() } catch (e) { console.error('便签保存失败:', e.message) } }
  }

  _fsyncDir() {
    // Windows 上无法对目录 fsync（会抛错），失败忽略
    try {
      const fd = fs.openSync(path.dirname(this.filePath), 'r')
      try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
    } catch (e) { /* 忽略 */ }
  }

  upsert(note) {
    const i = this.notes.findIndex(n => n.id === note.id)
    if (i >= 0) this.notes[i] = { ...this.notes[i], ...note }
    else this.notes.push(note)
  }

  remove(id) {
    this.notes = this.notes.filter(n => n.id !== id)
  }
}

module.exports = NoteStore
