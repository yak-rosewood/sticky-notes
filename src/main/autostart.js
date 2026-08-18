const { app } = require('electron')

module.exports = {
  get() {
    return app.getLoginItemSettings().openAtLogin
  },
  set(enabled) {
    app.setLoginItemSettings({ openAtLogin: enabled })
  }
}
