import Phaser from 'phaser'
import { CELL_SIZE as S, GRID_COLS, GRID_ROWS } from '../config/constants'
import { TOWER_CONFIGS, TOWER_IDS, type TowerTypeId } from '../config/towerConfig'
import type { EnemyTypeId } from '../config/enemyConfig'
import type { GameSimulation } from '../core/simulation'
import type { GridCoord, SkillId } from '../core/types'
import { soundService as sound } from '../systems/sound'
import type { HudController } from '../ui/HudController'

export const GAME_WIDTH = GRID_COLS * S
export const GAME_HEIGHT = GRID_ROWS * S
const cyan = 0x52efff
const violet = 0xbe8cff
const boards = {
  alpha_sector: { key: 'map-alpha', color: cyan },
  obsidian_spiral: { key: 'map-obsidian', color: violet },
  crimson_nexus: { key: 'map-crimson', color: 0xfb7185 },
}
const towerSize: Record<TowerTypeId, number> = {
  pulse_cannon: 58, railgun: 72, cryo_emitter: 56, plasma_mortar: 62,
}
const enemySize: Record<EnemyTypeId, number> = {
  drone: 40, runner: 38, juggernaut: 48, elite: 54, rift_colossus: 84,
}
type Graphics = Phaser.GameObjects.Graphics
type Pool = Map<number,Phaser.GameObjects.Image>
type Pointer = Phaser.Input.Pointer
const cell = (p: Pointer) => ({ col: Math.floor(p.x / S), row: Math.floor(p.y / S) })
const accent = (id: TowerTypeId) => parseInt(TOWER_CONFIGS[id].accentColor.slice(1),16)

export class GameScene extends Phaser.Scene {
  private hud!: HudController
  private sim?: GameSimulation
  private towerSprites: Pool = new Map()
  private enemySprites: Pool = new Map()
  private popups = new Set<Phaser.GameObjects.Text>()
  private under!: Graphics
  private over!: Graphics
  private hover?: GridCoord
  private lastShot = 0
  private motion = matchMedia('(prefers-reduced-motion: reduce)')

  constructor() { super('GameScene') }

  preload() {
    for (const { key } of Object.values(boards)) this.load.image(key, '/assets/' + key + '.jpg')
    for (const key of [
      ...TOWER_IDS.map(id => 'tower-' + id),
      ...Object.keys(enemySize).map(id => 'enemy-' + id),
      'prop-rift','prop-core',
    ]) this.load.image(key, '/assets/' + key + '.png')
  }

  create() {
    this.hud = this.registry.get('hud')
    this.hud.onPulse = id => this.pulse(id)
    const resize = () => {
      if (this.hud.playing) this.scale.refresh()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(document.getElementById('phaser-root')!)
    const down = (p: Pointer) => {
      if (p.wasTouch) this.hover = undefined
      const { col,row } = cell(p)
      this.hud.boardTap(col,row)
    }
    const move = (p: Pointer) => { this.hover = p.wasTouch === false ? cell(p) : undefined }
    const leave = () => { this.hover = undefined }
    this.input.on('pointerdown',down).on('pointermove',move).on('gameout',leave)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      observer.disconnect()
      this.input.off('pointerdown',down).off('pointermove',move).off('gameout',leave)
      this.clearField()
      this.hud.dispose()
    })
  }

  private clearField() {
    this.tweens.killAll()
    this.children.removeAll(true)
    this.towerSprites.clear()
    this.enemySprites.clear()
    this.popups.clear()
    this.hover = this.sim = undefined
    this.lastShot = 0
  }

  private drawBoard(sim: GameSimulation) {
    const { key: mapKey, color } = boards[sim.mapId]
    const path = sim.path
    if (this.textures.exists(mapKey)) {
      this.add.image(448,280,mapKey).setDisplaySize(GAME_WIDTH,GAME_HEIGHT).setTint(0xbfcfe0)
    } else this.add.rectangle(448,280,GAME_WIDTH,GAME_HEIGHT,0x22354b)
    const g = this.add.graphics()
    g.lineStyle(1,0xbde9ff,.23)
    for (let x = 0; x <= GAME_WIDTH; x += S) g.lineBetween(x,0,x,GAME_HEIGHT)
    for (let y = 0; y <= GAME_HEIGHT; y += S) g.lineBetween(0,y,GAME_WIDTH,y)

    for (let i = 0; i <= path.totalLength; i++) {
      const p = path.samplePositionAtDistance(i)
      const x = p.x*S, y = p.y*S
      g.fillStyle(0x0b1628,.72).fillRect(x-28,y-28,S,S)
      for (const [dx,dy] of [[1,0],[0,1],[-1,0],[0,-1]]) {
        if (path.isPathCell(p.x-.5+dx,p.y-.5+dy)) continue
        const a = x + dx*26, b = y + dy*26
        for (const [width,opacity] of [[7,.16],[2,.86]]) {
          g.lineStyle(width,color,opacity).lineBetween(a-dy*28,b-dx*28,a+dy*28,b+dx*28)
        }
      }
      if (!i || i === path.totalLength) continue
      const next = path.samplePositionAtDistance(i+1)
      const dx = next.x-p.x, dy = next.y-p.y
      g.lineStyle(3,color,.8)
      for (const sign of [-1,1]) {
        g.lineBetween(x-5*dx+sign*8*dy,y-5*dy+sign*8*dx,x+4*dx,y+4*dy)
      }
    }
    for (const start of [true,false]) {
      const point = path.samplePositionAtDistance(start ? 0 : path.totalLength)
      const key = start ? 'prop-rift' : 'prop-core'
      const size = start ? 62 : 64
      const x = point.x*S, y = point.y*S
      if (!this.textures.exists(key)) {
        g.fillStyle(start ? violet : cyan).fillCircle(x,y,23)
        continue
      }
      const prop = this.add.image(x,y,key).setDisplaySize(size,size)
      if (!this.motion.matches) {
        this.tweens.add(start
          ? { targets: prop, rotation: Math.PI*2, duration: 18000, repeat: -1 }
          : { targets: prop, scale: prop.scaleX*1.07, duration: 1250, yoyo: true, repeat: -1 })
      }
    }
    this.under = this.add.graphics()
    this.over = this.add.graphics().setDepth(4)
  }

  private sprite(pool: Pool, id: number, key: string, size: number, x: number, y: number, angle: number) {
    let image = pool.get(id)
    if (!image) {
      const enemy = pool === this.enemySprites
      if (!this.textures.exists(key)) {
        this.under.fillStyle(enemy ? 0xff744f : cyan).fillCircle(x,y,size*.36)
        return
      }
      image = this.add.image(x,y,key).setDisplaySize(size,size).setDepth(enemy ? 2 : 1)
      pool.set(id,image)
      if (!enemy && !this.motion.matches) {
        const { scaleX, scaleY } = image
        image.setScale(scaleX * .78, scaleY * .78)
        this.tweens.add({ targets: image, scaleX, scaleY, duration: 140, ease: 'Back.easeOut' })
      }
    }
    return image.setPosition(x,y).setRotation(angle)
  }

  private prune(pool: Pool, entities: { id: number }[]) {
    for (const [id,image] of pool) {
      if (!entities.some(e => e.id === id)) {
        this.tweens.killTweensOf(image)
        image.destroy()
        pool.delete(id)
      }
    }
  }

  private drawField(s: GameSimulation, time: number) {
    const g = this.under.clear()
    const front = this.over.clear()
    const hover = this.hover
    const build = this.hud.build
    if (hover && build) {
      const { col,row } = hover
      const color = s.canPlaceTower(col,row,build).ok ? cyan : 0xff6174
      const radius = TOWER_CONFIGS[build].range*S
      g.fillStyle(color,.27).fillRect(col*S,row*S,S,S)
      g.lineStyle(2,color).strokeCircle((col+.5)*S,(row+.5)*S,radius)
    }
    this.prune(this.towerSprites,s.towers)
    this.prune(this.enemySprites,s.enemies)
    for (const t of s.towers) {
      const x = t.x*S, y = t.y*S
      if (t.id === this.hud.selectedId || (!build && hover?.col === t.col && hover.row === t.row)) {
        g.fillStyle(cyan,.1).fillCircle(x,y,t.range*S)
        g.lineStyle(2,cyan,.9).strokeCircle(x,y,t.range*S).strokeCircle(x,y,26)
      }
      const angle = t.typeId === 'cryo_emitter' && !this.motion.matches ? time*.00035 : t.angle
      this.sprite(this.towerSprites,t.id,'tower-'+t.typeId,towerSize[t.typeId],x,y,angle)
      if (t.level > 1) {
        front.fillStyle(0x051020).fillRoundedRect(x-14,y+14,28,11,3)
        for (let i=0; i<t.level; i++) front.fillStyle(0xffde75).fillRect(x-11+i*8,y+17,6,5)
      }
    }
    for (const e of s.enemies) {
      const x = e.x*S, y = e.y*S, size = enemySize[e.typeId]
      const next = s.path.samplePositionAtDistance(e.pathProgress+.24)
      const angle = Math.atan2(next.y-e.y,next.x-e.x)
      const sprite = this.sprite(this.enemySprites,e.id,'enemy-'+e.typeId,size,x,y,angle)
      if (sprite) {
        if (e.hp < (sprite.getData('hp') ?? e.maxHp)) {
          sprite.setTintFill(0xffffff).setData('flashUntil', time + 70)
        } else if (sprite.isTinted && time >= sprite.getData('flashUntil')) {
          sprite.clearTint()
        }
        sprite.setData('hp', e.hp)
      }
      if (e.slowRemainingSec > 0) front.lineStyle(3,0x92edff,.95).strokeCircle(x,y,size*.5)
      const left = Phaser.Math.Clamp(x-size/2,2,GAME_WIDTH-size-2)
      const top = Math.max(2,y-size/2-7)
      front.fillStyle(0x02060f).fillRect(left-2,top-2,size+4,8)
      front.fillStyle(size > 60 ? violet : 0xff795c).fillRect(left,top,size*e.hp/e.maxHp,4)
    }
    for (const p of s.projectiles) {
      if (p.id > this.lastShot) {
        this.lastShot = p.id
        sound.playShot(p.towerTypeId)
      }
      const color = accent(p.towerTypeId)
      if (p.towerTypeId === 'railgun') {
        front.lineStyle(3,color,.85).lineBetween(p.sourceX*S,p.sourceY*S,p.x*S,p.y*S)
      }
      front.fillStyle(color).fillCircle(p.x*S,p.y*S,6).fillStyle(0xffffff).fillCircle(p.x*S,p.y*S,3)
    }
  }

  private burst(x: number,y: number,radius: number,color: number,duration: number) {
    const ring = this.add.circle(x,y,radius,color,.06).setStrokeStyle(3,color).setDepth(5)
    if (!this.motion.matches) ring.setScale(.2)
    this.tweens.add({ targets: ring, scale: 1, alpha: 0, duration, onComplete: () => ring.destroy() })
  }

  private pulse(id: SkillId) {
    if (!this.sim) return
    const path = this.sim.path
    const core = path.samplePositionAtDistance(path.totalLength)
    if (id === 'emp_overload') this.burst(448,280,540,violet,800)
    else this.burst(core.x*S,core.y*S,108,cyan,700)
  }

  private effects(s: GameSimulation) {
    for (const hit of s.consumeHitEvents()) {
      sound.playHit(hit.towerTypeId)
      const x = hit.x*S, y = hit.y*S
      const color = accent(hit.towerTypeId)
      if (hit.towerTypeId === 'railgun') {
        const beam = this.add.graphics().setDepth(5)
        beam.lineStyle(6,color,.6).lineBetween(hit.sourceX*S,hit.sourceY*S,x,y)
        beam.lineStyle(2,0xffffff).lineBetween(hit.sourceX*S,hit.sourceY*S,x,y)
        this.tweens.add({ targets: beam, alpha: 0, duration: 180, onComplete: () => beam.destroy() })
      }
      this.burst(x,y,hit.splashRadius*S || (hit.slowed ? 32 : 14),hit.slowed ? 0xb7faff : color,240)
    }
    const kills = s.consumeKillEvents()
    if (kills.length) sound.playKill()
    for (const kill of kills) {
      if (this.popups.size >= 24) break
      const text = this.add.text(kill.x*S,kill.y*S-12,'+' + kill.rewardGold + 'G',{
        font: 'bold 18px monospace', color: '#ffdc74', stroke: '#030813', strokeThickness: 4,
      }).setOrigin(.5).setDepth(6)
      this.popups.add(text)
      this.tweens.add({
        targets: text, y: text.y - (this.motion.matches ? 0 : 32), alpha: 0, duration: 650,
        onComplete: () => { this.popups.delete(text); text.destroy() },
      })
    }
  }

  update(time: number, delta: number) {
    if (!this.hud.playing) {
      if (this.sim) this.clearField()
      return
    }
    const s = this.hud.sim
    if (s !== this.sim) {
      this.clearField()
      this.sim = s
      this.scale.refresh()
      this.drawBoard(s)
    }
    this.hud.tick(delta/1000)
    this.drawField(s,time)
    this.effects(s)
  }
}
