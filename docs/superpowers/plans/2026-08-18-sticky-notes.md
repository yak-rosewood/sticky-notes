# 桌面便签工具 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做一个 Windows 桌面便签工具：多张便签可贴屏、文字图片混排、默认置顶（最高层级）、自动保存并恢复。

**Architecture:** Electron 主进程管理 N 个无边框便签窗口（`screen-saver` 最高层级置顶）、系统托盘与开机自启；每张便签一个渲染进程，用 Quill 做富文本编辑；所有数据存单文件 `notes.json`（图片 base64 内嵌），经 IPC 读写。

**Tech Stack:** Electron 31 + electron-vite 2 + Vite 5 + Quill 2 + electron-builder，Node 内置 `node:test` 做单元测试。

**Spec:** `docs/superpowers/specs/2026-08-18-sticky-notes-design.md`

## Global Constraints

- 运行平台：Windows；打包用 electron-builder（NSIS 免安装 exe）。
- 每张便签：无边框（`frame:false`）、可缩放（`resizable:true`）、不进任务栏（`skipTaskbar:true`）。
- 置顶层级：`win.setAlwaysOnTop(pinned, 'screen-saver')`，图钉可关。
- 最小窗口尺寸：160×120。
- 内容自动保存：防抖 500ms；几何（move/resize）：防抖 300ms。
- 数据文件：`app.getPath('userData')/notes.json`，结构 `{ version:1, notes:[{id,x,y,w,h,color,pinned,html,updatedAt}] }`。
- 图片以 `data:` URL 内嵌进 `html`；默认空内容为 `<p><br></p>`。
- 预设颜色：`#fef3c7 #d1fae5 #dbeafe #fce7f3 #ede9fe #ffedd5`。
- 关闭便签 = 关闭该窗口、删除该条数据；应用常驻托盘，仅托盘「退出」真正退出。
- 所有源码用 ESM（`import/export`），由 electron-vite 打包成 CJS；`store.js` 用 CJS（`module.exports`）以便被 `node --test` 直接 require。

---

### Task 1: 项目脚手架 + 空白窗口

**Files:**
- Create: `package.json`
- Create: `electron.vite.config.mjs`
- Create: `electron-builder.yml`
- Create: `.gitignore`
- Create: `src/main/index.js`
- Create: `src/preload/index.js`
- Create: `src/renderer/index.html`

**Interfaces:**
- Produces: 可运行的 Electron 项目骨架；`npm run dev` 打开一个空白窗口。

- [ ] **Step 1: 写 package.json**

```json
{
  "name": "sticky-notes",
  "version": "0.1.0",
  "description": "桌面便签工具",
  "main": "out/main/index.js",
  "author": "liufeng",
  "license": "MIT",
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "start": "electron-vite preview",
    "test": "node --test tests/",
    "dist": "electron-vite build && electron-builder"
  },
  "devDependencies": {
    "electron": "^31.0.0",
    "electron-builder": "^24.13.3",
    "electron-vite": "^2.3.0",
    "quill": "^2.0.2",
    "vite": "^5.3.0"
  }
}
```

- [ ] **Step 2: 写 electron.vite.config.mjs**

```js
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {}
})
```

- [ ] **Step 3: 写 electron-builder.yml**

```yaml
appId: com.liufeng.stickynotes
productName: StickyNotes
directories:
  output: release
files:
  - out/**
  - package.json
win:
  target: nsis
```

- [ ] **Step 4: 写 .gitignore**

```
node_modules/
out/
release/
*.log
```

- [ ] **Step 5: 写最小主进程 src/main/index.js**

```js
import { app, BrowserWindow } from 'electron'
import { join } from 'path'

function createWindow() {
  const win = new BrowserWindow({ width: 320, height: 400 })
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
```

- [ ] **Step 6: 写最小预加载 src/preload/index.js**

```js
import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('sticky', {})
```

- [ ] **Step 7: 写最小渲染页 src/renderer/index.html**

```html
<!doctype html>
<html lang="zh-CN">
  <head><meta charset="UTF-8" /><title>便签</title></head>
  <body>便签</body>
</html>
```

- [ ] **Step 8: 安装依赖**

Run: `npm install`
Expected: 无报错，`node_modules` 生成。

- [ ] **Step 9: 验证空白窗口**

Run: `npm run dev`
Expected: 打开一个空白 Electron 窗口，标题栏可见；控制台无报错。关闭窗口即退出应用（这是临时行为，后续任务会改为常驻托盘）。

- [ ] **Step 10: 提交**

```bash
git add -A
git commit -m "chore: 初始化 electron-vite 项目骨架"
```

---

### Task 2: 数据存储模块 + 单元测试

**Files:**
- Create: `src/main/store.js`
- Test: `tests/store.test.js`

**Interfaces:**
- Produces: `NoteStore` 类（default export），方法：`constructor(filePath)`、`load()`、`save()`、`upsert(note)`、`remove(id)`，属性 `notes`（数组）。

- [ ] **Step 1: 写失败测试 tests/store.test.js**

```js
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const NoteStore = require('../src/main/store.js')

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'))
  return path.join(dir, 'notes.json')
}

test('save 后 load 能还原', () => {
  const f = tmp()
  const s = new NoteStore(f)
  s.upsert({ id: 'a', html: '<p>hi</p>', pinned: true })
  s.save()
  const s2 = new NoteStore(f)
  assert.deepStrictEqual(s2.load(), [{ id: 'a', html: '<p>hi</p>', pinned: true }])
})

test('文件不存在时 load 返回空数组', () => {
  const s = new NoteStore(tmp())
  assert.deepStrictEqual(s.load(), [])
})

test('文件损坏时备份为 .bak 并返回空数组', () => {
  const f = tmp()
  fs.writeFileSync(f, '{not valid json')
  const s = new NoteStore(f)
  assert.deepStrictEqual(s.load(), [])
  assert.ok(fs.existsSync(f + '.bak'))
})

test('upsert 按 id 更新已有便签', () => {
  const s = new NoteStore(tmp())
  s.upsert({ id: 'a', html: 'x' })
  s.upsert({ id: 'a', html: 'y' })
  assert.strictEqual(s.notes.length, 1)
  assert.strictEqual(s.notes[0].html, 'y')
})

test('remove 按 id 删除便签', () => {
  const s = new NoteStore(tmp())
  s.upsert({ id: 'a' })
  s.upsert({ id: 'b' })
  s.remove('a')
  assert.deepStrictEqual(s.notes.map(n => n.id), ['b'])
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test tests/store.test.js`
Expected: FAIL，报 `Cannot find module '../src/main/store.js'`。

- [ ] **Step 3: 写实现 src/main/store.js**

```js
const fs = require('fs')
const path = require('path')

class NoteStore {
  constructor(filePath) {
    this.filePath = filePath
    this.notes = []
  }

  load() {
    let raw
    try {
      raw = fs.readFileSync(this.filePath, 'utf8')
    } catch (err) {
      if (err.code === 'ENOENT') { this.notes = []; return this.notes }
      throw err
    }
    try {
      const data = JSON.parse(raw)
      if (!data || !Array.isArray(data.notes)) throw new Error('bad shape')
      this.notes = data.notes
    } catch (err) {
      fs.copyFileSync(this.filePath, this.filePath + '.bak')
      this.notes = []
    }
    return this.notes
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    const data = JSON.stringify({ version: 1, notes: this.notes }, null, 2)
    const write = () => fs.writeFileSync(this.filePath, data, 'utf8')
    try { write() } catch (err) { try { write() } catch (e) { console.error('便签保存失败:', e.message) } }
  }

  upsert(note) {
    const i = this.notes.findIndex(n => n.id === note.id)
    if (i >= 0) this.notes[i] = { ...this.notes[i], ...note }
    else this.notes.push(note)
  }

  remove(id) {
    this.notes = this.notes.filter(n => n.id !== id)
  }
}

module.exports = NoteStore
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test tests/store.test.js`
Expected: 5 个测试全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add src/main/store.js tests/store.test.js
git commit -m "feat: 数据存储模块 NoteStore + 单元测试"
```

---

### Task 3: 预加载桥（contextBridge API）

**Files:**
- Modify: `src/preload/index.js`

**Interfaces:**
- Produces: 渲染进程可用的 `window.sticky`：`onInit(cb)`、`save(id, html)`、`setPin(id, pinned)`、`setColor(id, color)`、`create()`、`close(id)`。
- Consumes: 与 Task 5 的 IPC 通道名一一对应（`note:init / note:save / note:setPin / note:setColor / note:create / note:close`）。

- [ ] **Step 1: 改写 src/preload/index.js**

```js
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('sticky', {
  onInit: (cb) => ipcRenderer.on('note:init', (_e, data) => cb(data)),
  save: (id, html) => ipcRenderer.send('note:save', { id, html }),
  setPin: (id, pinned) => ipcRenderer.send('note:setPin', { id, pinned }),
  setColor: (id, color) => ipcRenderer.send('note:setColor', { id, color }),
  create: () => ipcRenderer.send('note:create'),
  close: (id) => ipcRenderer.send('note:close', { id })
})
```

- [ ] **Step 2: 验证构建通过**

Run: `npm run build`
Expected: 构建成功，生成 `out/preload/index.js`，无报错。

- [ ] **Step 3: 提交**

```bash
git add src/preload/index.js
git commit -m "feat: 预加载桥暴露 window.sticky API"
```

---

### Task 4: 便签窗口管理器（无边框 + 置顶 + 恢复）

**Files:**
- Create: `src/main/icon.js`
- Create: `src/main/window-manager.js`

**Interfaces:**
- Produces: `WindowManager` 类：`constructor(store)`、`create(note?)`（返回 note 数据）、`update(id, patch)`、`setPin(id, pinned)`、`showAll()`、`flush()`、`windows`（`Map<id, BrowserWindow>`）。
- Consumes: `NoteStore`（`notes/upsert/remove/save`）、`createIcon()`、预加载文件路径 `../preload/index.js`。

- [ ] **Step 1: 写图标 src/main/icon.js**

```js
const { nativeImage } = require('electron')

const BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAmElEQVR4nO3Uuw2AMAxF0VSszA4sxgwswALUfJQCKYoCxPazDSLFK5N7lCJhW8bdc6EBGkB6wdR3PoAYzvcfQCnORXzzBV4BSCHcs+s8+P0DMe4GOOMugDRuDsjjpoBS3AxwFTcB3MXVAU9xVUBNXA1QG1cBUOJwADUOBXDiMAA3DgFI4mKANC4CIOJsACrOAiDjZAA6HncAcTJxDJFt4lgAAAAASUVORK5CYII='

module.exports = function createIcon() {
  return nativeImage.createFromDataURL('data:image/png;base64,' + BASE64)
}
```

- [ ] **Step 2: 写窗口管理器 src/main/window-manager.js**

```js
import { BrowserWindow } from 'electron'
import { randomUUID } from 'crypto'
import { join } from 'path'
import createIcon from './icon.js'

const DEFAULT = { w: 280, h: 320, color: '#fef3c7', pinned: true, html: '<p><br></p>' }

function debounce(fn, ms) {
  let t
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms) }
}

export class WindowManager {
  constructor(store) {
    this.store = store
    this.windows = new Map()
  }

  create(note = {}) {
    const data = { ...DEFAULT, id: randomUUID(), x: undefined, y: undefined, ...note }
    const win = new BrowserWindow({
      width: data.w, height: data.h,
      ...(data.x !== undefined ? { x: data.x, y: data.y } : {}),
      minWidth: 160, minHeight: 120,
      frame: false, resizable: true,
      skipTaskbar: true,
      show: false,
      icon: createIcon(),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    win.setAlwaysOnTop(data.pinned, 'screen-saver')
    this.windows.set(data.id, win)

    const reportGeometry = debounce(() => {
      if (win.isDestroyed()) return
      const b = win.getBounds()
      this.store.upsert({ id: data.id, x: b.x, y: b.y, w: b.width, h: b.height })
      this.store.save()
    }, 300)
    win.on('move', reportGeometry)
    win.on('resize', reportGeometry)

    win.on('closed', () => {
      this.windows.delete(data.id)
      this.store.remove(data.id)
      this.store.save()
    })

    win.once('ready-to-show', () => win.show())
    if (process.env.ELECTRON_RENDERER_URL) {
      win.loadURL(process.env.ELECTRON_RENDERER_URL)
    } else {
      win.loadFile(join(__dirname, '../renderer/index.html'))
    }
    win.webContents.on('did-finish-load', () => {
      win.webContents.send('note:init', data)
    })
    return data
  }

  update(id, patch) {
    this.store.upsert({ id, ...patch })
    this.store.save()
  }

  setPin(id, pinned) {
    const win = this.windows.get(id)
    if (win && !win.isDestroyed()) win.setAlwaysOnTop(pinned, 'screen-saver')
    this.store.upsert({ id, pinned })
    this.store.save()
  }

  showAll() {
    for (const win of this.windows.values()) {
      if (!win.isDestroyed()) { win.show(); win.focus() }
    }
  }

  flush() {
    this.store.save()
  }
}
```

- [ ] **Step 3: 验证构建通过**

Run: `npm run build`
Expected: 构建成功，无报错。

- [ ] **Step 4: 提交**

```bash
git add src/main/icon.js src/main/window-manager.js
git commit -m "feat: 便签窗口管理器（无边框/置顶/几何持久化）"
```

---

### Task 5: IPC 注册 + 主进程入口接线

**Files:**
- Create: `src/main/ipc.js`
- Modify: `src/main/index.js`（替换为完整入口）

**Interfaces:**
- Produces: 完整应用生命周期；启动时 `store.load()` 后按记录恢复所有便签（无记录则新建一张默认便签）；退出前 `flush()`；所有窗口关闭时不退出（常驻，等托盘）。
- Consumes: `NoteStore`、`WindowManager`、`registerIpc(wm)`。

- [ ] **Step 1: 写 IPC 注册 src/main/ipc.js**

```js
import { ipcMain } from 'electron'

export function registerIpc(wm) {
  ipcMain.on('note:create', () => wm.create())
  ipcMain.on('note:close', (_e, { id }) => {
    const win = wm.windows.get(id)
    if (win && !win.isDestroyed()) win.close()
  })
  ipcMain.on('note:save', (_e, { id, html }) => {
    wm.update(id, { html, updatedAt: Date.now() })
  })
  ipcMain.on('note:setPin', (_e, { id, pinned }) => wm.setPin(id, !!pinned))
  ipcMain.on('note:setColor', (_e, { id, color }) => wm.update(id, { color }))
}
```

- [ ] **Step 2: 替换 src/main/index.js**

```js
import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import NoteStore from './store.js'
import { WindowManager } from './window-manager.js'
import { registerIpc } from './ipc.js'

let wm

function init() {
  const store = new NoteStore(join(app.getPath('userData'), 'notes.json'))
  store.load()
  wm = new WindowManager(store)
  registerIpc(wm)

  if (store.notes.length === 0) {
    wm.create()
  } else {
    for (const n of store.notes) wm.create(n)
  }
}

app.whenReady().then(() => {
  init()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) wm.create() })
})

// 关闭所有便签后常驻（后续由托盘管理退出）
app.on('window-all-closed', () => {})

app.on('before-quit', () => { if (wm) wm.flush() })
```

- [ ] **Step 3: 验证启动与恢复**

Run: `npm run dev`
Expected: 打开一张无边框、置顶的空白便签窗口；拖动/缩放窗口后关闭它，再重启 `npm run dev`，窗口位置大小被还原（几何持久化生效）。

- [ ] **Step 4: 提交**

```bash
git add src/main/ipc.js src/main/index.js
git commit -m "feat: 主进程入口 + IPC 注册，启动恢复便签"
```

---

### Task 6: 便签渲染界面（标题栏 + 调色板 + Quill 编辑）

**Files:**
- Create: `src/renderer/src/style.css`
- Create: `src/renderer/src/main.js`
- Modify: `src/renderer/index.html`（替换为完整便签界面）

**Interfaces:**
- Consumes: `window.sticky`（Task 3）、`note:init` 注入的 `data = { id, color, html, pinned }`、`quill`。
- Produces: 可编辑的便签界面；内容变化防抖 500ms 上报 `save`；图钉/颜色/新建/关闭按钮工作。

- [ ] **Step 1: 写完整 src/renderer/index.html**

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>便签</title>
  </head>
  <body>
    <div id="app">
      <header id="titlebar">
        <div class="drag"></div>
        <button id="btn-pin" class="tb-btn" title="置顶">📌</button>
        <button id="btn-color" class="tb-btn" title="颜色">🎨</button>
        <button id="btn-new" class="tb-btn" title="新建便签">＋</button>
        <button id="btn-close" class="tb-btn" title="关闭">×</button>
      </header>
      <div id="palette" class="hidden">
        <button class="swatch" data-color="#fef3c7"></button>
        <button class="swatch" data-color="#d1fae5"></button>
        <button class="swatch" data-color="#dbeafe"></button>
        <button class="swatch" data-color="#fce7f3"></button>
        <button class="swatch" data-color="#ede9fe"></button>
        <button class="swatch" data-color="#ffedd5"></button>
      </div>
      <div id="editor"></div>
    </div>
    <script type="module" src="./src/main.js"></script>
  </body>
</html>
```

- [ ] **Step 2: 写样式 src/renderer/src/style.css**

```css
:root { --note-color: #fef3c7; }

* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }

body {
  background: var(--note-color);
  font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  overflow: hidden;
}

#app { position: relative; display: flex; flex-direction: column; height: 100%; }

#titlebar {
  height: 30px;
  display: flex;
  align-items: center;
  padding: 0 4px;
  -webkit-app-region: drag;
  user-select: none;
}
#titlebar .drag { flex: 1; height: 100%; }

.tb-btn {
  -webkit-app-region: no-drag;
  border: none; background: transparent;
  cursor: pointer; font-size: 13px; line-height: 1;
  padding: 4px; border-radius: 4px; opacity: 0.35;
}
#titlebar:hover .tb-btn { opacity: 0.9; }
.tb-btn:hover { background: rgba(0, 0, 0, 0.08); }

#palette {
  position: absolute; top: 32px; right: 4px;
  display: flex; gap: 4px; padding: 6px;
  background: #fff; border-radius: 6px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
  z-index: 10; -webkit-app-region: no-drag;
}
#palette.hidden { display: none; }

.swatch {
  width: 20px; height: 20px;
  border: 1px solid rgba(0, 0, 0, 0.1); border-radius: 4px; cursor: pointer;
}

#editor { flex: 1; min-height: 0; }
#editor .ql-container { height: 100%; }
.ql-toolbar.ql-snow { display: none; }
.ql-container.ql-snow { border: none; background: transparent; font-size: 14px; }
.ql-editor { padding: 8px 12px; line-height: 1.5; background: transparent; }
.ql-editor.ql-blank::before { left: 12px; color: rgba(0, 0, 0, 0.35); }
.ql-editor img { max-width: 100%; }
```

- [ ] **Step 3: 写渲染逻辑 src/renderer/src/main.js**

```js
import Quill from 'quill'
import 'quill/dist/quill.snow.css'
import './style.css'

let noteId = null
let pinned = true

const quill = new Quill('#editor', {
  theme: 'snow',
  modules: { toolbar: false },
  placeholder: '写点什么… 可直接粘贴图片'
})

const el = (id) => document.getElementById(id)

function debounce(fn, ms) {
  let t
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) }
}

function applyColor(color) {
  document.body.style.setProperty('--note-color', color)
}

function renderPin() {
  el('btn-pin').style.opacity = pinned ? '1' : '0.4'
}

function saveContent() {
  if (noteId) window.sticky.save(noteId, quill.getSemanticHTML())
}

quill.on('text-change', debounce(saveContent, 500))

el('btn-pin').addEventListener('click', () => {
  pinned = !pinned
  renderPin()
  window.sticky.setPin(noteId, pinned)
})

el('btn-close').addEventListener('click', () => window.sticky.close(noteId))
el('btn-new').addEventListener('click', () => window.sticky.create())

const palette = el('palette')
el('btn-color').addEventListener('click', () => palette.classList.toggle('hidden'))
palette.addEventListener('click', (e) => {
  const swatch = e.target.closest('.swatch')
  if (!swatch) return
  applyColor(swatch.dataset.color)
  window.sticky.setColor(noteId, swatch.dataset.color)
  palette.classList.add('hidden')
})

window.sticky.onInit((data) => {
  noteId = data.id
  pinned = !!data.pinned
  renderPin()
  applyColor(data.color)
  quill.setContents(quill.clipboard.convert({ html: data.html || '' }))
})
```

- [ ] **Step 4: 验证编辑与粘贴**

Run: `npm run dev`
Expected:
1. 便签显示为黄色，顶部有图钉/颜色/新建/关闭按钮。
2. 在便签里打字，Ctrl+V 粘贴一张截图，图片显示出来且文字图片混排。
3. 点颜色按钮选绿色，整张便签变绿。
4. 点图钉，图标变淡，窗口不再置顶（可被其它窗口盖住）；再点恢复置顶。
5. 点「＋」新建一张便签；点「×」关闭当前便签。
6. 重启 `npm run dev`，所有便签的内容、颜色、位置、大小、图钉状态都还原。

- [ ] **Step 5: 提交**

```bash
git add src/renderer/
git commit -m "feat: 便签渲染界面（标题栏/调色板/Quill 编辑与粘贴）"
```

---

### Task 7: 系统托盘 + 开机自启

**Files:**
- Create: `src/main/autostart.js`
- Create: `src/main/tray.js`
- Modify: `src/main/index.js`（接入托盘与自启）

**Interfaces:**
- Produces: `createTray(wm, autostart)` 返回 Tray；`autostart` = `{ get(): boolean, set(enabled): void }`。
- Consumes: `WindowManager.create/showAll`、`app.quit`、`app.get/setLoginItemSettings`。

- [ ] **Step 1: 写自启模块 src/main/autostart.js**

```js
const { app } = require('electron')

module.exports = {
  get() {
    return app.getLoginItemSettings().openAtLogin
  },
  set(enabled) {
    app.setLoginItemSettings({ openAtLogin: enabled })
  }
}
```

- [ ] **Step 2: 写托盘模块 src/main/tray.js**

```js
import { Tray, Menu, app } from 'electron'
import createIcon from './icon.js'

export function createTray(wm, autostart) {
  const tray = new Tray(createIcon())
  tray.setToolTip('桌面便签')

  const menu = () => Menu.buildFromTemplate([
    { label: '新建便签', click: () => wm.create() },
    { label: '显示全部', click: () => wm.showAll() },
    { type: 'separator' },
    {
      label: '开机自启',
      type: 'checkbox',
      checked: autostart.get(),
      click: (item) => autostart.set(item.checked)
    },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() }
  ])

  tray.setContextMenu(menu())
  tray.on('click', () => wm.showAll())
  return tray
}
```

- [ ] **Step 3: 替换 src/main/index.js 为完整入口**

```js
import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import NoteStore from './store.js'
import { WindowManager } from './window-manager.js'
import { registerIpc } from './ipc.js'
import { createTray } from './tray.js'
import autostart from './autostart.js'

let wm
let tray

function init() {
  const store = new NoteStore(join(app.getPath('userData'), 'notes.json'))
  store.load()
  wm = new WindowManager(store)
  registerIpc(wm)
  tray = createTray(wm, autostart)

  if (store.notes.length === 0) {
    wm.create()
  } else {
    for (const n of store.notes) wm.create(n)
  }
}

app.whenReady().then(() => {
  init()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) wm.create() })
})

// 关闭所有便签后常驻（由托盘管理退出）
app.on('window-all-closed', () => {})

app.on('before-quit', () => { if (wm) wm.flush() })
```

- [ ] **Step 4: 验证托盘**

Run: `npm run dev`
Expected:
1. 右下角出现便签图标；右键弹出菜单，含「新建便签 / 显示全部 / 开机自启 / 退出」。
2. 「新建便签」新增一张；「显示全部」把所有便签提到前台。
3. 关闭所有便签窗口后应用仍存活（托盘图标还在），点「退出」才真正退出。
4. 勾选「开机自启」后，`app.getLoginItemSettings().openAtLogin` 为 true（打包安装后才会在系统启动项生效）。

- [ ] **Step 5: 提交**

```bash
git add src/main/tray.js src/main/autostart.js src/main/index.js
git commit -m "feat: 系统托盘 + 开机自启"
```

---

### Task 8: 打包 + 完整冒烟测试

**Files:**
- Modify: 无新增源码；仅验证与收尾。

**Interfaces:**
- Produces: `release/` 下的可安装/免安装 exe。

- [ ] **Step 1: 全量构建**

Run: `npm run build`
Expected: 构建成功，生成 `out/`。

- [ ] **Step 2: 打包**

Run: `npm run dist`
Expected: `release/` 下生成 NSIS 安装包（`StickyNotes Setup *.exe`）。

- [ ] **Step 3: 完整冒烟测试（对照 spec §10）**

1. 新建/关闭/移动/缩放便签，重启后状态还原。
2. 粘贴文字与图片，重启后图片仍在。
3. 图钉开关后窗口层级正确变化（覆盖/不覆盖）。
4. 托盘菜单各项生效；勾选开机自启后注册表生效（打包版）。
5. 故意把 `%APPDATA%` 下的 `notes.json` 改成乱码，启动后应用正常启动且生成 `notes.json.bak`。

- [ ] **Step 4: 提交收尾**

```bash
git add -A
git commit -m "chore: 打包配置验证与冒烟测试记录"
```
