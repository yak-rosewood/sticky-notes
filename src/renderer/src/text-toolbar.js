// 选中文字后浮出的小工具条：B 加粗、字号下拉、☐ 任务 / 取消任务，
// 以及任务方块（.task-box）的点击切换（再点一次恢复）。
//
// 和图片编辑层一样：按钮用 pointerdown preventDefault 保住编辑器里的选区；
// 工具条位置算在 root 坐标系里，永远不跑出便签窗口。
// 本文件不 import quill，Quill 由调用方传入。

import { FONT_SIZES } from './note-formats.js'
import {
  paragraphsOf,
  lineTaskValue,
  addTasksToSelection,
  removeTasksFromSelection,
  toggleTaskAt
} from './task-ops.js'

const make = (tag, cls, parent) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (parent) parent.appendChild(n)
  return n
}

export function installTextToolbar(Quill, quill, opts) {
  const { root, editorBox, save } = opts
  const toast = opts.toast || (() => {})

  let activeRange = null // { index, length }
  let raf = 0

  /* ---------------- 工具条 DOM ---------------- */
  const layer = make('div', 'text-tb hidden', root)

  const btnBold = make('button', 'ttb-btn ttb-bold', layer)
  btnBold.type = 'button'
  btnBold.textContent = 'B'
  btnBold.title = '加粗 (Ctrl+B)'

  const selSize = make('select', 'ttb-size', layer)
  selSize.title = '字号'
  const optDefault = make('option', '', selSize)
  optDefault.value = ''
  optDefault.textContent = '字号'
  for (const px of FONT_SIZES) {
    const o = make('option', '', selSize)
    o.value = px
    o.textContent = px.replace('px', '')
  }

  const btnTask = make('button', 'ttb-btn', layer)
  btnTask.type = 'button'
  btnTask.textContent = '☐ 任务'

  // 点按钮别把编辑器选区抢走（字号下拉需要真焦点，放行）
  layer.addEventListener('pointerdown', (e) => {
    if (e.target && e.target.tagName === 'SELECT') return
    e.preventDefault()
  })
  layer.addEventListener('mousedown', (e) => {
    if (e.target && e.target.tagName === 'SELECT') return
    e.preventDefault()
  })

  /* ---------------- 显示 / 隐藏 ---------------- */
  function stopSync() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  function hide() {
    stopSync()
    layer.classList.add('hidden')
    activeRange = null
  }

  // 选区第一行的屏幕矩形（viewport 坐标）；取不到时用 Quill.getBounds 换算
  function anchorRect() {
    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0) {
      const sr = sel.getRangeAt(0)
      if (editorBox.contains(sr.commonAncestorContainer)) {
        const br = sr.getBoundingClientRect()
        if (br.width > 0 || br.height > 0) return br
        const first = Array.from(sr.getClientRects()).find(r => r.width > 0 || r.height > 0)
        if (first) return first
      }
    }
    if (!activeRange) return null
    const b = quill.getBounds(activeRange.index, activeRange.length)
    if (!b) return null
    const er = editorBox.getBoundingClientRect()
    return {
      left: b.left + er.left,
      right: b.right + er.left,
      top: b.top + er.top,
      bottom: b.bottom + er.top,
      width: b.width,
      height: b.height
    }
  }

  function paint() {
    if (!activeRange || layer.classList.contains('hidden')) return
    const ar = anchorRect()
    if (!ar) return
    const r = root.getBoundingClientRect()
    const w = layer.offsetWidth || 180
    const h = layer.offsetHeight || 28
    let left = ar.left + ar.width / 2 - w / 2
    let top = ar.top - h - 6
    if (top < r.top + 2) top = ar.bottom + 6 // 上方放不下就放选区下面
    left = Math.max(r.left + 4, Math.min(left, r.left + r.width - w - 4))
    top = Math.max(r.top + 2, Math.min(top, r.top + r.height - h - 2))
    layer.style.left = (left - r.left) + 'px'
    layer.style.top = (top - r.top) + 'px'
  }

  function sync() {
    raf = 0
    if (!activeRange || layer.classList.contains('hidden')) return
    paint()
    raf = requestAnimationFrame(sync)
  }

  function startSync() {
    if (!raf) raf = requestAnimationFrame(sync)
  }

  function refreshState() {
    if (!activeRange) return
    const fmt = quill.getFormat(activeRange.index, activeRange.length) || {}
    btnBold.classList.toggle('active', !!fmt.bold)
    const size = typeof fmt.size === 'string' ? fmt.size : ''
    selSize.value = FONT_SIZES.includes(size) ? size : ''
    const lines = paragraphsOf(quill, activeRange)
    const hasTask = lines.some((l) => !!lineTaskValue(quill, l))
    btnTask.textContent = hasTask ? '取消任务' : '☐ 任务'
    btnTask.title = hasTask
      ? '把选中的任务段落恢复为普通段落'
      : '把选中的段落变成任务（段首加方块）'
  }

  function hasSelectableText(range) {
    if (!range || range.length === 0) return false
    return quill.getText(range.index, range.length).trim().length > 0
  }

  function showRange(range) {
    activeRange = { index: range.index, length: range.length }
    layer.classList.remove('hidden')
    refreshState()
    paint()
    startSync()
  }

  /* ---------------- 选区变化 ---------------- */
  quill.on('selection-change', (range) => {
    if (hasSelectableText(range)) {
      showRange(range)
      return
    }
    // 焦点移到工具条自己（如字号下拉）时不要收起
    const ae = document.activeElement
    if (ae && layer.contains(ae)) return
    hide()
  })

  /* ---------------- 按钮行为 ---------------- */
  btnBold.addEventListener('click', () => {
    if (!activeRange) return
    const r = { ...activeRange }
    const cur = !!(quill.getFormat(r.index, r.length) || {}).bold
    quill.formatText(r.index, r.length, 'bold', !cur, 'user')
    quill.setSelection(r.index, r.length, 'silent')
    save()
    refreshState()
    paint()
  })

  selSize.addEventListener('change', () => {
    if (!activeRange) return
    const r = { ...activeRange }
    const value = selSize.value || false
    quill.formatText(r.index, r.length, 'size', value, 'user')
    // 把焦点和选区还给编辑器（否则下拉框还拿着焦点）
    quill.setSelection(r.index, r.length, 'user')
    save()
    refreshState()
    paint()
  })

  btnTask.addEventListener('click', () => {
    if (!activeRange) return
    const r = { ...activeRange }
    const lines = paragraphsOf(quill, r)
    const anyTask = lines.some((l) => !!lineTaskValue(quill, l))
    let msg = ''
    if (anyTask) {
      const n = removeTasksFromSelection(quill, r)
      if (n) msg = `已取消 ${n} 个任务`
    } else {
      const n = addTasksToSelection(quill, r)
      if (n) msg = `已设为 ${n} 个任务`
    }
    save()
    if (msg) toast(msg)
    // 插入/删除方块后选区长度会变：以 Quill 当前的选区为准刷新
    const sel = quill.getSelection()
    if (sel && hasSelectableText(sel)) showRange(sel)
    else hide()
  })

  /* ---------------- 点击任务方块：切换完成 / 未完成 ---------------- */
  function taskBoxAt(target) {
    const box = target && target.closest ? target.closest('.task-box') : null
    return box && editorBox.contains(box) ? box : null
  }

  editorBox.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return
      const box = taskBoxAt(e.target)
      if (!box) return
      e.preventDefault()
      e.stopPropagation()
      const next = toggleTaskAt(quill, box)
      if (!next) return
      save()
      toast(next === 'done' ? '已完成' : '已恢复未完成')
      if (activeRange) refreshState()
      paint()
    },
    true
  )

  // 点方块时别让 Quill 的点击处理把光标挪进去
  editorBox.addEventListener(
    'click',
    (e) => {
      if (!taskBoxAt(e.target)) return
      e.preventDefault()
      e.stopPropagation()
    },
    true
  )

  window.addEventListener('resize', () => {
    if (activeRange) paint()
  })

  return {
    hide,
    isVisible: () => !layer.classList.contains('hidden')
  }
}
