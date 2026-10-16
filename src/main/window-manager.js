import { BrowserWindow, ipcMain, screen } from 'electron'
import { randomUUID } from 'crypto'
import { join } from 'path'
import createIcon from './icon.js'
import { preview } from './note-utils.js'

const DEFAULT = { w: 280, h: 320, color: '#fef3c7', pinned: true, minimized: false, html: '<p><br></p>' }
const MANAGER_W = 352
const RECYCLE_DAYS = 7

function debounce(fn, ms) {
  let t
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms) }
}

export class WindowManager {
  constructor(store, tplStore) {
    this.store = store
    this.tpl = tplStore
    this.windows = new Map()
    this.manager = null
    this.flushPending = 0
    this.flushDone = null
    this.modal = 0 // 原生对话框打开期间，管理面板不因失焦隐藏
    ipcMain.on('note:flushAck', () => this._onFlushAck())
  }

  modalOpen() { this.modal += 1 }
  modalClose() { if (this.modal > 0) this.modal -= 1 }

  _onFlushAck() {
    if (this.flushPending <= 0) return
    this.flushPending -= 1
    if (this.flushPending === 0 && this.flushDone) {
      const cb = this.flushDone
      this.flushDone = null
      cb()
    }
  }

  // 有便签新增/收起/删除时，若管理面板开着就通知它刷新
  _notifyManager() {
    if (this.manager && !this.manager.isDestroyed() && this.manager.isVisible()) {
      this.manager.webContents.send('panel:refresh')
    }
  }

  create(note = {}) {
    const data = { ...DEFAULT, id: randomUUID(), x: undefined, y: undefined, ...note }
    const win = new BrowserWindow({
      width: data.w, height: data.h,
      ...(data.x !== undefined ? { x: data.x, y: data.y } : {}),
      minWidth: 160, minHeight: 120,
      frame: false, resizable: true,
      skipTaskbar: true,
      show: false,
      icon: createIcon(),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    win.setAlwaysOnTop(data.pinned, 'screen-saver')
    this.windows.set(data.id, win)
    this.store.upsert({
      id: data.id, w: data.w, h: data.h, color: data.color,
      pinned: data.pinned, minimized: data.minimized, html: data.html, updatedAt: Date.now(),
      ...(data.x !== undefined ? { x: data.x, y: data.y } : {})
    })

    const reportGeometry = debounce(() => {
      if (win.isDestroyed()) return
      const b = win.getBounds()
      this.store.upsert({ id: data.id, x: b.x, y: b.y, w: b.width, h: b.height })
      this.store.save()
    }, 300)
    win.on('move', reportGeometry)
    win.on('resize', reportGeometry)

    // 关窗绝不动 store：真正删除只经由 remove()/softDelete() 显式进行
    win.on('closed', () => {
      this.windows.delete(data.id)
    })

    win.once('ready-to-show', () => {
      // 上次被收起的便签：开机保持隐藏
      if (data.minimized) win.hide()
      else win.show()
      if (!win.isDestroyed()) {
        const b = win.getBounds()
        this.store.upsert({ id: data.id, x: b.x, y: b.y, w: b.width, h: b.height })
        this.store.save()
      }
    })
    if (process.env.ELECTRON_RENDERER_URL) {
      win.loadURL(process.env.ELECTRON_RENDERER_URL)
    } else {
      win.loadFile(join(__dirname, '../renderer/index.html'))
    }
    win.webContents.on('did-finish-load', () => {
      win.webContents.send('note:init', data)
    })
    this._notifyManager()
    return data
  }

  update(id, patch) {
    // 防御：记录已被彻底删除时忽略迟到的保存，避免“幽灵便签”复活
    if (!this.store.notes.some(n => n.id === id)) return
    this.store.upsert({ id, ...patch })
    this.store.save()
  }

  setPin(id, pinned) {
    const win = this.windows.get(id)
    if (win && !win.isDestroyed()) win.setAlwaysOnTop(pinned, 'screen-saver')
    this.store.upsert({ id, pinned })
    this.store.save()
  }

  showAll() {
    let last = null
    for (const [id, win] of this.windows) {
      if (!win.isDestroyed()) {
        win.show()
        last = win
        this.store.upsert({ id, minimized: false })
      }
    }
    if (last) last.focus()
    this.store.save()
    this._notifyManager()
  }

  // 只显示某一张便签（管理面板里点「打开」）
  show(id) {
    const win = this.windows.get(id)
    if (win && !win.isDestroyed()) {
      win.show()
      win.focus()
      this.store.upsert({ id, minimized: false })
      this.store.save()
    }
    this._notifyManager()
  }

  // 收起某一张（×/标题栏收起）
  minimize(id) {
    const win = this.windows.get(id)
    if (win && !win.isDestroyed()) win.hide()
    this.store.upsert({ id, minimized: true })
    this.store.save()
    this._notifyManager()
  }

  // 全部收起：所有便签藏到托盘
  collapseAll() {
    for (const [id, win] of this.windows) {
      if (!win.isDestroyed()) {
        win.hide()
        this.store.upsert({ id, minimized: true })
      }
    }
    this.store.save()
    this._notifyManager()
  }

  // 软删除：进「最近删除」，7 天内可从面板恢复（不真正删除内容）
  softDelete(id) {
    const win = this.windows.get(id)
    this.store.upsert({ id, deletedAt: Date.now() })
    this.store.save()
    if (win && !win.isDestroyed()) win.destroy()
    this._notifyManager()
  }

  // 从「最近删除」恢复
  restore(id) {
    this.store.upsert({ id, deletedAt: undefined, minimized: false, updatedAt: Date.now() })
    this.store.save()
    const n = this.store.notes.find(x => x.id === id)
    if (n) this.create(n)
    this._notifyManager()
  }

  // 彻底删除某 id（面板「清空最近删除」/过期清理用）
  remove(id) {
    const win = this.windows.get(id)
    this.store.remove(id)
    this.store.save()
    if (win && !win.isDestroyed()) win.destroy()
    this._notifyManager()
  }

  // 清空整个「最近删除」
  purgeDeleted() {
    for (const n of this.store.notes.filter(x => x.deletedAt)) this.remove(n.id)
  }

  // 开机清理超过 RECYCLE_DAYS 的最近删除
  purgeExpiredDeleted() {
    const cutoff = Date.now() - RECYCLE_DAYS * 864e5
    for (const n of this.store.notes.filter(x => x.deletedAt && x.deletedAt < cutoff)) {
      this.remove(n.id)
    }
  }

  // 管理面板数据：活动便签 + 最近删除，各自按时间倒序
  panelData() {
    const act = this.store.notes.filter(n => !n.deletedAt)
    const del = this.store.notes.filter(n => n.deletedAt)
    const fmt = (n, t) => ({
      id: n.id,
      color: n.color || '#fef3c7',
      preview: preview(n.html, 34),
      minimized: !!n.minimized,
      t
    })
    act.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    del.sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0))
    return {
      active: act.map(n => fmt(n, n.updatedAt || 0)),
      deleted: del.map(n => fmt(n, n.deletedAt || 0))
    }
  }

  // ---- 模板 ----
  listTemplates() {
    if (!this.tpl) return []
    return this.tpl.templates.map(t => ({ id: t.id, name: t.name || '未命名模板' }))
  }

  getTemplate(id) {
    if (!this.tpl) return null
    const t = this.tpl.templates.find(x => x.id === id)
    return t ? { id: t.id, name: t.name, html: t.html } : null
  }

  // 由某张便签的内容存成模板（面板「存为模板」）
  saveTemplateFromNote(noteId, name) {
    const n = this.store.notes.find(x => x.id === noteId)
    const html = n && n.html ? n.html : '<p><br></p>'
    return this.saveTemplate(name, html)
  }

  saveTemplate(name, html) {
    if (!this.tpl) return []
    const nm = String(name || '').trim().slice(0, 40) || '未命名模板'
    this.tpl.upsert({ id: randomUUID(), name: nm, html: html || '<p><br></p>', updatedAt: Date.now() })
    this.tpl.save()
    return this.listTemplates()
  }

  deleteTemplate(id) {
    if (!this.tpl) return []
    this.tpl.remove(id)
    this.tpl.save()
    return this.listTemplates()
  }

  // 用模板新建一张便签
  createFromTemplate(id) {
    const t = this.getTemplate(id)
    if (!t) return null
    return this.create({ html: t.html })
  }

  // ---- 导出 / 导入 ----
  exportPayload() {
    return {
      app: 'StickyNotes',
      version: 2,
      exportedAt: Date.now(),
      notes: this.store.notes.filter(n => !n.deletedAt).map(n => ({ ...n })),
      templates: this.tpl ? this.tpl.templates.map(t => ({ ...t })) : []
    }
  }

  // 兼容 v1（只有 notes）的备份文件
  importBackup(payload) {
    const addedNotes = this.importNotes(payload && payload.notes)
    const addedTemplates = this.importTemplates(payload && payload.templates)
    return { notes: addedNotes, templates: addedTemplates }
  }

  importTemplates(list) {
    if (!this.tpl) return 0
    const exist = new Set(this.tpl.templates.map(t => t.id))
    let added = 0
    for (const raw of Array.isArray(list) ? list : []) {
      if (!raw || typeof raw.id !== 'string' || !raw.id) continue
      if (exist.has(raw.id)) continue
      exist.add(raw.id)
      this.tpl.upsert({
        id: raw.id,
        name: String(raw.name || '未命名模板').slice(0, 40),
        html: typeof raw.html === 'string' ? raw.html : '<p><br></p>',
        updatedAt: raw.updatedAt || Date.now()
      })
      added += 1
    }
    this.tpl.save()
    return added
  }

  importNotes(list) {
    const exist = new Set(this.store.notes.map(n => n.id))
    const addedIds = []
    for (const raw of Array.isArray(list) ? list : []) {
      if (!raw || typeof raw.id !== 'string' || !raw.id) continue
      if (exist.has(raw.id)) continue
      exist.add(raw.id)
      addedIds.push(raw.id)
      const clean = { ...DEFAULT, ...raw, deletedAt: undefined, minimized: false }
      this.store.upsert(clean)
    }
    this.store.save()
    for (const id of addedIds) {
      const n = this.store.notes.find(x => x.id === id)
      if (n) this.create(n)
    }
    return addedIds.length
  }

  // ---- 管理面板窗口 ----
  showManager() {
    if (this.manager && !this.manager.isDestroyed()) {
      this.manager.show()
      this.manager.focus()
      this.manager.webContents.send('panel:refresh')
      return
    }
    const cursor = screen.getCursorScreenPoint()
    const wa = screen.getDisplayNearestPoint(cursor).workArea
    const H = Math.max(200, Math.min(wa.height - 120, 460))
    const win = new BrowserWindow({
      width: MANAGER_W,
      height: H,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      show: false,
      icon: createIcon(),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    this.manager = win

    let x = cursor.x + 4
    let y = cursor.y + 18
    if (x + MANAGER_W > wa.x + wa.width) x = wa.x + wa.width - MANAGER_W - 8
    if (y + H > wa.y + wa.height) y = Math.max(wa.y + 4, cursor.y - H - 16)
    win.setPosition(Math.max(wa.x + 4, x), y)

    win.on('blur', () => {
      if (this.manager === win && !win.isDestroyed() && this.modal === 0) win.hide()
    })
    win.on('closed', () => {
      if (this.manager === win) this.manager = null
    })
    if (process.env.ELECTRON_RENDERER_URL) {
      win.loadURL(process.env.ELECTRON_RENDERER_URL + '?manager=1')
    } else {
      win.loadFile(join(__dirname, '../renderer/index.html'), { query: { manager: '1' } })
    }
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        win.show()
        win.focus()
      }
    })
  }

  hideManager() {
    if (this.manager && !this.manager.isDestroyed()) this.manager.hide()
  }

  flush() {
    for (const [id, win] of this.windows) {
      if (!win.isDestroyed()) {
        const b = win.getBounds()
        this.store.upsert({ id, x: b.x, y: b.y, w: b.width, h: b.height })
      }
    }
    this.store.save()
  }

  // 退出前请每个便签把最新内容立刻存盘；全部回执（或 1 秒兜底）后调用 cb
  flushContent(cb) {
    const wins = [...this.windows.values()].filter(w => !w.isDestroyed())
    if (wins.length === 0) return cb()
    this.flushPending = wins.length
    this.flushDone = cb
    for (const w of wins) w.webContents.send('note:flush')
    setTimeout(() => {
      if (this.flushDone) {
        const cb2 = this.flushDone
        this.flushDone = null
        cb2()
      }
    }, 1000)
  }
}
