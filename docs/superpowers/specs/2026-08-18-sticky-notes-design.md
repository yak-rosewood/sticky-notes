# 桌面便签工具 · 设计文档（spec）

- 日期：2026-08-18
- 状态：待评审
- 技术栈：Electron + Vite + Quill.js + electron-builder

## 1. 目标

做一个 Windows 桌面便签工具，满足：

1. 可同时贴多张便签在屏幕上，各自独立。
2. 每张便签支持文字与图片**混排**，图片直接 Ctrl+V 粘贴。
3. 默认**固定显示在所有界面最上面**（最高窗口层级），可覆盖普通窗口和大多数全屏视频。
4. 便签内容、位置、大小、颜色在重启后**自动恢复**。

## 2. 非目标（第一版不做）

- 云同步 / 多设备同步。
- 独占全屏（exclusive fullscreen）游戏的覆盖（需 DirectX 覆盖层注入，超出范围）。
- 手写、语音、提醒/闹钟、协作。
- 移动端 / 非 Windows 平台（架构上可扩展，但第一版只保证 Windows）。

## 3. 技术选型

| 决策点 | 选择 | 理由 |
|---|---|---|
| 桌面框架 | Electron | 用户已有 Node/Electron 环境；HTML/JS 迭代快、易扩展 |
| 富文本 | Quill.js | 成熟的粘贴图片→base64、基础排版，体积适中 |
| 前端构建 | Vite | 热更新、打包清爽 |
| 打包分发 | electron-builder | 生成免安装 exe |
| 数据存储 | 单文件 `notes.json`，图片 base64 内嵌 | 零依赖、恢复简单、可整体备份 |

## 4. 架构

```
┌───────────────────────────── 主进程 (Node) ─────────────────────────────┐
│  WindowManager   每张便签 = 一个 BrowserWindow（无边框、透明边角）         │
│  AlwaysOnTop     设置 window 层级（screen-saver 级）                      │
│  Tray            系统托盘图标 + 右键菜单                                   │
│  Autostart       app.setLoginItemSettings({ openAtLogin })               │
│  Store           读写 notes.json（防抖落盘、退出前强制写）                 │
│  IPC             main ⇄ renderer 通道（见 §7）                            │
└──────────────┬──────────────────────────────────────────────────────────┘
               │ IPC
┌──────────────▼────────────── 渲染进程（每张便签一个） ─────────────────────┐
│  TitleBar   拖拽区 + 图钉/调色/新建/关闭                                    │
│  Editor     Quill 富文本，粘贴文字/图片                                     │
│  Geometry   位置/大小变化上报主进程                                          │
└─────────────────────────────────────────────────────────────────────────┘
```

## 5. 数据模型

`notes.json`（位于 `app.getPath('userData')` 下）：

```json
{
  "version": 1,
  "notes": [
    {
      "id": "uuid",
      "x": 100, "y": 80, "w": 280, "h": 320,
      "color": "#fef3c7",
      "pinned": true,
      "html": "<p>文字 <img src=\"data:image/png;base64,...\"></p>",
      "updatedAt": 1692000000000
    }
  ]
}
```

- `html`：Quill 序列化后的 HTML 字符串，图片以 `data:` URL 内嵌。
- `color`：便签背景色，作为 CSS 变量注入渲染进程。
- `pinned`：是否置顶（图钉开关）。

## 6. 界面与交互

- 无边框窗口；顶部细标题栏（约 28px），左侧为拖拽区（`-webkit-app-region: drag`），右侧按钮区（`no-drag`）：图钉、调色板、新建、关闭。
- 标题栏默认低调，鼠标悬停便签时按钮高亮显示。
- 编辑区为 Quill；无工具栏（第一版不引入格式工具栏，保留打字 + 粘贴 + 基础换行），后续可加。
- 窗口支持四边 + 四角缩放；最小尺寸约 160×120。
- 双击标题栏可切换「折叠成一行小条 / 展开」——暂不实现，列为后续（见 §11）。

## 7. IPC 通道

| 通道 | 方向 | 用途 |
|---|---|---|
| `note:create` | renderer → main | 新建便签 |
| `note:close` | renderer → main | 关闭便签（携带 id，主进程落盘后销毁窗口） |
| `note:save` | renderer → main | 内容/几何变化上报（防抖合并） |
| `note:togglePin` | renderer → main | 切换该便签置顶 |
| `note:setColor` | renderer → main | 切换颜色 |
| `note:updated` | main → renderer | 初始注入数据（创建窗口时） |

## 8. 关键实现细节

### 8.1 置顶与窗口层级

- 默认 `win.setAlwaysOnTop(true, 'screen-saver')`，并 `win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`（后者用于 macOS，Windows 上主要靠层级）。
- 关闭图钉时 `setAlwaysOnTop(false)`。
- 窗口 `frame: false`、`resizable: true`、`skipTaskbar: true`（便签不进任务栏，靠托盘管理）。

### 8.2 粘贴图片

- Quill 的 clipboard 模块默认把粘贴图片转成 `data:` URL 插入；第一版沿用默认行为。
- 对超大图（> ~2MB）提示或压缩，避免 `notes.json` 膨胀——**压缩在第二版**，第一版仅做大小提示。

### 8.3 持久化

- 内容变化 → 防抖 500ms → `note:save`。
- 窗口 `move` / `resize` 结束（`move` 用 debounce、`resize` 用 `resized` 事件）→ 上报几何。
- 退出前：遍历窗口收集最终状态 → 同步写 `notes.json` → 退出。
- 启动时：读 `notes.json`，若为空则新建一张默认便签；否则按记录恢复每张便签。

### 8.4 托盘与开机自启

- 托盘菜单：新建便签 / 显示全部（聚焦所有便签）/ 开机自启（checkbox）/ 退出。
- 自启状态用 `app.getLoginItemSettings().openAtLogin` 初始化勾选。

## 9. 错误处理

- `notes.json` 损坏或缺失：备份为 `notes.json.bak`，从空状态启动，不崩溃。
- 图片粘贴失败（异常格式）：忽略并保持文字内容，向用户 `console.warn`。
- 窗口创建失败：主进程捕获并记录，不影响其余便签。
- 写盘失败（磁盘满/权限）：重试一次后放弃，不阻塞 UI，下一次变更再试。

## 10. 测试

- 单元测试：Store 的序列化/反序列化、防抖合并逻辑。
- 手工冒烟清单：
  1. 新建/关闭/移动/缩放便签，重启后状态还原。
  2. 粘贴文字与图片，重启后图片仍在。
  3. 图钉开关后，窗口层级正确变化（覆盖/不覆盖）。
  4. 托盘菜单各项生效；开机自启勾选后注册表生效。
  5. 故意损坏 `notes.json`，应用能正常启动并备份。

## 11. 后续扩展（记录，不实现）

- 图片压缩 + 图片存独立文件夹（引用路径而非 base64）。
- 透明度调节、字体/字号设置。
- 折叠成小条、便签分组。
- 格式工具栏（加粗/列表/颜色）。
- 云同步。
