import { Tray, Menu, app } from 'electron'
import createIcon from './icon.js'

export function createTray(wm, autostart) {
  const tray = new Tray(createIcon())
  tray.setToolTip('桌面便签')

  const build = () => Menu.buildFromTemplate([
    { label: '便签管理…', click: () => wm.showManager() },
    { label: '新建便签', click: () => wm.create() },
    { label: '显示全部', click: () => wm.showAll() },
    { label: '全部收起', click: () => wm.collapseAll() },
    { type: 'separator' },
    {
      label: '开机自启',
      type: 'checkbox',
      checked: autostart.get(),
      click: (item) => autostart.set(item.checked)
    },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() }
  ])

  // 单击托盘图标 → 打开便签管理面板（不做“全部直接弹出”）
  tray.on('click', () => wm.showManager())
  // 右键 → 弹出快捷菜单
  tray.on('right-click', () => tray.popUpContextMenu(build()))
  return tray
}
