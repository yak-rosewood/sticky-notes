// 手动自检脚本：在真实 Chromium 里用真实指针事件驱动图片编辑层
// （选中 / 拖拽缩放 / Word 式裁剪），跑法：
//   npx electron tests/manual/image-editor.js
const { runPage } = require('./harness')

runPage('tests/manual/image-editor.html')
