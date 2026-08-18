import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import NoteStore from './store.js'
import { WindowManager } from './window-manager.js'
import { registerIpc } from './ipc.js'
import { createTray } from './tray.js'
import autostart from './autostart.js'

let wm
let tray

function init() {
  const store = new NoteStore(join(app.getPath('userData'), 'notes.json'))
  store.load()
  wm = new WindowManager(store)
  registerIpc(wm)
  tray = createTray(wm, autostart)

  if (store.notes.length === 0) {
    wm.create()
  } else {
    for (const n of store.notes) wm.create(n)
  }
}

app.whenReady().then(() => {
  init()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) wm.create() })
})

// 关闭所有便签后常驻（由托盘管理退出）
app.on('window-all-closed', () => {})

app.on('before-quit', () => { if (wm) wm.flush() })
