# StickyNotes 桌面便签

一个轻量的 Windows 桌面便签工具：无边框小窗、贴在桌面、托盘常驻，基于 Electron + Quill 构建。

## 下载与安装

- **普通用户（不想折腾代码）**：到 [Releases 下载页](https://github.com/yak-rosewood/sticky-notes/releases/latest) 下载 `StickyNotes Setup 0.2.0.exe`，或直接点 [StickyNotes Setup 0.2.0.exe](https://github.com/yak-rosewood/sticky-notes/releases/download/v0.2.0/StickyNotes.Setup.0.2.0.exe)
- 双击安装即可（装到当前用户目录，不需要管理员权限）；系统要求 Windows 10/11 x64。
- 安装包未做数字签名，Windows 首次运行可能提示「未知发布者 / SmartScreen」，点「更多信息 → 仍要运行」即可。
- 便签数据保存在 `%APPDATA%\sticky-notes`，每个用户各自独立。

## 功能

- **多张便签**：每张便签一个独立小窗口，可拖动、缩放、置顶、换底色；窗口位置和大小自动记住
- **不丢内容**：标题栏 `×` 只是收起（隐藏到托盘），不是删除；删除为软删除，进「最近删除」保留 7 天可恢复
- **系统托盘**：单击托盘图标打开「便签管理」面板（新建 / 全部显示 / 全部收起 / 导出 / 导入）
- **笔记模板**：把常用格式存为模板，在便签标题栏 📋 里插入当前便签或用模板新建便签
- **文字格式**（框选文字后浮出工具条）：
  - 加粗（`B` / Ctrl+B）
  - 字号 12 / 14 / 16 / 18 / 24 / 32（内联样式，存入 HTML）
  - **任务方块**：框选文字 → 整个段落变成任务，段首加 `☐`；点击方块完成（整段文字变灰、方块打勾），再点一次恢复；工具条可「取消任务」
- **图片**：
  - 粘贴、拖入、从浏览器拖入网络图片（自动下载为本体存入便签）
  - 选中图片后拖动手柄缩放、Word 式裁剪（非破坏性，原图保留，可随时拉回或重设）
  - **拖动**：默认在文字流内拖动挪位（显示插入指示线）；工具条点「浮动」后变成自由浮动，可拖到便签内任意位置（浮于文字上方，文字不绕排），再点「回到文字中」恢复
  - **复制**：选区里有文字或多张图片时，Ctrl+C 会把文字 + 全部选中的图片一起写进剪贴板（Word 等支持 HTML 的软件能一次粘出全部图片；其它软件至少能粘出第一张位图）。选区右键可「把选中的 N 张图片另存到文件夹…」
- **导出当前便签**（标题栏 ⋯ 菜单）：
  - TXT（纯文本，任务转 `[ ]` / `[x]`，图片转 `[图片N]` 占位）
  - Markdown（`**加粗**`、`- [ ]` / `- [x]`、图片占位）
  - PDF（A4、白底，保留字号 / 任务方块 / 图片）
  - Word（.docx，保留加粗、字号、任务方块、内嵌图片；浮动图按普通内嵌图输出）
- **导出 / 导入备份**：管理面板可导出全部便签和模板为 JSON 备份，按 id 合并导入

## 数据位置与保护

便签数据保存在用户目录（不随应用安装目录变化）：

- `%APPDATA%\sticky-notes\notes.json` — 便签内容
- `%APPDATA%\sticky-notes\templates.json` — 模板
- `%APPDATA%\sticky-notes\backups\notes-YYYYMMDD.json` — 每日快照，自动保留约 30 天

写入方式：先写临时文件并 `fsync` 落盘，再原子重命名覆盖主文件。若主文件损坏，启动时会按时间倒序从最近的每日快照 / 旧 `.bak-*` 自动恢复，损坏原件另存为 `notes.json.corrupt-*`，不会直接当空库启动。建议偶尔在管理面板点「导出」另存一份备份。

## 开发

环境：Node.js 18+、Windows。

```bash
npm install        # 安装依赖
npm run dev        # 开发模式启动
npm test           # 运行单元测试（node --test）
npm run build      # 构建 main/preload/renderer 到 out/
npm run dist       # 构建并打出 NSIS 安装包到 release/
```

开发/自检时可用环境变量把数据目录指到副本，避免碰到实机便签：

```bash
STICKY_NOTES_USER_DATA=C:/path/to/test-user-data npm run dev
```

手动自检（需要真实 Electron 环境，直接 `node` 跑会报错）：

```bash
./node_modules/.bin/electron tests/manual/image-roundtrip.js
./node_modules/.bin/electron tests/manual/image-editor.js
./node_modules/.bin/electron tests/manual/text-formats.js
./node_modules/.bin/electron tests/manual/image-drag.js
./node_modules/.bin/electron tests/manual/clipboard-multi.js
./node_modules/.bin/electron tests/manual/clipboard-write.js
./node_modules/.bin/electron tests/manual/export-render.js
# 用实机 notes.json 的【副本】做只读回归
STICKY_REAL_NOTES=C:/path/to/copy/notes.json ./node_modules/.bin/electron tests/manual/real-notes.js
```

## 目录结构

```
src/main/       主进程：窗口管理、存储（含 fsync/快照/恢复）、托盘、IPC、图片/剪贴板/导出工具
src/preload/    预加载脚本：向渲染进程暴露 window.sticky API
src/renderer/   渲染进程：Quill 编辑器、文字/图片编辑层、管理面板
tests/          单元测试与手动 Electron 自检
docs/           设计文档与计划
```

## 许可证

[MIT](./LICENSE)
