import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('sticky', {
  // 便签窗口
  onInit: (cb) => ipcRenderer.on('note:init', (_e, data) => cb(data)),
  save: (id, html) => ipcRenderer.send('note:save', { id, html }),
  setPin: (id, pinned) => ipcRenderer.send('note:setPin', { id, pinned }),
  setColor: (id, color) => ipcRenderer.send('note:setColor', { id, color }),
  create: () => ipcRenderer.send('note:create'),
  minimize: (id) => ipcRenderer.send('note:minimize', { id }),
  onFlush: (cb) => ipcRenderer.on('note:flush', () => cb()),
  flushAck: () => ipcRenderer.send('note:flushAck'),

  // 模板
  tplList: () => ipcRenderer.invoke('tpl:list'),
  tplGet: (id) => ipcRenderer.invoke('tpl:get', { id }),
  tplSaveFromNote: (noteId, name) => ipcRenderer.invoke('tpl:saveFromNote', { noteId, name }),
  tplDelete: (id) => ipcRenderer.invoke('tpl:delete', { id }),
  tplNewNote: (id) => ipcRenderer.invoke('tpl:newNote', { id }),

  // 图片
  copyImage: (srcs) => ipcRenderer.invoke('img:copy', { srcs }),
  copyRich: (payload) => ipcRenderer.invoke('clip:copyRich', payload),
  saveImages: (srcs, baseName) => ipcRenderer.invoke('img:saveMany', { srcs, baseName }),
  readClipboardImage: () => ipcRenderer.invoke('img:readClipboard'),
  saveImageAs: (src) => ipcRenderer.invoke('img:saveAs', { src }),
  fetchImage: (url) => ipcRenderer.invoke('img:fetchUrl', { url }),

  // 管理面板
  panelList: () => ipcRenderer.invoke('panel:list'),
  panelNew: () => ipcRenderer.invoke('panel:new'),
  panelShowAll: () => ipcRenderer.invoke('panel:showAll'),
  panelCollapse: () => ipcRenderer.invoke('panel:collapse'),
  panelOpen: (id) => ipcRenderer.invoke('panel:open', { id }),
  panelDelete: (id) => ipcRenderer.invoke('panel:delete', { id }),
  panelRestore: (id) => ipcRenderer.invoke('panel:restore', { id }),
  panelPurge: () => ipcRenderer.invoke('panel:purge'),
  panelHide: () => ipcRenderer.send('panel:hide'),
  onPanelRefresh: (cb) => ipcRenderer.on('panel:refresh', () => cb()),
  exportAll: () => ipcRenderer.invoke('app:export'),
  importAll: () => ipcRenderer.invoke('app:import'),
  exportNote: (payload) => ipcRenderer.invoke('export:note', payload)
})
