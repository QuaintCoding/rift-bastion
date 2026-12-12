import {
  EMP_COOLDOWN_SEC, EMP_COST, EMP_DAMAGE, EMP_HP_RATIO_BOSS, EMP_HP_RATIO_NORMAL,
  EMP_SHIELD_MULTIPLIER, EMP_SLOW_DURATION_SEC, EMP_SLOW_MULTIPLIER,
  FIXED_STEP_SEC, MAX_FRAME_DELTA_SEC, MAX_TOWER_LEVEL,
  REPAIR_AMOUNT, REPAIR_COOLDOWN_SEC, REPAIR_COST,
} from '../config/constants'
import { ENEMY_CONFIGS } from '../config/enemyConfig'
import { DIFFICULTY_CONFIGS, type DifficultyId } from '../config/difficultyConfig'
import { getTacticalTile, MAP_CONFIGS, type MapId } from '../config/mapConfig'
import { getSellRefund, getTowerDamageForLevel, getTowerRangeForLevel, getUpgradeCost, TOWER_CONFIGS, type Lv3Branch, type TowerTypeId } from '../config/towerConfig'
import { ALL_WAVES, generateEndlessWave, type WaveDefinition, type WaveSpawnGroup } from '../config/waveConfig'
import { CompiledPath } from './path'
import { TARGETING_MODES } from './types'
import type {
  BossPhaseEvent, SupportEvent, WorldPoint, KillEvent, SkillId, SkillResult, TargetingMode,
  EnemyEntity, GameStatus, HitEvent, PlacementCheckResult, ProjectileEntity,
  SellResult, SimulationConfig, SimulationSnapshot, TimeScale, TowerEntity, UpgradeResult,
} from './types'

// Allow for rounding when a timer lands exactly on a tick boundary.
const EPSILON = 1e-10
const SURGE_INTERVAL = 20
const SURGE_DURATION = 6

// Integrated surge time allows a step to cross either edge of a surge.
function surgeSeconds(time: number): number {
  const cycle = Math.floor(time / SURGE_INTERVAL)
  if (cycle < 1) return 0
  return (cycle - 1) * SURGE_DURATION + Math.min(SURGE_DURATION, time % SURGE_INTERVAL)
}

function distance(a: WorldPoint, b: WorldPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function remaining(time: number, dt: number) {
  return time - dt > EPSILON ? time - dt : 0
}

export class GameSimulation {
  readonly path: CompiledPath
  private readonly config: SimulationConfig
  private spawnQueue: { time: number; group: WaveSpawnGroup; waveNumber: number }[] = []
  private nextSpawn = 0
  private waveTime = 0
  private currentWaveStartTime = 0
  private bossEvents: BossPhaseEvent[] = []
  private supportEvents: SupportEvent[] = []
  readonly difficultyId: DifficultyId
  private get difficulty() { return DIFFICULTY_CONFIGS[this.difficultyId] }

  private accumulator = 0
  private nextTowerId = 1
  private nextEnemyId = 1
  private nextProjectileId = 1
  private hitEvents: HitEvent[] = []
  private killEvents: KillEvent[] = []
  readonly mapId: MapId
  readonly maxCoreHp: number
  empCooldownRemaining = 0
  repairCooldownRemaining = 0
  endlessMode = false

  status: GameStatus = 'ready'
  paused = false
  speedMultiplier: 1 | 2 | 3 = 1
  currentWaveIndex = -1
  gold: number
  coreHp: number
  kills = 0
  score = 0
  towers: TowerEntity[] = []
  enemies: EnemyEntity[] = []
  projectiles: ProjectileEntity[] = []

  constructor(config: Partial<SimulationConfig> = {}) {
    this.mapId = config.mapId ?? 'alpha_sector'
    this.difficultyId = config.difficultyId ?? 'normal'
    this.config = {
      ...config,
      initialGold: config.initialGold ?? this.difficulty.initialGold,
      initialCoreHp: config.initialCoreHp ?? this.difficulty.initialCoreHp,
      waves: config.waves ?? ALL_WAVES,
      waypoints: config.waypoints ?? MAP_CONFIGS[this.mapId].waypoints,
    }
    this.path = new CompiledPath(this.config.waypoints)
    this.maxCoreHp = this.config.initialCoreHp
    this.gold = this.config.initialGold
    this.coreHp = this.config.initialCoreHp
  }

  private get gameOver(): boolean {
    return this.status === 'victory' || this.status === 'defeat'
  }

  get effectiveTimeScale(): TimeScale {
    return this.paused || this.gameOver ? 0 : this.speedMultiplier
  }

  setPaused(paused: boolean): void {
    this.paused = paused
  }

  togglePause(): boolean {
    this.paused = !this.paused
    return this.paused
  }

  cycleSpeedMultiplier(): 1 | 2 | 3 {
    this.speedMultiplier = this.speedMultiplier === 1 ? 2 : this.speedMultiplier === 2 ? 3 : 1
    return this.speedMultiplier
  }

  setSpeedMultiplier(speed: 1 | 2 | 3): void {
    this.speedMultiplier = speed
  }

  toggleSpeedMultiplier(): 1 | 2 {
    this.speedMultiplier = this.speedMultiplier === 1 ? 2 : 1
    return this.speedMultiplier
  }

  getTowerAt(col: number, row: number): TowerEntity | undefined {
    return this.towers.find(t => t.col === col && t.row === row)
  }

  canPlaceTower(col: number, row: number, towerTypeId: TowerTypeId = 'pulse_cannon'): PlacementCheckResult {
    if (this.gameOver) return { ok: false, reason: 'game_over' }
    const { cols, rows } = MAP_CONFIGS[this.mapId]
    if (!Number.isInteger(col) || !Number.isInteger(row) ||
        col < 0 || row < 0 || col >= cols || row >= rows) {
      return { ok: false, reason: 'out_of_bounds' }
    }
    if (this.path.isPathCell(col, row)) return { ok: false, reason: 'on_path' }
    if (getTacticalTile(this.mapId, col, row)?.type === 'blocked') return { ok: false, reason: 'blocked' }
    if (this.getTowerAt(col, row)) return { ok: false, reason: 'occupied' }
    if (this.gold < TOWER_CONFIGS[towerTypeId].cost) return { ok: false, reason: 'insufficient_gold' }
    return { ok: true }
  }

  placeTower(col: number, row: number, towerTypeId: TowerTypeId = 'pulse_cannon'):
    PlacementCheckResult & { tower?: TowerEntity } {
    const check = this.canPlaceTower(col, row, towerTypeId)
    if (!check.ok) return check

    const { cost, range, damage, cooldown } = TOWER_CONFIGS[towerTypeId]
    const tileBuff = getTacticalTile(this.mapId, col, row)?.type ?? null
    const tower: TowerEntity = {
      tileBuff, branch: null, jammedRemainingSec: 0, consecutiveTargetId: null, consecutiveHits: 0,
      effectiveRange: range, effectiveCooldown: cooldown, effectiveDamage: damage,
      id: this.nextTowerId++, typeId: towerTypeId, level: 1,
      col, row, x: col + 0.5, y: row + 0.5,
      range: tileBuff === 'range_boost' ? range * 1.2 : range, damage,
      cooldown: tileBuff === 'speed_boost' ? cooldown * 0.833 : cooldown, cooldownRemaining: 0,
      angle: 0, totalInvested: cost, targetEnemyId: null,
      targetingMode: 'first', totalDamageDealt: 0, killCount: 0,
    }
    this.gold -= cost
    this.towers.push(tower)
    this.refreshAuras()
    return { ok: true, tower }
  }

  setTowerTargeting(towerId: number, mode: TargetingMode): boolean {
    const tower = this.towers.find(t => t.id === towerId)
    if (!tower || !TARGETING_MODES.includes(mode)) return false
    tower.targetingMode = mode
    return true
  }

  cycleTowerTargeting(towerId: number): TargetingMode | null {
    const tower = this.towers.find(t => t.id === towerId)
    if (!tower) return null
    const index = TARGETING_MODES.indexOf(tower.targetingMode)
    tower.targetingMode = TARGETING_MODES[(index + 1) % TARGETING_MODES.length]
    return tower.targetingMode
  }

  canUpgradeTower(towerId: number): UpgradeResult {
    if (this.gameOver) return { ok: false, reason: 'game_over' }
    const tower = this.towers.find(t => t.id === towerId)
    if (!tower) return { ok: false, reason: 'not_found' }
    const cost = getUpgradeCost(TOWER_CONFIGS[tower.typeId].cost, tower.level)
    if (cost === null) return { ok: false, reason: 'max_level' }
    if (this.gold < cost) return { ok: false, reason: 'insufficient_gold' }
    return { ok: true, tower, cost }
  }

  upgradeTower(towerId: number, branch: Lv3Branch = 'A'): UpgradeResult {
    const result = this.canUpgradeTower(towerId)
    if (!result.ok) return result
    const { tower, cost } = result
    this.gold -= cost
    tower.totalInvested += cost
    tower.level = tower.level === 1 ? 2 : MAX_TOWER_LEVEL
    tower.damage = getTowerDamageForLevel(TOWER_CONFIGS[tower.typeId].damage, tower.level)
    const range = getTowerRangeForLevel(TOWER_CONFIGS[tower.typeId].range, tower.level)
    tower.range = Number((range * (tower.tileBuff === 'range_boost' ? 1.2 : 1)).toFixed(2))
    if (tower.level === 3) {
      tower.branch = branch
      if (tower.typeId === 'pulse_cannon' && branch === 'A') tower.cooldown *= 0.8
    }
    this.refreshAuras()
    return result
  }

  private refreshAuras(): void {
    const supports = this.towers.filter(t => t.branch === 'B' && !t.jammedRemainingSec &&
      (t.typeId === 'pulse_cannon' || t.typeId === 'orbital_beacon'))
    for (const tower of this.towers) {
      tower.effectiveCooldown = tower.cooldown
      tower.effectiveDamage = tower.damage
      tower.effectiveRange = tower.range
      for (const source of supports) {
        if (source === tower) continue
        const radius = distance(tower, source)
        if (source.typeId === 'pulse_cannon' && radius <= 2.2) tower.effectiveCooldown = tower.cooldown / 1.18
        if (source.typeId === 'orbital_beacon' && radius <= 2.6) {
          tower.effectiveDamage = tower.damage * 1.15
          tower.effectiveRange = tower.range * 1.1
        }
      }
    }
  }

  sellTower(towerId: number): SellResult {
    if (this.gameOver) return { ok: false, reason: 'game_over' }
    const index = this.towers.findIndex(t => t.id === towerId)
    if (index < 0) return { ok: false, reason: 'not_found' }
    const [tower] = this.towers.splice(index, 1)
    const refund = getSellRefund(tower.totalInvested)
    this.refreshAuras()
    this.gold += refund
    return { ok: true, refund }
  }

  canUseSkill(skillId: SkillId): SkillResult {
    if (this.gameOver) return { ok: false, reason: 'game_over' }
    if (skillId === 'emp_overload') {
      if (this.status !== 'wave_active') return { ok: false, reason: 'not_in_wave' }
      if (this.empCooldownRemaining > EPSILON) return { ok: false, reason: 'cooldown' }
      if (!this.enemies.some(e => e.alive && !e.escaped)) return { ok: false, reason: 'no_targets' }
      if (this.gold < EMP_COST) return { ok: false, reason: 'insufficient_gold' }
    } else {
      if (this.repairCooldownRemaining > EPSILON) return { ok: false, reason: 'cooldown' }
      if (this.coreHp >= this.maxCoreHp) return { ok: false, reason: 'core_full' }
      if (this.gold < REPAIR_COST) return { ok: false, reason: 'insufficient_gold' }
    }
    return { ok: true, skillId }
  }

  useSkill(skillId: SkillId): SkillResult {
    const check = this.canUseSkill(skillId)
    if (!check.ok) return check
    if (skillId === 'core_repair') {
      this.gold -= REPAIR_COST
      this.repairCooldownRemaining = REPAIR_COOLDOWN_SEC
      const restoredHp = Math.min(REPAIR_AMOUNT, this.maxCoreHp - this.coreHp)
      this.coreHp += restoredHp
      return { ok: true, skillId, restoredHp }
    }

    this.gold -= EMP_COST
    this.empCooldownRemaining = EMP_COOLDOWN_SEC
    let affectedCount = 0
    for (const enemy of this.enemies.slice()) {
      if (!enemy.alive || enemy.escaped) continue
      affectedCount++
      const empDmg = Math.max(EMP_DAMAGE, Math.round(enemy.maxHp *
        (ENEMY_CONFIGS[enemy.typeId].isBoss ? EMP_HP_RATIO_BOSS : EMP_HP_RATIO_NORMAL)))
      this.applyDamage(enemy, empDmg, undefined, EMP_SHIELD_MULTIPLIER)
      enemy.slowMultiplier = Math.min(enemy.slowMultiplier, EMP_SLOW_MULTIPLIER)
      enemy.slowRemainingSec = Math.max(enemy.slowRemainingSec, EMP_SLOW_DURATION_SEC)
    }
    this.resolveWaveState()
    return { ok: true, skillId, affectedCount }
  }

  enableEndlessMode(): boolean {
    if (this.status !== 'victory') return false
    this.endlessMode = true
    this.status = 'wave_clear'
    return true
  }

  getWaveDefinition(index: number): WaveDefinition | undefined {
    if (index < 0 || !Number.isInteger(index)) return undefined
    if (index < this.config.waves.length) return this.config.waves[index]
    return this.endlessMode ? generateEndlessWave(index + 1) : undefined
  }

  startWave(): boolean {
    if (this.gameOver || this.status === 'wave_active') return false
    const wave = this.getWaveDefinition(this.currentWaveIndex + 1)
    if (!wave) return false

    this.currentWaveIndex++
    this.waveTime = 0
    this.nextSpawn = 0
    this.spawnQueue = []
    this.enqueueWave(wave)
    this.status = 'wave_active'
    return true
  }

  get clearedWaves(): number {
    let cleared = this.currentWaveIndex + 1
    if (this.status === 'victory') return cleared
    // The oldest unfinished wave limits the contiguous prefix, regardless of spawn order.
    for (let i = this.nextSpawn; i < this.spawnQueue.length; i++) {
      cleared = Math.min(cleared, this.spawnQueue[i].waveNumber - 1)
    }
    for (const enemy of this.enemies) {
      if (enemy.alive && !enemy.escaped) {
        cleared = Math.min(cleared, (enemy.waveNumber ?? this.currentWaveIndex + 1) - 1)
      }
    }
    return cleared
  }

  canEarlyCallWave(): boolean {
    return !this.paused && this.status === 'wave_active' && this.waveTime - this.currentWaveStartTime >= 5 - EPSILON
      && !!this.getWaveDefinition(this.currentWaveIndex + 1)
  }

  get earlyCallBonusGold(): number {
    if (!this.canEarlyCallWave()) return 0
    const elapsed = this.waveTime - this.currentWaveStartTime - 5
    return Math.max(15, 35 - Math.floor(elapsed * 0.8 + EPSILON))
  }

  earlyCallWave() {
    const wave = this.getWaveDefinition(this.currentWaveIndex + 1)
    if (!wave || !this.canEarlyCallWave()) return { ok: false } as const
    const bonusGold = this.earlyCallBonusGold
    this.gold += bonusGold
    this.empCooldownRemaining = Math.max(0, this.empCooldownRemaining - 6)
    this.repairCooldownRemaining = Math.max(0, this.repairCooldownRemaining - 6)
    this.currentWaveIndex++
    this.spawnQueue = this.spawnQueue.slice(this.nextSpawn)
    this.nextSpawn = 0
    this.enqueueWave(wave)
    return { ok: true, waveNumber: wave.waveNumber, bonusGold, cooldownReductionSec: 6 } as const
  }

  private enqueueWave(wave: WaveDefinition) {
    this.currentWaveStartTime = this.waveTime
    for (const group of wave.groups) {
      for (let i = 0; i < group.count; i++) {
        this.spawnQueue.push({
          time: this.waveTime + group.initialDelay + i * group.spawnInterval,
          group, waveNumber: this.currentWaveIndex + 1,
        })
      }
    }
    this.spawnQueue.sort((a, b) => a.time - b.time)
  }

  get riftSurgeRemainingSec(): number {
    if (this.status !== 'wave_active' || this.mapId !== 'crimson_nexus' || this.waveTime < SURGE_INTERVAL - EPSILON) return 0
    const start = Math.floor((this.waveTime + EPSILON) / SURGE_INTERVAL) * SURGE_INTERVAL
    return Math.min(SURGE_DURATION, remaining(start + SURGE_DURATION, this.waveTime))
  }

  get riftSurgeActive(): boolean {
    return this.riftSurgeRemainingSec > 0
  }

  advanceFrame(realDeltaSec: number): number {
    const delta = Math.min(MAX_FRAME_DELTA_SEC, Math.max(0, realDeltaSec || 0))
    this.accumulator += delta * this.effectiveTimeScale
    let steps = 0
    while (this.accumulator + EPSILON >= FIXED_STEP_SEC && !this.gameOver) {
      this.accumulator = Math.max(0, this.accumulator - FIXED_STEP_SEC)
      this.step(FIXED_STEP_SEC)
      steps++
    }
    return steps
  }

  step(dt: number): void {
    if (this.paused || this.status !== 'wave_active') return

    this.empCooldownRemaining = Math.max(0, this.empCooldownRemaining - dt)
    this.repairCooldownRemaining = Math.max(0, this.repairCooldownRemaining - dt)
    this.waveTime += dt
    while (this.nextSpawn < this.spawnQueue.length &&
           this.spawnQueue[this.nextSpawn].time <= this.waveTime + EPSILON) {
      const { group, waveNumber } = this.spawnQueue[this.nextSpawn++]
      this.spawnEnemy(group, waveNumber)
    }
    for (const tower of this.towers) tower.jammedRemainingSec = remaining(tower.jammedRemainingSec, dt)
    this.moveEnemies(dt)
    this.refreshAuras()
    for (const tower of this.towers) this.updateTower(tower, dt)
    this.moveProjectiles(dt)
    this.resolveWaveState()
  }

  private resolveWaveState(): void {
    this.enemies = this.enemies.filter(e => e.alive && !e.escaped)
    // A later projectile in this tick may have killed an earlier shot's target.
    this.projectiles = this.projectiles.filter(shot => {
      if (shot.active && shot.splashRadius <= 0 && !this.enemies.some(e => e.id === shot.targetEnemyId)) {
        shot.active = false
      }
      return shot.active
    })

    if (this.coreHp <= 0) {
      this.status = 'defeat'
    } else if (this.nextSpawn === this.spawnQueue.length && !this.enemies.length && !this.projectiles.length) {
      this.status = !this.endlessMode && this.currentWaveIndex >= this.config.waves.length - 1
        ? 'victory' : 'wave_clear'
      if (this.endlessMode && this.currentWaveIndex >= this.config.waves.length) {
        const endlessDepth = this.currentWaveIndex - this.config.waves.length + 1
        this.gold += 30 + Math.min(60, endlessDepth * 6)
      }
    }
  }

  private spawnEnemy(group: Pick<WaveSpawnGroup, 'enemyTypeId' | 'hpMultiplier'>, waveNumber: number, pathProgress = 0): void {
    const { id, speed, rewardGold, coreDamage, scoreValue, maxHp: baseHp } = ENEMY_CONFIGS[group.enemyTypeId]
    const mapDef = MAP_CONFIGS[this.mapId]
    const maxHp = baseHp * group.hpMultiplier * this.difficulty.enemyHpMultiplier * mapDef.enemyHpMultiplier
    const shieldRate = id === 'juggernaut' ? 0.2 : id === 'elite' ? 0.25 : 0
    const shield = shieldRate > 0 ? Math.round(maxHp * shieldRate * this.difficulty.shieldMultiplier) : 0
    const { x, y } = this.path.samplePositionAtDistance(pathProgress)
    this.enemies.push({
      id: this.nextEnemyId++, typeId: id, waveNumber, x, y, hp: maxHp, maxHp,
      speed: speed * this.difficulty.enemySpeedMultiplier * mapDef.enemySpeedMultiplier,
      pathProgress, rewardGold, coreDamage, scoreValue: Math.round(scoreValue * this.difficulty.scoreMultiplier),
      shield, maxShield: shield, shieldBrokenTriggered: false, phase2Triggered: false,
      speedBoostRemainingSec: 0, auraHealTimer: 0, vulnerableRemainingSec: 0, vulnerableMultiplier: 1,
      burnRemainingSec: 0, burnDps: 0, burnSourceTowerId: null,
      slowRemainingSec: 0, slowMultiplier: 1,
      rewardGranted: false, alive: true, escaped: false,
    })
  }

  private moveEnemies(dt: number): void {
    const start = this.waveTime - dt
    const elapsed = (seconds: number) => this.mapId === 'crimson_nexus'
      ? seconds + 0.25 * (surgeSeconds(start + seconds) - surgeSeconds(start))
      : seconds
    const movementTime = elapsed(dt)
    for (const enemy of this.enemies.slice()) {
      if (!enemy.alive || enemy.escaped) continue
      const boostedTime = Math.min(dt, enemy.speedBoostRemainingSec)
      enemy.speedBoostRemainingSec = remaining(enemy.speedBoostRemainingSec, dt)
      if (enemy.burnRemainingSec > 0) {
        const source = this.towers.find(t => t.id === enemy.burnSourceTowerId)
        this.applyDamage(enemy, enemy.burnDps * Math.min(dt, enemy.burnRemainingSec), source)
        enemy.burnRemainingSec = remaining(enemy.burnRemainingSec, dt)
        if (!enemy.burnRemainingSec) {
          enemy.burnSourceTowerId = null
          enemy.burnDps = 0
        }
        if (!enemy.alive) continue
      }
      enemy.vulnerableRemainingSec = remaining(enemy.vulnerableRemainingSec, dt)
      if (!enemy.vulnerableRemainingSec) enemy.vulnerableMultiplier = 1
      const effectiveSpeed = enemy.speed * (enemy.slowRemainingSec > 0 ? enemy.slowMultiplier : 1)
      enemy.pathProgress += effectiveSpeed * (movementTime + elapsed(boostedTime) * 0.3)
      enemy.slowRemainingSec = Math.max(0, enemy.slowRemainingSec - dt)
      if (enemy.slowRemainingSec <= EPSILON) {
        enemy.slowRemainingSec = 0
        enemy.slowMultiplier = 1
      }
      const position = this.path.samplePositionAtDistance(enemy.pathProgress)
      enemy.x = position.x
      enemy.y = position.y
      if (position.reachedEnd) {
        enemy.alive = false
        enemy.escaped = true
        this.coreHp = Math.max(0, this.coreHp - enemy.coreDamage)
      }
    }
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.escaped) continue
      if (enemy.typeId === 'rift_colossus') this.checkBossPhase(enemy)
      if (enemy.typeId !== 'elite') continue
      enemy.auraHealTimer += dt
      while (enemy.auraHealTimer >= 2 - EPSILON) {
        enemy.auraHealTimer -= 2
        let targetCount = 0
        for (const ally of this.enemies) {
          if (!ally.alive || ally.escaped || ally === enemy || ally.hp >= ally.maxHp || distance(enemy, ally) > 1.8) continue
          const heal = ENEMY_CONFIGS[ally.typeId].isBoss
            ? Math.min(120, Math.round(ally.maxHp * 0.02))
            : Math.round(ally.maxHp * 0.06)
          ally.hp = Math.min(ally.maxHp, ally.hp + heal)
          targetCount++
        }
        if (targetCount) this.supportEvents.push({ x: enemy.x, y: enemy.y, targetCount })
      }
    }
  }

  private checkBossPhase(boss: EnemyEntity): void {
    const mode = this.difficulty.bossPhase2Mode
    if (mode === 'none' || boss.phase2Triggered || boss.hp > boss.maxHp / 2) return
    boss.phase2Triggered = true
    boss.maxShield = boss.shield = Math.round(boss.maxHp * (mode === 'shield_surge' ? 0.3 : 0.25))
    const event: BossPhaseEvent = {
      mode, x: boss.x, y: boss.y, waveNumber: boss.waveNumber ?? this.currentWaveIndex + 1, summonedCount: 0, jammedTowerIds: [],
    }
    if (mode === 'shield_surge') {
      boss.speedBoostRemainingSec = 3.5
    } else {
      for (let i = 0; i < 4; i++) {
        this.spawnEnemy({ enemyTypeId: 'drone', hpMultiplier: 1.4 }, event.waveNumber, Math.max(0, boss.pathProgress - i * 0.25))
        event.summonedCount++
      }
      const nearest = this.towers.filter(t => !t.jammedRemainingSec)
        .sort((a, b) => distance(a, boss) - distance(b, boss) || a.id - b.id)
      for (const tower of nearest.slice(0, 2)) {
        tower.jammedRemainingSec = 2
        event.jammedTowerIds.push(tower.id)
      }
      this.refreshAuras()
    }
    this.bossEvents.push(event)
  }

  private updateTower(tower: TowerEntity, dt: number): void {
    tower.cooldownRemaining = Math.max(0, tower.cooldownRemaining - dt)
    if (tower.jammedRemainingSec > 0) {
      tower.targetEnemyId = null
      return
    }
    let target: EnemyEntity | undefined
    let bestPriority = -Infinity
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.escaped) continue
      const distance = Math.hypot(enemy.x - tower.x, enemy.y - tower.y)
      if (distance > tower.effectiveRange) continue
      let priority = enemy.pathProgress
      switch (tower.targetingMode) {
        case 'strongest': priority = enemy.hp; break
        case 'weakest': priority = -enemy.hp; break
        case 'closest': priority = -distance; break
      }
      if (!target || priority > bestPriority || (priority === bestPriority &&
          (enemy.pathProgress > target.pathProgress ||
           (enemy.pathProgress === target.pathProgress && enemy.id < target.id)))) {
        target = enemy
        bestPriority = priority
      }
    }

    tower.targetEnemyId = target?.id ?? null
    if (!target) return
    tower.angle = Math.atan2(target.y - tower.y, target.x - tower.x)
    if (tower.cooldownRemaining > EPSILON) return
    const { projectileSpeed, splashRadius, slowMultiplier, slowDurationSec } = TOWER_CONFIGS[tower.typeId]
    let damage = tower.effectiveDamage
    if (tower.typeId === 'orbital_beacon' && tower.branch === 'A') {
      tower.consecutiveHits = tower.consecutiveTargetId === target.id ? tower.consecutiveHits + 1 : 1
      tower.consecutiveTargetId = target.id
      damage *= Math.min(2.25, 1 + (tower.consecutiveHits - 1) * 0.25)
    }
    const frost = tower.typeId === 'cryo_emitter' && tower.branch === 'A'
    const shock = tower.typeId === 'plasma_mortar' && tower.branch === 'B'
    const ion = tower.typeId === 'arc_tesla' && tower.branch === 'B'
    this.projectiles.push({
      id: this.nextProjectileId++, sourceTowerId: tower.id, targetEnemyId: target.id,
      x: tower.x, y: tower.y, lastTargetX: target.x, lastTargetY: target.y,
      towerTypeId: tower.typeId, sourceX: tower.x, sourceY: tower.y,
      speed: projectileSpeed, damage, active: true, branch: tower.branch,
      splashRadius: shock ? 1.45 : frost ? 1 : splashRadius,
      slowMultiplier: shock ? 0.6 : frost ? 0.55 : ion ? 0.75 : slowMultiplier,
      slowDurationSec: shock || ion ? 1.5 : slowDurationSec,
    })
    tower.cooldownRemaining = tower.effectiveCooldown
  }

  private moveProjectiles(dt: number): void {
    for (const shot of this.projectiles) {
      if (!shot.active) continue
      const target = this.enemies.find(enemy => enemy.id === shot.targetEnemyId)
      if (target?.alive && !target.escaped) {
        shot.lastTargetX = target.x
        shot.lastTargetY = target.y
      } else if (shot.splashRadius <= 0) {
        shot.active = false
        continue
      }
      const dx = shot.lastTargetX - shot.x
      const dy = shot.lastTargetY - shot.y
      const distance = Math.hypot(dx, dy)
      const travel = shot.speed * dt
      if (distance <= travel + EPSILON) {
        shot.active = false
        this.impact(shot, target)
      } else {
        shot.x += dx * travel / distance
        shot.y += dy * travel / distance
      }
    }
  }

  private impact(shot: ProjectileEntity, target: EnemyEntity | undefined): void {
    const { lastTargetX: x, lastTargetY: y, splashRadius, slowMultiplier, towerTypeId, branch } = shot
    const source = this.towers.find(t => t.id === shot.sourceTowerId)
    const config = TOWER_CONFIGS[towerTypeId]
    const event: HitEvent = {
      x, y, splashRadius, slowed: slowMultiplier !== null,
      sourceTowerId: shot.sourceTowerId, towerTypeId,
      sourceX: shot.sourceX, sourceY: shot.sourceY,
      targetEnemyId: shot.targetEnemyId, damage: 0,
    }
    const victims = this.enemies.filter(e => e.alive && !e.escaped)
    const strike = (enemy: EnemyEntity, damage: number) => {
      if (slowMultiplier !== null) {
        enemy.slowMultiplier = Math.min(enemy.slowMultiplier, slowMultiplier)
        enemy.slowRemainingSec = Math.max(enemy.slowRemainingSec, shot.slowDurationSec)
      }
      if (towerTypeId === 'cryo_emitter' && enemy !== target) return
      const slayer = towerTypeId === 'railgun' && branch === 'B'
        && (enemy.shield > 0 || enemy.typeId === 'elite' || enemy.typeId === 'rift_colossus')
      const shieldFactor = towerTypeId === 'railgun' ? 1.5
        : towerTypeId === 'arc_tesla' && branch === 'A' ? 2.2 : config.shieldMultiplier ?? 1
      if (slayer || enemy.vulnerableMultiplier > 1 || (enemy.shield && shieldFactor > 1)
        || (source && shot.damage > source.damage)) event.isCritOrBonus = true
      const shielded = enemy.shield > 0
      const dealt = this.applyDamage(enemy, damage * (slayer ? 1.55 : 1), source, shieldFactor)
      if (splashRadius > 0 || enemy === target) event.damage += dealt
      if (shielded && !enemy.shield) event.shieldBroken = true
      if (!enemy.alive) return
      if (towerTypeId === 'plasma_mortar' && branch === 'A') {
        enemy.burnDps = 38
        enemy.burnRemainingSec = 3.5
        enemy.burnSourceTowerId = shot.sourceTowerId
      }
      const brittle = towerTypeId === 'cryo_emitter' && branch === 'B'
      const ion = towerTypeId === 'arc_tesla' && branch === 'B'
      if (brittle || ion || config.vulnerableMultiplier) {
        const multiplier = brittle ? 1.25 : config.vulnerableMultiplier ?? 1.15
        const durationSec = brittle ? 3 : config.vulnerableDurationSec ?? 2.5
        if (multiplier > enemy.vulnerableMultiplier) {
          enemy.vulnerableMultiplier = multiplier
          enemy.vulnerableRemainingSec = durationSec
        } else if (multiplier === enemy.vulnerableMultiplier) {
          enemy.vulnerableRemainingSec = Math.max(enemy.vulnerableRemainingSec, durationSec)
        }
      }
    }

    if (splashRadius > 0) {
      for (const enemy of victims) {
        if (distance(enemy, event) <= splashRadius + EPSILON) strike(enemy, shot.damage)
      }
    } else if (target) {
      strike(target, shot.damage)
      if (config.chainCount && config.chainRange && config.chainFalloff) {
        const visited = new Set([target])
        let last = target
        event.chainPoints = []
        const hops = branch === 'A' ? 4 : config.chainCount
        for (let i = 1; i <= hops; i++) {
          const next = victims.filter(e => !visited.has(e) && distance(last, e) <= config.chainRange! + EPSILON)
            .sort((a, b) => distance(last, a) - distance(last, b) || a.id - b.id)[0]
          if (!next) break
          strike(next, shot.damage * config.chainFalloff ** i)
          event.chainPoints.push({ x: next.x, y: next.y })
          visited.add(next)
          last = next
        }
      } else if (towerTypeId === 'railgun' && branch === 'A') {
        event.piercePoints = []
        const dx = x - shot.sourceX
        const dy = y - shot.sourceY
        const length = Math.hypot(dx, dy)
        const aligned = victims.filter(e => e !== target &&
          (e.x - shot.sourceX) * dx + (e.y - shot.sourceY) * dy > 0 &&
          Math.abs((e.x - x) * dy - (e.y - y) * dx) <= 0.4 * length &&
          distance(e, target) <= config.range)
        aligned.sort((a, b) => distance(target, a) - distance(target, b) || a.id - b.id)
        for (const enemy of aligned.slice(0, 2)) {
          strike(enemy, shot.damage * 0.7)
          event.piercePoints.push({ x: enemy.x, y: enemy.y })
        }
      }
    }
    this.hitEvents.push(event)
  }

  private applyDamage(enemy: EnemyEntity, damage: number, sourceTower?: TowerEntity, shieldFactor = 1): number {
    damage *= enemy.vulnerableMultiplier
    // Only the portion spent on shields receives the shield bonus.
    const absorbed = Math.min(enemy.shield, damage * shieldFactor)
    enemy.shield -= absorbed
    if (absorbed > 0 && enemy.shield <= EPSILON) {
      enemy.shield = 0
      enemy.shieldBrokenTriggered = true
    }
    damage = Math.max(0, damage - absorbed / shieldFactor)
    const dealt = absorbed + Math.min(enemy.hp, damage)
    if (sourceTower) sourceTower.totalDamageDealt += dealt
    enemy.hp = Math.max(0, enemy.hp - damage)
    if (enemy.hp > EPSILON) {
      if (enemy.typeId === 'rift_colossus') this.checkBossPhase(enemy)
      return dealt
    }
    enemy.hp = 0
    enemy.alive = false
    if (enemy.rewardGranted) return dealt
    enemy.rewardGranted = true
    if (sourceTower) sourceTower.killCount++
    const rewardGold = enemy.rewardGold + (this.riftSurgeActive ? 2 : 0)
    this.killEvents.push({
      x: enemy.x, y: enemy.y, enemyTypeId: enemy.typeId,
      rewardGold, isBoss: ENEMY_CONFIGS[enemy.typeId].isBoss,
    })
    this.gold += rewardGold
    this.kills++
    this.score += enemy.scoreValue
    return dealt
  }

  consumeBossPhaseEvents(): BossPhaseEvent[] {
    return this.bossEvents.splice(0)
  }

  consumeSupportEvents(): SupportEvent[] {
    return this.supportEvents.splice(0)
  }

  consumeKillEvents(): KillEvent[] {
    const events = this.killEvents
    this.killEvents = []
    return events
  }

  consumeHitEvents(): HitEvent[] {
    const events = this.hitEvents
    this.hitEvents = []
    return events
  }

  getSnapshot(): SimulationSnapshot {
    return {
      status: this.status,
      mapId: this.mapId, difficultyId: this.difficultyId,
      riftSurgeActive: this.riftSurgeActive, riftSurgeRemainingSec: this.riftSurgeRemainingSec,
      earlyCallAvailable: this.canEarlyCallWave(), earlyCallBonusGold: this.earlyCallBonusGold,
      maxCoreHp: this.maxCoreHp,
      endlessMode: this.endlessMode,
      empCooldownRemaining: this.empCooldownRemaining,
      repairCooldownRemaining: this.repairCooldownRemaining,
      paused: this.paused,
      speedMultiplier: this.speedMultiplier,
      effectiveTimeScale: this.effectiveTimeScale,
      gold: this.gold,
      coreHp: this.coreHp,
      kills: this.kills,
      score: this.score,
      currentWaveIndex: this.currentWaveIndex,
      clearedWaves: this.clearedWaves,
      totalWaves: this.config.waves.length,
      towers: this.towers.map(t => ({ ...t })),
      enemies: this.enemies.map(e => ({ ...e })),
      projectiles: this.projectiles.map(p => ({ ...p })),
    }
  }

  reset(): void {
    this.currentWaveStartTime = 0
    this.bossEvents = []
    this.supportEvents = []
    this.killEvents = []
    this.endlessMode = false
    this.empCooldownRemaining = 0
    this.repairCooldownRemaining = 0
    this.gold = this.config.initialGold
    this.coreHp = this.config.initialCoreHp
    this.kills = 0
    this.score = 0
    this.towers = []
    this.enemies = []
    this.projectiles = []
    this.hitEvents = []
    this.spawnQueue = []
    this.nextSpawn = 0
    this.waveTime = 0
    this.accumulator = 0
    this.nextTowerId = 1
    this.nextEnemyId = 1
    this.nextProjectileId = 1
    this.currentWaveIndex = -1
    this.status = 'ready'
    this.paused = false
    this.speedMultiplier = 1
  }
}
