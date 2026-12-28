// 手动自检脚本：验证 PDF 导出链路（真实 Chromium 渲染 + printToPDF）与 docx 生成链路。
// 跑法：
//   ./node_modules/.bin/electron tests/manual/export-render.js
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')
const exportFormat = require('../../src/main/export-format.js')

app.on('window-all-closed', () => {}) // 测试里窗口销毁后不退出

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

app.whenReady().then(async () => {
  const checks = []
  const ok = (name, pass, extra) => checks.push({ name, pass: !!pass, extra: extra === undefined ? '' : String(extra) })
  const tmp = []
  try {
    const bodyHtml =
      '<p>导出测试标题</p>' +
      '<p><strong>加粗</strong>和<span style="font-size: 24px;">大字</span></p>' +
      `<p data-task="todo"><span class="task-box" contenteditable="false"></span>未完成任务</p>` +
      `<p data-task="done"><span class="task-box" contenteditable="false"></span>已完成任务</p>` +
      `<p>图片：<img src="${PNG}" width="120"></p>`

    // ---- PDF ----
    const html = exportFormat.buildPdfHtml(bodyHtml, '导出测试')
    const htmlFile = path.join(os.tmpdir(), `sticky-export-render-${Date.now()}.html`)
    fs.writeFileSync(htmlFile, html, 'utf8')
    tmp.push(htmlFile)
    const win = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { sandbox: true } })
    await win.loadFile(htmlFile)
    await win.webContents.executeJavaScript('Promise.all(Array.from(document.images).map((im) => im.decode().catch(() => {})))')
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      preferCSSPageSize: true,
      margins: { marginType: 'custom', top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
    })
    win.destroy()
    ok('printToPDF 产出非空 Buffer', Buffer.isBuffer(pdf) && pdf.length > 1000, pdf.length)
    ok('PDF 文件头是 %PDF', pdf.slice(0, 5).toString('latin1') === '%PDF-', pdf.slice(0, 8).toString('latin1'))
    const pdfText = pdf.toString('latin1')
    ok('PDF 至少 1 页', /\/Type\s*\/Page\b/.test(pdfText), (pdfText.match(/\/Type\s*\/Page\b/g) || []).length)

    // 长内容 → 多页
    await new Promise((r) => setTimeout(r, 150))
    const longHtml = exportFormat.buildPdfHtml('<p>' + '很长内容 '.repeat(1500) + '</p>'.repeat(1), 'long')
    const longFile = path.join(os.tmpdir(), `sticky-export-long-${Date.now()}.html`)
    fs.writeFileSync(longFile, longHtml, 'utf8')
    tmp.push(longFile)
    const win2 = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { sandbox: true } })
    await win2.loadFile(longFile)
    const pdf2 = await win2.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      preferCSSPageSize: true,
      margins: { marginType: 'custom', top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
    })
    win2.destroy()
    const pages = (pdf2.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length
    ok('长内容 PDF 是多页', pages >= 2, `pages=${pages}`)

    // ---- DOCX ----
    const ops = [
      { insert: 'DOCX 标题' },
      { insert: '\n' },
      { insert: '加粗', attributes: { bold: true } },
      { insert: '\n' },
      { insert: { image: PNG }, attributes: { width: '120' } },
      { insert: '\n' },
      { insert: { taskBox: true } },
      { insert: '待办' },
      { insert: '\n', attributes: { task: 'todo' } },
      { insert: { taskBox: true } },
      { insert: '做完' },
      { insert: '\n', attributes: { task: 'done' } }
    ]
    const docxBuf = await exportFormat.buildDocxBuffer(ops, { nativeImage: require('electron').nativeImage })
    ok('docx 是 zip 且非空', docxBuf.length > 1000 && docxBuf.readUInt32LE(0) === 0x04034b50, docxBuf.length)
    ok('docx 含 document.xml 条目名', docxBuf.toString('latin1').includes('word/document.xml'))
    ok('docx 含内嵌图片 media 条目', docxBuf.toString('latin1').includes('word/media/'))
  } catch (err) {
    ok('自检过程不抛错', false, err && (err.stack || err.message))
  }
  for (const t of tmp) { try { fs.unlinkSync(t) } catch (e) { /* ignore */ } }
  for (const c of checks) console.log(`${c.pass ? '✔' : '✖'} ${c.name}${c.pass ? '' : '  → 实际: ' + c.extra}`)
  const passed = checks.filter((c) => c.pass).length
  console.log(`\n结果：${passed}/${checks.length} 通过`)
  app.exit(passed === checks.length ? 0 : 1)
})
