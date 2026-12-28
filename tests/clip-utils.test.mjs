import test from 'node:test'
import assert from 'node:assert'
import { selectionImages, selectionText, tokenizeImages } from '../src/renderer/src/clip-utils.js'

test('selectionImages 按顺序取出图片，忽略文字和其他嵌入', () => {
  const ops = [
    { insert: '文字' },
    { insert: { image: 'data:image/png;base64,AAA' }, attributes: { width: '100' } },
    { insert: '中间\n' },
    { insert: { taskBox: true } },
    { insert: { image: 'data:image/jpeg;base64,BBB' } }
  ]
  assert.deepStrictEqual(selectionImages(ops), ['data:image/png;base64,AAA', 'data:image/jpeg;base64,BBB'])
  assert.deepStrictEqual(selectionImages([]), [])
  assert.deepStrictEqual(selectionImages(null), [])
})

test('selectionText 只拼字符串 op', () => {
  const ops = [{ insert: '甲' }, { insert: { image: 'x' } }, { insert: '乙\n' }]
  assert.strictEqual(selectionText(ops), '甲乙\n')
  assert.strictEqual(selectionText(undefined), '')
})

test('tokenizeImages 按顺序替换 <img> 的 src 为占位符', () => {
  const html = '<p>甲<img src="data:image/png;base64,AAA" width="100">乙</p><p><img src=\'data:image/jpeg;base64,BBB\'></p>'
  const out = tokenizeImages(html, 2)
  assert.ok(out.includes('src="__STICKY_IMG_0__"'), out)
  assert.ok(out.includes('src="__STICKY_IMG_1__"'), out)
  assert.ok(!out.includes('data:image'))
  assert.ok(out.includes('width="100"'))
  assert.ok(out.indexOf('__STICKY_IMG_0__') < out.indexOf('__STICKY_IMG_1__'))
})

test('tokenizeImages 不越界：图片比 count 多时后面的原样保留', () => {
  const html = '<img src="a"><img src="b"><img src="c">'
  const out = tokenizeImages(html, 1)
  assert.ok(out.includes('src="__STICKY_IMG_0__"'))
  assert.ok(out.includes('<img src="b">'))
  assert.ok(out.includes('<img src="c">'))
})

test('tokenizeImages 大小写/多属性/空值不崩', () => {
  assert.strictEqual(tokenizeImages('<IMG alt="x" SRC="data:image/png;base64,Q">', 1), '<IMG alt="x" src="__STICKY_IMG_0__">')
  assert.strictEqual(tokenizeImages('<img src=data:image/png;base64,Q>', 1), '<img src="__STICKY_IMG_0__">')
  assert.strictEqual(tokenizeImages(null, 2), '')
  assert.strictEqual(tokenizeImages('<p>无图</p>', 2), '<p>无图</p>')
})
