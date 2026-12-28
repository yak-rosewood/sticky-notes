// 手动自检脚本：验证任务方块 / 加粗 / 字号 的存取往返、撤销与工具条交互。
// 走真实 Chromium + 真实 Quill，跑法：
//   ./node_modules/.bin/electron tests/manual/text-formats.js
const { runPage } = require('./harness')

runPage('tests/manual/text-formats.html')
