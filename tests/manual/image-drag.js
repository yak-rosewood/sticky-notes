// 手动自检脚本：验证图片拖动（行内挪位 A / 自由浮动 B）与浮动位置的往返、撤销。
// 跑法：
//   ./node_modules/.bin/electron tests/manual/image-drag.js
const { runPage } = require('./harness')

runPage('tests/manual/image-drag.html')
