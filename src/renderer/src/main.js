import Quill from 'quill'
import 'quill/dist/quill.snow.css'
import './style.css'

let noteId = null
let pinned = true

const quill = new Quill('#editor', {
  theme: 'snow',
  modules: { toolbar: false },
  placeholder: '写点什么… 可直接粘贴图片'
})

const el = (id) => document.getElementById(id)

function debounce(fn, ms) {
  let t
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) }
}

function applyColor(color) {
  document.body.style.setProperty('--note-color', color)
}

function renderPin() {
  el('btn-pin').style.opacity = pinned ? '1' : '0.4'
}

function saveContent() {
  if (noteId) window.sticky.save(noteId, quill.getSemanticHTML())
}

quill.on('text-change', debounce(saveContent, 500))

el('btn-pin').addEventListener('click', () => {
  pinned = !pinned
  renderPin()
  window.sticky.setPin(noteId, pinned)
})

el('btn-close').addEventListener('click', () => window.sticky.close(noteId))
el('btn-new').addEventListener('click', () => window.sticky.create())

const palette = el('palette')
document.querySelectorAll('.swatch').forEach((s) => { s.style.background = s.dataset.color })
el('btn-color').addEventListener('click', () => palette.classList.toggle('hidden'))
palette.addEventListener('click', (e) => {
  const swatch = e.target.closest('.swatch')
  if (!swatch) return
  applyColor(swatch.dataset.color)
  window.sticky.setColor(noteId, swatch.dataset.color)
  palette.classList.add('hidden')
})

window.sticky.onInit((data) => {
  noteId = data.id
  pinned = !!data.pinned
  renderPin()
  applyColor(data.color)
  quill.setContents(quill.clipboard.convert({ html: data.html || '' }))
})
