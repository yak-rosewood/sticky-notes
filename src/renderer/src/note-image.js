// 便签图片的 Quill 格式：还是内置的 <img>，只是多认几个自己的属性。
// 关键点：blotName 仍是 'image'、tagName 仍是 IMG，Delta 结构与以前完全一样，
// 所以复制/剪切/粘贴/拖拽/导出/模板那条链路不用改；旧便签里的裸 <img> 也照旧能读。
//
// 属性含义（都存在 img 标签上，靠 getSemanticHTML 的 outerHTML 落盘）：
//   src       当前显示的图（裁剪过就是裁好的那张）
//   data-orig 原图（裁剪过一次后才有；留着它，裁剪手柄才能再拉回去）
//   data-crop 裁剪矩形「x,y,w,h」，坐标系是原图
//   width     显示宽度（px）；style 记自由拉伸的 aspect-ratio 和浮动位置 left/top
//   data-float 存在即表示图片自由浮动（值为 'free'），可拖到便签内任意位置
export const OUR_ATTRS = ['data-crop', 'data-orig', 'style', 'data-float']

export function installNoteImage(Quill) {
  const Image = Quill.import('formats/image')

  class NoteImage extends Image {
    // 内置只认 alt/height/width，这里把自定义属性也带上，否则存回去就丢
    static formats(domNode) {
      const out = super.formats(domNode)
      for (const name of OUR_ATTRS) {
        if (domNode.hasAttribute(name)) out[name] = domNode.getAttribute(name)
      }
      return out
    }

    format(name, value) {
      if (OUR_ATTRS.includes(name)) {
        if (value == null) this.domNode.removeAttribute(name)
        else this.domNode.setAttribute(name, value)
        return
      }
      super.format(name, value)
    }
  }

  Quill.register(NoteImage, true)
  return NoteImage
}
