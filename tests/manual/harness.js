// 手动自检的公共脚手架：起一个只读本地静态服务，用隐藏窗口跑页面里的 window.__run()。
// file:// 下 ES module 不能互相 import，所以必须走 http；
// 走真实 Chromium + 真实 Quill，验的是"装进便签里会怎样"，不是纸面推演。
const { app, BrowserWindow } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..', '..')
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8'
}

function serve() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0])
    // 实机数据回归用：只读地暴露 STICKY_REAL_NOTES 指向的 notes.json 副本（默认没有）
    if (urlPath === '/__real') {
      const real = process.env.STICKY_REAL_NOTES
      if (!real) {
        res.writeHead(404)
        res.end('no real notes')
        return
      }
      fs.readFile(real, (err, buf) => {
        if (err) {
          res.writeHead(404)
          res.end('cannot read real notes')
          return
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        res.end(buf)
      })
      return
    }
    const file = path.join(ROOT, urlPath)
    if (!file.startsWith(ROOT)) {
      res.writeHead(403)
      res.end('forbidden')
      return
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404)
        res.end('not found')
        return
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' })
      res.end(buf)
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

// relPath 形如 'tests/manual/xxx.html'；页面里要有 window.__run()
function runPage(relPath, opts = {}) {
  app.whenReady().then(async () => {
    const server = await serve()
    const port = server.address().port
    const win = new BrowserWindow({
      show: false,
      width: opts.width || 900,
      height: opts.height || 700,
      useContentSize: true
    })
    win.webContents.on('console-message', (_e, _level, message) => console.log('[页面]', message))

    const done = (code) => {
      try {
        server.close()
      } catch (e) {
        /* 关不掉也无所谓，进程马上就退 */
      }
      app.exit(code)
    }

    try {
      await win.loadURL(`http://127.0.0.1:${port}/${relPath}`)
      const r = await win.webContents.executeJavaScript('window.__run()')
      for (const c of r.checks) {
        console.log(`${c.pass ? '✔' : '✖'} ${c.name}${c.pass ? '' : '  → 实际: ' + c.extra}`)
      }
      console.log(`\n结果：${r.passed}/${r.total} 通过`)
      done(r.allPassed ? 0 : 1)
    } catch (err) {
      console.error('自检脚本本身出错：', err)
      done(2)
    }
  })
}

module.exports = { runPage, serve, ROOT }
