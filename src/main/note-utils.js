// 从便签 HTML 里取一小段纯文字，用于菜单/面板预览
export function preview(html, len = 14) {
  const t = (html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return '(空白便签)'
  return t.length > len ? t.slice(0, len) + '…' : t
}
