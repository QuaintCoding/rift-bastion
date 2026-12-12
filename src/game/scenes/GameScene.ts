import Phaser from 'phaser'
import { CELL_SIZE as S, GRID_COLS, GRID_ROWS } from '../config/constants'
import { getTacticalTile, MAP_CONFIGS } from '../config/mapConfig'
import { TOWER_CONFIGS, TOWER_IDS, type TowerTypeId } from '../config/towerConfig'
import type { EnemyTypeId } from '../config/enemyConfig'
import type { GameSimulation } from '../core/simulation'
import type { GridCoord, SkillId, WorldPoint } from '../core/types'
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
  arc_tesla: 60, orbital_beacon: 62,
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
  private sparePopups: Phaser.GameObjects.Text[] = []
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
      this.hud.boardTap(col,row,Boolean(p.wasTouch))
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
    // Destroy text textures too. DisplayList.removeAll only detaches objects.
    for (const child of this.children.getChildren().slice()) child.destroy()
    this.towerSprites.clear()
    this.enemySprites.clear()
    this.popups.clear()
    this.sparePopups.length = 0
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
    for (const { col, row, type } of MAP_CONFIGS[sim.mapId].tacticalTiles) {
      const x = col*S, y = row*S
      if (type === 'blocked') {
        g.fillStyle(0x0f172a,.96).fillRoundedRect(x+3,y+3,S-6,S-6,6)
        g.lineStyle(2,0x64748b).strokeRoundedRect(x+3,y+3,S-6,S-6,6)
        for (let i = -2; i <= 2; i++) {
          const offset = i*12
          const a = Math.max(0,offset), b = Math.max(0,-offset)
          g.lineStyle(5,i % 2 ? 0xf43f5e : 0x64748b,.55)
            .lineBetween(x+10+a,y+S-10-b,x+S-10-b,y+10+a)
        }
        continue
      }
      const range = type === 'range_boost'
      const tint = range ? 0x22d3ee : 0xf59e0b
      g.fillStyle(tint,.16).fillRoundedRect(x+3,y+3,S-6,S-6,6)
      g.lineStyle(2,tint,.9).strokeRoundedRect(x+3,y+3,S-6,S-6,6)
      g.fillStyle(0x061123,.9).fillRoundedRect(x+S/2-17,y+S/2-8,34,16,4)
      this.add.text(x+S/2,y+S/2,range ? 'RNG+' : 'SPD+',{
        font: 'bold 10px monospace', color: range ? '#22d3ee' : '#f59e0b', resolution: 2,
      }).setOrigin(.5)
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
    const pending = this.hud.pendingBuildCell
    const preview = pending ?? hover
    if (preview && build) {
      const { col,row } = preview
      const color = s.canPlaceTower(col,row,build).ok ? (pending ? 0x10b981 : cyan) : 0xff6174
      const boosted = getTacticalTile(s.mapId,col,row)?.type === 'range_boost'
      const radius = TOWER_CONFIGS[build].range * (boosted ? 1.2 : 1) * S
      g.fillStyle(color,.27).fillRect(col*S,row*S,S,S)
      g.lineStyle(2,color).strokeCircle((col+.5)*S,(row+.5)*S,radius)
      if (pending) {
        front.lineStyle(4,color)
        for (const dx of [-1,1]) for (const dy of [-1,1]) {
          const x = (col+.5)*S + dx*(S/2-2), y = (row+.5)*S + dy*(S/2-2)
          front.lineBetween(x,y,x-dx*14,y).lineBetween(x,y,x,y-dy*14)
        }
      }
    }
    this.prune(this.towerSprites,s.towers)
    this.prune(this.enemySprites,s.enemies)
    for (const t of s.towers) {
      const x = t.x*S, y = t.y*S
      if (t.id === this.hud.selectedId || (!build && hover?.col === t.col && hover.row === t.row)) {
        g.fillStyle(cyan,.1).fillCircle(x,y,t.effectiveRange*S)
        g.lineStyle(2,cyan,.9).strokeCircle(x,y,t.effectiveRange*S).strokeCircle(x,y,26)
        if (t.id === this.hud.selectedId && t.branch === 'B' &&
            (t.typeId === 'pulse_cannon' || t.typeId === 'orbital_beacon')) {
          g.lineStyle(2,violet,.55).strokeCircle(x,y,(t.typeId === 'orbital_beacon' ? 2.4 : 2.2)*S)
        }
      }
      const angle = t.typeId === 'cryo_emitter' && !this.motion.matches ? time*.00035 : t.angle
      this.sprite(this.towerSprites,t.id,'tower-'+t.typeId,towerSize[t.typeId],x,y,angle)
      if (t.level > 1) {
        front.fillStyle(0x051020).fillRoundedRect(x-14,y+14,28,11,3)
        front.fillStyle(t.branch === 'A' ? accent(t.typeId) : t.branch === 'B' ? violet : 0xffde75)
        for (let i=0; i<t.level; i++) front.fillRect(x-4*t.level+1+i*8,y+17,6,5)
      }
      if (t.jammedRemainingSec > 0) {
        const alpha = this.motion.matches ? 1 : .78 + .22*Math.sin(time*.026)
        front.lineStyle(3,0xf43f5e,alpha).strokeCircle(x,y,25)
        for (const width of [6,2]) {
          front.lineStyle(width,width === 6 ? 0xf43f5e : 0xfbbf24,alpha)
            .lineBetween(x-12,y-12,x+12,y+12).lineBetween(x+12,y-12,x-12,y+12)
        }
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
      if (e.burnRemainingSec > 0) {
        g.fillStyle(0xa855f7,.4).fillCircle(x,y,size*.6)
        front.lineStyle(5,0xfb923c,.65).strokeCircle(x,y,size*.41)
      }
      if (e.vulnerableRemainingSec > 0) {
        const v = y + size*.47
        front.fillStyle(0x271607).fillRect(x-4,v-4,8,8)
        front.lineStyle(2,0xf59e0b).beginPath().moveTo(x,v-6)
          .lineTo(x+6,v).lineTo(x,v+6).lineTo(x-6,v).closePath().strokePath()
      }
      if (e.slowRemainingSec > 0) front.lineStyle(3,0x92edff,.95).strokeCircle(x,y,size*.5)
      const left = Phaser.Math.Clamp(x-size/2,2,GAME_WIDTH-size-2)
      const top = Math.max(e.shield > 0 ? 7 : 2,y-size/2-7)
      if (e.shield > 0) {
        front.lineStyle(3,0x38bdf8,.55).strokeCircle(x,y,size*.58)
        front.fillStyle(0x02060f).fillRect(left-2,top-7,size+4,6)
        front.fillStyle(0x38bdf8).fillRect(left,top-5,size*e.shield/e.maxShield,3)
      }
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
      } else if (p.towerTypeId === 'orbital_beacon') {
        const x = p.x*S, y = p.y*S
        const dx = x-p.sourceX*S, dy = y-p.sourceY*S
        const fraction = 26 / Math.max(26,Math.hypot(dx,dy))
        const tailX = x-dx*fraction, tailY = y-dy*fraction
        front.lineStyle(10,0xf59e0b,.3).lineBetween(tailX,tailY,x,y)
        front.lineStyle(4,0xf59e0b).lineBetween(tailX,tailY,x,y)
        front.lineStyle(2,0xffffff).lineBetween(tailX,tailY,x,y)
      }
      front.fillStyle(color).fillCircle(p.x*S,p.y*S,6).fillStyle(0xffffff).fillCircle(p.x*S,p.y*S,3)
    }
    if (s.riftSurgeActive) {
      front.lineStyle(3,0xf43f5e,.35 + .2*Math.sin(time*.01)).strokeRect(2,2,GAME_WIDTH-4,GAME_HEIGHT-4)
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

  private beam(points: WorldPoint[], color: number, width: number, core: number, duration: number) {
    const beam = this.add.graphics().setDepth(5)
    beam.lineStyle(width,color,.8).strokePoints(points)
    beam.lineStyle(2,core).strokePoints(points)
    this.tweens.add({ targets: beam, alpha: 0, duration, onComplete: () => beam.destroy() })
  }

  private popup(x: number, y: number, label: string, size: number, color: string) {
    const text = this.sparePopups.pop() ?? this.add.text(0,0,'',{
      stroke: '#030813', strokeThickness: 3, resolution: 2,
    }).setOrigin(.5).setDepth(6)
    text.setFont('bold ' + size + 'px monospace').setColor(color).setText(label)
      .setPosition(x,y).setAlpha(1).setVisible(true)
    this.popups.add(text)
    this.tweens.add({
      targets: text, y: y - (this.motion.matches ? 0 : 32), alpha: 0, duration: 650,
      onComplete: () => {
        this.popups.delete(text)
        this.sparePopups.push(text.setVisible(false))
      },
    })
  }

  private effects(s: GameSimulation, time: number) {
    for (const hit of s.consumeHitEvents()) {
      sound.playHit(hit.towerTypeId)
      const x = hit.x*S, y = hit.y*S
      const color = accent(hit.towerTypeId)
      if (hit.shieldBroken) {
        sound.playShieldBreak()
        this.burst(x,y,34,0x38bdf8,280)
      }
      if (hit.chainPoints?.length) {
        const bolt = [{ x, y }]
        for (const point of hit.chainPoints) {
          const start = bolt[bolt.length-1]
          const dx = point.x*S-start.x, dy = point.y*S-start.y
          const length = Math.hypot(dx,dy)
          const steps = Math.ceil(length/12)
          for (let i = 1; i < steps; i++) {
            const offset = (i % 2 ? 1 : -1)*(5 + 2*Math.sin(time+i))/length
            bolt.push({ x: start.x+dx*i/steps-dy*offset, y: start.y+dy*i/steps+dx*offset })
          }
          bolt.push({ x: point.x*S, y: point.y*S })
        }
        this.beam(bolt,0xa855f7,5,0xe0f2fe,180)
      }
      if (hit.towerTypeId === 'railgun') {
        const points = [{ x: hit.sourceX*S, y: hit.sourceY*S }, { x, y }]
        for (const p of hit.piercePoints ?? []) points.push({ x: p.x*S, y: p.y*S })
        this.beam(points,0x38bdf8,6,0xffffff,180)
      } else if (hit.towerTypeId === 'orbital_beacon') {
        this.beam([{ x, y: 0 }, { x, y }],0xfde047,10,0xffffff,220)
      }
      if (this.popups.size < 28) {
        const bonus = hit.isCritOrBonus
        this.popup(x,y-12,String(Math.round(hit.damage)),bonus ? 16 : 13,bonus ? '#fde047' : '#ffffff')
      }
      this.burst(x,y,hit.splashRadius*S || (hit.slowed ? 32 : 14),hit.slowed ? 0xb7faff : color,240)
    }
    const kills = s.consumeKillEvents()
    if (kills.length) sound.playKill()
    for (const kill of kills) {
      if (this.popups.size >= 34) break
      this.popup(kill.x*S,kill.y*S+10,'+' + kill.rewardGold + 'G',18,'#ffdc74')
    }
    for (const phase of s.consumeBossPhaseEvents()) {
      sound.playBossPhase()
      this.burst(phase.x*S,phase.y*S,180,0xf43f5e,520)
      if (!this.motion.matches) this.cameras.main.shake(260,.006)
    }
    for (const pulse of s.consumeSupportEvents()) {
      this.burst(pulse.x*S,pulse.y*S,1.8*S,0x10b981,320)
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
    this.effects(s,time)
  }
}
