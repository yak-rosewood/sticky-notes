const fs = require('fs')
const path = require('path')
const os = require('os')
const imageUtils = require('./image-utils.js')

const IMG_TOKEN_RE = /__STICKY_IMG_(\d+)__/g

function fileUrl(absPath) {
  const p = absPath.split(path.sep).join('/').replace(/^\/+/, '')
  return encodeURI('file:///' + p)
}

function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
}

// 复制含图片的选区：
//  - text：纯文本
//  - htmlTemplate：选区 HTML，<img> 的 src 是 __STICKY_IMG_k__ 占位符
//  - srcs：占位符对应的 data URL 列表
// 做法：把每张图写成临时文件，HTML 里换成 file:/// 地址（Word 能一次粘出全部图片），
// 同时把第一张可解码的图写成位图兜底（只认位图的软件至少能粘出一张）。
function writeRichClipboard({ text, htmlTemplate, srcs }, deps) {
  const clipboard = deps.clipboard
  const nativeImage = deps.nativeImage
  const rootDir = deps.rootDir || path.join(os.tmpdir(), 'sticky-notes-clipboard')
  const dir = path.join(rootDir, `clip-${Date.now()}-${Math.floor(Math.random() * 1e6)}`)
  fs.mkdirSync(dir, { recursive: true })

  const urls = []
  const files = []
  for (let i = 0; i < srcs.length; i += 1) {
    const parsed = imageUtils.parseDataUrl(srcs[i])
    if (!parsed) {
      urls.push(null)
      continue
    }
    const file = path.join(dir, `img-${i + 1}.${parsed.ext}`)
    try {
      fs.writeFileSync(file, parsed.buffer)
      urls.push(fileUrl(file))
      files.push(file)
    } catch (err) {
      urls.push(null)
    }
  }

  const html = String(htmlTemplate == null ? '' : htmlTemplate).replace(IMG_TOKEN_RE, (_m, k) => {
    const i = Number(k)
    if (urls[i]) return urls[i]
    return typeof srcs[i] === 'string' ? srcs[i] : '' // 解析不了的图回退成原 src，至少不产生空地址
  })

  let bitmap = null
  for (const src of srcs) {
    const parsed = imageUtils.parseDataUrl(src)
    if (!parsed) continue
    let img = null
    try {
      img = nativeImage.createFromBuffer(parsed.buffer)
    } catch (err) {
      img = null
    }
    if (img && !img.isEmpty()) {
      bitmap = img
      break
    }
  }

  const data = { text: String(text == null ? '' : text), html }
  if (bitmap) data.image = bitmap
  clipboard.write(data)
  return { ok: true, dir, files, imageCount: files.length, hasBitmap: !!bitmap }
}

function cleanupDir(dir) {
  try {
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  } catch (err) {
    /* 删临时目录失败无所谓 */
  }
}

// 把多张 data URL 图片写进指定文件夹（文件名 前缀-1.png、前缀-2.jpg…，重名自动加序号）
function saveDataUrlsToDir(srcs, dir, baseName) {
  fs.mkdirSync(dir, { recursive: true })
  const prefix = String(baseName || '').replace(/[\\/:*?"<>|]/g, '').trim() || `便签图片-${stamp()}`
  const written = []
  let n = 0
  for (const src of Array.isArray(srcs) ? srcs : []) {
    const parsed = imageUtils.parseDataUrl(src)
    if (!parsed) continue
    n += 1
    let file = path.join(dir, `${prefix}-${n}.${parsed.ext}`)
    let dup = 2
    while (fs.existsSync(file)) {
      file = path.join(dir, `${prefix}-${n}-${dup}.${parsed.ext}`)
      dup += 1
    }
    fs.writeFileSync(file, parsed.buffer)
    written.push(file)
  }
  return written
}

module.exports = { writeRichClipboard, cleanupDir, saveDataUrlsToDir, IMG_TOKEN_RE, fileUrl }
