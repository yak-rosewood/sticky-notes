import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    build: {
      commonjsOptions: {
        include: [/node_modules/, /src\/main/]
      }
    }
  },
  preload: {},
  renderer: {}
})
