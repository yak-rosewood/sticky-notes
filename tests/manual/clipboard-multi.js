// 手动自检脚本：验证多图选区复制时的选区拆分 / 占位符化。
// 跑法：
//   ./node_modules/.bin/electron tests/manual/clipboard-multi.js
const { runPage } = require('./harness')

runPage('tests/manual/clipboard-multi.html')
