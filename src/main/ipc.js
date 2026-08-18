import { ipcMain } from 'electron'

export function registerIpc(wm) {
  ipcMain.on('note:create', () => wm.create())
  ipcMain.on('note:close', (_e, { id }) => {
    const win = wm.windows.get(id)
    if (win && !win.isDestroyed()) win.close()
  })
  ipcMain.on('note:save', (_e, { id, html }) => {
    wm.update(id, { html, updatedAt: Date.now() })
  })
  ipcMain.on('note:setPin', (_e, { id, pinned }) => wm.setPin(id, !!pinned))
  ipcMain.on('note:setColor', (_e, { id, color }) => wm.update(id, { color }))
}
