// 实机便签副本的只读回归：用真实 Quill 把每条便签载入新版编辑器，
// 检查文字/图片/格式标签一个不少，且第一遍规范化后再次载入 HTML 稳定。
// 用法（STICKY_REAL_NOTES 指向 notes.json 的【副本】，绝不要指向实机原文件）：
//   STICKY_REAL_NOTES=C:/path/to/copy/notes.json ./node_modules/.bin/electron tests/manual/real-notes.js
const { runPage } = require('./harness')

if (!process.env.STICKY_REAL_NOTES) {
  console.error('缺少 STICKY_REAL_NOTES（指向 notes.json 的副本）')
  process.exit(2)
}
runPage('tests/manual/real-notes.html')
