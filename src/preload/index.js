import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('sticky', {})
