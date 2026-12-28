import Quill from 'quill'
import 'quill/dist/quill.snow.css'
import './style.css'
import { installNoteImage } from './note-image.js'
import { installNoteFormats } from './note-formats.js'
import { installImageEditor } from './image-editor.js'
import { installTextToolbar } from './text-toolbar.js'
import { selectionImages, selectionText, tokenizeImages } from './clip-utils.js'
import { QUILL_OPTIONS, loadNoteHtml } from './quill-setup.js'

// 图片属性（width / data-crop / data-orig 等）要能存成 HTML 再读回来，
// 得先顶掉 Quill 内置的 image blot
installNoteImage(Quill)
// 任务方块 / 段落任务属性 / 内联字号
installNoteFormats(Quill)

const el = (id) => document.getElementById(id)

function debounce(fn, ms) {
  let t
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms) }
}

// ---------------- 便签窗口 ----------------
function initNote() {
  let noteId = null
  let pinned = true

  // 统一配置在 quill-setup.js：里面有 history.userOnly 那个防丢数据的开关，
  // 自检脚本用的也是同一份，免得两边跑的不是一个东西
  const quill = new Quill('#editor', QUILL_OPTIONS)

  function applyColor(color) {
    document.body.style.setProperty('--note-color', color)
  }

  function renderPin() {
    el('btn-pin').style.opacity = pinned ? '1' : '0.4'
  }

  function saveContent() {
    if (noteId) window.sticky.save(noteId, quill.getSemanticHTML())
  }

  quill.on('text-change', debounce(saveContent, 500))

  el('btn-pin').addEventListener('click', () => {
    if (!noteId) return
    pinned = !pinned
    renderPin()
    window.sticky.setPin(noteId, pinned)
  })

  el('btn-close').addEventListener('click', () => {
    if (!noteId) return
    window.sticky.minimize(noteId)
  })
  el('btn-new').addEventListener('click', () => window.sticky.create())

  const palette = el('palette')
  const tplMenu = el('tpl-menu')
  const moreMenu = el('more-menu')
  document.querySelectorAll('.swatch').forEach((s) => { s.style.background = s.dataset.color })
  el('btn-color').addEventListener('click', () => {
    tplMenu.classList.add('hidden')
    moreMenu.classList.add('hidden')
    palette.classList.toggle('hidden')
  })
  palette.addEventListener('click', (e) => {
    if (!noteId) return
    const swatch = e.target.closest('.swatch')
    if (!swatch) return
    applyColor(swatch.dataset.color)
    window.sticky.setColor(noteId, swatch.dataset.color)
    palette.classList.add('hidden')
  })

  // ---- 模板：插入到当前便签 / 用模板新建便签 ----
  // 判空必须用 getLength()：getText() 拿不到图片，只贴了截图的便签会被误判成空白而整篇替换
  // （空文档 getLength()===1，只有一张图时 ===2）
  function insertTemplate(html) {
    if (!html) return
    if (quill.getLength() <= 1) {
      quill.setContents(quill.clipboard.convert({ html }), 'user')
      quill.setSelection(quill.getLength(), 0)
    } else {
      const range = quill.getSelection(true)
      const idx = range ? range.index : quill.getLength()
      quill.clipboard.dangerouslyPasteHTML(idx, html, 'user')
    }
    saveContent()
  }

  function closeTplMenu() { tplMenu.classList.add('hidden') }

  // 读取模板列表是异步的：期间用户可能点了别处，用序号丢弃过期的弹出
  let tplSeq = 0

  async function openTplMenu() {
    const seq = ++tplSeq
    const list = await window.sticky.tplList()
    if (seq !== tplSeq) return
    tplMenu.replaceChildren()
    if (!list.length) {
      const empty = document.createElement('div')
      empty.className = 'tpl-empty'
      empty.textContent = '还没有模板。可在「便签管理」里把某张便签存为模板。'
      tplMenu.append(empty)
    }
    for (const t of list) {
      const row = document.createElement('div')
      row.className = 'tpl-row'
      const nm = document.createElement('span')
      nm.className = 'tpl-name'
      nm.textContent = t.name
      nm.title = t.name
      const bIns = document.createElement('button')
      bIns.className = 'tpl-act'
      bIns.textContent = '插入'
      bIns.addEventListener('click', async (e) => {
        e.stopPropagation()
        if (bIns.disabled) return // 防手快双击插入两份
        bIns.disabled = true
        const full = await window.sticky.tplGet(t.id)
        if (full) insertTemplate(full.html)
        closeTplMenu()
      })
      const bNew = document.createElement('button')
      bNew.className = 'tpl-act'
      bNew.textContent = '新建'
      bNew.title = '用此模板新建一张便签'
      bNew.addEventListener('click', async (e) => {
        e.stopPropagation()
        if (bNew.disabled) return // 防手快双击建出两张
        bNew.disabled = true
        await window.sticky.tplNewNote(t.id)
        closeTplMenu()
      })
      row.append(nm, bIns, bNew)
      tplMenu.append(row)
    }
    tplMenu.classList.remove('hidden')
  }

  el('btn-tpl').addEventListener('click', () => {
    if (!tplMenu.classList.contains('hidden')) { closeTplMenu(); return }
    palette.classList.add('hidden')
    moreMenu.classList.add('hidden')
    openTplMenu()
  })
  document.addEventListener('click', (e) => {
    if (!(e.target.closest('#more-menu') || e.target.closest('#btn-more'))) moreMenu.classList.add('hidden')
    if (e.target.closest('#tpl-menu') || e.target.closest('#btn-tpl')) return
    tplSeq += 1 // 取消可能仍在读取列表的弹出
    closeTplMenu()
  })

  // ---- 更多（导出当前便签） ----
  el('btn-more').addEventListener('click', (e) => {
    e.stopPropagation()
    palette.classList.add('hidden')
    closeTplMenu()
    moreMenu.classList.toggle('hidden')
  })
  moreMenu.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-fmt]')
    if (!b) return
    moreMenu.classList.add('hidden')
    await exportCurrentNote(b.dataset.fmt)
  })
  async function exportCurrentNote(format) {
    const ops = quill.getContents().ops
    const html = quill.getSemanticHTML()
    const firstLine = quill.getText().split('\n').map((s) => s.trim()).find(Boolean) || ''
    const title = firstLine.slice(0, 24) || '便签'
    toast('正在导出…')
    const r = await window.sticky.exportNote({ format, ops, html, title })
    if (r && r.ok) toast(r.msg)
    else if (r && r.msg && r.msg !== '已取消导出') toast(r.msg)
    else toastEl.classList.add('hidden')
  }

  window.sticky.onInit((data) => {
    noteId = data.id
    pinned = !!data.pinned
    renderPin()
    applyColor(data.color)
    loadNoteHtml(quill, data.html)
  })

  // 主进程退出前会发 note:flush：把最新内容立刻存盘，然后回执
  window.sticky.onFlush(() => {
    saveContent()
    window.sticky.flushAck()
  })

  // ---------------- 图片处理 ----------------
  const editorBox = el('editor')
  const toastEl = el('toast')
  const imgMenu = el('img-menu')

  function toast(msg) {
    if (!msg) return
    toastEl.textContent = msg
    toastEl.classList.remove('hidden')
    clearTimeout(toastEl._t)
    toastEl._t = setTimeout(() => toastEl.classList.add('hidden'), 2000)
  }

  function insertDataUrlImage(dataUrl, atIdx) {
    const range = quill.getSelection(true)
    let idx = typeof atIdx === 'number' ? atIdx : (range ? range.index : quill.getLength())
    // 拖拽取落点与下载之间有等待，期间文档可能变短，这里夹住避免越界
    idx = Math.max(0, Math.min(idx, quill.getLength() - 1))
    quill.insertEmbed(idx, 'image', dataUrl, 'user')
    quill.setSelection(idx + 1, 0)
    saveContent()
  }

  // 鼠标落点 → 编辑器里的插入位置（拖拽用；和编辑器拖图片文件的落点规则一致）
  function dropIndexAt(x, y) {
    try {
      let native = null
      if (document.caretRangeFromPoint) {
        native = document.caretRangeFromPoint(x, y)
      } else if (document.caretPositionFromPoint) {
        const pos = document.caretPositionFromPoint(x, y)
        if (pos) {
          native = document.createRange()
          native.setStart(pos.offsetNode, pos.offset)
          native.setEnd(pos.offsetNode, pos.offset)
        }
      }
      if (!native) return null
      const normalized = quill.selection.normalizeNative(native)
      if (!normalized) return null
      const r = quill.selection.normalizedToRange(normalized)
      return r ? r.index : null
    } catch (err) {
      return null
    }
  }

  // 复制/剪切：选区里只要有图片就由我们接管——
  // 文字（纯文本 + 带格式 HTML）+ 全部选中的图片（临时文件 + file:/// 引用，Word 能一次粘出全部）
  // + 第一张位图兜底（只认位图的软件至少能粘出一张）。
  // 剪切额外注意：只有「纯单图选区」才真删；混合/多图删了会丢内容，所以只复制不删。
  function copySelectionToClipboard(range) {
    const ops = quill.getContents(range.index, range.length).ops
    const imgs = selectionImages(ops)
    if (imgs.length === 0) return Promise.resolve(null)
    const text = selectionText(ops)
    const htmlTemplate = tokenizeImages(quill.getSemanticHTML(range.index, range.length), imgs.length)
    return window.sticky.copyRich({ text, htmlTemplate, srcs: imgs })
  }

  function handleClipboardImage(e, isCut) {
    const range = quill.getSelection()
    if (!range || range.length === 0) return
    const ops = quill.getContents(range.index, range.length).ops
    const imgs = selectionImages(ops)
    if (imgs.length === 0) return // 纯文字：照旧交给编辑器
    const hasText = selectionText(ops).replace(/[\s\n]/g, '').length > 0
    const canDelete = isCut && imgs.length === 1 && !hasText
    e.preventDefault()
    e.stopPropagation()
    copySelectionToClipboard(range).then((r) => {
      if (!r || !r.ok) {
        // 复制失败就不删内容，宁可剪切没生效，也不能把图片弄丢
        toast('选中的图片无法复制（可能不是内嵌图片格式）')
        return
      }
      const n = r.total
      if (!isCut) {
        toast(n > 1 ? `已复制选区（含 ${n} 张图片）` : (hasText ? '已复制选区' : '已复制图片'))
        return
      }
      if (!canDelete) {
        toast('选区里有文字或多张图片，已复制但没有删除')
        return
      }
      const sel = quill.getSelection()
      if (!sel || sel.index !== range.index || sel.length !== range.length) return
      quill.deleteText(range.index, range.length, 'user')
      saveContent()
      toast('已剪切图片（可按 Ctrl+Z 撤销）')
    })
  }
  editorBox.addEventListener('copy', (e) => handleClipboardImage(e, false), true)
  editorBox.addEventListener('cut', (e) => handleClipboardImage(e, true), true)

  function decodeEntities(s) {
    return String(s || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/gi, "'")
      .replace(/&#0?39;/g, "'")
  }

  // 浏览器里「复制图片」时，剪贴板里是一段只含一张外链图的网页；
  // 尽量下载成图片本体存进便签，免得以后链接失效变裂图
  function singleRemoteImageFromHtml(html) {
    if (!html || typeof html !== 'string') return null
    const tags = html.match(/<img\b[^>]*>/gi) || []
    if (tags.length !== 1) return null
    const m = /src\s*=\s*["']?([^"'\s>]+)/i.exec(tags[0])
    if (!m) return null
    const url = decodeEntities(m[1])
    if (!/^https?:\/\//i.test(url)) return null
    const rest = html.replace(/<img\b[^>]*>/gi, '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()
    return rest ? null : url // 除这张图外还有文字，就别多管
  }

  // 粘贴：剪贴板里没有文字、只有图片时（例如别处复制的位图），取回来插进便签
  editorBox.addEventListener('paste', async (e) => {
    const dt = e.clipboardData
    if (!dt) return
    const html = dt.getData('text/html')
    const hasText = html || dt.getData('text/plain')
    const files = Array.from(dt.files || []).filter((f) => f && (f.type || '').startsWith('image/'))
    if (files.length > 0) return // 有图片文件：交给编辑器（会读成图片本体）
    if (hasText) {
      const url = singleRemoteImageFromHtml(html)
      if (!url) return // 普通文字/网页内容：交给编辑器
      e.preventDefault()
      e.stopPropagation()
      const dataUrl = await window.sticky.fetchImage(url)
      if (dataUrl) { insertDataUrlImage(dataUrl); toast('已插入图片'); return }
      // 取不到就退回编辑器的老行为（按外链插入），不让粘贴失效
      const sel = quill.getSelection(true)
      quill.clipboard.dangerouslyPasteHTML(sel ? sel.index : quill.getLength(), html, 'user')
      saveContent()
      toast('这张网络图片没能取到，已按链接插入')
      return
    }
    e.preventDefault()
    e.stopPropagation()
    const dataUrl = await window.sticky.readClipboardImage()
    if (!dataUrl) { toast('剪贴板里没有图片'); return }
    insertDataUrlImage(dataUrl)
  }, true)

  function imageUrlFromDataTransfer(dt) {
    const html = dt.getData('text/html')
    if (html) {
      const m = /<img[^>]+src\s*=\s*["']?([^"'\s>]+)/i.exec(html)
      if (m) {
        const url = decodeEntities(m[1])
        if (/^https?:\/\//i.test(url)) return url
      }
    }
    const raw = (dt.getData('text/uri-list') || dt.getData('text/plain') || '').trim()
    const first = raw.split(/\r?\n/).map((s) => s.trim())
      .find((s) => /^https?:\/\/\S+$/i.test(s))
    return first || null
  }

  // 拖入：图片文件交给编辑器按落点插入；从浏览器拖来的网络图片由主进程下载后插入
  editorBox.addEventListener('drop', async (e) => {
    const dt = e.dataTransfer
    if (!dt) return
    const files = Array.from(dt.files || [])
    const imgFiles = files.filter((f) => (f.type || '').startsWith('image/'))
    if (files.length > 0 && imgFiles.length === 0) {
      toast('只支持图片文件（png / jpg / gif / webp 等）')
      return
    }
    if (imgFiles.length > 0) return // 编辑器自己处理，插入位置按鼠标落点
    const url = imageUrlFromDataTransfer(dt)
    if (!url) return
    e.preventDefault()
    e.stopPropagation()
    const at = dropIndexAt(e.clientX, e.clientY) // 必须在 await 之前取落点
    toast('正在获取图片…')
    const dataUrl = await window.sticky.fetchImage(url)
    if (!dataUrl) { toast('这张网络图片没能取到（可能已失效或需要登录）'); return }
    insertDataUrlImage(dataUrl, at === null ? undefined : at)
    toast('已插入图片')
  }, true)

  // 右键菜单：单图 → 复制/另存；选区里有多张图 → 复制选区 / 把选中的 N 张图片另存到文件夹（兜底）
  editorBox.addEventListener('contextmenu', (e) => {
    const img = e.target.closest ? e.target.closest('img') : null
    const inEditorImg = img && editorBox.contains(img) && !img.classList.contains('img-ghost') ? img : null
    const sel = quill.getSelection()
    let selImgs = []
    let selHasText = false
    if (sel && sel.length > 0) {
      const ops = quill.getContents(sel.index, sel.length).ops
      selImgs = selectionImages(ops)
      selHasText = selectionText(ops).replace(/[\s\n]/g, '').length > 0
    }
    const items = []
    if (selImgs.length > 1) {
      // 多图选区：优先给"整段选区"的操作，点哪都能弹
      items.push({
        text: `复制选中内容（含 ${selImgs.length} 张图片）`,
        run: () => copySelForMenu(sel, selImgs, selHasText)
      })
      items.push({
        text: `把选中的 ${selImgs.length} 张图片另存到文件夹…`,
        run: () => saveImagesToFolder(selImgs)
      })
    } else if (inEditorImg) {
      const src = inEditorImg.src
      items.push({
        text: '复制图片',
        run: async () => {
          const r = await window.sticky.copyImage([src])
          toast(r && r.ok ? '已复制图片' : '这张图片的格式无法复制（目前仅 PNG/JPG 可复制到其他软件）')
        }
      })
      items.push({
        text: '另存为图片文件…',
        run: async () => {
          const r = await window.sticky.saveImageAs(src)
          if (r.ok) toast('已保存图片')
          else toast(r.msg)
        }
      })
    } else if (selImgs.length === 1) {
      items.push({
        text: '复制选中内容（含 1 张图片）',
        run: () => copySelForMenu(sel, selImgs, selHasText)
      })
      items.push({
        text: '另存为图片文件…',
        run: async () => {
          const r = await window.sticky.saveImageAs(selImgs[0])
          if (r.ok) toast('已保存图片')
          else toast(r.msg)
        }
      })
    }
    if (items.length === 0) {
      imgMenu.classList.add('hidden')
      return
    }
    e.preventDefault()
    imgMenu.replaceChildren(...items.map((it) => {
      const b = document.createElement('button')
      b.className = 'img-menu-item'
      b.textContent = it.text
      b.addEventListener('click', async (ev) => {
        // 别让这次点击冒泡出去：图片编辑层把「点别处」当成完成裁剪/取消选中
        ev.stopPropagation()
        imgMenu.classList.add('hidden')
        await it.run()
      })
      return b
    }))
    imgMenu.classList.remove('hidden')
    const pad = 6
    const w = imgMenu.offsetWidth
    const h = imgMenu.offsetHeight
    let x = e.clientX
    let y = e.clientY
    if (x + w > window.innerWidth - pad) x = Math.max(pad, window.innerWidth - w - pad)
    if (y + h > window.innerHeight - pad) y = Math.max(pad, e.clientY - h)
    imgMenu.style.left = x + 'px'
    imgMenu.style.top = y + 'px'
  })

  async function copySelForMenu(range, imgs, hasText) {
    const r = await copySelectionToClipboard(range)
    if (!r || !r.ok) {
      toast('选中的图片无法复制（可能不是内嵌图片格式）')
      return
    }
    const n = r.total || imgs.length
    toast(n > 1 ? `已复制选区（含 ${n} 张图片）` : (hasText ? '已复制选区' : '已复制图片'))
  }

  async function saveImagesToFolder(imgs) {
    const r = await window.sticky.saveImages(imgs)
    if (r && r.ok) toast(r.msg)
    else if (r && r.msg && r.msg !== '已取消保存') toast(r.msg)
  }

  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('#img-menu')) return
    imgMenu.classList.add('hidden')
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      imgMenu.classList.add('hidden')
      moreMenu.classList.add('hidden')
    }
  })
  window.addEventListener('blur', () => imgMenu.classList.add('hidden'))

  // ---------------- 图片选中 / 拖拽缩放 / 裁剪 ----------------
  // 单击图片出选中框和手柄，✂ 进裁剪模式（Word 那种：原图留着，手柄随时能拖回来）
  installImageEditor(Quill, quill, {
    root: el('app'),
    editorBox,
    toast,
    save: saveContent,
    copyImage: (src) => window.sticky.copyImage([src]),
    saveImageAs: (src) => window.sticky.saveImageAs(src)
  })

  // ---------------- 选中文字工具条（加粗 / 字号 / 任务方块） ----------------
  installTextToolbar(Quill, quill, {
    root: el('app'),
    editorBox,
    toast,
    save: saveContent
  })
}

// ---------------- 管理面板 ----------------
function initManager() {
  document.body.classList.add('manager')
  document.body.innerHTML = `
    <div class="mgr">
      <header class="mgr-head">
        <span class="mgr-title">📒 便签管理</span>
        <button id="mgr-close" class="mgr-x" title="收起">×</button>
      </header>
      <div id="mgr-status" class="mgr-status hidden"></div>
      <main class="mgr-body">
        <section class="mgr-sec">
          <div class="mgr-sec-title"><span>便签</span><span id="mgr-count-active" class="mgr-count"></span></div>
          <div id="mgr-active" class="mgr-list"></div>
        </section>
        <section id="mgr-deleted-sec" class="mgr-sec hidden">
          <div class="mgr-sec-title">
            <span>最近删除</span>
            <button id="mgr-purge" class="mgr-link mgr-danger">清空</button>
          </div>
          <div id="mgr-deleted" class="mgr-list"></div>
        </section>
        <section class="mgr-sec">
          <div class="mgr-sec-title">
            <span>模板</span><span id="mgr-count-tpl" class="mgr-count"></span>
          </div>
          <div id="mgr-tpl" class="mgr-list"></div>
          <div class="mgr-hint">点便签行里的 📋 可把该便签存成模板（在便签标题栏的 📋 里调用）</div>
        </section>
      </main>
      <footer class="mgr-foot">
        <button class="mgr-btn" data-act="new">＋ 新建</button>
        <button class="mgr-btn" data-act="showAll">全部显示</button>
        <button class="mgr-btn" data-act="collapse">全部收起</button>
        <button class="mgr-btn" data-act="export">导出</button>
        <button class="mgr-btn" data-act="import">导入</button>
      </footer>
    </div>`

  const activeBox = el('mgr-active')
  const deletedBox = el('mgr-deleted')
  const tplBox = el('mgr-tpl')
  let purgeArmed = false
  let purgeReadyAt = 0

  function rel(ts) {
    if (!ts) return ''
    const d = Date.now() - ts
    if (d < 60000) return '刚刚'
    const m = Math.floor(d / 60000)
    if (m < 60) return m + ' 分钟前'
    const h = Math.floor(m / 60)
    if (h < 24) return h + ' 小时前'
    const day = Math.floor(h / 24)
    if (day < 30) return day + ' 天前'
    const t = new Date(ts)
    const p = n => String(n).padStart(2, '0')
    return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`
  }

  function status(msg) {
    const s = el('mgr-status')
    if (!msg) { s.classList.add('hidden'); return }
    s.textContent = msg
    s.classList.remove('hidden')
    clearTimeout(s._t)
    s._t = setTimeout(() => s.classList.add('hidden'), 4000)
  }

  function row(n, kind) {
    const r = document.createElement('div')
    r.className = 'mgr-row'
    const dot = document.createElement('span')
    dot.className = 'mgr-dot'
    dot.style.background = n.color || '#fef3c7'
    const main = document.createElement('div')
    main.className = 'mgr-main'
    const pv = document.createElement('div')
    pv.className = 'mgr-preview'
    pv.textContent = n.preview
    const tm = document.createElement('div')
    tm.className = 'mgr-time'
    tm.textContent = rel(n.t)
    main.append(pv, tm)
    const acts = document.createElement('div')
    acts.className = 'mgr-acts'
    if (kind === 'deleted') {
      const b = document.createElement('button')
      b.className = 'mgr-link'
      b.dataset.act = 'restore'
      b.dataset.id = n.id
      b.textContent = '恢复'
      acts.append(b)
    } else {
      const o = document.createElement('button')
      o.className = 'mgr-link'
      o.dataset.act = 'open'
      o.dataset.id = n.id
      o.textContent = '打开'
      const s = document.createElement('button')
      s.className = 'mgr-link'
      s.dataset.act = 'saveTpl'
      s.dataset.id = n.id
      s.textContent = '📋'
      s.title = '把这张便签存为模板'
      const d = document.createElement('button')
      d.className = 'mgr-link mgr-danger'
      d.dataset.act = 'del'
      d.dataset.id = n.id
      d.textContent = '删除'
      acts.append(o, s, d)
    }
    r.append(dot, main, acts)
    return r
  }

  // ---- 模板列表 ----
  function tplRow(t) {
    const r = document.createElement('div')
    r.className = 'mgr-row'
    const main = document.createElement('div')
    main.className = 'mgr-main'
    const nm = document.createElement('div')
    nm.className = 'mgr-preview'
    nm.textContent = t.name
    nm.title = t.name
    main.append(nm)
    const acts = document.createElement('div')
    acts.className = 'mgr-acts'
    const d = document.createElement('button')
    d.className = 'mgr-link mgr-danger'
    d.textContent = '删除'
    // 删模板不可撤销，点两次确认
    d.addEventListener('click', async () => {
      if (!d.dataset.armed) {
        d.dataset.armed = '1'
        d.dataset.readyAt = String(Date.now() + 250)
        d.textContent = '确认？'
        setTimeout(() => { delete d.dataset.armed; d.textContent = '删除' }, 3000)
        return
      }
      // 手快双击不算「确认」：必须隔 250ms 再点一次才算
      if (Date.now() < Number(d.dataset.readyAt || 0)) return
      const list = await window.sticky.tplDelete(t.id)
      paintTemplates(list)
      status('已删除模板')
    })
    acts.append(d)
    r.append(main, acts)
    return r
  }

  function paintTemplates(list) {
    const arr = Array.isArray(list) ? list : []
    el('mgr-count-tpl').textContent = `(${arr.length})`
    if (arr.length === 0) {
      const e = document.createElement('div')
      e.className = 'mgr-empty'
      e.textContent = '还没有模板'
      tplBox.replaceChildren(e)
      return
    }
    tplBox.replaceChildren(...arr.map(tplRow))
  }

  // 把某张便签存为模板：行内填名字
  function startSaveTemplate(btn, id) {
    const rowEl = btn.closest('.mgr-row')
    if (!rowEl) return
    const acts = rowEl.querySelector('.mgr-acts')
    const defName = (rowEl.querySelector('.mgr-preview') || {}).textContent || ''
    acts.replaceChildren()
    const input = document.createElement('input')
    input.className = 'mgr-input'
    input.placeholder = '模板名称'
    input.value = defName.replace('(空白便签)', '').slice(0, 20)
    const ok = document.createElement('button')
    ok.className = 'mgr-link'
    ok.textContent = '保存'
    const cancel = document.createElement('button')
    cancel.className = 'mgr-link'
    cancel.textContent = '取消'
    ok.addEventListener('click', async () => {
      const name = input.value // 先取值，避免 await 期间用户继续打字导致提示与实存不一致
      const list = await window.sticky.tplSaveFromNote(id, name)
      paintTemplates(list)
      status(`已存为模板：${name.trim() || '未命名模板'}`)
      input.blur()
      refresh(true, true)
    })
    cancel.addEventListener('click', () => {
      input.blur()
      refresh(true, true)
    })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') ok.click()
      if (e.key === 'Escape') {
        e.stopPropagation()
        input.blur()
        refresh(true, true)
      }
    })
    acts.append(input, ok, cancel)
    input.focus()
    input.select()
  }

  function paint(data) {
    const active = (data && data.active) || []
    const deleted = (data && data.deleted) || []
    el('mgr-count-active').textContent = `(${active.length})`
    activeBox.replaceChildren(...active.map(n => row(n, 'active')))
    el('mgr-deleted-sec').classList.toggle('hidden', deleted.length === 0)
    deletedBox.replaceChildren(...deleted.map(n => row(n, 'deleted')))
    purgeArmed = false
    el('mgr-purge').textContent = '清空'
  }

  // force=true 时必须重画（如刚存完模板）；否则正在行内填模板名时不打断输入
  async function refresh(quiet, force) {
    if (!force && document.activeElement && document.activeElement.classList.contains('mgr-input')) return
    const data = await window.sticky.panelList()
    paint(data)
    paintTemplates(await window.sticky.tplList())
    if (!quiet) status('已刷新')
  }

  // 列表按钮事件委托（打开 / 删除 / 恢复）
  const onRowClick = async (e) => {
    const b = e.target.closest('button[data-act]')
    if (!b) return
    const act = b.dataset.act
    const id = b.dataset.id
    if (act === 'open') {
      await window.sticky.panelOpen(id)
    } else if (act === 'del') {
      const data = await window.sticky.panelDelete(id)
      paint(data)
      status('已移入“最近删除”，可随时恢复')
    } else if (act === 'restore') {
      const data = await window.sticky.panelRestore(id)
      paint(data)
      status('已恢复该便签')
    } else if (act === 'saveTpl') {
      startSaveTemplate(b, id)
    }
  }
  activeBox.addEventListener('click', onRowClick)
  deletedBox.addEventListener('click', onRowClick)

  // 底部按钮
  document.querySelector('.mgr-foot').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]')
    if (!b) return
    const act = b.dataset.act
    if (act === 'new') {
      const data = await window.sticky.panelNew()
      paint(data)
    } else if (act === 'showAll') {
      await window.sticky.panelShowAll()
      status('已显示全部便签')
    } else if (act === 'collapse') {
      const data = await window.sticky.panelCollapse()
      paint(data)
      status('已全部收起')
    } else if (act === 'export') {
      const r = await window.sticky.exportAll()
      status(r.ok ? '✅ ' + r.msg : '⚠️ ' + r.msg)
    } else if (act === 'import') {
      const r = await window.sticky.importAll()
      const data = await window.sticky.panelList()
      paint(data)
      paintTemplates(await window.sticky.tplList())
      status(r.ok ? '✅ ' + r.msg : '⚠️ ' + r.msg)
    }
  })

  // 清空“最近删除”（二次确认，防误清）
  const purgeBtn = el('mgr-purge')
  purgeBtn.addEventListener('click', async () => {
    if (!purgeArmed) {
      purgeArmed = true
      purgeReadyAt = Date.now() + 250
      purgeBtn.textContent = '确认清空？'
      setTimeout(() => {
        purgeArmed = false
        purgeBtn.textContent = '清空'
      }, 3000)
      return
    }
    if (Date.now() < purgeReadyAt) return // 手快双击不算「确认」
    const data = await window.sticky.panelPurge()
    paint(data)
    status('已彻底清空最近删除')
  })

  el('mgr-close').addEventListener('click', () => window.sticky.panelHide())
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') window.sticky.panelHide()
  })
  window.sticky.onPanelRefresh(() => refresh(true))

  refresh(true)
}

// 管理面板用同一个页面：带 ?manager=1 参数时渲染成面板
if (new URLSearchParams(location.search).has('manager')) initManager()
else initNote()
