// 便签新增的文字格式（都在 Quill 里注册，存成标准 HTML）：
//  - taskBox：段落开头的复选框（不可编辑的行内嵌件，占文档 1 个字符）
//  - task：段落属性，写在 <p data-task="todo|done"> 上（整段是任务 / 已完成）
//  - size：字号用内联 style（<span style="font-size:18px">），覆盖 Quill 默认的 class 尺寸
//
// 与 note-image.js 一样，本文件不 import quill，Quill 由调用方传入，
// 这样自检页面能拿真实 Quill 直接驱动它。

export const FONT_SIZES = ['12px', '14px', '16px', '18px', '24px', '32px']

export function installNoteFormats(Quill) {
  const Embed = Quill.import('blots/embed')

  class TaskBox extends Embed {
    static create(value) {
      const node = super.create(value)
      node.setAttribute('contenteditable', 'false')
      return node
    }

    static value() {
      return true
    }

    // getSemanticHTML 序列化时走这里：去掉 Embed 的保护区文本，只留干净的空 span
    html() {
      return '<span class="task-box" contenteditable="false"></span>'
    }
  }
  TaskBox.blotName = 'taskBox'
  TaskBox.tagName = 'SPAN'
  TaskBox.className = 'task-box'
  Quill.register(TaskBox, true)

  const Parchment = Quill.import('parchment')
  const TaskFormat = new Parchment.Attributor('task', 'data-task', {
    scope: Parchment.Scope.BLOCK,
    whitelist: ['todo', 'done']
  })
  Quill.register(TaskFormat, true)

  const SizeStyle = Quill.import('attributors/style/size')
  SizeStyle.whitelist = FONT_SIZES.slice()
  Quill.register(SizeStyle, true)

  return { TaskBox, TaskFormat, SizeStyle }
}
