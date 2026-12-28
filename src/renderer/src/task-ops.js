// 任务段落的操作：整段 = 任务；段首一个 taskBox 嵌件；完成状态是段落属性 data-task。
// 所有改文档的操作都拼成一次 updateContents（一次 user 操作 = 一步撤销）。
// 本文件不 import quill，Quill 由调用方通过 quill 实例取（quill.constructor）。

function deltaClass(quill) {
  return quill.constructor.import('delta')
}

// 选区覆盖到的段落（Block blot）列表，按文档顺序。
// 规则：折叠光标落在哪段就是哪段；非折叠选区只算内容区真正被选中的段落，
// 选区刚好停在下一段行首时不算下一段；整段选中的空段落也算。
export function paragraphsOf(quill, range) {
  const total = quill.getLength()
  const length = Math.max(0, range.length || 0)
  const start = Math.max(0, Math.min(range.index || 0, total - 1))
  if (length === 0) {
    // 折叠光标：getLines(index, 0) 返回空数组，得用 getLine
    const [line] = quill.getLine(start)
    return line ? [line] : []
  }
  const end = Math.max(start, Math.min(start + length, total))
  const lines = quill.getLines(start, end - start) || []
  const out = []
  for (const line of lines) {
    const lineStart = quill.getIndex(line)
    const lineLen = line.length() // 含结尾换行
    const hasContent = lineLen > 1
    const overlap = hasContent && start < lineStart + lineLen - 1 && end > lineStart
    const emptyCovered = !hasContent && start <= lineStart && end > lineStart
    if (overlap || emptyCovered) out.push(line)
  }
  return out
}

// 段落的任务状态：'todo' | 'done' | null
export function lineTaskValue(quill, line) {
  const start = quill.getIndex(line)
  const fmt = quill.getFormat(start, line.length())
  return fmt && (fmt.task === 'done' || fmt.task === 'todo') ? fmt.task : null
}

function firstBoxIndex(quill, line) {
  const nodes = line.domNode.querySelectorAll ? line.domNode.querySelectorAll('.task-box') : []
  const node = nodes[0]
  if (!node) return null
  const blot = quill.constructor.find(node)
  if (!blot) return null
  const idx = quill.getIndex(blot)
  return Number.isFinite(idx) ? idx : null
}

// 给选区覆盖的段落加任务（已有任务的段落跳过）。返回新加了几段。
export function addTasksToSelection(quill, range) {
  const lines = paragraphsOf(quill, range)
  const events = []
  for (const line of lines) {
    if (lineTaskValue(quill, line)) continue
    const start = quill.getIndex(line)
    const lineLen = line.length()
    events.push({ pos: start, type: 'insert' })
    events.push({ pos: start + lineLen - 1, type: 'attr', value: 'todo' })
  }
  if (events.length === 0) return 0
  // 同一位置先插方块再设换行属性（空段落两件事都发生在段首位置）
  events.sort((a, b) => a.pos - b.pos || (a.type === 'insert' ? -1 : 1))

  const Delta = deltaClass(quill)
  const delta = new Delta()
  let cur = 0 // 已消费的原文档位置（Delta 的 retain 坐标系是原始文档）
  for (const ev of events) {
    if (ev.pos > cur) {
      delta.retain(ev.pos - cur)
      cur = ev.pos
    }
    if (ev.type === 'insert') {
      delta.insert({ taskBox: true })
    } else {
      delta.retain(1, { task: ev.value })
      cur += 1
    }
  }
  quill.updateContents(delta, 'user')
  return events.filter(e => e.type === 'insert').length
}

// 取消选区里任务段落的方块和任务状态（普通段落不动）。返回取消了几段。
export function removeTasksFromSelection(quill, range) {
  const lines = paragraphsOf(quill, range)
  const events = []
  let removed = 0
  for (const line of lines) {
    if (!lineTaskValue(quill, line)) continue
    removed += 1
    const start = quill.getIndex(line)
    const lineLen = line.length()
    const boxIdx = firstBoxIndex(quill, line)
    if (boxIdx != null) events.push({ pos: boxIdx, type: 'delete' })
    events.push({ pos: start + lineLen - 1, type: 'attr' })
  }
  if (events.length === 0) return 0
  events.sort((a, b) => a.pos - b.pos || (a.type === 'delete' ? -1 : 1))

  const Delta = deltaClass(quill)
  const delta = new Delta()
  let cur = 0
  for (const ev of events) {
    if (ev.pos > cur) {
      delta.retain(ev.pos - cur)
      cur = ev.pos
    }
    if (ev.type === 'delete') {
      delta.delete(1)
      cur += 1
    } else {
      delta.retain(1, { task: null })
      cur += 1
    }
  }
  quill.updateContents(delta, 'user')
  return removed
}

// 点方块：切换完成 / 未完成。返回新的状态值。
export function toggleTaskAt(quill, boxNode) {
  const blot = quill.constructor.find(boxNode)
  if (!blot) return null
  const idx = quill.getIndex(blot)
  const [line] = quill.getLine(idx)
  if (!line) return null
  const cur = lineTaskValue(quill, line)
  const next = cur === 'done' ? 'todo' : 'done'
  quill.formatLine(idx, line.length(), 'task', next, 'user')
  return next
}
