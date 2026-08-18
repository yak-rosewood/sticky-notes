import { Tray, Menu, app } from 'electron'
import createIcon from './icon.js'

export function createTray(wm, autostart) {
  const tray = new Tray(createIcon())
  tray.setToolTip('桌面便签')

  const menu = () => Menu.buildFromTemplate([
    { label: '新建便签', click: () => wm.create() },
    { label: '显示全部', click: () => wm.showAll() },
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

  tray.setContextMenu(menu())
  tray.on('click', () => wm.showAll())
  return tray
}
