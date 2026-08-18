import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('sticky', {
  onInit: (cb) => ipcRenderer.on('note:init', (_e, data) => cb(data)),
  save: (id, html) => ipcRenderer.send('note:save', { id, html }),
  setPin: (id, pinned) => ipcRenderer.send('note:setPin', { id, pinned }),
  setColor: (id, color) => ipcRenderer.send('note:setColor', { id, color }),
  create: () => ipcRenderer.send('note:create'),
  close: (id) => ipcRenderer.send('note:close', { id })
})
