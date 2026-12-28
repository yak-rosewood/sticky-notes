const fs = require('fs')
const path = require('path')

// 内置模板：首次运行（还没有 templates.json）时自动写入
const DEFAULT_TEMPLATES = [
  {
    id: 'tpl-paper-reading',
    name: '论文阅读笔记',
    html:
      '<p><strong>【标题】</strong>____（作者 年份）</p>' +
      '<p><strong>【要解决】</strong>____</p>' +
      '<p><strong>【核心方法】</strong>____</p>' +
      '<p><strong>【关键结果】</strong>相比 ____，____ 提升/降低 ____（具体数字）</p>' +
      '<p><strong>【遗留问题】</strong>____</p>' +
      '<p><strong>【我的疑问】</strong>____ ← 最重要</p>'
  }
]

class TemplateStore {
  constructor(filePath) {
    this.filePath = filePath
    this.templates = []
    this.isNew = false // 文件不存在（全新安装）时为 true，便于上层种入内置模板
  }

  load() {
    this.isNew = false
    let raw
    try {
      raw = fs.readFileSync(this.filePath, 'utf8')
    } catch (err) {
      if (err.code === 'ENOENT') {
        this.templates = []
        this.isNew = true
        return this.templates
      }
      console.error('读取模板文件失败:', err.message)
      this.templates = []
      return this.templates
    }
    try {
      const data = JSON.parse(raw)
      if (!data || !Array.isArray(data.templates)) throw new Error('bad shape')
      this.templates = data.templates.filter(t => t && typeof t.id === 'string' && t.id)
    } catch (err) {
      try { fs.copyFileSync(this.filePath, this.filePath + '.bak') } catch (e) { console.error('备份损坏模板文件失败:', e.message) }
      this.templates = []
    }
    return this.templates
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    const data = JSON.stringify({ version: 1, templates: this.templates }, null, 2)
    const write = () => {
      const tmp = this.filePath + '.tmp'
      const fd = fs.openSync(tmp, 'w')
      try {
        fs.writeSync(fd, data, null, 'utf8')
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
      fs.renameSync(tmp, this.filePath)
    }
    try { write() } catch (err) { try { write() } catch (e) { console.error('模板保存失败:', e.message) } }
  }

  upsert(tpl) {
    const i = this.templates.findIndex(t => t.id === tpl.id)
    if (i >= 0) this.templates[i] = { ...this.templates[i], ...tpl }
    else this.templates.push(tpl)
  }

  remove(id) {
    this.templates = this.templates.filter(t => t.id !== id)
  }
}

module.exports = TemplateStore
module.exports.DEFAULT_TEMPLATES = DEFAULT_TEMPLATES
