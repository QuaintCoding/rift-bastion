import {
  EMP_COOLDOWN_SEC, EMP_COST, EMP_DAMAGE, EMP_SLOW_DURATION_SEC, EMP_SLOW_MULTIPLIER,
  FIXED_STEP_SEC, INITIAL_CORE_HP, INITIAL_GOLD, MAX_FRAME_DELTA_SEC, MAX_TOWER_LEVEL,
  REPAIR_AMOUNT, REPAIR_COOLDOWN_SEC, REPAIR_COST,
} from '../config/constants'
import { ENEMY_CONFIGS } from '../config/enemyConfig'
import { MAP_CONFIGS, type MapId } from '../config/mapConfig'
import { getSellRefund, getTowerDamageForLevel, getUpgradeCost, TOWER_CONFIGS, type TowerTypeId } from '../config/towerConfig'
import { ALL_WAVES, generateEndlessWave, type WaveDefinition, type WaveSpawnGroup } from '../config/waveConfig'
import { CompiledPath } from './path'
import { TARGETING_MODES } from './types'
import type {
  KillEvent, SkillId, SkillResult, TargetingMode,
  EnemyEntity, GameStatus, HitEvent, PlacementCheckResult, ProjectileEntity,
  SellResult, SimulationConfig, SimulationSnapshot, TimeScale, TowerEntity, UpgradeResult,
} from './types'

// Allow for rounding when a timer lands exactly on a tick boundary.
const EPSILON = 1e-10

export class GameSimulation {
  readonly path: CompiledPath
  private readonly config: SimulationConfig
  private spawnQueue: { time: number; group: WaveSpawnGroup }[] = []
  private nextSpawn = 0
  private waveTime = 0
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
    this.config = {
      initialGold: INITIAL_GOLD,
      initialCoreHp: INITIAL_CORE_HP,
      waves: ALL_WAVES,
      ...config,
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
    if (this.getTowerAt(col, row)) return { ok: false, reason: 'occupied' }
    if (this.gold < TOWER_CONFIGS[towerTypeId].cost) return { ok: false, reason: 'insufficient_gold' }
    return { ok: true }
  }

  placeTower(col: number, row: number, towerTypeId: TowerTypeId = 'pulse_cannon'):
    PlacementCheckResult & { tower?: TowerEntity } {
    const check = this.canPlaceTower(col, row, towerTypeId)
    if (!check.ok) return check

    const { cost, range, damage, cooldown } = TOWER_CONFIGS[towerTypeId]
    const tower: TowerEntity = {
      id: this.nextTowerId++, typeId: towerTypeId, level: 1,
      col, row, x: col + 0.5, y: row + 0.5,
      range, damage, cooldown, cooldownRemaining: 0,
      angle: 0, totalInvested: cost, targetEnemyId: null,
      targetingMode: 'first', totalDamageDealt: 0, killCount: 0,
    }
    this.gold -= cost
    this.towers.push(tower)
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

  upgradeTower(towerId: number): UpgradeResult {
    const result = this.canUpgradeTower(towerId)
    if (!result.ok) return result
    const { tower, cost } = result
    this.gold -= cost
    tower.totalInvested += cost
    tower.level = tower.level === 1 ? 2 : MAX_TOWER_LEVEL
    tower.damage = getTowerDamageForLevel(TOWER_CONFIGS[tower.typeId].damage, tower.level)
    return result
  }

  sellTower(towerId: number): SellResult {
    if (this.gameOver) return { ok: false, reason: 'game_over' }
    const index = this.towers.findIndex(t => t.id === towerId)
    if (index < 0) return { ok: false, reason: 'not_found' }
    const [tower] = this.towers.splice(index, 1)
    const refund = getSellRefund(tower.totalInvested)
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
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.escaped) continue
      affectedCount++
      this.applyDamage(enemy, EMP_DAMAGE)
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
    for (const group of wave.groups) {
      for (let i = 0; i < group.count; i++) {
        this.spawnQueue.push({ time: group.initialDelay + i * group.spawnInterval, group })
      }
    }
    this.spawnQueue.sort((a, b) => a.time - b.time)
    this.status = 'wave_active'
    return true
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
      this.spawnEnemy(this.spawnQueue[this.nextSpawn++].group)
    }
    this.moveEnemies(dt)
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
    }
  }

  private spawnEnemy(group: WaveSpawnGroup): void {
    const { id, speed, rewardGold, coreDamage, scoreValue, maxHp: baseHp } = ENEMY_CONFIGS[group.enemyTypeId]
    const maxHp = baseHp * group.hpMultiplier
    const { x, y } = this.path.samplePositionAtDistance(0)
    this.enemies.push({
      id: this.nextEnemyId++, typeId: id, x, y, hp: maxHp, maxHp, speed,
      pathProgress: 0, rewardGold, coreDamage, scoreValue,
      slowRemainingSec: 0, slowMultiplier: 1,
      rewardGranted: false, alive: true, escaped: false,
    })
  }

  private moveEnemies(dt: number): void {
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.escaped) continue
      const effectiveSpeed = enemy.speed * (enemy.slowRemainingSec > 0 ? enemy.slowMultiplier : 1)
      enemy.pathProgress += effectiveSpeed * dt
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
  }

  private updateTower(tower: TowerEntity, dt: number): void {
    tower.cooldownRemaining = Math.max(0, tower.cooldownRemaining - dt)
    let target: EnemyEntity | undefined
    let bestPriority = -Infinity
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.escaped) continue
      const distance = Math.hypot(enemy.x - tower.x, enemy.y - tower.y)
      if (distance > tower.range) continue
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
    this.projectiles.push({
      id: this.nextProjectileId++, sourceTowerId: tower.id, targetEnemyId: target.id,
      x: tower.x, y: tower.y, lastTargetX: target.x, lastTargetY: target.y,
      towerTypeId: tower.typeId, sourceX: tower.x, sourceY: tower.y,
      speed: projectileSpeed, damage: tower.damage, active: true,
      splashRadius, slowMultiplier, slowDurationSec,
    })
    tower.cooldownRemaining = tower.cooldown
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
    const { lastTargetX: x, lastTargetY: y, splashRadius, slowMultiplier } = shot
    const sourceTower = this.towers.find(t => t.id === shot.sourceTowerId)
    if (splashRadius > 0) {
      for (const enemy of this.enemies) {
        if (enemy.alive && !enemy.escaped && Math.hypot(enemy.x - x, enemy.y - y) <= splashRadius + EPSILON) {
          this.applyDamage(enemy, shot.damage, sourceTower)
        }
      }
    } else if (target) {
      if (slowMultiplier !== null) {
        target.slowMultiplier = Math.min(target.slowMultiplier, slowMultiplier)
        target.slowRemainingSec = Math.max(target.slowRemainingSec, shot.slowDurationSec)
      }
      this.applyDamage(target, shot.damage, sourceTower)
    }
    this.hitEvents.push({
      x, y, splashRadius, slowed: slowMultiplier !== null,
      sourceTowerId: shot.sourceTowerId, towerTypeId: shot.towerTypeId,
      sourceX: shot.sourceX, sourceY: shot.sourceY,
      targetEnemyId: shot.targetEnemyId, damage: shot.damage,
    })
  }

  private applyDamage(enemy: EnemyEntity, damage: number, sourceTower?: TowerEntity): void {
    if (sourceTower) sourceTower.totalDamageDealt += Math.min(enemy.hp, damage)
    enemy.hp = Math.max(0, enemy.hp - damage)
    if (enemy.hp > 0) return
    enemy.alive = false
    if (enemy.rewardGranted) return
    enemy.rewardGranted = true
    if (sourceTower) sourceTower.killCount++
    this.killEvents.push({
      x: enemy.x, y: enemy.y, enemyTypeId: enemy.typeId,
      rewardGold: enemy.rewardGold, isBoss: ENEMY_CONFIGS[enemy.typeId].isBoss,
    })
    this.gold += enemy.rewardGold
    this.kills++
    this.score += enemy.scoreValue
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
      mapId: this.mapId,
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
      totalWaves: this.config.waves.length,
      towers: this.towers.map(t => ({ ...t })),
      enemies: this.enemies.map(e => ({ ...e })),
      projectiles: this.projectiles.map(p => ({ ...p })),
    }
  }

  reset(): void {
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
