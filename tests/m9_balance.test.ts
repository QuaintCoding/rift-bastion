import { describe, expect, it } from 'vitest'
import { FIXED_STEP_SEC } from '../src/game/config/constants'
import { getTowerRangeForLevel, type Lv3Branch, type TowerTypeId } from '../src/game/config/towerConfig'
import { generateEndlessWave } from '../src/game/config/waveConfig'
import { GameSimulation } from '../src/game/core/simulation'

describe('M9 tower range and healing', () => {
  it('applies level, high ground and Beacon B in order immediately on upgrade', () => {
    const sim = new GameSimulation({ initialGold: 1500 })
    const plain = sim.placeTower(1, 1).tower!
    const boosted = sim.placeTower(3, 4).tower!
    const beacon = sim.placeTower(3, 5, 'orbital_beacon').tower!
    expect(boosted.effectiveRange).toBe(3)
    sim.upgradeTower(beacon.id)
    sim.upgradeTower(beacon.id, 'B')
    for (const [level, base, tile] of [[1, 2.5, 3], [2, 2.8, 3.36], [3, 3.13, 3.76]]) {
      if (level > 1) {
        expect(sim.upgradeTower(plain.id).ok).toBe(true)
        expect(sim.upgradeTower(boosted.id).ok).toBe(true)
      }
      expect(getTowerRangeForLevel(2.5, level)).toBe(base)
      expect(plain).toMatchObject({ level, range: base, effectiveRange: base })
      expect(boosted).toMatchObject({ level, range: tile, effectiveRange: tile * 1.1 })
    }
    sim.sellTower(beacon.id)
    expect(boosted.effectiveRange).toBe(3.76)
  })

  it.each([[1, 44], [4, 120]])('heals a boss at %ix HP by 2% up to 120 per Elite pulse', (hpMultiplier, heal) => {
    const sim = new GameSimulation({ waves: [{ waveNumber: 1, groups: [
      { enemyTypeId: 'elite', count: 1, spawnInterval: 0, initialDelay: 0, hpMultiplier: 1 },
      { enemyTypeId: 'rift_colossus', count: 1, spawnInterval: 0, initialDelay: 0, hpMultiplier },
    ] }] })
    sim.startWave()
    sim.step(0)
    const boss = sim.enemies[1]
    boss.hp -= 500
    sim.step(2)
    expect(boss.hp).toBe(boss.maxHp - 500 + heal)
  })
})

type Build = [TowerTypeId, number, number, Lv3Branch]
const campaign: Record<'alpha_sector' | 'crimson_nexus', Build[]> = {
  alpha_sector: [
    ['pulse_cannon', 3, 4, 'A'], ['pulse_cannon', 5, 6, 'B'],
    ['arc_tesla', 6, 5, 'A'], ['railgun', 11, 5, 'B'],
    ['plasma_mortar', 5, 5, 'B'], ['cryo_emitter', 8, 6, 'B'],
    ['railgun', 7, 5, 'B'],
  ],
  crimson_nexus: [
    ['pulse_cannon', 5, 4, 'A'], ['pulse_cannon', 5, 6, 'B'],
    ['arc_tesla', 9, 5, 'A'], ['railgun', 9, 3, 'B'],
    ['plasma_mortar', 6, 5, 'B'], ['cryo_emitter', 8, 4, 'B'],
    ['railgun', 4, 5, 'B'],
  ],
}

const reinforcements: Build[] = [
  ['railgun', 7, 2, 'B'], ['cryo_emitter', 5, 4, 'B'],
  ['orbital_beacon', 7, 4, 'A'], ['arc_tesla', 8, 5, 'A'],
  ['plasma_mortar', 6, 6, 'A'], ['pulse_cannon', 7, 6, 'B'],
  ['railgun', 10, 4, 'B'], ['orbital_beacon', 6, 4, 'A'],
  ['railgun', 8, 4, 'B'], ['arc_tesla', 10, 5, 'A'],
  ['orbital_beacon', 10, 6, 'A'], ['railgun', 12, 5, 'B'],
]

// Buy in priority order, then upgrade the line one level at a time.
function invest(sim: GameSimulation, plan: Build[]) {
  for (const [type, col, row] of plan.slice(sim.towers.length)) {
    const result = sim.placeTower(col, row, type)
    if (!result.ok) {
      expect(result.reason).toBe('insufficient_gold')
      return
    }
  }
  for (const level of [1, 2]) {
    for (const [i, tower] of sim.towers.entries()) {
      if (tower.level === level && !sim.upgradeTower(tower.id, plan[i][3]).ok) return
    }
  }
}

function playWave(sim: GameSimulation, wave: number, plan: Build[]) {
  invest(sim, plan)
  const gold = sim.gold
  expect(sim.startWave()).toBe(true)
  let phase2 = false
  const rushPulse = wave === 1 && sim.difficultyId === 'extreme'
  let spent = 0
  for (let tick = 0; tick < 120 / FIXED_STEP_SEC && sim.status === 'wave_active'; tick++) {
    sim.step(FIXED_STEP_SEC)
    // The third drone funds the first upgrade before the opening pack leaves high ground.
    if (rushPulse && sim.kills >= 3 && !spent) {
      const upgrade = sim.upgradeTower(sim.towers[0].id)
      if (!upgrade.ok) throw new Error(upgrade.reason)
      spent = upgrade.cost
    }
    if (wave >= 5 && sim.difficultyId === 'extreme' && sim.mapId === 'crimson_nexus' &&
        sim.canUseSkill('emp_overload').ok &&
        sim.enemies.some(e => e.pathProgress > sim.path.totalLength * 0.85)) {
      sim.useSkill('emp_overload')
      spent += 55
    }
    if (wave === 15 && sim.enemies.some(e => e.typeId === 'rift_colossus' && e.phase2Triggered)) phase2 = true
  }
  const kills = sim.consumeKillEvents()
  const bosses = kills.filter(k => k.isBoss).length
  const bonus = sim.gold + spent - gold - kills.reduce((sum, k) => sum + k.rewardGold, 0)
  if (wave >= 15 && wave % 5 === 0) {
    console.info(sim.mapId, sim.difficultyId, { wave, status: sim.status, hp: sim.coreHp, gold: sim.gold,
      kills: sim.kills, bosses, phase2, bonus })
  }
  expect(sim.clearedWaves).toBe(wave)
  expect(sim.status).toBe(wave === 15 ? 'victory' : 'wave_clear')
  expect(sim.coreHp, `wave ${wave}`).toBeGreaterThanOrEqual(sim.maxCoreHp - (sim.mapId === 'crimson_nexus' && sim.difficultyId === 'extreme' ? 2 : 0))
  expect(bonus).toBe(wave <= 15 ? 0 : 30 + Math.min(60, (wave - 15) * 6))
  expect(bosses).toBe(wave === 15 ? 1 : wave === 20 ? 2 : wave === 25 ? 3 : 0)
  if (wave === 15) expect(phase2).toBe(sim.difficultyId !== 'normal')
}

describe('M9 full runs', () => {
  for (const mapId of ['alpha_sector', 'crimson_nexus'] as const) {
    it.each(['hard', 'extreme'] as const)(`${mapId} %s defeats the phase two boss without leaks`, difficultyId => {
      const sim = new GameSimulation({ mapId, difficultyId })
      for (let wave = 1; wave <= 15; wave++) playWave(sim, wave, campaign[mapId])
      expect(sim.consumeBossPhaseEvents()).toMatchObject([{
        waveNumber: 15, mode: difficultyId === 'hard' ? 'shield_surge' : 'summon_and_jam',
      }])
    })
  }

  it('clears normal Alpha through all three W25 bosses with earned gold', () => {
    const sim = new GameSimulation({ mapId: 'alpha_sector', difficultyId: 'normal' })
    const plan = [...campaign.alpha_sector]
    for (let wave = 1; wave <= 15; wave++) playWave(sim, wave, plan)
    expect(sim.enableEndlessMode()).toBe(true)
    for (let wave = 16; wave <= 25; wave++) {
      plan.push(...reinforcements.slice((wave - 16) * 2, (wave - 15) * 2))
      playWave(sim, wave, plan)
    }
    for (const [, col, row, branch] of reinforcements.slice(0, 6)) {
      expect(sim.getTowerAt(col, row)).toMatchObject({ level: 3, branch })
    }
  })
})

describe('Endless progression', () => {
  it('caps boss count at three while their HP keeps scaling', () => {
    for (const wave of [25, 30]) {
      const scale = Number((2.2 * 1.135 ** (wave - 15)).toFixed(2))
      expect(generateEndlessWave(wave).groups[0]).toEqual({
        enemyTypeId: 'rift_colossus', count: 3, spawnInterval: 5.5, initialDelay: 0.3,
        hpMultiplier: Number((scale * 0.62).toFixed(2)),
      })
    }
  })

  it('pays once per clear, including overlapping waves, and caps the bonus at 90G', () => {
    // Let enemies escape to isolate wave income from kill rewards.
    const sim = new GameSimulation({ initialCoreHp: 1000 })
    const initial = sim.getSnapshot()
    for (let wave = 1; wave <= 15; wave++) {
      expect(sim.startWave()).toBe(true)
      sim.step(5)
      if (wave === 15) expect(sim.earlyCallWave().ok).toBe(false)
      sim.step(100)
    }
    expect(sim.enableEndlessMode()).toBe(true)
    expect(sim.gold).toBe(initial.gold)
    expect(sim.startWave()).toBe(true)
    sim.step(5)
    expect(sim.earlyCallWave()).toMatchObject({ ok: true, waveNumber: 17, bonusGold: 35 })
    expect(sim.gold).toBe(initial.gold + 35)
    sim.step(100)
    expect(sim.status).toBe('wave_clear')
    expect(sim.gold).toBe(initial.gold + 35 + 42)
    for (const bonus of [48, 54, 60, 66, 72, 78, 84, 90, 90]) {
      const before = sim.gold
      expect(sim.startWave()).toBe(true)
      sim.step(100)
      expect(sim.status).toBe('wave_clear')
      sim.step(100)
      expect(sim.gold).toBe(before + bonus)
    }
    sim.reset()
    expect(sim.getSnapshot()).toEqual(initial)
  })
})
