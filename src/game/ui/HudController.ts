import { CELL_SIZE, EMP_COST, GRID_COLS, GRID_ROWS, REPAIR_COST } from '../config/constants'
import { MAP_CONFIGS, MAP_IDS, type MapId } from '../config/mapConfig'
import { DIFFICULTY_CONFIGS, DIFFICULTY_IDS, type DifficultyId } from '../config/difficultyConfig'
import { ENEMY_CONFIGS } from '../config/enemyConfig'
import {
  TOWER_BRANCHES, TOWER_CONFIGS, TOWER_IDS, getSellRefund, getTowerDamageForLevel,
  getTowerRangeForLevel, getUpgradeCost, type Lv3Branch, type TowerTypeId,
} from '../config/towerConfig'
import { ALL_WAVES } from '../config/waveConfig'
import { GameSimulation } from '../core/simulation'
import type { GridCoord, SkillId } from '../core/types'
import { TITLE_SCENE } from '../scenes/BootScene'
import { getUnlockedTowers, prefsService, storageService } from '../systems/storage'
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
  blocked: '건설 불가 지형입니다',
}
const modes = { first: '최선두', strongest: '고체력', weakest: '저체력', closest: '근접' }
const shortcuts: Record<string,string> = {
  Space: 'pause', KeyA: 'auto', KeyM: 'mute', KeyQ: 'emp', KeyE: 'repair',
  KeyT: 'targeting', KeyU: 'upgrade', KeyS: 'sell', Backspace: 'sell', Escape: 'deselect',
}
const mapCard = (id: MapId) => document.querySelector<HTMLButtonElement>(`[data-map="${id}"]`)!
const difficultyCard = (id: DifficultyId) => document.querySelector<HTMLButtonElement>(`[data-difficulty="${id}"]`)!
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
  sim = this.createSimulation()
  pendingBuildCell: GridCoord | null = null
  playing = false
  build: TowerTypeId | null = null
  selectedId: number | null = null
  onPulse?: (id: SkillId) => void

  readonly api = {
    activeScene: (): 'BootScene' | 'GameScene' => this.playing ? 'GameScene' : TITLE_SCENE,
    startGame: (id?: MapId) => this.startGame(id),
    selectMap: (id: MapId) => { if (!this.playing) this.selectMap(id) },
    getSelectedMapId: () => this.prefs.selectedMapId,
    getDifficultyId: () => this.playing ? this.sim.difficultyId : this.prefs.selectedDifficultyId,
    selectDifficulty: (id: DifficultyId) => this.selectDifficulty(id),
    setSandboxUnlockAll: (enabled: boolean) => this.setSandboxUnlockAll(enabled),
    getPendingBuildCell: () => structuredClone(this.pendingBuildCell),
    upgradeTowerBranch: (branch: Lv3Branch) => {
      if (branch !== 'A' && branch !== 'B') return false
      if (!this.sim.towers.some(t => t.id === this.selectedId && t.level === 2)) return false
      const upgraded = this.upgrade(branch)
      this.refresh()
      return upgraded
    },
    getMapId: () => this.playing ? this.sim.mapId : this.prefs.selectedMapId,
    getSnapshot: () => this.sim.getSnapshot(),
    getBoardMetrics: () => ({ offsetX: 0, offsetY: 0, cellSize: CELL_SIZE, cols: GRID_COLS, rows: GRID_ROWS }),
    isBuildMode: () => !!this.build,
    getSelectedTowerId: () => this.selectedId,
    getStatusMessage: () => el('status-banner').textContent ?? '',
    isAutoWave: () => this.prefs.autoWave,
    getSaveData: () => structuredClone(this.save),
    getPrefsData: () => {
      const { selectedDifficultyId, sandboxUnlockAll, clearedMaps, difficultyRecords } = this.prefs
      return structuredClone({ ...this.prefs, selectedDifficultyId, sandboxUnlockAll, clearedMaps, difficultyRecords })
    },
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
      const { gimmickNameKo, gimmickDescKo, unlockRewardTower, tierLabelKo } = MAP_CONFIGS[id]
      const gimmick = document.createElement('strong')
      gimmick.textContent = `${gimmickNameKo} · ${tierLabelKo}`
      gimmick.title = gimmickDescKo
      const reward = document.createElement('span')
      reward.textContent = unlockRewardTower ? '클리어 해금: ' + TOWER_CONFIGS[unlockRewardTower].nameKo : '폭주 중 처치 +2G'
      card.append(gimmick, reward)
      bind(card, () => this.selectMap(id))
    }
    for (const id of DIFFICULTY_IDS) {
      difficultyCard(id).title = DIFFICULTY_CONFIGS[id].descKo
      bind(difficultyCard(id), () => this.selectDifficulty(id))
    }
    bind(btn('sandbox-unlock'), () => this.setSandboxUnlockAll(!this.prefs.sandboxUnlockAll))
    for (const id of TOWER_IDS) {
      const card = towerCard(id)
      const config = TOWER_CONFIGS[id]
      write(card.querySelector('b')!, config.nameKo)
      const icon = card.querySelector('img')!.cloneNode() as HTMLImageElement
      icon.id = 'icon-' + id
      el('tower-icons').append(icon)
      bind(card, () => {
        this.pendingBuildCell = null
        if (!getUnlockedTowers(this.prefs).includes(id)) {
          this.build = null
          this.notify(card.title, true)
          el('tactical-dock').scrollTop = 0
          return
        }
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
    bind(btn('upgrade'), () => this.upgrade('A'))
    bind(btn('upgrade-a'), () => this.upgrade('A'))
    bind(btn('upgrade-b'), () => this.upgrade('B'))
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
    bind(btn('early-call'), () => {
      const result = this.sim.earlyCallWave()
      if (!result.ok) return
      sound.playEarlyCall()
      haptic()
      this.notify(`웨이브 ${result.waveNumber} 조기 호출! +${result.bonusGold}G · 쿨다운 -6초`)
    })
    bind(btn('endless'), () => {
      if (this.sim.enableEndlessMode()) {
        this.closeDialog()
        this.autoElapsed = 0
        btn('wave').focus({ preventScroll: true })
      }
    })
    bind(btn('to-title'), () => {
      this.clearSelection()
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
        if (action === 'upgrade' && btn('upgrade').hidden) {
          this.notify('Lv.3 특화 A 또는 B를 선택하세요', true)
        } else {
          btn(action).click()
        }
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

  private selectDifficulty(id: DifficultyId) {
    if (this.playing || !DIFFICULTY_IDS.includes(id)) return
    this.prefs.selectedDifficultyId = id
    prefsService.update(this.prefs)
    this.renderTitle()
  }

  private setSandboxUnlockAll(enabled: boolean) {
    this.prefs.sandboxUnlockAll = enabled
    prefsService.update(this.prefs)
    if (this.build && !getUnlockedTowers(this.prefs).includes(this.build)) this.clearSelection()
    this.renderTitle()
    if (this.playing) this.refresh()
  }

  private renderTitle() {
    const diff = this.prefs.selectedDifficultyId
    for (const id of DIFFICULTY_IDS) pressed(difficultyCard(id), id === diff)
    write(el('difficulty-desc'), DIFFICULTY_CONFIGS[diff].descKo)
    pressed(btn('sandbox-unlock'), this.prefs.sandboxUnlockAll)
    const unlocked = getUnlockedTowers(this.prefs)
    for (const id of TOWER_IDS) {
      const card = towerCard(id)
      const icon = el('icon-' + id) as HTMLImageElement
      const { nameKo, unlockByMap, roleKo, cost } = TOWER_CONFIGS[id]
      const locked = !unlocked.includes(id)
      card.classList.toggle('locked', locked)
      icon.classList.toggle('locked', locked)
      card.title = locked && unlockByMap ? MAP_CONFIGS[unlockByMap].nameKo + ' 클리어 해금' : roleKo
      icon.title = icon.alt = nameKo + ' · ' + card.title
      write(card.querySelector('span')!, locked ? '잠김' : cost + 'G')
    }
    for (const id of MAP_IDS) {
      const card = mapCard(id)
      const record = this.prefs.difficultyRecords[`${id}:${diff}`] ?? (diff === 'normal' ? this.prefs.mapRecords[id] : undefined)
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

  private createSimulation() {
    return new GameSimulation({ mapId: this.prefs.selectedMapId, difficultyId: this.prefs.selectedDifficultyId })
  }

  private startGame(id = this.prefs.selectedMapId) {
    this.selectMap(id)
    this.closeDialog()
    this.clearSelection()
    this.autoElapsed = 0
    this.sim = this.createSimulation()
    this.sim.setSpeedMultiplier(this.prefs.speedMultiplier)
    this.playing = true
    el('title-screen').hidden = true
    el('game-shell').hidden = false
    write(el('brand'), `RIFT BASTION · ${MAP_CONFIGS[this.sim.mapId].nameKo} [${DIFFICULTY_CONFIGS[this.sim.difficultyId].nameKo}]`)
    el('tactical-dock').scrollTop = 0
    window.scrollTo(0,0)
    this.refresh()
  }

  private clearSelection() {
    this.pendingBuildCell = null
    this.build = this.selectedId = null
    this.noticeUntil = 0
  }

  boardTap(col: number, row: number, isTouch = false): void {
    if (!this.playing || this.dialog.open) return
    this.noticeUntil = 0
    el('tactical-dock').scrollTop = 0
    const pending = this.pendingBuildCell
    this.pendingBuildCell = null
    if (this.build) {
      if (isTouch) {
        const check = this.sim.canPlaceTower(col, row, this.build)
        if (!check.ok) {
          if (check.reason) this.warn(check.reason)
          return this.refresh()
        }
        if (!pending || pending.col !== col || pending.row !== row) {
          this.pendingBuildCell = { col, row }
          haptic()
          this.notify('사거리 미리보기 · 같은 칸을 다시 탭해 설치')
          return this.refresh()
        }
      }
      const result = this.sim.placeTower(col, row, this.build)
      if (result.reason) this.warn(result.reason)
      if (result.tower) {
        this.selectedId = result.tower.id
        this.build = null
        haptic()
      }
    } else this.selectedId = this.sim.getTowerAt(col,row)?.id ?? null
    this.refresh()
  }

  private upgrade(branch: Lv3Branch) {
    if (!this.selectedId) return false
    const result = this.sim.upgradeTower(this.selectedId, branch)
    if (!result.ok) {
      this.warn(result.reason)
      return false
    }
    this.noticeUntil = 0
    sound.playUpgrade()
    haptic()
    return true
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
  private readonly bossShieldTrack = el('boss-shield-track')
  private readonly bossShieldFill = el('boss-shield-fill')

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
    const shieldStr = boss.shield > 0 ? ` (+실드 ${Math.ceil(boss.shield)})` : ''
    const label = Math.ceil(boss.hp) + ' / ' + Math.ceil(boss.maxHp) + shieldStr
    if (this.bossHp.textContent === label) return
    write(this.bossHp, label)
    this.bossFill.style.transform = 'scaleX(' + boss.hp / boss.maxHp + ')'
    this.bossShieldTrack.hidden = boss.shield <= 0 || boss.maxShield <= 0
    if (!this.bossShieldTrack.hidden) {
      this.bossShieldFill.style.transform = 'scaleX(' + Math.min(1, boss.shield / boss.maxShield) + ')'
    }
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
    const early = btn('early-call')
    early.hidden = early.disabled = s.paused || !active || !s.canEarlyCallWave()
    if (!early.hidden) write(early, `조기 호출 +${s.earlyCallBonusGold}G (-6초)`)
    write(btn('emp'), 'EMP ' + (s.empCooldownRemaining > 0 ? Math.ceil(s.empCooldownRemaining) + '초' : EMP_COST + 'G'))
    write(btn('repair'), '수리 ' + (s.repairCooldownRemaining > 0 ? Math.ceil(s.repairCooldownRemaining) + '초' : REPAIR_COST + 'G'))
    for (const id of TOWER_IDS) pressed(towerCard(id), this.build === id)
    if (performance.now() >= this.noticeUntil) {
      const phase2 = active && s.enemies.some(e => e.alive && e.phase2Triggered)
      const jammed = s.towers.some(t => t.jammedRemainingSec > 0)
      el('status-banner').classList.toggle('warning', !s.paused && (phase2 || jammed || s.riftSurgeActive))
      write(el('status-banner'), s.paused ? '일시정지 · 재개하려면 Space' :
        phase2 ? '⚠ 보스 2페이즈 각성!' + (jammed ? ' · 포탑 교란 중' : '') :
        jammed ? '⚡ 포탑 교란 중' :
        s.riftSurgeActive ? '⚡ 균열 폭주 활성! (처치 +2G)' :
        this.pendingBuildCell ? '사거리 미리보기 · 같은 칸을 다시 탭해 설치' :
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
    const branches = TOWER_BRANCHES[tower.typeId]
    write(el('tower-name'), `${config.nameKo} (${tower.col}, ${tower.row})`)
    write(el('level'), 'Lv.' + tower.level + (tower.branch ? ' · ' + branches[tower.branch].nameKo : ''))
    write(el('tile-buff'), tower.tileBuff === 'range_boost' ? '고지대 사거리 +20%' :
      tower.tileBuff === 'speed_boost' ? '과충전 공속 +20%' : '')
    el('jam-alert').hidden = tower.jammedRemainingSec <= 0
    let next = ''
    let rangeNextStr = ''
    if (cost !== null) {
      const damageRatio = tower.damage > 0 ? tower.effectiveDamage / tower.damage : 1
      const nextDamage = getTowerDamageForLevel(config.damage, tower.level + 1) * damageRatio
      next = ' → ' + (+nextDamage.toFixed(2))
      const nextTileRange = Number((getTowerRangeForLevel(config.range, tower.level + 1) * (tower.tileBuff === 'range_boost' ? 1.2 : 1)).toFixed(2))
      const nextRange = Number((nextTileRange * (tower.effectiveRange > tower.range + 0.005 ? 1.1 : 1)).toFixed(2))
      rangeNextStr = nextRange > tower.effectiveRange ? ' → ' + (+nextRange.toFixed(2)) : ''
    }
    write(el('details'), `공격력 ${+tower.effectiveDamage.toFixed(2)}${next} · 사거리 ${+tower.effectiveRange.toFixed(2)}${rangeNextStr}\n누적 피해 ${Math.round(tower.totalDamageDealt)} · 처치 ${tower.killCount}`)
    write(btn('targeting'), '표적: ' + modes[tower.targetingMode])
    write(btn('upgrade'), cost ? `강화 ${cost}G` : '최대 레벨')
    btn('upgrade').disabled = !cost || tower.level === 2
    btn('upgrade').hidden = tower.level === 2
    el('branch-actions').hidden = tower.level !== 2
    if (tower.level === 2) {
      for (const branch of ['A', 'B'] as const) {
        const button = btn('upgrade-' + branch.toLowerCase())
        write(button.querySelector('b')!, `${branch}: ${branches[branch].nameKo} (${cost}G)`)
        write(button.querySelector('small')!, branches[branch].descKo)
      }
    }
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
    const cleared = won ? Math.max(0, s.currentWaveIndex + 1) : s.clearedWaves
    const record = s.score > this.save.highScore
    this.save.highScore = Math.max(this.save.highScore,s.score)
    this.save.bestWave = Math.max(this.save.bestWave,cleared)
    storageService.save(this.save)
    const reward = MAP_CONFIGS[s.mapId].unlockRewardTower
    const firstClear = won && !this.prefs.clearedMaps.includes(s.mapId)
    this.prefs = prefsService.recordMapRun(s.mapId, s.score, cleared, s.difficultyId)
    sound.playResult(won)
    const banner = el('unlock-banner')
    banner.hidden = true
    if (firstClear && reward && this.prefs.clearedMaps.includes(s.mapId)) {
      write(banner, '🎉 신규 포탑 해금: ' + TOWER_CONFIGS[reward].nameKo)
      banner.hidden = false
      sound.playUnlock()
    }
    this.renderTitle()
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
