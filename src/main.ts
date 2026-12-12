/// <reference types="vite/client" />
import './styles/main.css'
import Phaser from 'phaser'
import { GameScene, GAME_WIDTH, GAME_HEIGHT, RENDER_SCALE } from './game/scenes/GameScene'
import { HudController } from './game/ui/HudController'

declare global {
  interface Window {
    __RIFT_BASTION__?: HudController['api']
  }
}

const hud = new HudController()
if (import.meta.env.DEV) window.__RIFT_BASTION__ = hud.api

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'phaser-root',
  width: GAME_WIDTH * RENDER_SCALE,
  height: GAME_HEIGHT * RENDER_SCALE,
  transparent: false,
  backgroundColor: '#070b14',
  render: { antialias: true, pixelArt: false, roundPixels: false },
  fps: { smoothStep: false },
  audio: { noAudio: true },
  input: { keyboard: false },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    expandParent: false,
  },
  callbacks: { preBoot: game => game.registry.set('hud', hud) },
  scene: [GameScene],
})

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
