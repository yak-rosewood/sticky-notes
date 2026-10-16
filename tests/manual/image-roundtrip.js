// 手动自检脚本：验证「图片属性能不能存成 HTML 再原样读回来」。
// 这是裁剪/缩放功能的地基，走真实 Chromium + 真实 Quill，跑法：
//   npx electron tests/manual/image-roundtrip.js
const { runPage } = require('./harness')

runPage('tests/manual/image-roundtrip.html')
