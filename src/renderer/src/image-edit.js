// 便签图片「裁剪 + 缩放」的纯计算部分：不碰 DOM、不依赖 Quill，方便单元测试。
// 界面上的拖拽（image-editor.js）只负责把鼠标位移喂进来、把结果画出去。

export const MIN_DISPLAY = 24 // 显示尺寸下限（CSS px）
export const MIN_CROP = 16 // 裁剪后保留区的下限（原图像素）

// 八个手柄：四角 + 四边中点
export const HANDLE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

// 拖拽缩放 → 新的显示尺寸。free=true 时宽高各跟各的（Shift）；否则锁宽高比。
// dir 里带 w/n 的手柄方向相反：往左拖是"变大"。
export function resizeByDrag({ dir, dx, dy, startW, startH, free = false, min = MIN_DISPLAY }) {
  const sw = Number(startW)
  const sh = Number(startH)
  if (!(sw > 0) || !(sh > 0)) return { w: min, h: min }
  const horiz = dir.includes('e') ? 1 : dir.includes('w') ? -1 : 0
  const vert = dir.includes('s') ? 1 : dir.includes('n') ? -1 : 0
  const dw = horiz * Number(dx || 0)
  const dh = vert * Number(dy || 0)

  if (free) {
    const w = horiz ? sw + dw : sw
    const h = vert ? sh + dh : sh
    return { w: Math.max(min, Math.round(w)), h: Math.max(min, Math.round(h)) }
  }

  const ratio = sw / sh
  let w
  if (horiz && vert) {
    // 角上的等比缩放：取"相对位移更大"的那个方向，拖起来才跟手（Word 也是这样）
    const byW = sw + dw
    const byH = (sh + dh) * ratio
    w = Math.abs(byW - sw) >= Math.abs(byH - sw) ? byW : byH
  } else if (horiz) {
    w = sw + dw
  } else {
    w = (sh + dh) * ratio
  }
  let h = w / ratio
  if (h < min) {
    h = min
    w = min * ratio
  }
  if (w < min) {
    w = min
    h = min / ratio
  }
  return { w: Math.round(w), h: Math.round(h) }
}

// 拖裁剪手柄 → 新的裁剪矩形（原图像素坐标）。
// scale/scaleY = 屏幕上 1px 等于多少原图像素（也就是显示缩放比），拖屏幕 100px 时要换算回原图。
// 横向纵向分开给：自由拉伸（Shift）过的图两边比例不一样，只用一个数会算歪。
export function cropByDrag({ dir, dx, dy, rect, bounds, scale = 1, scaleY, min = MIN_CROP }) {
  const sx = Number(scale) > 0 ? Number(scale) : 1
  const sy = Number(scaleY) > 0 ? Number(scaleY) : sx
  const dxo = Number(dx || 0) / sx
  const dyo = Number(dy || 0) / sy
  const bw = Math.round(bounds.w)
  const bh = Math.round(bounds.h)

  let left = rect.x
  let top = rect.y
  let right = rect.x + rect.w
  let bottom = rect.y + rect.h

  if (dir.includes('w')) left = clamp(left + dxo, 0, right - min)
  if (dir.includes('e')) right = clamp(right + dxo, left + min, bw)
  if (dir.includes('n')) top = clamp(top + dyo, 0, bottom - min)
  if (dir.includes('s')) bottom = clamp(bottom + dyo, top + min, bh)

  // 取整之后再夹一次：保证是整数、不掉出图外、不小于最小尺寸
  left = clamp(Math.round(left), 0, Math.round(right) - min)
  top = clamp(Math.round(top), 0, Math.round(bottom) - min)
  right = clamp(Math.round(right), left + min, bw)
  bottom = clamp(Math.round(bottom), top + min, bh)
  return { x: left, y: top, w: right - left, h: bottom - top }
}

// 裁剪参数（存在 img 的 data-crop 上）：「x,y,w,h」，原图像素。脏数据一律当没有
export function parseCrop(str) {
  const m = /^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*$/.exec(String(str == null ? '' : str))
  if (!m) return null
  const rect = { x: Number(m[1]), y: Number(m[2]), w: Number(m[3]), h: Number(m[4]) }
  if (rect.w < 1 || rect.h < 1) return null
  return rect
}

export function formatCrop(rect) {
  return `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.w)},${Math.round(rect.h)}`
}

// 裁剪后显示尺寸怎么变：保持缩放比例（Word 的行为），裁掉一半显示尺寸也减半。
// 宽和高都要各算一次 —— 自由拉伸过的图纵横缩放比不一样，只缩宽度会越裁越歪。
export function scaleByCrop(oldDisplay, oldSpan, newSpan, min = MIN_DISPLAY) {
  const v = Number(oldDisplay)
  const safe = Number.isFinite(v) && v > 0 ? v : min
  const a = Number(oldSpan)
  const b = Number(newSpan)
  if (!(a > 0) || !(b > 0)) return Math.max(min, Math.round(safe))
  return Math.max(min, Math.round((safe * b) / a))
}

// 内嵌图（data:image/...）才拿得到像素：外链图塞进 canvas 会污染画布
export function dataUrlMime(src) {
  const m = /^data:([\w.+-]+\/[\w.+-]+);base64,/i.exec(String(src == null ? '' : src).trim())
  return m ? m[1].toLowerCase() : null
}

// 裁完保持原格式（不是「无损」：jpeg/webp 重编码还是有损的）
const KEEP_FORMAT = ['image/png', 'image/jpeg', 'image/webp']

// 能不能裁、裁完存成什么格式、要不要提醒用户
export function cropPlan(src) {
  const mime = dataUrlMime(src)
  if (!mime) {
    return {
      ok: false,
      reason: '这张图是外链（不是内嵌图片），改不了像素。请把图片文件重新拖进便签，或从别处复制过来粘贴。'
    }
  }
  if (mime === 'image/gif') {
    return { ok: true, mime: 'image/png', warn: 'GIF 裁剪后只保留第一帧（会变成静态图）' }
  }
  if (mime === 'image/svg+xml') {
    return { ok: true, mime: 'image/png', warn: 'SVG 裁剪后会变成位图（PNG），不再是矢量图' }
  }
  if (KEEP_FORMAT.includes(mime)) return { ok: true, mime, warn: '' }
  return { ok: true, mime: 'image/png', warn: '' } // bmp/avif 等：浏览器只能编码成 PNG
}

// 脏数据防护：从磁盘读回的裁剪矩形必须落在原图内、且不小于最小尺寸
export function normalizeCrop(rect, w, h, min = MIN_CROP) {
  const W = Math.max(1, Math.round(w))
  const H = Math.max(1, Math.round(h))
  const r = rect && Number.isFinite(rect.x) ? rect : { x: 0, y: 0, w: W, h: H }
  const x = clamp(Math.round(r.x), 0, Math.max(0, W - min))
  const y = clamp(Math.round(r.y), 0, Math.max(0, H - min))
  return {
    x,
    y,
    w: clamp(Math.round(r.w), min, W - x),
    h: clamp(Math.round(r.h), min, H - y)
  }
}

// ---- 内联 style 串的读写 ----
// 图片的 style 属性同时承担两件事：自由拉伸的 height/aspect-ratio、浮动的位置 left/top。
// 读写都要保留「不归自己管」的声明，免得一个操作把另一个操作的属性冲掉。
// 格式沿用历史写法（k:v;k:v，不带空格），保证老便签里的字符串原样不变。
export function parseStyle(style) {
  const out = []
  const s = String(style == null ? '' : style)
  for (const part of s.split(';')) {
    const i = part.indexOf(':')
    if (i < 0) continue
    const k = part.slice(0, i).trim().toLowerCase()
    const v = part.slice(i + 1).trim()
    if (!k || !v) continue
    out.push([k, v])
  }
  return out
}

export function formatStyle(pairs) {
  return pairs.map(([k, v]) => `${k}:${v}`).join(';')
}

// patch 里的值为 null/'' 表示删除该声明；其余更新或追加
export function mergeStyle(style, patch) {
  const pairs = parseStyle(style)
  for (const [k0, v0] of Object.entries(patch || {})) {
    const k = k0.toLowerCase()
    const idx = pairs.findIndex(([pk]) => pk === k)
    if (v0 == null || v0 === '') {
      if (idx >= 0) pairs.splice(idx, 1)
    } else if (idx >= 0) {
      pairs[idx] = [k, String(v0)]
    } else {
      pairs.push([k, String(v0)])
    }
  }
  return formatStyle(pairs)
}

export function styleValue(style, prop) {
  const k = String(prop).toLowerCase()
  const hit = parseStyle(style).find(([pk]) => pk === k)
  return hit ? hit[1] : null
}
