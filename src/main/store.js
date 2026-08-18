const fs = require('fs')
const path = require('path')

class NoteStore {
  constructor(filePath) {
    this.filePath = filePath
    this.notes = []
  }

  load() {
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
      if (!data || !Array.isArray(data.notes)) throw new Error('bad shape')
      this.notes = data.notes
    } catch (err) {
      try { fs.copyFileSync(this.filePath, this.filePath + '.bak') } catch (e) { console.error('备份损坏文件失败:', e.message) }
      this.notes = []
    }
    return this.notes
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    const data = JSON.stringify({ version: 1, notes: this.notes }, null, 2)
    const write = () => {
      const tmp = this.filePath + '.tmp'
      fs.writeFileSync(tmp, data, 'utf8')
      fs.renameSync(tmp, this.filePath)
    }
    try { write() } catch (err) { try { write() } catch (e) { console.error('便签保存失败:', e.message) } }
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
