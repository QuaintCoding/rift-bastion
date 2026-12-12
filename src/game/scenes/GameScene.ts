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
export const RENDER_SCALE = 2
const cyan = 0x52efff
const violet = 0xbe8cff
const boards = {
  alpha_sector: {
    key: 'map-alpha', color: 0x38e8ff, base: 0x091322, bgTint: 0xdff4ff, bgAlpha: 0.48,
    pathFill: 0x050e1d, padFill: 0x11233a, padStroke: 0x38bdf8, accentDim: 0x1b3654,
  },
  obsidian_spiral: {
    key: 'map-obsidian', color: 0xc084fc, base: 0x0e0a1a, bgTint: 0xe7d4ff, bgAlpha: 0.58,
    pathFill: 0x090614, padFill: 0x1c1433, padStroke: 0xa855f7, accentDim: 0x312154,
  },
  crimson_nexus: {
    key: 'map-crimson', color: 0xfb7185, base: 0x140a10, bgTint: 0xffccd5, bgAlpha: 0.46,
    pathFill: 0x0d0710, padFill: 0x24131c, padStroke: 0xf43f5e, accentDim: 0x441c2c,
  },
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
const cell = (p: Pointer) => ({ col: Math.floor(p.worldX / S), row: Math.floor(p.worldY / S) })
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
  private tileTooltip?: Phaser.GameObjects.Text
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
    this.cameras.main.setZoom(RENDER_SCALE).centerOn(GAME_WIDTH / 2, GAME_HEIGHT / 2)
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
    this.tileTooltip = undefined
    this.hover = this.sim = undefined
    this.lastShot = 0
  }

  private drawBoard(sim: GameSimulation) {
    this.cameras.main.setZoom(RENDER_SCALE).centerOn(GAME_WIDTH / 2, GAME_HEIGHT / 2)
    const theme = boards[sim.mapId]
    const { key: mapKey, color } = theme
    const path = sim.path
    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, theme.base)
    if (this.textures.exists(mapKey)) {
      this.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, mapKey)
        .setDisplaySize(GAME_WIDTH, GAME_HEIGHT)
        .setTint(theme.bgTint)
        .setAlpha(theme.bgAlpha)
    }

    const g = this.add.graphics()
    // Outer frame bevel & subtle grid seams
    g.lineStyle(1, color, 0.14)
    for (let x = 0; x <= GAME_WIDTH; x += S) g.lineBetween(x, 0, x, GAME_HEIGHT)
    for (let y = 0; y <= GAME_HEIGHT; y += S) g.lineBetween(0, y, GAME_WIDTH, y)

    // Buildable tactical mount pads on non-path, non-special cells
    const specialKeys = new Set(MAP_CONFIGS[sim.mapId].tacticalTiles.map(t => `${t.col},${t.row}`))
    for (let col = 0; col < GRID_COLS; col++) {
      for (let row = 0; row < GRID_ROWS; row++) {
        if (path.isPathCell(col, row) || specialKeys.has(`${col},${row}`)) continue
        const x = col * S, y = row * S
        g.fillStyle(theme.padFill, 0.52).fillRoundedRect(x + 3, y + 3, S - 6, S - 6, 5)
        g.lineStyle(1, theme.padStroke, 0.24).strokeRoundedRect(x + 3, y + 3, S - 6, S - 6, 5)
        // Top highlight and corner rivets for crisp depth
        g.lineStyle(1, 0xffffff, 0.08).lineBetween(x + 6, y + 4, x + S - 6, y + 4)
        g.fillStyle(theme.padStroke, 0.35)
        for (const [rx, ry] of [[x + 7, y + 7], [x + S - 7, y + 7], [x + 7, y + S - 7], [x + S - 7, y + S - 7]]) {
          g.fillCircle(rx, ry, 1.1)
        }
      }
    }

    // Multi-layer recessed trench path
    for (let i = 0; i <= path.totalLength; i++) {
      const p = path.samplePositionAtDistance(i)
      const x = p.x * S, y = p.y * S
      g.fillStyle(theme.pathFill, 0.92).fillRect(x - S / 2, y - S / 2, S, S)
      g.fillStyle(theme.accentDim, 0.26).fillRect(x - S / 2 + 5, y - S / 2 + 5, S - 10, S - 10)
      // Subtle transverse track seams
      g.lineStyle(1, color, 0.12).strokeRect(x - S / 2 + 2, y - S / 2 + 2, S - 4, S - 4)
    }

    // Continuous center conduit line along waypoints (subtle guide)
    const wps = MAP_CONFIGS[sim.mapId].waypoints
    if (wps.length > 1) {
      const conduitPts = wps.map(w => ({ x: (w.col + 0.5) * S, y: (w.row + 0.5) * S }))
      g.lineStyle(1.5, color, 0.14).strokePoints(conduitPts)
    }

    // Neon trench rails & metallic wall bevel along path outer edges + static directional chevrons
    for (let i = 0; i <= path.totalLength; i++) {
      const p = path.samplePositionAtDistance(i)
      const x = p.x * S, y = p.y * S
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        if (path.isPathCell(p.x - 0.5 + dx, p.y - 0.5 + dy)) continue
        const wx = x + dx * 26.5, wy = y + dy * 26.5
        g.lineStyle(6, 0x02060d, 0.85).lineBetween(wx - dy * 28, wy - dx * 28, wx + dy * 28, wy + dx * 28)
        const ax = x + dx * 25.5, ay = y + dy * 25.5
        g.lineStyle(6, color, 0.14).lineBetween(ax - dy * 28, ay - dx * 28, ax + dy * 28, ay + dx * 28)
        g.lineStyle(2, color, 0.88).lineBetween(ax - dy * 28, ay - dx * 28, ax + dy * 28, ay + dx * 28)
      }
      if (!i || i === path.totalLength) continue
      const next = path.samplePositionAtDistance(i + 1)
      const dx = next.x - p.x, dy = next.y - p.y
      g.lineStyle(2.4, color, 0.72)
      for (const sign of [-1, 1]) {
        g.lineBetween(x - 5 * dx + sign * 8 * dy, y - 5 * dy - sign * 8 * dx, x + 4 * dx, y + 4 * dy)
      }
    }

    // High-contrast tactical special tiles
    for (const { col, row, type } of MAP_CONFIGS[sim.mapId].tacticalTiles) {
      const x = col * S, y = row * S
      const cx = x + S / 2, cy = y + S / 2
      if (type === 'blocked') {
        g.fillStyle(0x02060f, 0.9).fillRoundedRect(x + 2, y + 3, S - 4, S - 4, 6)
        g.fillStyle(0x162033, 0.98).fillRoundedRect(x + 3, y + 2, S - 6, S - 6, 6)
        g.lineStyle(1.5, 0x64748b, 0.9).strokeRoundedRect(x + 3, y + 2, S - 6, S - 6, 6)
        g.lineStyle(1, 0x94a3b8, 0.45).lineBetween(x + 7, y + 4, x + S - 7, y + 4)
        for (let i = -2; i <= 2; i++) {
          const offset = i * 11
          const a = Math.max(0, offset), b = Math.max(0, -offset)
          g.lineStyle(4.5, i % 2 ? 0xf43f5e : 0x475569, i % 2 ? 0.65 : 0.55)
            .lineBetween(x + 9 + a, y + S - 9 - b, x + S - 9 - b, y + 9 + a)
        }
        // Center prohibition emblem
        g.fillStyle(0x0b1220, 0.95).fillCircle(cx, cy, 11)
        g.lineStyle(2.2, 0xfb7185, 0.95).strokeCircle(cx, cy, 9.5)
        g.lineStyle(2.2, 0xfb7185, 0.95).lineBetween(cx - 6, cy + 6, cx + 6, cy - 6)
        for (const [rx, ry] of [[x + 7, y + 6], [x + S - 7, y + 6], [x + 7, y + S - 7], [x + S - 7, y + S - 7]]) {
          g.fillStyle(0x94a3b8, 0.85).fillCircle(rx, ry, 1.4)
        }
        continue
      }

      const isRange = type === 'range_boost'
      const neon = isRange ? 0x22d3ee : 0xfbbf24
      const padBg = isRange ? 0x072638 : 0x2a1b05
      const pillBg = isRange ? 0x031322 : 0x1a1003
      const labelColor = isRange ? '#7df9ff' : '#fde68a'

      // Clean static tactical tile with crisp contrast
      g.fillStyle(padBg, 0.92).fillRoundedRect(x + 3, y + 3, S - 6, S - 6, 6)
      g.lineStyle(2, neon, 0.92).strokeRoundedRect(x + 3, y + 3, S - 6, S - 6, 6)

      const symY = cy - 8
      if (isRange) {
        // Clean single-ring reticle emblem
        g.lineStyle(1.6, neon, 0.92).strokeCircle(cx, symY, 8.5)
        g.lineStyle(1.4, 0xffffff, 0.85)
          .lineBetween(cx - 12, symY, cx - 5.5, symY)
          .lineBetween(cx + 5.5, symY, cx + 12, symY)
          .lineBetween(cx, symY - 12, cx, symY - 5.5)
          .lineBetween(cx, symY + 5.5, cx, symY + 12)
        g.fillStyle(0xffffff, 1).fillCircle(cx, symY, 2)
      } else {
        // Clean high-contrast lightning bolt emblem
        g.fillStyle(0xfef08a, 1).fillPoints([
          { x: cx + 2, y: symY - 10 },
          { x: cx - 6, y: symY + 1 },
          { x: cx, y: symY + 1 },
          { x: cx - 2, y: symY + 10 },
          { x: cx + 7, y: symY - 1 },
          { x: cx + 1, y: symY - 1 },
        ], true)
      }

      // Clean static Korean stat badge
      g.fillStyle(pillBg, 0.95).fillRoundedRect(x + 3, y + S - 17, S - 6, 13.5, 4)
      g.lineStyle(1, neon, 0.82).strokeRoundedRect(x + 3, y + S - 17, S - 6, 13.5, 4)
      this.add.text(cx, y + S - 10.2, isRange ? '사거리+20%' : '공속+20%', {
        font: 'bold 8.5px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
        color: labelColor,
        resolution: 4,
      }).setOrigin(0.5)
    }

    for (const start of [true, false]) {
      const point = path.samplePositionAtDistance(start ? 0 : path.totalLength)
      const key = start ? 'prop-rift' : 'prop-core'
      const size = start ? 60 : 62
      const x = point.x * S, y = point.y * S
      const ringColor = start ? violet : cyan
      g.fillStyle(ringColor, 0.14).fillCircle(x, y, 27)
      g.lineStyle(1.5, ringColor, 0.7).strokeCircle(x, y, 26)
      if (!this.textures.exists(key)) {
        g.fillStyle(ringColor).fillCircle(x, y, 21)
        continue
      }
      const prop = this.add.image(x, y, key).setDisplaySize(size, size)
      if (!this.motion.matches) {
        this.tweens.add(start
          ? { targets: prop, rotation: Math.PI * 2, duration: 18000, repeat: -1 }
          : { targets: prop, scale: prop.scaleX * 1.07, duration: 1250, yoyo: true, repeat: -1 })
      }
    }
    this.under = this.add.graphics()
    this.over = this.add.graphics().setDepth(4)
    this.tileTooltip = this.add.text(0, 0, '', {
      font: 'bold 10px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
      color: '#f8fafc',
      backgroundColor: '#040c1ad9',
      padding: { x: 7, y: 3 },
      resolution: 4,
    }).setOrigin(0.5, 1).setDepth(7).setVisible(false)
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

    // Subtle static ring only when a tower is actively occupying a special buff tile
    for (const tile of MAP_CONFIGS[s.mapId].tacticalTiles) {
      if (tile.type === 'blocked' || !s.getTowerAt(tile.col, tile.row)) continue
      const cx = (tile.col + 0.5) * S, cy = (tile.row + 0.5) * S
      g.lineStyle(1.8, tile.type === 'range_boost' ? 0x22d3ee : 0xfbbf24, 0.55).strokeCircle(cx, cy, 24)
    }

    const hover = this.hover
    const build = this.hud.build
    const pending = this.hud.pendingBuildCell
    const preview = pending ?? hover
    if (preview && build) {
      const { col, row } = preview
      const valid = s.canPlaceTower(col, row, build).ok
      const tile = getTacticalTile(s.mapId, col, row)
      const color = valid ? (pending ? 0x10b981 : tile?.type === 'speed_boost' ? 0xfbbf24 : cyan) : 0xff6174
      const boostedRange = tile?.type === 'range_boost'
      const radius = TOWER_CONFIGS[build].range * (boostedRange ? 1.2 : 1) * S
      g.fillStyle(color, 0.28).fillRoundedRect(col * S + 2, row * S + 2, S - 4, S - 4, 5)
      g.lineStyle(2, color, 0.95).strokeCircle((col + 0.5) * S, (row + 0.5) * S, radius)
      if (pending) {
        front.lineStyle(4, color)
        for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
          const x = (col + 0.5) * S + dx * (S / 2 - 2), y = (row + 0.5) * S + dy * (S / 2 - 2)
          front.lineBetween(x, y, x - dx * 14, y).lineBetween(x, y, x, y - dy * 14)
        }
      }
    }

    // Hover feedback & crisp tooltip for special tiles
    const hoverTile = preview ? getTacticalTile(s.mapId, preview.col, preview.row) : undefined
    if (hoverTile && this.tileTooltip) {
      const hx = hoverTile.col * S, hy = hoverTile.row * S
      const tipColor = hoverTile.type === 'range_boost' ? 0x22d3ee
        : hoverTile.type === 'speed_boost' ? 0xfbbf24 : 0xf43f5e
      front.lineStyle(2.5, tipColor, 0.95).strokeRoundedRect(hx + 2, hy + 1, S - 4, S - 4, 7)
      const tipText = hoverTile.type === 'range_boost' ? '고지대 · 사거리 +20%'
        : hoverTile.type === 'speed_boost' ? '과충전 · 공속 +20%' : '강화 격벽 · 건설 불가'
      const tipX = Phaser.Math.Clamp(hx + S / 2, 72, GAME_WIDTH - 72)
      const tipY = hy < 26 ? hy + S + 18 : hy - 3
      this.tileTooltip
        .setText(tipText)
        .setColor(hoverTile.type === 'range_boost' ? '#7df9ff' : hoverTile.type === 'speed_boost' ? '#fde68a' : '#fda4af')
        .setOrigin(0.5, hy < 26 ? 0 : 1)
        .setPosition(tipX, tipY)
        .setVisible(true)
    } else if (this.tileTooltip?.visible) {
      this.tileTooltip.setVisible(false)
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
          g.lineStyle(2,violet,.55).strokeCircle(x,y,(t.typeId === 'orbital_beacon' ? 2.6 : 2.2)*S)
        }
      }
      const angle = t.typeId === 'cryo_emitter' && !this.motion.matches ? time * 0.00035 : t.angle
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
        front.lineStyle(2.5,0xfb923c,.75).strokeCircle(x,y,size*.44)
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
      front.lineStyle(2.5,0xf43f5e,.45).strokeRect(2,2,GAME_WIDTH-4,GAME_HEIGHT-4)
    }
  }

  private burst(x: number,y: number,radius: number,color: number,duration: number) {
    const ring = this.add.circle(x,y,radius,color,.04).setStrokeStyle(2,color).setDepth(5)
    if (!this.motion.matches) ring.setScale(.2)
    this.tweens.add({ targets: ring, scale: 1, alpha: 0, duration, onComplete: () => ring.destroy() })
  }

  private pulse(id: SkillId) {
    if (!this.sim) return
    const path = this.sim.path
    const core = path.samplePositionAtDistance(path.totalLength)
    if (id === 'emp_overload') this.burst(448,280,540,violet,700)
    else this.burst(core.x*S,core.y*S,108,cyan,600)
  }

  private beam(points: WorldPoint[], color: number, width: number, core: number, duration: number) {
    const beam = this.add.graphics().setDepth(5)
    beam.lineStyle(width,color,.75).strokePoints(points)
    beam.lineStyle(1.5,core).strokePoints(points)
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
      targets: text, y: y - (this.motion.matches ? 0 : 22), alpha: 0, duration: 520,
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
        this.burst(x,y,30,0x38bdf8,220)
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
        this.beam(bolt,0xa855f7,3.5,0xe0f2fe,140)
      }
      if (hit.towerTypeId === 'railgun') {
        const points = [{ x: hit.sourceX*S, y: hit.sourceY*S }, { x, y }]
        for (const p of hit.piercePoints ?? []) points.push({ x: p.x*S, y: p.y*S })
        this.beam(points,0x38bdf8,4,0xffffff,150)
      } else if (hit.towerTypeId === 'orbital_beacon') {
        this.beam([{ x, y: 0 }, { x, y }],0xfde047,5,0xffffff,150)
      }
      if (this.popups.size < 12 && (hit.isCritOrBonus || hit.damage >= 35 || hit.splashRadius > 0)) {
        const bonus = hit.isCritOrBonus
        this.popup(x,y-12,String(Math.round(hit.damage)),bonus ? 13 : 11,bonus ? '#fde047' : '#ffffff')
      }
      if (hit.splashRadius > 0) {
        this.burst(x,y,hit.splashRadius*S,color,200)
      }
    }
    const kills = s.consumeKillEvents()
    if (kills.length) sound.playKill()
    for (const kill of kills) {
      if (this.popups.size >= 16) break
      this.popup(kill.x*S,kill.y*S+10,'+' + kill.rewardGold + 'G',13,'#ffdc74')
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
