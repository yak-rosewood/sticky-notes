// 真实 Electron 剪贴板自检：把「多图选区」写进系统剪贴板再读回来，
// 确认 HTML 里是两张图的 file:/// 引用、位图兜底在、文本在，且旧临时目录会被清理。
// 跑法（直接跑，不走 harness）：
//   ./node_modules/.bin/electron tests/manual/clipboard-write.js
const { app, clipboard, nativeImage } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')
const clipExport = require('../../src/main/clip-export.js')

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

app.whenReady().then(() => {
  const checks = []
  const ok = (name, pass, extra) => checks.push({ name, pass: !!pass, extra: extra === undefined ? '' : String(extra) })
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticky-clip-test-'))
  try {
    const r1 = clipExport.writeRichClipboard(
      {
        text: '甲\n乙',
        htmlTemplate: '<p>甲</p><p><img src="__STICKY_IMG_0__"></p><p>乙</p><p><img src="__STICKY_IMG_1__"></p>',
        srcs: [PNG, PNG]
      },
      { clipboard, nativeImage, rootDir }
    )
    const html = clipboard.readHTML()
    const text = clipboard.readText()
    const img = clipboard.readImage()
    ok('写剪贴板成功、两张图都落盘', r1.ok && r1.imageCount === 2 && r1.files.length === 2, JSON.stringify({ ok: r1.ok, n: r1.imageCount }))
    ok('剪贴板 HTML 带两个 file:/// 地址', (html.match(/file:\/\/\//g) || []).length === 2, html.slice(0, 160))
    ok('剪贴板 HTML 不含占位符', !html.includes('__STICKY_IMG_'))
    ok('剪贴板纯文本正确', text === '甲\n乙', JSON.stringify(text))
    ok('剪贴板位图兜底在（第一张）', !img.isEmpty(), `isEmpty=${img.isEmpty()}`)
    ok('剪贴板里引用的临时文件真实存在', r1.files.every((f) => fs.existsSync(f) && fs.readFileSync(f).subarray(1, 4).toString('latin1') === 'PNG'))

    const r2 = clipExport.writeRichClipboard(
      { text: '第二次', htmlTemplate: '<p><img src="__STICKY_IMG_0__"></p>', srcs: [PNG] },
      { clipboard, nativeImage, rootDir }
    )
    // ipc 层负责清理上一次的目录；这里手动模拟同样的清理契约
    clipExport.cleanupDir(r1.dir)
    ok('新一次复制后旧临时目录可清掉', r2.ok && !fs.existsSync(r1.dir) && fs.existsSync(r2.dir))
    clipExport.cleanupDir(r2.dir)
  } catch (err) {
    ok('自检过程不抛错', false, err && err.message)
  }
  for (const c of checks) console.log(`${c.pass ? '✔' : '✖'} ${c.name}${c.pass ? '' : '  → 实际: ' + c.extra}`)
  const passed = checks.filter((c) => c.pass).length
  console.log(`\n结果：${passed}/${checks.length} 通过`)
  try { fs.rmSync(rootDir, { recursive: true, force: true }) } catch (e) { /* ignore */ }
  app.exit(passed === checks.length ? 0 : 1)
})
