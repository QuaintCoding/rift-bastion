import type { EnemyTypeId } from './enemyConfig'

export interface WaveSpawnGroup {
  enemyTypeId: EnemyTypeId
  count: number
  spawnInterval: number
  /** Seconds from wave start to this group's first spawn. */
  initialDelay: number
  hpMultiplier: number
}

export interface WaveDefinition {
  waveNumber: number
  titleKo?: string
  isEliteWave?: boolean
  isBossWave?: boolean
  groups: WaveSpawnGroup[]
}

function group(enemyTypeId: EnemyTypeId, count: number, spawnInterval: number,
               initialDelay: number, hpMultiplier: number): WaveSpawnGroup {
  return { enemyTypeId, count, spawnInterval, initialDelay, hpMultiplier }
}

export const ALL_WAVES: WaveDefinition[] = [
  { waveNumber: 1, groups: [
    group('drone', 10, 1.1, 0.3, 1),
  ] },
  { waveNumber: 2, groups: [
    group('drone', 11, 0.95, 0.3, 1.1),
  ] },
  { waveNumber: 3, groups: [
    group('runner', 12, 0.85, 0.3, 1.1),
  ] },
  { waveNumber: 4, groups: [
    group('juggernaut', 4, 2.3, 0.3, 1),
    group('drone', 4, 1.3, 1, 1.2),
  ] },
  { waveNumber: 5, isEliteWave: true, groups: [
    group('elite', 1, 0, 2, 1),
    group('drone', 6, 1, 0.3, 1.3),
    group('runner', 4, 0.65, 4, 1.25),
  ] },
  { waveNumber: 6, groups: [
    group('drone', 7, 0.6, 0.3, 1.5),
    group('runner', 7, 0.65, 3, 1.5),
  ] },
  { waveNumber: 7, groups: [
    group('juggernaut', 4, 2, 0.3, 1.3),
    group('runner', 7, 0.75, 2, 1.6),
  ] },
  { waveNumber: 8, groups: [
    group('drone', 8, 0.5, 1, 2),
    group('juggernaut', 4, 1.9, 0.3, 1.7),
  ] },
  { waveNumber: 9, groups: [
    group('juggernaut', 3, 2, 0.3, 1.9),
    group('drone', 5, 0.7, 2, 2.25),
    group('runner', 6, 0.6, 4, 2.25),
  ] },
  { waveNumber: 10, isEliteWave: true, groups: [
    group('elite', 2, 4, 0.3, 1.8),
    group('drone', 6, 0.6, 1, 2.25),
    group('runner', 5, 0.55, 4, 2.25),
  ] },
  { waveNumber: 11, groups: [
    group('juggernaut', 5, 1.6, 0.3, 2.15),
    group('runner', 8, 0.55, 3, 2.7),
  ] },
  { waveNumber: 12, groups: [
    group('drone', 9, 0.45, 1, 2.9),
    group('juggernaut', 5, 1.5, 0.3, 2.35),
  ] },
  { waveNumber: 13, groups: [
    group('juggernaut', 5, 1.4, 0.3, 2.65),
    group('drone', 5, 0.55, 2, 3.1),
    group('runner', 6, 0.5, 4, 3.1),
  ] },
  { waveNumber: 14, groups: [
    group('juggernaut', 6, 1.3, 0.3, 2.8),
    group('drone', 6, 0.5, 2, 3.2),
    group('runner', 6, 0.45, 5, 3.2),
  ] },
  { waveNumber: 15, isBossWave: true, groups: [
    group('rift_colossus', 1, 0, 0.3, 1.85),
    group('juggernaut', 4, 1.8, 2, 2.6),
    group('runner', 8, 0.5, 6, 3.2),
  ] },
]

export const M1_WAVES = ALL_WAVES

export function generateEndlessWave(waveNumber: number): WaveDefinition {
  const depth = Math.max(1, waveNumber - 15)
  const scale = Number((1.75 * Math.pow(1.095, depth)).toFixed(2))
  if (waveNumber % 5 === 0) {
    const bossCount = Math.min(3, Math.max(1, Math.floor((waveNumber - 10) / 5)))
    const bossScale = Number((scale * (bossCount === 1 ? 0.92 : bossCount === 2 ? 0.72 : 0.56)).toFixed(2))
    return { waveNumber, isBossWave: true, titleKo: '무한 보스 웨이브', groups: [
      group('rift_colossus', bossCount, 5.5, 0.3, bossScale),
      group('elite', 2, 2.8, 1.8, scale),
      group('juggernaut', 4 + Math.min(5, depth), 1.2, 2.2, scale),
      group('runner', 8 + Math.min(6, depth), 0.45, 4.2, scale),
    ] }
  }

  const isEliteWave = waveNumber % 2 === 0
  const groups = [
    group('juggernaut', 6 + Math.min(6, depth), 1.3, 0.3, scale),
    group('drone', 6 + Math.min(8, depth), 0.5, 2, scale),
    group('runner', 6 + Math.min(8, depth), 0.45, 5, scale),
  ]
  if (isEliteWave) groups.push(group('elite', 2, 2.8, 1.8, scale))
  return { waveNumber, isEliteWave, groups }
}
