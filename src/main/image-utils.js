const EXT_BY_MIME = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg'
}

const SUPPORTED_MIMES = Object.keys(EXT_BY_MIME)

function extFromMime(mime) {
  return EXT_BY_MIME[String(mime || '').toLowerCase()] || 'png'
}

// 便签里的图片都是 data:image/xxx;base64,.... 形式；其它一律不认
function parseDataUrl(src) {
  if (typeof src !== 'string') return null
  const m = /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(src.trim())
  if (!m) return null
  const mime = m[1].toLowerCase()
  // 只认认识的图片格式：否则另存为时会给出错误的扩展名（如 TIFF 存成 .png）
  if (!SUPPORTED_MIMES.includes(mime)) return null
  const buffer = Buffer.from(m[2].replace(/\s+/g, ''), 'base64')
  if (!buffer || buffer.length === 0) return null
  return { mime, ext: extFromMime(mime), buffer }
}

function defaultImageName(date = new Date(), ext = 'png') {
  const d = date instanceof Date ? date : new Date(date)
  const p = n => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  const safeExt = String(ext || 'png').replace(/[^a-z0-9]/gi, '') || 'png'
  return `便签图片-${stamp}.${safeExt}`
}

module.exports = { parseDataUrl, defaultImageName, extFromMime, SUPPORTED_MIMES }
