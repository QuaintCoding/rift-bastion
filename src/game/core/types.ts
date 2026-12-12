import type { EnemyTypeId } from '../config/enemyConfig'
import type { MapId } from '../config/mapConfig'
import type { TowerTypeId } from '../config/towerConfig'
import type { WaveDefinition } from '../config/waveConfig'

export interface GridCoord {
  col: number
  row: number
}

export interface WorldPoint {
  x: number
  y: number
}

export type PlacementFailureReason =
  | 'out_of_bounds'
  | 'on_path'
  | 'occupied'
  | 'insufficient_gold'
  | 'game_over'

export interface PlacementCheckResult {
  ok: boolean
  reason?: PlacementFailureReason
}

export type TargetingMode = 'first' | 'strongest' | 'weakest' | 'closest'
export const TARGETING_MODES: TargetingMode[] = ['first', 'strongest', 'weakest', 'closest']

export interface TowerEntity extends GridCoord, WorldPoint {
  targetingMode: TargetingMode
  totalDamageDealt: number
  killCount: number
  level: 1 | 2 | 3
  id: number
  typeId: TowerTypeId
  range: number
  damage: number
  cooldown: number
  cooldownRemaining: number
  angle: number
  totalInvested: number
  targetEnemyId: number | null
}

export interface EnemyEntity extends WorldPoint {
  slowRemainingSec: number
  slowMultiplier: number
  id: number
  typeId: EnemyTypeId
  hp: number
  maxHp: number
  speed: number
  pathProgress: number
  rewardGold: number
  coreDamage: number
  scoreValue: number
  rewardGranted: boolean
  alive: boolean
  escaped: boolean
}

interface AttackSource {
  towerTypeId: TowerTypeId
  sourceX: number
  sourceY: number
  splashRadius: number
}

export interface ProjectileEntity extends WorldPoint, AttackSource {
  slowMultiplier: number | null
  slowDurationSec: number
  id: number
  sourceTowerId: number
  targetEnemyId: number
  lastTargetX: number
  lastTargetY: number
  speed: number
  damage: number
  active: boolean
}

export interface HitEvent extends WorldPoint, AttackSource {
  slowed: boolean
  sourceTowerId: number
  targetEnemyId: number
  damage: number
}

export type UpgradeFailureReason = 'not_found' | 'max_level' | 'insufficient_gold' | 'game_over'
export type UpgradeResult =
  | { ok: true; tower: TowerEntity; cost: number }
  | { ok: false; reason: UpgradeFailureReason }

export type SellFailureReason = 'not_found' | 'game_over'
export type SellResult =
  | { ok: true; refund: number }
  | { ok: false; reason: SellFailureReason }

export type GameStatus = 'ready' | 'wave_active' | 'wave_clear' | 'victory' | 'defeat'
export type TimeScale = 0 | 1 | 2 | 3
export type SkillId = 'emp_overload' | 'core_repair'
export type SkillFailureReason = 'cooldown' | 'insufficient_gold' | 'no_targets' | 'core_full' | 'not_in_wave' | 'game_over'
export type SkillResult =
  | { ok: true; skillId: SkillId; affectedCount?: number; restoredHp?: number }
  | { ok: false; reason: SkillFailureReason }

export interface KillEvent extends WorldPoint {
  enemyTypeId: EnemyTypeId
  rewardGold: number
  isBoss: boolean
}

export interface SimulationSnapshot {
  readonly status: GameStatus
  readonly paused: boolean
  readonly speedMultiplier: 1 | 2 | 3
  readonly maxCoreHp: number
  readonly endlessMode: boolean
  readonly mapId: MapId
  readonly empCooldownRemaining: number
  readonly repairCooldownRemaining: number
  readonly effectiveTimeScale: TimeScale
  readonly gold: number
  readonly coreHp: number
  readonly score: number
  readonly kills: number
  readonly currentWaveIndex: number
  readonly totalWaves: number
  readonly towers: readonly Readonly<TowerEntity>[]
  readonly enemies: readonly Readonly<EnemyEntity>[]
  readonly projectiles: readonly Readonly<ProjectileEntity>[]
}

export interface SimulationConfig {
  mapId?: MapId
  initialGold: number
  initialCoreHp: number
  waypoints: GridCoord[]
  waves: WaveDefinition[]
}
