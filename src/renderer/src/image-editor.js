// 便签图片的「选中 / 拖拽缩放 / Word 式裁剪」界面层。
//
// 一条铁律：预览期间绝不改编辑器里的 DOM。
// Quill 的 Scroll 挂了 MutationObserver(attributes:true)（已被 tests/manual/image-roundtrip
// 的反例钉住），改编辑器里 <img> 的属性会被它重算进 delta、发出 text-change ——
// 那就会进撤销栈、还会被 500ms 防抖写进 notes.json。
// 所以选中框、手柄、裁剪遮罩、尺寸预览统统画在这一层覆盖层上，
// 只有「提交」才走 Quill 的 API 改内容（一次 updateContents / formatText = 一步撤销）。
//
// 图片上的属性含义见 note-image.js 的文件头。本文件不 import quill：
// Quill 由调用方传进来（和 note-image.js 的 installNoteImage 一个路子），
// 这样自检页面能拿真实 Quill 直接驱动它。

import {
  HANDLE_DIRS,
  MIN_DISPLAY,
  resizeByDrag,
  cropByDrag,
  parseCrop,
  formatCrop,
  scaleByCrop,
  cropPlan,
  normalizeCrop
} from './image-edit.js'

const make = (tag, cls, parent) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (parent) parent.appendChild(n)
  return n
}

const loadBitmap = (src) =>
  new Promise((resolve, reject) => {
    const im = new Image()
    im.onload = () => resolve(im)
    im.onerror = () => reject(new Error('图片读不出来'))
    im.src = src
  })

export function installImageEditor(Quill, quill, opts) {
  const { root, editorBox, toast, save } = opts
  const copyImage = opts.copyImage || (() => Promise.resolve(null))
  const saveImageAs = opts.saveImageAs || (() => Promise.resolve({ ok: false, msg: '这个版本不支持' }))
  const Delta = Quill.import('delta')

  let sel = null // 选中的图：{ img }
  let crop = null // 裁剪模式：{ origSrc, w, h, rect, outMime, prevCropW, prevDisplayW }
  let preview = null // 拖拽缩放中的临时尺寸：{ w, h }
  let ghostSrc = null // 覆盖层里那张临时图的内容
  let raf = 0
  let armAt = 0 // 「瘦身」的二次确认
  let armUntil = 0

  /* ---------------- 覆盖层 ---------------- */
  const layer = make('div', 'img-layer hidden', root)
  const cover = make('div', 'img-cover hidden', layer) // 盖住编辑器里那张真图
  const ghost = make('img', 'img-ghost hidden', layer) // 预览用的临时图
  ghost.draggable = false
  ghost.alt = ''
  const [maskTop, maskRight, maskBottom, maskLeft] = ['top', 'right', 'bottom', 'left'].map((pos) =>
    make('div', `crop-mask crop-mask-${pos} hidden`, layer)
  )
  const masks = [maskTop, maskRight, maskBottom, maskLeft]
  const frame = make('div', 'img-frame hidden', layer)
  const handles = {}
  for (const dir of HANDLE_DIRS) {
    const h = make('div', `img-handle ih-${dir}`, frame)
    h.dataset.dir = dir
    h.addEventListener('pointerdown', (e) => beginDrag(e, dir))
    handles[dir] = h
  }

  const tb = make('div', 'img-tb hidden', layer)
  const tbNormal = make('div', 'img-tb-group', tb)
  const tbCrop = make('div', 'img-tb-group hidden', tb)
  const sizeLabel = make('span', 'img-tb-size hidden', tb)

  const mkBtn = (parent, cls, text, title, on) => {
    const b = make('button', `img-tb-btn ${cls}`, parent)
    b.type = 'button'
    b.textContent = text
    b.title = title
    b.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      on()
    })
    return b
  }

  const btnCrop = mkBtn(tbNormal, '', '✂ 裁剪', '裁掉不要的部分（原图会留着，随时能拖回来）', enterCrop)
  const btnReset = mkBtn(tbNormal, '', '↺ 重设', '恢复原图与原始尺寸', resetImage)
  mkBtn(tbNormal, '', '⧉ 复制', '复制图片本体，可粘到别的软件', () => actCopy())
  mkBtn(tbNormal, '', '⭳ 另存', '把图片存成文件', () => actSaveAs())
  const btnFlatten = mkBtn(tbNormal, 'img-tb-danger', '🧹 瘦身', '丢掉原图，让便签变小（以后就改不回来了）', flattenImage)
  mkBtn(tbCrop, 'img-tb-primary', '✔ 完成', '完成裁剪（回车）', () => commitCrop())
  mkBtn(tbCrop, '', '✕ 取消', '放弃这次裁剪（Esc）', () => cancelCrop())

  /* ---------------- 几何 ---------------- */
  const appBox = () => root.getBoundingClientRect()

  const setBox = (elm, b) => {
    elm.style.left = b.x + 'px'
    elm.style.top = b.y + 'px'
    elm.style.width = Math.max(0, b.w) + 'px'
    elm.style.height = Math.max(0, b.h) + 'px'
  }

  // 工具条贴在图上，但永远留在便签看得见的范围里（便签最小只有 160px 宽，很容易挤）
  function placeToolbar(box, r) {
    const w = tb.offsetWidth || 240
    const h = tb.offsetHeight || 26
    let x = box.x + box.w - w
    x = Math.min(Math.max(4, x), Math.max(0, r.width - w)) // 先留边距，但绝不越出右边界
    let y = box.y - h - 6
    if (y < 2) y = Math.min(box.y + box.h + 6, Math.max(2, r.height - h - 4))
    y = Math.max(0, Math.min(y, Math.max(0, r.height - h)))
    tb.style.left = x + 'px'
    tb.style.top = y + 'px'
  }

  function paint() {
    if (!sel) return
    const img = sel.img
    // 图被删了/被别的便签内容换掉了：整个退出，不留残影
    if (!img.isConnected || !editorBox.contains(img)) {
      reset()
      return
    }
    const r = appBox()
    const b = img.getBoundingClientRect()
    const imgBox = { x: b.left - r.left, y: b.top - r.top, w: b.width, h: b.height }

    let ghostBox = null
    let keepBox = imgBox
    let nextGhostSrc = null

    if (crop) {
      // d = 屏幕上 1px 等于多少原图像素。分母必须是「当前显示的那块」的尺寸
      // （已经裁过一次时就是那次裁完的位图大小），不是正在拖的矩形 ——
      // 用后者算，一拖尺度就跟着变，整张图会跟着抖。
      // 横向纵向分开算：Shift 自由拉伸过的图两边比例不一样，共用一个数会错位。
      const d = crop.committed.w > 0 ? imgBox.w / crop.committed.w : 1
      const dY = crop.committed.h > 0 ? imgBox.h / crop.committed.h : 1
      ghostBox = {
        x: imgBox.x - crop.committed.x * d,
        y: imgBox.y - crop.committed.y * dY,
        w: crop.w * d,
        h: crop.h * dY
      }
      keepBox = {
        x: ghostBox.x + crop.rect.x * d,
        y: ghostBox.y + crop.rect.y * dY,
        w: crop.rect.w * d,
        h: crop.rect.h * dY
      }
      setBox(maskTop, { x: ghostBox.x, y: ghostBox.y, w: ghostBox.w, h: keepBox.y - ghostBox.y })
      setBox(maskBottom, {
        x: ghostBox.x,
        y: keepBox.y + keepBox.h,
        w: ghostBox.w,
        h: ghostBox.y + ghostBox.h - (keepBox.y + keepBox.h)
      })
      setBox(maskLeft, { x: ghostBox.x, y: keepBox.y, w: keepBox.x - ghostBox.x, h: keepBox.h })
      setBox(maskRight, {
        x: keepBox.x + keepBox.w,
        y: keepBox.y,
        w: ghostBox.x + ghostBox.w - (keepBox.x + keepBox.w),
        h: keepBox.h
      })
      for (const m of masks) m.classList.remove('hidden')
      nextGhostSrc = crop.origSrc
    } else {
      for (const m of masks) m.classList.add('hidden')
      if (preview) {
        // 拖拽缩放中：临时图顶着新尺寸，真图被盖住，松手才真正改内容
        ghostBox = { x: imgBox.x, y: imgBox.y, w: preview.w, h: preview.h }
        keepBox = ghostBox
        nextGhostSrc = img.getAttribute('src')
      }
    }

    if (ghostBox) {
      // data URL 重复赋值不会重新解码，但没必要每帧都写
      if (ghostSrc !== nextGhostSrc) {
        ghost.src = nextGhostSrc
        ghostSrc = nextGhostSrc
      }
      setBox(ghost, ghostBox)
      setBox(cover, imgBox)
      ghost.classList.remove('hidden')
      cover.classList.remove('hidden')
    } else {
      ghost.classList.add('hidden')
      cover.classList.add('hidden')
      ghostSrc = null
    }

    setBox(frame, keepBox)
    placeToolbar(keepBox, r)

    if (crop) {
      sizeLabel.textContent = `保留 ${crop.rect.w}×${crop.rect.h}`
      sizeLabel.classList.remove('hidden')
    } else if (preview) {
      sizeLabel.textContent = `${Math.round(preview.w)}×${Math.round(preview.h)}`
      sizeLabel.classList.remove('hidden')
    } else {
      const w = Number(img.getAttribute('width'))
      sizeLabel.textContent = w > 0 ? `宽 ${Math.round(w)}px` : ''
      sizeLabel.classList.toggle('hidden', !sizeLabel.textContent)
    }
  }

  // 编辑器滚动、窗口缩放、内容重排：覆盖层跟着图走
  function sync() {
    raf = 0
    if (!sel) return
    paint()
    raf = requestAnimationFrame(sync)
  }
  function startSync() {
    if (!raf) raf = requestAnimationFrame(sync)
  }
  function stopSync() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  /* ---------------- 选中 / 取消 ---------------- */
  const isOurImg = (node) =>
    !!node && node.tagName === 'IMG' && !node.classList.contains('img-ghost') && editorBox.contains(node)

  function refreshButtons() {
    const img = sel && sel.img
    if (!img) return
    const hasOrig = !!img.getAttribute('data-orig')
    const dirty = !!(
      hasOrig ||
      img.getAttribute('data-crop') ||
      img.getAttribute('width') ||
      img.getAttribute('style')
    )
    btnReset.classList.toggle('hidden', !dirty)
    btnFlatten.classList.toggle('hidden', !hasOrig)
  }

  function select(img) {
    if (crop || !img || !editorBox.contains(img)) return
    const blot = Quill.find(img)
    if (!blot || blot.statics.blotName !== 'image') return
    sel = { img, blot }
    layer.classList.remove('hidden')
    frame.classList.remove('hidden')
    tb.classList.remove('hidden')
    refreshButtons()
    paint()
    startSync()
  }

  // 彻底清干净（图没了、便签切换了都走这里）
  function reset() {
    stopSync()
    sel = null
    crop = null
    preview = null
    ghostSrc = null
    disarmFlatten()
    cover.classList.add('hidden')
    ghost.classList.add('hidden')
    ghost.removeAttribute('src')
    for (const m of masks) m.classList.add('hidden')
    frame.classList.add('hidden')
    frame.classList.remove('img-frame-crop')
    tb.classList.add('hidden')
    tbNormal.classList.remove('hidden')
    tbCrop.classList.add('hidden')
    sizeLabel.classList.add('hidden')
    layer.classList.add('hidden')
  }

  function deselect() {
    if (crop) return // 裁剪模式里点别处 = 完成，由 click 那条路处理
    reset()
  }

  /* ---------------- 提交：这里才动内容 ---------------- */
  const indexOfSel = () => {
    if (!sel) return null
    const idx = quill.getIndex(sel.blot)
    return Number.isFinite(idx) ? idx : null
  }

  function selectAfterReplace(idx) {
    const [leaf] = quill.getLeaf(idx)
    const node = leaf && leaf.domNode
    if (node && node.tagName === 'IMG') select(node)
    else reset()
  }

  // 用新的图 + 新的属性替换掉选中的那张：一次操作 = 一步撤销
  function replaceImage(attrs, src) {
    const idx = indexOfSel()
    if (idx == null) {
      reset()
      return false
    }
    let delta = new Delta().retain(idx).delete(1)
    delta = attrs ? delta.insert({ image: src }, attrs) : delta.insert({ image: src })
    quill.updateContents(delta, 'user')
    selectAfterReplace(idx)
    save()
    return true
  }

  function applyFormats(formats) {
    const idx = indexOfSel()
    if (idx == null) return
    quill.formatText(idx, 1, formats, 'user')
    refreshButtons()
    paint()
    save()
  }

  // 便签里图片能用的最大宽度 = .ql-editor 的内容宽度（图片的 max-width:100% 就指它）。
  // 提交时按它夹住，屏幕上看到多宽，存进便签的就多宽，不会出现"存了 800 只显示 300"
  function maxDisplayW() {
    const ed = editorBox.querySelector('.ql-editor')
    if (!ed) return editorBox.clientWidth
    const cs = getComputedStyle(ed)
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
    return Math.max(MIN_DISPLAY, Math.floor(ed.clientWidth - pad))
  }

  const clampW = (w) => Math.max(MIN_DISPLAY, Math.min(Math.round(w), maxDisplayW()))

  /* ---------------- 拖拽：缩放 + 裁剪 ---------------- */
  function beginDrag(e, dir) {
    if (e.button !== 0 || !sel) return
    e.preventDefault()
    e.stopPropagation()
    const img = sel.img
    const start = img.getBoundingClientRect()

    const st = crop
      ? {
          kind: 'crop',
          dx: 0,
          dy: 0,
          rect0: { ...crop.rect },
          // 屏幕上 1px = 多少原图像素（横纵各一个，自由拉伸过的图不一样）
          scale: start.width / crop.committed.w,
          scaleY: start.height / crop.committed.h,
          bounds: { w: crop.w, h: crop.h }
        }
      : {
          kind: 'resize',
          dx: 0,
          dy: 0,
          startW: start.width,
          startH: start.height,
          w: null,
          h: null
        }

    const onMove = (ev) => {
      const dx = ev.clientX - st.x0
      const dy = ev.clientY - st.y0
      if (st.kind === 'crop') {
        crop.rect = cropByDrag({
          dir,
          dx,
          dy,
          rect: st.rect0,
          bounds: st.bounds,
          scale: st.scale,
          scaleY: st.scaleY
        })
      } else {
        const r = resizeByDrag({
          dir,
          dx,
          dy,
          startW: st.startW,
          startH: st.startH,
          free: ev.shiftKey
        })
        st.w = r.w
        st.h = r.h
        st.free = ev.shiftKey
        preview = { w: r.w, h: r.h }
      }
      paint()
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onUp, true)
      if (st.kind === 'crop') {
        paint()
        return
      }
      const { w, h, free } = st
      preview = null
      if (w == null) {
        paint() // 只是点了一下，没真拖
        return
      }
      commitResize(w, h, free)
    }

    st.x0 = e.clientX
    st.y0 = e.clientY
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onUp, true)
  }

  function commitResize(w, h, free) {
    const ratio = w > 0 && h > 0 ? w / h : 1
    const formats = free
      ? { width: String(clampW(w)), style: `height:auto;aspect-ratio:${ratio.toFixed(4)}` }
      : { width: String(clampW(w)), style: null }
    applyFormats(formats)
  }

  /* ---------------- 裁剪 ---------------- */
  async function enterCrop() {
    if (!sel || crop) return
    const img = sel.img
    const src = img.getAttribute('src')
    const plan = cropPlan(src)
    if (!plan.ok) {
      toast(plan.reason)
      return
    }
    const origSrc = img.getAttribute('data-orig') || src

    let bmp
    try {
      bmp = await loadBitmap(origSrc)
    } catch (err) {
      bmp = null
    }
    if (!bmp || !bmp.naturalWidth || !bmp.naturalHeight) {
      toast('这张图读不出像素，没法裁剪')
      return
    }
    if (!sel || sel.img !== img || !img.isConnected) return // 等图加载的时候用户可能已经走开了

    // 便签上现在显示的是「原图里的哪一块」：没裁过就是整张，裁过就是那次裁完的区域。
    // 屏幕上 1 个原像素占多大（d），以及保持缩放比例，全靠它。
    const committed = { x: 0, y: 0, w: bmp.naturalWidth, h: bmp.naturalHeight }
    if (src !== origSrc) {
      try {
        const cur = await loadBitmap(src)
        if (cur.naturalWidth > 0) {
          committed.w = cur.naturalWidth
          committed.h = cur.naturalHeight
        }
      } catch (err) {
        /* 读不出来就按原图尺寸算，最多是比例差一点 */
      }
      const pc = parseCrop(img.getAttribute('data-crop'))
      if (pc) {
        committed.x = pc.x
        committed.y = pc.y
      }
    }
    if (!sel || sel.img !== img || !img.isConnected) return

    // 保持缩放比例要用「现在屏幕上有多大」，不是 width 属性：
    // 属性比便签还宽时图被 max-width:100% 夹窄了，实际显示比属性窄得多
    const shown = img.getBoundingClientRect()
    const wAttr = Number(img.getAttribute('width'))
    crop = {
      origSrc,
      w: bmp.naturalWidth,
      h: bmp.naturalHeight,
      rect: normalizeCrop(parseCrop(img.getAttribute('data-crop')), bmp.naturalWidth, bmp.naturalHeight),
      committed,
      prevDisplayW: shown.width > 0 ? Math.round(shown.width) : wAttr > 0 ? wAttr : null,
      prevDisplayH: shown.height > 0 ? Math.round(shown.height) : null,
      style: img.getAttribute('style') || null, // 自由拉伸的宽高比要跟着走
      outMime: plan.mime
    }
    if (plan.warn) toast(plan.warn)

    // 先换好按钮组再画：工具条的宽度变了，贴的位置就得重算
    frame.classList.add('img-frame-crop')
    tbNormal.classList.add('hidden')
    tbCrop.classList.remove('hidden')
    refreshButtons()
    paint()
    toast('拖动黑色手柄裁剪，回车完成，Esc 取消')
  }

  function exitCrop() {
    crop = null
    preview = null
    ghostSrc = null
    ghost.classList.add('hidden')
    ghost.removeAttribute('src')
    cover.classList.add('hidden')
    for (const m of masks) m.classList.add('hidden')
    frame.classList.remove('img-frame-crop')
    tbNormal.classList.remove('hidden')
    tbCrop.classList.add('hidden')
    sizeLabel.classList.add('hidden')
    refreshButtons()
  }

  function cancelCrop() {
    if (!crop) return
    exitCrop()
    paint()
    toast('已取消裁剪')
  }

  async function commitCrop() {
    if (!crop || !sel) return
    const state = crop
    const img = sel.img
    const rect = state.rect
    const full = rect.x === 0 && rect.y === 0 && rect.w === state.w && rect.h === state.h
    if (full) {
      cancelCrop()
      toast('没有裁掉任何部分')
      return
    }

    let bmp
    let newSrc = null
    try {
      bmp = await loadBitmap(state.origSrc)
      const canvas = document.createElement('canvas')
      canvas.width = rect.w
      canvas.height = rect.h
      canvas.getContext('2d').drawImage(bmp, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h)
      newSrc = canvas.toDataURL(state.outMime, 0.92)
    } catch (err) {
      newSrc = null
    }
    if (!newSrc || !/^data:image\//i.test(newSrc)) {
      toast('裁剪失败（这张图取不到像素），图片没有改动')
      return
    }
    if (!sel || sel.img !== img || !img.isConnected) {
      reset()
      return
    }

    // Word 的行为：裁剪只改可见范围，缩放比例不变 → 显示尺寸按比例跟着缩。
    // 提交这一刻重新量一次（裁剪途中可能拖过窗口大小），量不到就用进入时的值。
    const now = img.getBoundingClientRect()
    const shownW = now.width > 0 ? now.width : state.prevDisplayW
    const shownH = now.height > 0 ? now.height : state.prevDisplayH
    const boxW = scaleByCrop(shownW, state.committed.w, rect.w)
    // 横向纵向各缩各的：自由拉伸过的图两边比例不同，只缩宽度会越裁越歪
    const boxH = scaleByCrop(shownH, state.committed.h, rect.h)

    exitCrop()
    const attrs = {
      width: String(clampW(boxW)),
      'data-orig': state.origSrc,
      'data-crop': formatCrop(rect)
    }
    // 自由拉伸过的图：宽高比要按新的显示尺寸重写，否则拉伸会被打回原形
    if (state.style) attrs.style = `height:auto;aspect-ratio:${(boxW / boxH).toFixed(4)}`
    replaceImage(attrs, newSrc)
    toast('已裁剪（Ctrl+Z 可撤销）')
  }

  /* ---------------- 重设 / 瘦身 / 复制 / 另存为 ---------------- */
  function resetImage() {
    if (!sel) return
    const img = sel.img
    const src = img.getAttribute('src')
    const orig = img.getAttribute('data-orig')
    if (orig && orig !== src) {
      replaceImage(null, orig)
      toast('已恢复原图（Ctrl+Z 可撤销）')
      return
    }
    applyFormats({ width: null, style: null, 'data-crop': null, 'data-orig': null })
    toast('已恢复原始尺寸')
  }

  // 二次确认的文案要能收回去，不然换个图还挂着「确认丢掉原图？」
  function disarmFlatten() {
    armAt = 0
    armUntil = 0
    btnFlatten.textContent = '🧹 瘦身'
    btnFlatten.classList.remove('img-tb-armed')
  }

  function flattenImage() {
    const img = sel && sel.img
    if (!img || !img.getAttribute('data-orig')) return
    const now = Date.now()
    if (now > armUntil) {
      // 二次确认：和仓库里其它危险操作一个套路（先点一下变文案，再点才真做）
      armAt = now + 250
      armUntil = now + 3000
      btnFlatten.textContent = '确认丢掉原图？'
      btnFlatten.classList.add('img-tb-armed')
      setTimeout(() => {
        if (Date.now() > armUntil) disarmFlatten()
      }, 3200)
      toast('再点一次就丢掉原图（以后裁剪拉不回去了）')
      return
    }
    if (now < armAt) return
    disarmFlatten()
    applyFormats({ 'data-orig': null, 'data-crop': null })
    toast('已丢掉原图，便签变小了；这张图以后拉不回裁剪前的样子')
  }

  async function actCopy() {
    const img = sel && sel.img
    if (!img) return
    const r = await copyImage(img.getAttribute('src'))
    toast(r && r.ok ? '已复制图片' : '这张图片的格式无法复制（目前仅 PNG/JPG 可复制到其他软件）')
  }

  async function actSaveAs() {
    const img = sel && sel.img
    if (!img) return
    const r = await saveImageAs(img.getAttribute('src'))
    if (r && r.ok) toast('已保存图片')
    else toast((r && r.msg) || '保存失败')
  }

  /* ---------------- 事件接线 ---------------- */
  // 单击图片 = 选中它（放在捕获阶段，免得被 Quill 的选择逻辑吞掉）。
  // 只看左键：右键是弹菜单，别顺手把选中框和 8 个手柄也画到菜单底下
  editorBox.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return
      const img = e.target && e.target.closest ? e.target.closest('img') : null
      if (isOurImg(img)) {
        if (!sel || sel.img !== img) select(img)
        return
      }
      if (crop) return // 裁剪模式下点编辑器里的别处：交给下面 click 那条路完成裁剪
      if (sel) deselect()
    },
    true
  )

  document.addEventListener('click', (e) => {
    if (!sel) return
    if (e.target.closest && e.target.closest('.img-layer')) return
    const img = e.target && e.target.closest ? e.target.closest('img') : null
    if (isOurImg(img)) return
    // 裁剪时点别处 = 完成（和 Word 一样），因此裁剪随时能撤销，点了不亏
    if (crop) commitCrop()
    else deselect()
  })

  // 捕获阶段拦：回车必须在编辑器插换行之前被截住。
  // 裁剪时 Esc 只归我们管（stopPropagation），普通选中时放行给别人的 Esc 处理
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        if (crop) {
          e.preventDefault()
          e.stopPropagation()
          cancelCrop()
        } else if (sel) {
          deselect()
        }
        return
      }
      if (crop && e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        commitCrop()
      }
    },
    true
  )

  window.addEventListener('resize', () => {
    if (sel) paint()
  })

  return {
    isBusy: () => !!crop,
    isSelected: () => !!sel,
    cancel: () => reset()
  }
}
