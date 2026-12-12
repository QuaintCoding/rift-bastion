import { describe, expect, it } from 'vitest'
import { FIXED_STEP_SEC, INITIAL_CORE_HP, INITIAL_GOLD } from '../src/game/config/constants'
import type { MapId } from '../src/game/config/mapConfig'
import type { TowerTypeId } from '../src/game/config/towerConfig'
import { ALL_WAVES } from '../src/game/config/waveConfig'
import { GameSimulation } from '../src/game/core/simulation'

type Build = [TowerTypeId, number, number]
const pulse = 'pulse_cannon'
const rail = 'railgun'
const cryo = 'cryo_emitter'
const mortar = 'plasma_mortar'

const plans: [string, MapId, Build[]][] = [
  ['balanced', 'alpha_sector', [[pulse, 3, 3], [rail, 8, 6], [cryo, 5, 6], [mortar, 5, 5],
    [pulse, 10, 4], [rail, 11, 5], [mortar, 8, 5]]],
  ['sniper', 'alpha_sector', [[rail, 5, 5], [pulse, 8, 6], [cryo, 5, 6], [rail, 8, 5],
    [rail, 11, 5], [pulse, 10, 4], [rail, 3, 3]]],
  ['splash', 'alpha_sector', [[mortar, 5, 5], [pulse, 8, 6], [cryo, 5, 6], [pulse, 3, 3],
    [mortar, 8, 5], [pulse, 10, 4], [mortar, 11, 5]]],
  ['obsidian_spiral', 'obsidian_spiral', [[pulse, 4, 7], [rail, 7, 4], [cryo, 6, 3], [mortar, 6, 2],
    [pulse, 9, 2], [rail, 8, 3], [mortar, 9, 5]]],
  ['crimson_nexus', 'crimson_nexus', [[pulse, 2, 2], [rail, 5, 5], [cryo, 4, 6], [mortar, 5, 7],
    [pulse, 8, 3], [rail, 9, 5], [mortar, 6, 5]]],
]

function play(plan: Build[], speed: 1 | 2, mapId: MapId, upgrade = true) {
  const sim = new GameSimulation({ mapId })
  sim.setSpeedMultiplier(speed)
  let frames = 0
  while (sim.startWave()) {
    // Build in order, then raise the whole line one level at a time.
    for (const [type, col, row] of plan.slice(sim.towers.length)) {
      if (!sim.placeTower(col, row, type).ok) break
    }
    if (upgrade && sim.towers.length === plan.length) {
      levels: for (const level of [1, 2]) {
        for (const tower of sim.towers) {
          if (tower.level === level && !sim.upgradeTower(tower.id).ok) break levels
        }
      }
    }
    while (sim.status === 'wave_active') {
      if (++frames > 120000) throw new Error('Campaign timed out')
      sim.advanceFrame(FIXED_STEP_SEC)
    }
  }
  const invested = sim.towers.reduce((sum, tower) => sum + tower.totalInvested, 0)
  return {
    status: sim.status, wave: sim.currentWaveIndex + 1, hp: sim.coreHp,
    gold: sim.gold, earned: sim.gold + invested - INITIAL_GOLD,
    kills: sim.kills, score: sim.score, levels: sim.towers.map(t => t.level),
    seconds: frames * FIXED_STEP_SEC,
  }
}

describe('campaign balance', () => {
  it('schedules the elite waves and final boss with escorts', () => {
    expect(ALL_WAVES.map(w => w.waveNumber)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1))
    expect(ALL_WAVES.filter(w => w.isEliteWave).map(w => w.waveNumber)).toEqual([5, 10])
    expect(ALL_WAVES.filter(w => w.isBossWave).map(w => w.waveNumber)).toEqual([15])
    for (const [number, type, count] of [[5, 'elite', 1], [10, 'elite', 2], [15, 'rift_colossus', 1]] as const) {
      const { groups } = ALL_WAVES[number - 1]
      expect(groups.filter(g => g.enemyTypeId === type).reduce((sum, g) => sum + g.count, 0)).toBe(count)
      expect(groups.some(g => g.enemyTypeId !== type && g.count > 0)).toBe(true)
    }
  })

  it('keeps the M7 final wave health multipliers', () => {
    expect(ALL_WAVES[14].groups.map(g => [g.enemyTypeId, g.hpMultiplier])).toEqual([
      ['rift_colossus', 1.85], ['juggernaut', 2.6], ['runner', 3.2],
    ])
  })

  for (const [name, mapId, plan] of plans) {
    it(name, () => {
      const { seconds, ...result } = play(plan, 1, mapId)
      const { seconds: fastSeconds, ...fast } = play(plan, 2, mapId)
      console.info(name, result, seconds, fastSeconds)
      expect(fast).toEqual(result)
      expect(Math.abs(seconds / 2 - fastSeconds)).toBeLessThan(ALL_WAVES.length * FIXED_STEP_SEC)
      expect(result).toMatchObject({ status: 'victory', wave: 15, hp: INITIAL_CORE_HP })
      expect(result.earned).toBeGreaterThanOrEqual(2000)
      expect(result.earned).toBeLessThanOrEqual(3000)
      expect(result.levels).toHaveLength(plan.length)
      expect(result.levels.every(level => level >= 2)).toBe(true)
    })
  }

  it('defeats a single unupgraded Pulse Cannon early', () => {
    const plan: Build[] = [[pulse, 3, 3]]
    const result = play(plan, 1, 'alpha_sector', false)
    const fast = play(plan, 2, 'alpha_sector', false)
    console.info('neglect', result, fast.seconds)
    expect(fast).toEqual({ ...result, seconds: fast.seconds })
    expect(result.status).toBe('defeat')
    expect(result.wave).toBeLessThan(10)
  })
})
