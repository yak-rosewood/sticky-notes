import { BrowserWindow, app } from 'electron'
import { randomUUID } from 'crypto'
import { join } from 'path'
import createIcon from './icon.js'

const DEFAULT = { w: 280, h: 320, color: '#fef3c7', pinned: true, html: '<p><br></p>' }

function debounce(fn, ms) {
  let t
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms) }
}

export class WindowManager {
  constructor(store) {
    this.store = store
    this.windows = new Map()
    this.quitting = false
    app.on('before-quit', () => { this.quitting = true })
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
      pinned: data.pinned, html: data.html, updatedAt: Date.now(),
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

    win.on('closed', () => {
      this.windows.delete(data.id)
      if (!this.quitting) {
        this.store.remove(data.id)
        this.store.save()
      }
    })

    win.once('ready-to-show', () => {
      win.show()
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
    return data
  }

  update(id, patch) {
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
    for (const win of this.windows.values()) {
      if (!win.isDestroyed()) { win.show(); win.focus() }
    }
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
}
