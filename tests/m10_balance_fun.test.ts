import { describe, expect, it } from 'vitest'
import {
  EMP_DAMAGE, EMP_HP_RATIO_BOSS, EMP_HP_RATIO_NORMAL, EMP_SHIELD_MULTIPLIER,
  EMP_SLOW_DURATION_SEC, EMP_SLOW_MULTIPLIER, FIXED_STEP_SEC,
} from '../src/game/config/constants'
import { DIFFICULTY_IDS, type DifficultyId } from '../src/game/config/difficultyConfig'
import { MAP_CONFIGS, MAP_IDS, type MapId } from '../src/game/config/mapConfig'
import type { Lv3Branch, TowerTypeId } from '../src/game/config/towerConfig'
import { GameSimulation } from '../src/game/core/simulation'

type BuildStep = [TowerTypeId, number, number, Lv3Branch]

function getBestCells(mapId: MapId, preferBuff = true) {
  const sim = new GameSimulation({ mapId })
  const cells: { col: number; row: number; score: number }[] = []
  for (let col = 0; col < 16; col++) {
    for (let row = 0; row < 10; row++) {
      if (sim.path.isPathCell(col, row)) continue
      const tile = MAP_CONFIGS[mapId].tacticalTiles.find(t => t.col === col && t.row === row)
      if (tile?.type === 'blocked') continue
      let coverage = 0
      for (let d = 0; d <= sim.path.totalLength; d += 0.5) {
        const p = sim.path.samplePositionAtDistance(d)
        if (Math.hypot(p.x - (col + 0.5), p.y - (row + 0.5)) <= 2.6) coverage++
      }
      cells.push({ col, row, score: coverage + (preferBuff && tile ? 10 : 0) })
    }
  }
  return cells.sort((a, b) => b.score - a.score)
}

function runCampaign(
  mapId: MapId,
  difficultyId: DifficultyId,
  plan: BuildStep[],
  opts: { midWaveBuy?: boolean; useEmp?: boolean } = {},
) {
  const sim = new GameSimulation({ mapId, difficultyId })
  const peaks: number[] = []
  const buy = () => {
    for (const [type, col, row] of plan.slice(sim.towers.length)) {
      if (!sim.placeTower(col, row, type).ok) break
    }
    if (sim.towers.length === plan.length) {
      for (const lv of [1, 2]) {
        for (const [i, tower] of sim.towers.entries()) {
          if (tower.level === lv && !sim.upgradeTower(tower.id, plan[i][3]).ok) return
        }
      }
    }
  }

  for (let wave = 1; wave <= 15; wave++) {
    buy()
    if (!sim.startWave()) break
    let peak = 0
    for (let tick = 0; tick < 60 * 150 && sim.status === 'wave_active'; tick++) {
      sim.step(FIXED_STEP_SEC)
      for (const enemy of sim.enemies) {
        if (enemy.pathProgress > peak) peak = enemy.pathProgress
      }
      if (opts.midWaveBuy && tick % 30 === 0) buy()
      if (opts.useEmp && peak > sim.path.totalLength * 0.78 && sim.canUseSkill('emp_overload').ok) {
        sim.useSkill('emp_overload')
      }
    }
    peaks.push(Math.round((peak / sim.path.totalLength) * 100))
    if (sim.status === 'defeat') break
  }

  return { status: sim.status, coreHp: sim.coreHp, maxCoreHp: sim.maxCoreHp, peaks, cleared: sim.clearedWaves }
}

describe('M10 objective balance & fun-factor verification', () => {
  it('prevents Cryo-only victories and rewards mixed synergy over Pulse-only spam on Alpha Hard', () => {
    const cells = getBestCells('alpha_sector', true)
    const cryoOnly: BuildStep[] = cells.slice(0, 8).map(c => ['cryo_emitter', c.col, c.row, 'A'])
    const pulseOnly: BuildStep[] = cells.slice(0, 8).map(c => ['pulse_cannon', c.col, c.row, 'A'])
    const mixedSynergy: BuildStep[] = [
      ['pulse_cannon', cells[0].col, cells[0].row, 'B'],
      ['pulse_cannon', cells[1].col, cells[1].row, 'A'],
      ['cryo_emitter', cells[2].col, cells[2].row, 'B'],
      ['railgun', cells[3].col, cells[3].row, 'B'],
      ['plasma_mortar', cells[4].col, cells[4].row, 'A'],
      ['railgun', cells[5].col, cells[5].row, 'A'],
      ['plasma_mortar', cells[6].col, cells[6].row, 'B'],
      ['cryo_emitter', cells[7].col, cells[7].row, 'A'],
    ]

    const cryoResult = runCampaign('alpha_sector', 'hard', cryoOnly, { midWaveBuy: true })
    const pulseResult = runCampaign('alpha_sector', 'hard', pulseOnly, { midWaveBuy: true })
    const mixedResult = runCampaign('alpha_sector', 'hard', mixedSynergy, { midWaveBuy: true })

    expect(cryoResult.status).toBe('defeat')
    expect(pulseResult.coreHp).toBeLessThan(pulseResult.maxCoreHp)
    expect(mixedResult.status).toBe('victory')
    expect(mixedResult.coreHp).toBeGreaterThan(pulseResult.coreHp)
  })

  it('orders map difficulty strictly as alpha_sector < obsidian_spiral < crimson_nexus', () => {
    const [alpha, obsidian, crimson] = MAP_IDS.map(id => MAP_CONFIGS[id])
    expect(alpha.enemyHpMultiplier).toBeLessThan(obsidian.enemyHpMultiplier)
    expect(obsidian.enemyHpMultiplier).toBeLessThan(crimson.enemyHpMultiplier)
    expect(alpha.enemySpeedMultiplier).toBeLessThan(obsidian.enemySpeedMultiplier)
    expect(obsidian.enemySpeedMultiplier).toBeLessThan(crimson.enemySpeedMultiplier)
  })

  it('keeps all 3 maps x 3 difficulties winnable while maintaining boss wave tension', () => {
    const humanPlans: Record<MapId, BuildStep[]> = {
      alpha_sector: [
        ['pulse_cannon', 3, 4, 'B'], ['pulse_cannon', 5, 6, 'A'],
        ['cryo_emitter', 6, 5, 'B'], ['arc_tesla', 11, 5, 'A'],
        ['railgun', 8, 6, 'B'], ['plasma_mortar', 5, 5, 'A'],
        ['orbital_beacon', 7, 5, 'B'], ['railgun', 7, 2, 'B'],
      ],
      obsidian_spiral: [
        ['pulse_cannon', 4, 5, 'B'], ['pulse_cannon', 8, 3, 'A'],
        ['cryo_emitter', 7, 4, 'B'], ['arc_tesla', 11, 5, 'A'],
        ['railgun', 6, 3, 'B'], ['plasma_mortar', 9, 5, 'A'],
        ['orbital_beacon', 6, 2, 'B'], ['railgun', 9, 2, 'B'],
      ],
      crimson_nexus: [
        ['pulse_cannon', 5, 4, 'B'], ['pulse_cannon', 5, 6, 'A'],
        ['cryo_emitter', 9, 5, 'B'], ['arc_tesla', 9, 3, 'A'],
        ['railgun', 4, 5, 'B'], ['plasma_mortar', 6, 5, 'A'],
        ['orbital_beacon', 8, 5, 'B'], ['railgun', 8, 4, 'B'],
      ],
    }

    for (const mapId of MAP_IDS) {
      for (const difficultyId of DIFFICULTY_IDS) {
        const res = runCampaign(mapId, difficultyId, humanPlans[mapId], {
          midWaveBuy: true,
          useEmp: difficultyId !== 'normal',
        })
        expect(res.status, `${mapId} ${difficultyId}`).toBe('victory')
        expect(res.cleared, `${mapId} ${difficultyId}`).toBe(15)
        // W15 Boss should push meaningfully past spawn (> 30%) rather than getting spawn-camped
        expect(res.peaks[14], `${mapId} ${difficultyId} boss peak`).toBeGreaterThanOrEqual(30)
      }
    }
  })

  it('gives Elites energy shields and scales EMP with maxHP + 3x shield shred', () => {
    const sim = new GameSimulation({
      difficultyId: 'hard',
      waves: [{
        waveNumber: 1,
        groups: [
          { enemyTypeId: 'elite', count: 1, spawnInterval: 0, initialDelay: 0, hpMultiplier: 2 },
          { enemyTypeId: 'rift_colossus', count: 1, spawnInterval: 0, initialDelay: 0, hpMultiplier: 2 },
        ],
      }],
    })
    sim.startWave()
    sim.step(0)
    const [elite, boss] = sim.enemies
    expect(elite.maxShield).toBe(Math.round(elite.maxHp * 0.25 * 1.5))
    expect(elite.shield).toBe(elite.maxShield)

    const bossHpBefore = boss.hp
    const eliteShieldBefore = elite.shield
    const empResult = sim.useSkill('emp_overload')
    expect(empResult).toEqual({ ok: true, skillId: 'emp_overload', affectedCount: 2 })

    const expectedEliteDmg = Math.max(EMP_DAMAGE, Math.round(elite.maxHp * EMP_HP_RATIO_NORMAL))
    const expectedBossDmg = Math.max(EMP_DAMAGE, Math.round(boss.maxHp * EMP_HP_RATIO_BOSS))
    expect(elite.shield).toBeCloseTo(Math.max(0, eliteShieldBefore - expectedEliteDmg * EMP_SHIELD_MULTIPLIER))
    expect(boss.hp).toBeCloseTo(bossHpBefore - expectedBossDmg)
    expect(elite.slowMultiplier).toBe(EMP_SLOW_MULTIPLIER)
    expect(elite.slowRemainingSec).toBe(EMP_SLOW_DURATION_SEC)
  })
})
