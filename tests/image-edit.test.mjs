import test from 'node:test'
import assert from 'node:assert'
import {
  resizeByDrag,
  cropByDrag,
  parseCrop,
  formatCrop,
  scaleByCrop,
  dataUrlMime,
  cropPlan,
  normalizeCrop,
  parseStyle,
  formatStyle,
  mergeStyle,
  styleValue,
  MIN_DISPLAY,
  MIN_CROP
} from '../src/renderer/src/image-edit.js'

// 下面用一张 200×100 的图做基准（宽高比 2:1）
const START = { startW: 200, startH: 100 }

test('拖右下角：等比放大，跟手的方向主导尺寸', () => {
  // 横向拖 +100（→300），纵向只拖 +10（→220），横向变化更大，所以取 300×150
  const r = resizeByDrag({ dir: 'se', dx: 100, dy: 10, ...START })
  assert.deepStrictEqual(r, { w: 300, h: 150 })
})

test('拖右下角：纵向拖得更多时，改由纵向主导', () => {
  const r = resizeByDrag({ dir: 'se', dx: 5, dy: 50, ...START })
  assert.deepStrictEqual(r, { w: 300, h: 150 }) // (100+50)*2 = 300
})

test('拖边中点只改单个方向，且保持比例', () => {
  assert.deepStrictEqual(resizeByDrag({ dir: 'e', dx: 50, ...START }), { w: 250, h: 125 })
  assert.deepStrictEqual(resizeByDrag({ dir: 's', dy: 50, ...START }), { w: 300, h: 150 })
})

test('拖左上角：向左上拖大、向右下拖小（方向取反）', () => {
  assert.deepStrictEqual(resizeByDrag({ dir: 'nw', dx: -40, dy: -20, ...START }), { w: 240, h: 120 })
  assert.deepStrictEqual(resizeByDrag({ dir: 'nw', dx: 40, dy: 20, ...START }), { w: 160, h: 80 })
})

test('自由缩放：宽高各自跟手，不锁比例', () => {
  const r = resizeByDrag({ dir: 'se', dx: 100, dy: -50, ...START, free: true })
  assert.deepStrictEqual(r, { w: 300, h: 50 })
})

test('缩小到下限时，宽高都不小于最小尺寸', () => {
  const r = resizeByDrag({ dir: 'e', dx: -1000, ...START })
  assert.strictEqual(r.w >= MIN_DISPLAY, true)
  assert.strictEqual(r.h >= MIN_DISPLAY, true)
  // 2:1 的比例在下限处仍是 48×24
  assert.deepStrictEqual(r, { w: MIN_DISPLAY * 2, h: MIN_DISPLAY })
})

test('自由缩放时两边都夹到下限', () => {
  const r = resizeByDrag({ dir: 'se', dx: -9999, dy: -9999, ...START, free: true })
  assert.deepStrictEqual(r, { w: MIN_DISPLAY, h: MIN_DISPLAY })
})

test('裁剪：拖右边往左收，右边跟着走、左边不动', () => {
  const rect = { x: 0, y: 0, w: 500, h: 300 }
  const bounds = { w: 500, h: 300 }
  assert.deepStrictEqual(cropByDrag({ dir: 'e', dx: -100, rect, bounds }), { x: 0, y: 0, w: 400, h: 300 })
  assert.deepStrictEqual(cropByDrag({ dir: 'w', dx: 100, rect, bounds }), { x: 100, y: 0, w: 400, h: 300 })
  assert.deepStrictEqual(cropByDrag({ dir: 's', dy: -100, rect, bounds }), { x: 0, y: 0, w: 500, h: 200 })
  assert.deepStrictEqual(cropByDrag({ dir: 'n', dy: 100, rect, bounds }), { x: 0, y: 100, w: 500, h: 200 })
})

test('裁剪：显示缩放不是 1 时，屏幕位移要换算回原图像素', () => {
  // 图上只显示了 50%，屏幕拖 50px 等于原图 100px
  const rect = { x: 0, y: 0, w: 500, h: 300 }
  const bounds = { w: 500, h: 300 }
  assert.deepStrictEqual(cropByDrag({ dir: 'e', dx: -50, rect, bounds, scale: 0.5 }), { x: 0, y: 0, w: 400, h: 300 })
})

test('裁剪：手柄拖出图外时被夹住，不会越界', () => {
  const rect = { x: 100, y: 50, w: 200, h: 100 }
  const bounds = { w: 500, h: 300 }
  assert.deepStrictEqual(cropByDrag({ dir: 'e', dx: 9999, rect, bounds }), { x: 100, y: 50, w: 400, h: 100 })
  assert.deepStrictEqual(cropByDrag({ dir: 'n', dy: -9999, rect, bounds }), { x: 100, y: 0, w: 200, h: 150 })
  assert.deepStrictEqual(cropByDrag({ dir: 'w', dx: -9999, rect, bounds }), { x: 0, y: 50, w: 300, h: 100 })
  assert.deepStrictEqual(cropByDrag({ dir: 's', dy: 9999, rect, bounds }), { x: 100, y: 50, w: 200, h: 250 })
})

test('裁剪：保留区不能被拖到小于最小尺寸', () => {
  const rect = { x: 0, y: 0, w: 500, h: 300 }
  const bounds = { w: 500, h: 300 }
  const r = cropByDrag({ dir: 'e', dx: -9999, rect, bounds })
  assert.strictEqual(r.w, MIN_CROP)
  const r2 = cropByDrag({ dir: 'nw', dx: 9999, dy: 9999, rect, bounds })
  assert.strictEqual(r2.w, MIN_CROP)
  assert.strictEqual(r2.h, MIN_CROP)
})

test('裁剪：拖角同时改两条边', () => {
  const rect = { x: 0, y: 0, w: 500, h: 300 }
  const bounds = { w: 500, h: 300 }
  assert.deepStrictEqual(cropByDrag({ dir: 'nw', dx: 50, dy: 30, rect, bounds }), { x: 50, y: 30, w: 450, h: 270 })
  assert.deepStrictEqual(cropByDrag({ dir: 'se', dx: -50, dy: -30, rect, bounds }), { x: 0, y: 0, w: 450, h: 270 })
})

test('裁剪：自由拉伸过的图横纵比例不同时，两边各按各的换算', () => {
  const rect = { x: 0, y: 0, w: 200, h: 100 }
  const bounds = { w: 200, h: 100 }
  // 横向 0.5（屏幕 50px = 原图 100px）、纵向 2（屏幕 50px = 原图 25px）
  assert.deepStrictEqual(cropByDrag({ dir: 'w', dx: 50, rect, bounds, scale: 0.5, scaleY: 2 }), { x: 100, y: 0, w: 100, h: 100 })
  assert.deepStrictEqual(cropByDrag({ dir: 'n', dy: 50, rect, bounds, scale: 0.5, scaleY: 2 }), { x: 0, y: 25, w: 200, h: 75 })
  // 不给 scaleY 时跟 scale 走，老行为不变（这里纵向也按 0.5 换算：25px → 原图 50px）
  assert.deepStrictEqual(cropByDrag({ dir: 'w', dx: 50, rect, bounds, scale: 0.5 }), { x: 100, y: 0, w: 100, h: 100 })
  assert.deepStrictEqual(cropByDrag({ dir: 'n', dy: 25, rect, bounds, scale: 0.5 }), { x: 0, y: 50, w: 200, h: 50 })
  // 脏数据（0/NaN/负数）退回按横向比例算，不炸
  assert.deepStrictEqual(cropByDrag({ dir: 'n', dy: 25, rect, bounds, scale: 0.5, scaleY: 0 }), { x: 0, y: 50, w: 200, h: 50 })
})

test('裁剪：结果一律是整数，且始终在边界内', () => {
  const rect = { x: 1, y: 2, w: 333, h: 177 }
  const bounds = { w: 336, h: 200 }
  for (const dir of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
    for (const [dx, dy] of [[0, 0], [7.4, -3.2], [-111.9, 88.8], [1e4, 1e4], [-1e4, -1e4]]) {
      const r = cropByDrag({ dir, dx, dy, rect, bounds, scale: 0.37 })
      for (const v of [r.x, r.y, r.w, r.h]) assert.strictEqual(Number.isInteger(v), true)
      assert.ok(r.x >= 0 && r.y >= 0, '左上不越界')
      assert.ok(r.x + r.w <= bounds.w, '右不越界')
      assert.ok(r.y + r.h <= bounds.h, '下不越界')
      assert.ok(r.w >= MIN_CROP && r.h >= MIN_CROP, '不小于最小尺寸')
    }
  }
})

test('裁剪参数序列化：只在合法时解析出来', () => {
  assert.deepStrictEqual(parseCrop('10,20,300,400'), { x: 10, y: 20, w: 300, h: 400 })
  assert.deepStrictEqual(parseCrop('0,0,1,1'), { x: 0, y: 0, w: 1, h: 1 })
  assert.strictEqual(parseCrop(''), null)
  assert.strictEqual(parseCrop(null), null)
  assert.strictEqual(parseCrop('a,b,c,d'), null)
  assert.strictEqual(parseCrop('1,2,3'), null)
  assert.strictEqual(parseCrop('1,2,0,4'), null) // 宽 0 不合法
  assert.strictEqual(parseCrop('-1,0,5,5'), null) // 负坐标不合法
  assert.strictEqual(parseCrop('1.5,2,5,5'), null) // 非整数不合法
  assert.deepStrictEqual(parseCrop(' 7,8,9,10 '), { x: 7, y: 8, w: 9, h: 10 }) // 前后空格容忍
})

test('裁剪参数序列化：格式固定为 x,y,w,h', () => {
  assert.strictEqual(formatCrop({ x: 1, y: 2, w: 3, h: 4 }), '1,2,3,4')
  assert.deepStrictEqual(parseCrop(formatCrop({ x: 0, y: 9, w: 20, h: 30 })), { x: 0, y: 9, w: 20, h: 30 })
})

test('裁剪后显示尺寸按比例收缩（Word 的行为：缩放比例不变）', () => {
  assert.strictEqual(scaleByCrop(300, 600, 300), 150)
  assert.strictEqual(scaleByCrop(300, 600, 900), 450)
  assert.strictEqual(scaleByCrop(300, 600, 10), MIN_DISPLAY) // 缩到太小就保底
  assert.strictEqual(scaleByCrop(300, 0, 100), 300) // 脏数据不炸
  assert.strictEqual(scaleByCrop(300, 600, 0), 300) // 脏数据不炸
})

test('data URL 的 MIME 解析：外链/空值一律 null', () => {
  assert.strictEqual(dataUrlMime('data:image/png;base64,AAAA'), 'image/png')
  assert.strictEqual(dataUrlMime('DATA:IMAGE/JPEG;base64,AAAA'), 'image/jpeg')
  assert.strictEqual(dataUrlMime('https://example.com/a.png'), null)
  assert.strictEqual(dataUrlMime(''), null)
  assert.strictEqual(dataUrlMime(null), null)
})

test('裁剪可行性：内嵌图可裁、外链图明确拒绝、有损/变位图的给提示', () => {
  const png = cropPlan('data:image/png;base64,AAAA')
  assert.strictEqual(png.ok, true)
  assert.strictEqual(png.mime, 'image/png')
  assert.strictEqual(png.warn, '')

  assert.strictEqual(cropPlan('data:image/jpeg;base64,AAAA').mime, 'image/jpeg')
  assert.strictEqual(cropPlan('data:image/webp;base64,AAAA').mime, 'image/webp')

  const gif = cropPlan('data:image/gif;base64,AAAA')
  assert.strictEqual(gif.ok, true)
  assert.strictEqual(gif.mime, 'image/png') // 裁完只能是静态图
  assert.ok(gif.warn.includes('第一帧'))

  const svg = cropPlan('data:image/svg+xml;base64,AAAA')
  assert.strictEqual(svg.mime, 'image/png')
  assert.ok(svg.warn.includes('位图'))

  const bmp = cropPlan('data:image/bmp;base64,AAAA')
  assert.strictEqual(bmp.ok, true)
  assert.strictEqual(bmp.mime, 'image/png') // 浏览器不能编码 bmp，转 PNG

  const remote = cropPlan('https://example.com/a.png')
  assert.strictEqual(remote.ok, false)
  assert.ok(remote.reason.length > 0)

  assert.strictEqual(cropPlan('').ok, false)
})

test('脏数据防护：越界/过小的裁剪矩形会被拉回原图范围内', () => {
  assert.deepStrictEqual(normalizeCrop({ x: 0, y: 0, w: 100, h: 100 }, 100, 100), { x: 0, y: 0, w: 100, h: 100 })
  assert.deepStrictEqual(normalizeCrop({ x: 900, y: 900, w: 100, h: 100 }, 100, 100), { x: 84, y: 84, w: 16, h: 16 })
  assert.deepStrictEqual(normalizeCrop({ x: 50, y: 50, w: 999, h: 999 }, 100, 100), { x: 50, y: 50, w: 50, h: 50 })
  assert.deepStrictEqual(normalizeCrop({ x: 0, y: 0, w: 1, h: 1 }, 100, 100), { x: 0, y: 0, w: 16, h: 16 })
  assert.deepStrictEqual(normalizeCrop(null, 80, 60), { x: 0, y: 0, w: 80, h: 60 })
  assert.deepStrictEqual(normalizeCrop({ x: NaN, y: 0, w: 5, h: 5 }, 80, 60), { x: 0, y: 0, w: 80, h: 60 })
})

test('style 串读写：老格式原样往返，不认识的声明不丢', () => {
  assert.strictEqual(formatStyle(parseStyle('height:auto;aspect-ratio:1.5000')), 'height:auto;aspect-ratio:1.5000')
  assert.strictEqual(mergeStyle('height:auto;aspect-ratio:1.5', { 'aspect-ratio': '0.5' }), 'height:auto;aspect-ratio:0.5')
  assert.strictEqual(mergeStyle(null, { left: '10px', top: '20px' }), 'left:10px;top:20px')
  assert.strictEqual(mergeStyle('left:10px;top:20px;height:auto', { height: null }), 'left:10px;top:20px')
  assert.strictEqual(mergeStyle('left:10px;top:20px', { left: null, top: null }), '')
  assert.strictEqual(mergeStyle('', { 'aspect-ratio': '2' }), 'aspect-ratio:2')
  assert.strictEqual(mergeStyle('LEFT: 12px ; top:3px', { left: '15px' }), 'left:15px;top:3px')
  assert.strictEqual(styleValue('left:10px; top:20px', 'top'), '20px')
  assert.strictEqual(styleValue('height:auto', 'left'), null)
  assert.strictEqual(styleValue(null, 'left'), null)
  // 脏数据不炸
  assert.strictEqual(mergeStyle(';;bad;:x;  a : 1 ', { a: '2' }), 'a:2')
  assert.deepStrictEqual(parseStyle(null), [])
})
