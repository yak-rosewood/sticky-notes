import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import NoteStore from './store.js'
import TemplateStore from './template-store.js'
import { WindowManager } from './window-manager.js'
import { registerIpc } from './ipc.js'
import { createTray } from './tray.js'
import autostart from './autostart.js'

// 开发/自检时可用环境变量把数据目录指到副本，绝不碰实机 notes.json
if (process.env.STICKY_NOTES_USER_DATA) {
  app.setPath('userData', process.env.STICKY_NOTES_USER_DATA)
}

app.setAppUserModelId('com.liufeng.stickynotes')

let wm
let tray
let flushingForQuit = false

function init() {
  const store = new NoteStore(join(app.getPath('userData'), 'notes.json'))
  store.load()
  const tpl = new TemplateStore(join(app.getPath('userData'), 'templates.json'))
  tpl.load()
  // 全新安装时种入内置模板（用户自己删光模板后不会再次自动加回）
  if (tpl.isNew) {
    for (const t of TemplateStore.DEFAULT_TEMPLATES) tpl.upsert({ ...t, updatedAt: Date.now() })
    tpl.save()
  }
  wm = new WindowManager(store, tpl)
  wm.purgeExpiredDeleted()
  registerIpc(wm)
  tray = createTray(wm, autostart)

  // 只打开未删除的便签；仅当一条都没有（全新安装）时才自动新建一张
  const active = store.notes.filter(n => !n.deletedAt)
  if (active.length === 0 && store.notes.length === 0) {
    wm.create()
  } else {
    for (const n of active) wm.create(n)
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => { if (wm) wm.showAll() })
  app.whenReady().then(() => {
    init()
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) wm.create() })
  })
  app.on('window-all-closed', () => {})
  app.on('before-quit', (e) => {
    if (wm && !flushingForQuit) {
      // 先把窗口位置和便签最新内容都落盘，再真正退出
      flushingForQuit = true
      e.preventDefault()
      wm.flush()
      wm.flushContent(() => app.quit())
    }
  })
}
