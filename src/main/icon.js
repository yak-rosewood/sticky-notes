const { nativeImage } = require('electron')

const BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAmElEQVR4nO3Uuw2AMAxF0VSszA4sxgwswALUfJQCKYoCxPazDSLFK5N7lCJhW8bdc6EBGkB6wdR3PoAYzvcfQCnORXzzBV4BSCHcs+s8+P0DMe4GOOMugDRuDsjjpoBS3AxwFTcB3MXVAU9xVUBNXA1QG1cBUOJwADUOBXDiMAA3DgFI4mKANC4CIOJsACrOAiDjZAA6HncAcTJxDJFt4lgAAAAASUVORK5CYII='

module.exports = function createIcon() {
  return nativeImage.createFromDataURL('data:image/png;base64,' + BASE64)
}
