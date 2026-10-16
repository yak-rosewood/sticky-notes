// 便签编辑器的统一配置与载入逻辑：主程序与自检脚本共用一份，
// 免得自检跑的是另一套配置，验了个寂寞。（本文件不 import quill，方便浏览器里直接加载）

// 可拖入的图片格式：Quill 默认只认 png/jpeg
export const IMAGE_MIMETYPES = [
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif', 'image/svg+xml'
]

// history.userOnly：只有用户操作才进撤销栈。
// 默认值是 false，会让「程序载入内容」也变成一步撤销 —— 打开便签后第一次 Ctrl+Z
// 会把整张便签清空，紧接着 500ms 防抖存盘把空内容写回磁盘，等于真丢数据。
export const QUILL_OPTIONS = {
  theme: 'snow',
  modules: {
    toolbar: false,
    history: { userOnly: true },
    uploader: { mimetypes: IMAGE_MIMETYPES }
  },
  placeholder: '写点什么… 可直接粘贴或拖入图片'
}

// 把存盘的 HTML 装进编辑器。载入之后立刻清掉撤销栈：
// 这一步代表"便签的当前状态"，不该被撤销掉（Quill 构造函数自己也是这么做的）。
export function loadNoteHtml(quill, html) {
  quill.setContents(quill.clipboard.convert({ html: html || '' }))
  quill.history.clear()
}
