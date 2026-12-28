// 选区 → 剪贴板内容的准备（纯函数，不依赖 Quill / Electron，方便单测）。
// 选区里可能同时有文字和多张图片：图片按出现顺序替换成占位符，
// 交给主进程落成临时文件后把占位符换成 file:/// 地址（Word 认这种，不认 data:）。

export const IMG_TOKEN_RE = /__STICKY_IMG_(\d+)__/g

// 选区 Delta ops 里的图片 src 列表（按文档顺序）
export function selectionImages(ops) {
  const out = []
  for (const op of Array.isArray(ops) ? ops : []) {
    if (op && op.insert && typeof op.insert === 'object' && typeof op.insert.image === 'string') {
      out.push(op.insert.image)
    }
  }
  return out
}

// 选区 Delta ops 里的纯文字（不含图片占位）
export function selectionText(ops) {
  let out = ''
  for (const op of Array.isArray(ops) ? ops : []) {
    if (op && typeof op.insert === 'string') out += op.insert
  }
  return out
}

// 把选区 HTML 里的 <img> 按顺序换成占位符（src="__STICKY_IMG_0__" …）
export function tokenizeImages(html, count) {
  let i = 0
  return String(html == null ? '' : html).replace(/<img\b[^>]*>/gi, (tag) => {
    const k = i
    i += 1
    if (k >= count) return tag
    return tag.replace(/\bsrc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, `src="__STICKY_IMG_${k}__"`)
  })
}
