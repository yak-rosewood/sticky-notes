// 便签内容的导出格式化：Delta ops → TXT / Markdown / DOCX / 可打印 HTML。
// 纯逻辑（DOCX 的图片尺寸需要 nativeImage，由调用方传入），方便单元测试。
const imageUtils = require('./image-utils.js')

function newPara() {
  return { task: null, runs: [] }
}

// delta ops → 段落列表。每个段落：{ task: 'todo'|'done'|null,
//   runs: [{type:'text', text, bold, size} | {type:'image', src, attrs}] }
// 任务方块的 taskBox 嵌件不单独输出，任务状态由段落换行符上的 task 属性表达。
function parseParagraphs(ops) {
  const paras = []
  let para = newPara()
  for (const op of Array.isArray(ops) ? ops : []) {
    if (!op || op.insert == null) continue
    const attributes = op.attributes || {}
    const ins = op.insert
    if (typeof ins === 'string') {
      const parts = ins.split('\n')
      for (let i = 0; i < parts.length; i += 1) {
        if (parts[i]) {
          para.runs.push({
            type: 'text',
            text: parts[i],
            bold: !!attributes.bold,
            size: typeof attributes.size === 'string' ? attributes.size : null
          })
        }
        if (i < parts.length - 1) {
          para.task = attributes.task === 'todo' || attributes.task === 'done' ? attributes.task : null
          paras.push(para)
          para = newPara()
        }
      }
    } else if (typeof ins === 'object') {
      if (typeof ins.image === 'string') {
        para.runs.push({ type: 'image', src: ins.image, attrs: attributes })
      }
      // taskBox / 其他嵌件：跳过
    }
  }
  if (para.runs.length > 0) paras.push(para)
  return paras
}

function taskPrefix(task, style) {
  if (task === 'done') return style === 'md' ? '- [x] ' : '[x] '
  if (task === 'todo') return style === 'md' ? '- [ ] ' : '[ ] '
  return ''
}

function deltaToTxt(ops) {
  let imgNo = 0
  const lines = parseParagraphs(ops).map((p) => {
    let s = taskPrefix(p.task, 'txt')
    for (const r of p.runs) {
      if (r.type === 'text') s += r.text
      else if (r.type === 'image') {
        imgNo += 1
        s += `[图片${imgNo}]`
      }
    }
    return s
  })
  return lines.length ? lines.join('\n') + '\n' : ''
}

function deltaToMarkdown(ops) {
  let imgNo = 0
  const lines = parseParagraphs(ops).map((p) => {
    let s = taskPrefix(p.task, 'md')
    for (const r of p.runs) {
      if (r.type === 'text') s += r.bold && r.text.trim() ? `**${r.text}**` : r.text
      else if (r.type === 'image') {
        imgNo += 1
        s += `[图片${imgNo}]`
      }
    }
    return s
  })
  return lines.length ? lines.join('\n') + '\n' : ''
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// 给 printToPDF 用的独立 HTML（白底、A4、保留任务方块/字号/浮动图位置）
function buildPdfHtml(bodyHtml, title) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="UTF-8"><title>${escapeHtml(title || '便签')}</title>
<style>
  @page { size: A4; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body { font-family: "Microsoft YaHei", "Segoe UI", sans-serif; font-size: 14px; line-height: 1.6; color: #111; }
  .note-body { position: relative; }
  .note-body p { margin: 0 0 6px; }
  .note-body img { max-width: 100%; }
  .note-body img[data-float="free"] { position: absolute; z-index: 2; }
  .note-body p[data-task="done"] { color: rgba(0, 0, 0, 0.45); }
  .note-body .task-box { display: inline-block; width: 0.95em; height: 0.95em; margin: 0 0.35em 0 0;
    vertical-align: -0.12em; border: 1.5px solid #555; border-radius: 3px; position: relative; box-sizing: border-box; }
  .note-body p[data-task="done"] .task-box { background: #8a8a8a; border-color: #8a8a8a; }
  .note-body p[data-task="done"] .task-box::after { content: ''; position: absolute; left: 22%; top: 4%;
    width: 38%; height: 62%; box-sizing: border-box; border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg); }
</style></head><body><div class="note-body">${String(bodyHtml == null ? '' : bodyHtml)}</div></body></html>`
}

const DOCX_IMAGE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/bmp': 'bmp'
}

// Delta ops → 真 .docx（Buffer）。图片内嵌；浮动图按普通内嵌图输出（已确认的取舍）。
// deps.nativeImage：用于量图片尺寸、以及把 webp 等转成 png。
async function buildDocxBuffer(ops, deps = {}) {
  const { Document, Packer, Paragraph, TextRun, ImageRun } = require('docx')
  const nativeImage = deps.nativeImage
  const children = []
  const MAX_IMG_W = 600

  for (const p of parseParagraphs(ops)) {
    const runs = []
    const done = p.task === 'done'
    const color = done ? '888888' : undefined
    if (p.task === 'todo' || p.task === 'done') {
      runs.push(new TextRun({ text: done ? '☑ ' : '☐ ', color }))
    }
    for (const r of p.runs) {
      if (r.type === 'text') {
        const opts = { text: r.text, color }
        if (r.bold) opts.bold = true
        if (r.size) {
          const px = parseFloat(r.size)
          if (Number.isFinite(px) && px > 0) opts.size = Math.round(px * 1.5) // px(96dpi) → pt → 半磅
        }
        runs.push(new TextRun(opts))
      } else if (r.type === 'image') {
        const parsed = imageUtils.parseDataUrl(r.src)
        if (!parsed) continue
        let data = parsed.buffer
        let type = DOCX_IMAGE_TYPES[parsed.mime] || null
        let size = { width: 0, height: 0 }
        if (nativeImage) {
          try {
            const ni = nativeImage.createFromBuffer(parsed.buffer)
            if (ni && !ni.isEmpty()) {
              size = ni.getSize()
              if (!type) {
                data = ni.toPNG()
                type = 'png'
              }
            }
          } catch (err) { /* 读不出尺寸的图跳过 */ }
        }
        if (!type || !(size.width > 0) || !(size.height > 0)) continue
        let w = Number(r.attrs.width) || size.width
        let h = Number(r.attrs.width) ? size.height * (w / size.width) : size.height
        const ar = /aspect-ratio:\s*([\d.]+)/i.exec(String(r.attrs.style || ''))
        if (ar && Number(ar[1]) > 0) h = w / Number(ar[1])
        if (w > MAX_IMG_W) {
          h = h * MAX_IMG_W / w
          w = MAX_IMG_W
        }
        runs.push(new ImageRun({
          type,
          data,
          transformation: { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }
        }))
      }
    }
    if (runs.length === 0) runs.push(new TextRun({ text: '' }))
    children.push(new Paragraph({ children: runs }))
  }
  if (children.length === 0) children.push(new Paragraph({ children: [new TextRun({ text: '' })] }))

  const doc = new Document({
    styles: { default: { document: { run: { font: 'Microsoft YaHei', size: 21 } } } }, // 21 半磅 = 10.5pt = 14px
    sections: [{ children }]
  })
  return Packer.toBuffer(doc)
}

module.exports = {
  parseParagraphs,
  deltaToTxt,
  deltaToMarkdown,
  buildPdfHtml,
  buildDocxBuffer
}
