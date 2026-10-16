import { ipcMain, dialog, clipboard, nativeImage, net } from 'electron'
import fs from 'fs'
import imageUtils from './image-utils.js'

const MAX_FETCH_BYTES = 12 * 1024 * 1024

export function registerIpc(wm) {
  // ---------- 便签窗口 ----------
  ipcMain.on('note:create', () => wm.create())
  ipcMain.on('note:save', (_e, { id, html }) => wm.update(id, { html, updatedAt: Date.now() }))
  ipcMain.on('note:setPin', (_e, { id, pinned }) => wm.setPin(id, !!pinned))
  ipcMain.on('note:setColor', (_e, { id, color }) => wm.update(id, { color }))
  // 点 × 只是收起（隐藏），不删除内容
  ipcMain.on('note:minimize', (_e, { id }) => wm.minimize(id))

  // ---------- 管理面板 ----------
  const data = () => wm.panelData()
  ipcMain.handle('panel:list', () => data())
  ipcMain.handle('panel:new', () => { wm.create(); return data() })
  ipcMain.handle('panel:showAll', () => { wm.showAll(); return data() })
  ipcMain.handle('panel:collapse', () => { wm.collapseAll(); return data() })
  ipcMain.handle('panel:open', (_e, { id }) => { wm.show(id); return data() })
  ipcMain.handle('panel:delete', (_e, { id }) => { wm.softDelete(id); return data() })
  ipcMain.handle('panel:restore', (_e, { id }) => { wm.restore(id); return data() })
  ipcMain.handle('panel:purge', () => { wm.purgeDeleted(); return data() })
  ipcMain.on('panel:hide', () => wm.hideManager())

  // ---------- 模板 ----------
  ipcMain.handle('tpl:list', () => wm.listTemplates())
  ipcMain.handle('tpl:get', (_e, { id }) => wm.getTemplate(id))
  ipcMain.handle('tpl:saveFromNote', (_e, { noteId, name }) => wm.saveTemplateFromNote(noteId, name))
  ipcMain.handle('tpl:delete', (_e, { id }) => wm.deleteTemplate(id))
  ipcMain.handle('tpl:newNote', (_e, { id }) => {
    const d = wm.createFromTemplate(id)
    return { ok: !!d }
  })

  // ---------- 图片 ----------
  // 只把图片本体（位图）写进系统剪贴板，不写带 base64 的网页格式：
  // Word/微信这类软件会优先读网页格式，而它们解析不了 data: 地址，结果就是空白。
  ipcMain.handle('img:copy', (_e, { srcs }) => {
    const list = Array.isArray(srcs) ? srcs : []
    for (let i = 0; i < list.length; i += 1) {
      const parsed = imageUtils.parseDataUrl(list[i])
      if (!parsed) continue
      let img
      try { img = nativeImage.createFromBuffer(parsed.buffer) } catch (err) { img = null }
      // nativeImage 只能解 PNG/JPEG（含 WebP 视版本而定），其它格式会得到空图
      if (!img || img.isEmpty()) continue
      clipboard.writeImage(img)
      return { ok: true, total: list.length, copied: i + 1 }
    }
    return { ok: false, total: list.length, copied: 0 }
  })

  // 反方向：剪贴板里只有图片、没有文字时，把图片取回来插进便签
  ipcMain.handle('img:readClipboard', () => {
    const img = clipboard.readImage()
    return img.isEmpty() ? null : img.toDataURL()
  })

  ipcMain.handle('img:saveAs', async (_e, { src }) => {
    const parsed = imageUtils.parseDataUrl(src)
    if (!parsed) return { ok: false, msg: '这张图片不是可保存的格式' }
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: '另存为图片文件',
      defaultPath: imageUtils.defaultImageName(new Date(), parsed.ext),
      filters: [
        { name: '图片', extensions: [parsed.ext] },
        { name: '所有文件', extensions: ['*'] }
      ]
    })
    if (canceled || !filePath) return { ok: false, msg: '已取消保存' }
    try {
      fs.writeFileSync(filePath, parsed.buffer)
    } catch (err) {
      return { ok: false, msg: `保存失败：${err.message}` }
    }
    return { ok: true, msg: `已保存到 ${filePath}` }
  })

  // 从浏览器把网络图片拖进便签时用（主进程下载不受跨域限制）
  ipcMain.handle('img:fetchUrl', async (_e, { url }) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null
    try {
      const res = await net.fetch(url)
      if (!res.ok) return null
      const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
      if (!type.startsWith('image/')) return null
      const len = Number(res.headers.get('content-length') || 0)
      if (len > MAX_FETCH_BYTES) return null // 先看大小再下载，避免超大响应先占满内存
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length === 0 || buf.length > MAX_FETCH_BYTES) return null
      return `data:${type};base64,${buf.toString('base64')}`
    } catch (err) {
      return null
    }
  })

  // ---------- 导出 / 导入 ----------
  ipcMain.handle('app:export', async () => {
    wm.modalOpen()
    try {
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: '导出便签备份',
        defaultPath: `便签备份-${stamp}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }]
      })
      if (canceled || !filePath) return { ok: false, msg: '已取消导出' }
      const payload = wm.exportPayload()
      try {
        fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8')
      } catch (err) {
        return { ok: false, msg: `导出失败：${err.message}` }
      }
      const tplN = Array.isArray(payload.templates) ? payload.templates.length : 0
      const delN = wm.panelData().deleted.length
      const tail = delN > 0 ? `\n（“最近删除”里的 ${delN} 张不在备份中）` : ''
      return { ok: true, msg: `已导出 ${payload.notes.length} 张便签、${tplN} 个模板。\n${filePath}${tail}` }
    } finally {
      wm.modalClose()
    }
  })

  ipcMain.handle('app:import', async () => {
    wm.modalOpen()
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog({
        title: '导入便签备份',
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }]
      })
      if (canceled || !filePaths || filePaths.length === 0) return { ok: false, msg: '已取消导入' }
      let parsed
      try {
        parsed = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'))
      } catch (err) {
        return { ok: false, msg: '文件读取失败，或不是有效的备份文件。' }
      }
      const hasNotes = parsed && Array.isArray(parsed.notes)
      const hasTpls = parsed && Array.isArray(parsed.templates)
      if (!hasNotes && !hasTpls) return { ok: false, msg: '这不是有效的便签备份文件。' }
      const added = wm.importBackup(parsed)
      const parts = []
      if (added.notes > 0) parts.push(`${added.notes} 张便签`)
      if (added.templates > 0) parts.push(`${added.templates} 个模板`)
      return {
        ok: true,
        msg: parts.length > 0 ? `已导入 ${parts.join('、')}。` : '没有新内容可导入（可能此前已导入过）。'
      }
    } finally {
      wm.modalClose()
    }
  })
}
