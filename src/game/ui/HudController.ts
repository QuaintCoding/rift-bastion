import { CELL_SIZE, EMP_COST, GRID_COLS, GRID_ROWS, REPAIR_COST } from '../config/constants'
import { MAP_CONFIGS, MAP_IDS, type MapId } from '../config/mapConfig'
import { ENEMY_CONFIGS } from '../config/enemyConfig'
import {
  TOWER_CONFIGS, TOWER_IDS, getSellRefund, getTowerDamageForLevel, getUpgradeCost, type TowerTypeId,
} from '../config/towerConfig'
import { ALL_WAVES } from '../config/waveConfig'
import { GameSimulation } from '../core/simulation'
import type { SkillId } from '../core/types'
import { TITLE_SCENE } from '../scenes/BootScene'
import { prefsService, storageService } from '../systems/storage'
import { soundService as sound } from '../systems/sound'

const el = (id: string) => document.getElementById(id)!
const btn = (name: string) => el('btn-' + name) as HTMLButtonElement
function write(node: Element, value: string | number) {
  if (node.textContent !== String(value)) node.textContent = String(value)
}
function pressed(node: Element, active: boolean) {
  if (node.getAttribute('aria-pressed') !== String(active)) node.setAttribute('aria-pressed', String(active))
}
function haptic() {
  try { navigator.vibrate?.(10) } catch { /* Optional device feedback. */ }
}
const errors = {
  core_full: '코어 체력이 이미 최대입니다', not_in_wave: '웨이브 진행 중에만 사용 가능합니다',
  no_targets: '전장에 적이 없습니다', cooldown: '스킬 재사용 대기 중입니다',
  max_level: '최대 레벨입니다', not_found: '타워를 선택하세요',
  out_of_bounds: '맵 밖에는 설치할 수 없습니다', on_path: '경로 위에는 설치할 수 없습니다',
  occupied: '이미 타워가 설치된 위치입니다', insufficient_gold: '골드가 부족합니다',
  game_over: '게임이 종료되었습니다',
}
const modes = { first: '최선두', strongest: '고체력', weakest: '저체력', closest: '근접' }
const shortcuts: Record<string,string> = {
  Space: 'pause', KeyA: 'auto', KeyM: 'mute', KeyQ: 'emp', KeyE: 'repair',
  KeyT: 'targeting', KeyU: 'upgrade', KeyS: 'sell', Backspace: 'sell', Escape: 'deselect',
}
const mapCard = (id: MapId) => document.querySelector<HTMLButtonElement>(`[data-map="${id}"]`)!
const towerCard = (id: TowerTypeId) => document.querySelector<HTMLButtonElement>(`[data-tower="${id}"]`)!

export class HudController {
  private prefs = prefsService.load()
  private save = storageService.load()
  private dialog = el('result-modal') as HTMLDialogElement
  private listeners = new AbortController()
  private autoElapsed = 0
  private nextRefresh = 0
  private noticeUntil = 0
  private intelKey = ''
  sim = new GameSimulation({ mapId: this.prefs.selectedMapId })
  playing = false
  build: TowerTypeId | null = null
  selectedId: number | null = null
  onPulse?: (id: SkillId) => void

  readonly api = {
    activeScene: (): 'BootScene' | 'GameScene' => this.playing ? 'GameScene' : TITLE_SCENE,
    startGame: (id?: MapId) => this.startGame(id),
    selectMap: (id: MapId) => { if (!this.playing) this.selectMap(id) },
    getSelectedMapId: () => this.prefs.selectedMapId,
    getMapId: () => this.playing ? this.sim.mapId : this.prefs.selectedMapId,
    getSnapshot: () => this.sim.getSnapshot(),
    getBoardMetrics: () => ({ offsetX: 0, offsetY: 0, cellSize: CELL_SIZE, cols: GRID_COLS, rows: GRID_ROWS }),
    isBuildMode: () => !!this.build,
    getSelectedTowerId: () => this.selectedId,
    getStatusMessage: () => el('status-banner').textContent ?? '',
    isAutoWave: () => this.prefs.autoWave,
    getSaveData: () => structuredClone(this.save),
    getPrefsData: () => structuredClone(this.prefs),
  }

  constructor() {
    const { signal } = this.listeners
    const bind = (node: HTMLElement, action: () => void) => {
      node.addEventListener('click', () => {
        action()
        if (this.playing) this.refresh()
      }, { signal })
    }
    for (const id of MAP_IDS) {
      const card = mapCard(id)
      const points = MAP_CONFIGS[id].waypoints.map(p => [p.col,p.row].join(',')).join(' ')
      card.querySelector('polyline')!.setAttribute('points', points)
      bind(card, () => this.selectMap(id))
    }
    for (const id of TOWER_IDS) {
      const card = towerCard(id)
      const config = TOWER_CONFIGS[id]
      write(card.querySelector('b')!, config.nameKo)
      write(card.querySelector('span')!, config.cost + 'G')
      bind(card, () => {
        this.build = this.build === id ? null : id
        this.selectedId = null
        this.noticeUntil = 0
        if (this.build && this.sim.gold < config.cost) this.warn('insufficient_gold')
      })
    }
    bind(el('title-mute'), () => this.toggleMute())
    bind(btn('mute'), () => this.toggleMute())
    for (const name of ['start-game','restart','replay']) bind(btn(name), () => this.startGame())
    bind(btn('pause'), () => { this.sim.togglePause() })
    bind(btn('speed'), () => {
      const speed = this.sim.cycleSpeedMultiplier()
      this.prefs.speedMultiplier = speed
      prefsService.update(this.prefs)
      if (speed !== 3) {
        this.save.settings.preferredSpeed = speed
        storageService.save(this.save)
      }
    })
    bind(btn('auto'), () => {
      this.autoElapsed = 0
      this.prefs.autoWave = !this.prefs.autoWave
      prefsService.update(this.prefs)
    })
    bind(btn('targeting'), () => { if (this.selectedId) this.sim.cycleTowerTargeting(this.selectedId) })
    bind(btn('upgrade'), () => {
      if (!this.selectedId) return
      const result = this.sim.upgradeTower(this.selectedId)
      if (!result.ok) return this.warn(result.reason)
      this.noticeUntil = 0
      sound.playUpgrade()
      haptic()
    })
    bind(btn('sell'), () => {
      if (!this.selectedId) return
      const result = this.sim.sellTower(this.selectedId)
      if (!result.ok) return this.warn(result.reason)
      this.clearSelection()
      sound.playSell()
      this.notify(`판매 완료 +${result.refund}G`)
    })
    bind(btn('deselect'), () => this.clearSelection())
    bind(btn('emp'), () => this.skill('emp_overload'))
    bind(btn('repair'), () => this.skill('core_repair'))
    bind(btn('wave'), () => this.startWave())
    bind(btn('endless'), () => {
      if (this.sim.enableEndlessMode()) {
        this.closeDialog()
        this.autoElapsed = 0
        btn('wave').focus({ preventScroll: true })
      }
    })
    bind(btn('to-title'), () => {
      this.closeDialog()
      this.playing = false
      sound.dispose()
      el('game-shell').hidden = true
      el('title-screen').hidden = false
      this.renderTitle()
      mapCard(this.prefs.selectedMapId).focus({ preventScroll: true })
      window.scrollTo(0,0)
    })
    this.dialog.addEventListener('cancel', e => { e.preventDefault(); btn('to-title').click() }, { signal })
    window.addEventListener('keydown', event => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || this.dialog.open) return
      if (!this.playing) {
        if (event.code === 'KeyM') el('title-mute').click()
        if (['Space','Enter'].includes(event.code) && !(event.target instanceof HTMLButtonElement)) {
          event.preventDefault()
          this.startGame()
        }
        return
      }
      const type = TOWER_IDS.find(id => TOWER_CONFIGS[id].hotkey === event.key)
      const action = shortcuts[event.code]
      if (type) towerCard(type).click()
      if (action) {
        event.preventDefault()
        btn(action).click()
      }
    }, { signal })
    sound.setMuted(this.save.settings.muted)
    this.renderTitle()
    this.renderSound()
  }

  private selectMap(id: MapId) {
    if (!MAP_IDS.includes(id)) return
    this.prefs.selectedMapId = id
    prefsService.update(this.prefs)
    this.renderTitle()
  }

  private renderTitle() {
    for (const id of MAP_IDS) {
      const card = mapCard(id)
      const record = this.prefs.mapRecords[id]
      pressed(card, id === this.prefs.selectedMapId)
      write(card.querySelector('span')!, `최고 ${record?.highScore ?? 0}점 · ${record?.bestWave ?? 0}웨이브`)
    }
    write(el('record'), `전체 기록　최고 점수 ${this.save.highScore} · 최고 웨이브 ${this.save.bestWave}`)
  }

  private toggleMute() {
    this.save.settings.muted = !sound.isMuted()
    sound.setMuted(this.save.settings.muted)
    storageService.save(this.save)
    this.renderSound()
  }

  private renderSound() {
    for (const node of [el('title-mute'),btn('mute')]) {
      pressed(node, sound.isMuted())
      write(node.querySelector('span')!, sound.isMuted() ? '음소거' : '사운드')
    }
  }

  private startGame(id = this.prefs.selectedMapId) {
    this.selectMap(id)
    this.closeDialog()
    this.clearSelection()
    this.autoElapsed = 0
    this.sim = new GameSimulation({ mapId: this.prefs.selectedMapId })
    this.sim.setSpeedMultiplier(this.prefs.speedMultiplier)
    this.playing = true
    el('title-screen').hidden = true
    el('game-shell').hidden = false
    write(el('brand'), 'RIFT BASTION · ' + MAP_CONFIGS[this.sim.mapId].nameKo)
    el('tactical-dock').scrollTop = 0
    window.scrollTo(0,0)
    this.refresh()
  }

  private clearSelection() {
    this.build = this.selectedId = null
    this.noticeUntil = 0
  }

  boardTap(col: number, row: number) {
    if (!this.playing || this.dialog.open) return
    this.noticeUntil = 0
    if (this.build) {
      const result = this.sim.placeTower(col, row, this.build)
      if (result.reason) this.warn(result.reason)
      if (result.tower) {
        this.selectedId = result.tower.id
        this.build = null
        haptic()
      }
    } else this.selectedId = this.sim.getTowerAt(col,row)?.id ?? null
    this.refresh()
    el('tactical-dock').scrollTop = 0
  }

  private warn(reason: keyof typeof errors) { this.notify(errors[reason], true) }

  private notify(message: string, warning = false) {
    this.noticeUntil = performance.now() + 1600
    el('status-banner').classList.toggle('warning', warning)
    write(el('status-banner'), message)
  }

  private skill(id: SkillId) {
    const result = this.sim.useSkill(id)
    if (!result.ok) return this.warn(result.reason)
    this.onPulse?.(id)
    if (id === 'emp_overload') {
      sound.playEmp()
      haptic()
      this.notify(`EMP 발동 · ${result.affectedCount}기 감속`)
    } else {
      sound.playRepair()
      this.notify(`코어 체력 +${result.restoredHp}`)
    }
  }

  private startWave() {
    if (!this.sim.startWave()) return
    this.autoElapsed = this.noticeUntil = 0
    sound.playWaveStart()
  }

  tick(dt: number) {
    if (this.dialog.open) return
    const s = this.sim
    const hp = s.coreHp
    s.advanceFrame(dt)
    if (hp > s.coreHp) {
      sound.playCoreHit()
      haptic()
    }
    if (s.status === 'victory' || s.status === 'defeat') this.finish()
    if (this.prefs.autoWave && s.status === 'wave_clear' && !s.paused) {
      this.autoElapsed += dt
      if (this.autoElapsed >= 1.2) this.startWave()
    }
    if (performance.now() >= this.nextRefresh || this.dialog.open) this.refresh()
    else if (s.status === 'wave_active' || !this.bossBar.hidden) this.renderBoss()
  }

  private readonly bossBar = el('boss-bar')
  private readonly bossHp = el('boss-hp')
  private readonly bossFill = el('boss-fill')

  private renderBoss() {
    const s = this.sim
    const boss = s.status === 'wave_active' && s.enemies.find(e =>
      e.typeId === 'rift_colossus' && e.alive && !e.escaped && e.hp > 0)
    const bar = this.bossBar
    if (!boss) {
      if (!bar.hidden) bar.hidden = true
      return
    }
    if (bar.hidden) bar.hidden = false
    const label = Math.ceil(boss.hp) + ' / ' + Math.ceil(boss.maxHp)
    if (this.bossHp.textContent === label) return
    write(this.bossHp, label)
    this.bossFill.style.transform = 'scaleX(' + boss.hp / boss.maxHp + ')'
  }

  private refresh() {
    this.renderBoss()
    this.nextRefresh = performance.now() + 100
    const s = this.sim
    const active = s.status === 'wave_active'
    const tower = s.towers.find(t => t.id === this.selectedId)
    write(el('gold'), s.gold)
    write(el('hp'), s.coreHp + '/' + s.maxCoreHp)
    write(el('wave'), (s.currentWaveIndex + 1) + '/' + (s.endlessMode ? '∞' : ALL_WAVES.length))
    write(el('kills'), s.kills)
    write(el('score'), s.score)
    write(el('best'), this.save.highScore)
    write(btn('pause').querySelector('span')!, s.paused ? '재개' : '일시정지')
    pressed(btn('pause'), s.paused)
    write(btn('auto').querySelector('span')!, this.prefs.autoWave ? '자동 ON' : '자동 OFF')
    pressed(btn('auto'), this.prefs.autoWave)
    write(btn('speed').querySelector('span')!, s.speedMultiplier + '×')
    write(btn('wave'), active ? '진행 중' : s.currentWaveIndex < 0 ? '웨이브 시작' : '다음 웨이브')
    btn('wave').disabled = active || s.paused
    write(btn('emp'), 'EMP ' + (s.empCooldownRemaining > 0 ? Math.ceil(s.empCooldownRemaining) + '초' : EMP_COST + 'G'))
    write(btn('repair'), '수리 ' + (s.repairCooldownRemaining > 0 ? Math.ceil(s.repairCooldownRemaining) + '초' : REPAIR_COST + 'G'))
    for (const id of TOWER_IDS) pressed(towerCard(id), this.build === id)
    if (performance.now() >= this.noticeUntil) {
      el('status-banner').classList.remove('warning')
      write(el('status-banner'), s.paused ? '일시정지 · 재개하려면 Space' :
        this.build ? TOWER_CONFIGS[this.build].nameKo + ' · 빈 칸을 선택하세요' :
        tower ? '타워 선택 · 강화 또는 표적 변경' :
        active ? `전투 중 · 전장 내 적 ${s.enemies.length}기` :
        s.status === 'wave_clear' ? '방어 성공 · ' + (this.prefs.autoWave ? '자동 진행 대기' : '다음 웨이브 준비') :
        '타워를 선택하고 빈 칸에 설치하세요')
    }
    el('inspector-panel').hidden = !tower
    el('wave-intel-panel').hidden = !!tower
    if (!tower) return this.renderIntel(active)
    const config = TOWER_CONFIGS[tower.typeId]
    const cost = getUpgradeCost(config.cost,tower.level)
    const next = cost ? ' → ' + getTowerDamageForLevel(config.damage,tower.level + 1) : ''
    write(el('tower-name'), `${config.nameKo} (${tower.col}, ${tower.row})`)
    write(el('level'), 'Lv.' + tower.level)
    write(el('details'), `공격력 ${tower.damage}${next} · 사거리 ${tower.range}\n누적 피해 ${Math.round(tower.totalDamageDealt)} · 처치 ${tower.killCount}`)
    write(btn('targeting'), '표적: ' + modes[tower.targetingMode])
    write(btn('upgrade'), cost ? `강화 ${cost}G` : '최대 레벨')
    btn('upgrade').disabled = !cost
    write(btn('sell'), `판매 +${getSellRefund(tower.totalInvested)}G`)
  }

  private renderIntel(active: boolean) {
    const index = this.sim.currentWaveIndex + (active ? 0 : 1)
    const key = index + '-' + active
    if (this.intelKey === key) return
    this.intelKey = key
    const wave = this.sim.getWaveDefinition(index)
    if (!wave) return
    write(el('intel-title'), (active ? '진행 중' : '출현 예정') + ' 웨이브 ' + wave.waveNumber)
    write(el('threat'), wave.isBossWave ? '보스' : wave.isEliteWave ? '엘리트' : '')
    el('enemies').replaceChildren(...wave.groups.map(group => {
      const chip = document.createElement('span')
      const img = new Image()
      img.src = '/assets/enemy-' + group.enemyTypeId + '.png'
      img.alt = ''
      chip.title = ENEMY_CONFIGS[group.enemyTypeId].nameKo
      chip.setAttribute('aria-label', chip.title + ' ' + group.count + '기')
      chip.append(img, '× ' + group.count)
      return chip
    }))
  }

  private finish() {
    this.clearSelection()
    const s = this.sim
    const won = s.status === 'victory'
    const cleared = Math.max(0,s.currentWaveIndex + Number(won))
    const record = s.score > this.save.highScore
    this.save.highScore = Math.max(this.save.highScore,s.score)
    this.save.bestWave = Math.max(this.save.bestWave,cleared)
    storageService.save(this.save)
    const previous = this.prefs.mapRecords[s.mapId]
    this.prefs.mapRecords[s.mapId] = {
      highScore: Math.max(previous?.highScore ?? 0,s.score),
      bestWave: Math.max(previous?.bestWave ?? 0,cleared),
    }
    prefsService.update(this.prefs)
    sound.playResult(won)
    write(el('result-heading'), won ? '최종 방어 승리!' : '바스티온 코어 함락')
    el('new-record').hidden = !record
    write(el('final-score'),s.score)
    write(el('final-best'),this.save.highScore)
    write(el('final-wave'),cleared)
    write(el('final-kills'),s.kills)
    write(el('final-hp'),s.coreHp)
    btn('endless').hidden = !won
    this.dialog.hidden = false
    this.dialog.showModal()
  }

  private closeDialog() {
    this.dialog.close()
    this.dialog.hidden = true
  }

  dispose() {
    this.closeDialog()
    this.listeners.abort()
    this.onPulse = undefined
    sound.dispose()
    if (import.meta.env.DEV) delete window.__RIFT_BASTION__
  }
}
