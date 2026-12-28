# StickyNotes 桌面便签

一个轻量的 Windows 桌面便签工具：无边框小窗、贴在桌面、托盘常驻，基于 Electron + Quill 构建。

## 功能

- **多张便签**：每张便签一个独立小窗口，可拖动、缩放、置顶、换底色；窗口位置和大小自动记住
- **不丢内容**：标题栏 `×` 只是收起（隐藏到托盘），不是删除；删除为软删除，进「最近删除」保留 7 天可恢复
- **系统托盘**：单击托盘图标打开「便签管理」面板（新建 / 全部显示 / 全部收起 / 导出 / 导入）
- **笔记模板**：把常用格式存为模板，在便签标题栏 📋 里插入当前便签或用模板新建便签
- **图片**：
  - 粘贴、拖入、从浏览器拖入网络图片（自动下载为本体存入便签）
  - 复制图片可粘到微信 / Word 等外部软件（写位图到剪贴板）
  - 选中图片后拖动手柄缩放、Word 式裁剪（非破坏性，原图保留，可随时拉回或重设）
  - 右键图片可复制或另存为文件
- **导出 / 导入**：管理面板可导出全部便签和模板为 JSON 备份，按 id 合并导入

## 数据位置

便签数据保存在用户目录（不随应用安装目录变化）：

- `%APPDATA%\sticky-notes\notes.json` — 便签内容
- `%APPDATA%\sticky-notes\templates.json` — 模板

写入方式为写临时文件后原子重命名。建议定期在管理面板点「导出」留一份备份。

## 开发

环境：Node.js 18+、Windows。

```bash
npm install        # 安装依赖
npm run dev        # 开发模式启动
npm test           # 运行纯算法单元测试
npm run build      # 构建 main/preload/renderer 到 out/
npm run dist       # 构建并打出 NSIS 安装包到 release/
```

手动自检（需要真实 Electron 环境，直接 `node` 跑会报错）：

```bash
./node_modules/.bin/electron tests/manual/image-roundtrip.js
./node_modules/.bin/electron tests/manual/image-editor.js
```

## 目录结构

```
src/main/       主进程：窗口管理、存储、托盘、IPC、图片工具
src/preload/    预加载脚本：向渲染进程暴露 window.sticky API
src/renderer/   渲染进程：Quill 编辑器、图片编辑层、管理面板
tests/          单元测试与手动 Electron 自检
docs/           设计文档与计划
```

## 许可证

[MIT](./LICENSE)
