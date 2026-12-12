import { describe, expect, it } from 'vitest'
import { FIXED_STEP_SEC, INITIAL_CORE_HP, INITIAL_GOLD } from '../src/game/config/constants'
import { getSellRefund, getUpgradeCost, TOWER_IDS } from '../src/game/config/towerConfig'
import type { WaveDefinition } from '../src/game/config/waveConfig'
import { GameSimulation } from '../src/game/core/simulation'

function wave(count = 1, hpMultiplier = 1): WaveDefinition {
  return {
    waveNumber: 1,
    groups: [{ enemyTypeId: 'drone', count, hpMultiplier, initialDelay: 0, spawnInterval: 0 }],
  }
}

function advance(sim: GameSimulation, frames: number) {
  for (let i = 0; i < frames; i++) sim.advanceFrame(FIXED_STEP_SEC)
}

const waypoints = [{ col: 0, row: 2 }, { col: 1, row: 2 }]

describe('GameSimulation', () => {
  it('charges only for valid placements', () => {
    const sim = new GameSimulation({ initialGold: 100 })
    expect(sim.placeTower(0, 1)).toMatchObject({ ok: true, tower: { id: 1, x: 0.5, y: 1.5 } })
    expect(sim.gold).toBe(0)
    expect(sim.placeTower(0, 1)).toEqual({ ok: false, reason: 'occupied' })
    expect(sim.placeTower(2, 1)).toEqual({ ok: false, reason: 'insufficient_gold' })
    expect(sim.towers).toHaveLength(1)
    expect(sim.gold).toBe(0)
  })

  it.each([
    [-1, 0, 'out_of_bounds'], [16, 0, 'out_of_bounds'], [0, 10, 'out_of_bounds'],
    [1.5, 0, 'out_of_bounds'], [4, 5, 'on_path'],
  ] as const)('rejects placement at %s,%s', (col, row, reason) => {
    const sim = new GameSimulation()
    expect(sim.placeTower(col, row)).toEqual({ ok: false, reason })
    expect(sim.gold).toBe(INITIAL_GOLD)
    expect(sim.towers).toHaveLength(0)
  })

  it('prioritizes progress in range and then lower ID regardless of order', () => {
    const sim = new GameSimulation({ waves: [wave(3)] })
    sim.startWave()
    advance(sim, 1)
    const [first, second, third] = sim.enemies
    third.pathProgress = 4
    second.pathProgress = 1
    sim.placeTower(0, 1)
    advance(sim, 1)
    expect(sim.projectiles[0].targetEnemyId).toBe(second.id)
    first.pathProgress = second.pathProgress
    sim.enemies.reverse()
    advance(sim, 1)
    expect(sim.towers[0].targetEnemyId).toBe(first.id)
  })

  it.each([1, 2])('awards just one kill for %i simultaneous lethal shots', count => {
    const sim = new GameSimulation({ waves: [wave(1, 0.25)] })
    sim.placeTower(0, 1)
    if (count === 2) sim.placeTower(0, 3)
    const gold = sim.gold
    sim.startWave()
    advance(sim, 1)
    expect(sim.projectiles).toHaveLength(count)
    advance(sim, 60)
    expect(sim.getSnapshot()).toMatchObject({
      kills: 1, score: 20, gold: gold + 12, enemies: [], projectiles: [], status: 'victory',
    })
    expect(sim.consumeHitEvents()).toHaveLength(1)
    expect(sim.consumeHitEvents()).toEqual([])
  })

  it('deducts HP without rewards for escapes and allows only one active wave', () => {
    const sim = new GameSimulation({ waypoints, waves: [wave(), { ...wave(), waveNumber: 2 }] })
    expect(sim.startWave()).toBe(true)
    expect(sim.startWave()).toBe(false)
    advance(sim, 60)
    expect(sim.getSnapshot()).toMatchObject({
      status: 'wave_clear', coreHp: INITIAL_CORE_HP - 1, gold: INITIAL_GOLD, kills: 0, score: 0,
    })
    expect(sim.startWave()).toBe(true)
    advance(sim, 60)
    expect(sim.status).toBe('victory')
    expect(sim.startWave()).toBe(false)
    expect(sim.placeTower(3, 1)).toEqual({ ok: false, reason: 'game_over' })
  })

  it('prioritizes defeat if the final escape also completes the last wave', () => {
    const sim = new GameSimulation({ waypoints, initialCoreHp: 1, waves: [wave()] })
    sim.startWave()
    advance(sim, 60)
    expect(sim.getSnapshot()).toMatchObject({ status: 'defeat', coreHp: 0, enemies: [], effectiveTimeScale: 0 })
    expect(sim.placeTower(0, 1).reason).toBe('game_over')
  })

  it('freezes during pause and reproduces two normal ticks per double-speed tick', () => {
    const normal = new GameSimulation()
    const fast = new GameSimulation()
    for (const sim of [normal, fast]) {
      sim.placeTower(1, 1)
      sim.startWave()
      advance(sim, 20)
    }
    fast.togglePause()
    expect(fast.effectiveTimeScale).toBe(0)
    const paused = fast.getSnapshot()
    advance(fast, 60)
    expect(fast.getSnapshot()).toEqual(paused)
    fast.togglePause()
    fast.setSpeedMultiplier(2)
    advance(fast, 90)
    advance(normal, 180)
    expect(normal.enemies.length).toBeGreaterThan(0)
    fast.setSpeedMultiplier(1)
    expect(fast.getSnapshot()).toEqual(normal.getSnapshot())
  })

  it('resets resources, entities, hit events and ID counters', () => {
    const sim = new GameSimulation({ waves: [wave(3, 0.25)] })
    const initial = sim.getSnapshot()
    const begin = () => {
      sim.placeTower(0, 1)
      sim.startWave()
      advance(sim, 1)
      expect([sim.towers[0].id, sim.enemies[0].id, sim.projectiles[0].id]).toEqual([1, 1, 1])
    }
    begin()
    advance(sim, 43)
    expect(sim.kills).toBe(1)
    expect(sim.projectiles).toHaveLength(1)
    sim.coreHp--
    sim.toggleSpeedMultiplier()
    sim.togglePause()
    sim.reset()
    expect(sim.status).toBe('ready')
    expect(sim.getSnapshot()).toEqual(initial)
    expect(sim.consumeHitEvents()).toEqual([])
    begin()
  })
})

describe('tower economy', () => {
  it('quotes without charging and computes both upgrades from base values', () => {
    const sim = new GameSimulation()
    const tower = sim.placeTower(1, 1).tower!
    expect(tower).toMatchObject({ level: 1, damage: 16, totalInvested: 100 })
    expect(sim.canUpgradeTower(tower.id)).toMatchObject({ ok: true, cost: 75 })
    expect(sim.gold).toBe(200)
    expect(sim.upgradeTower(tower.id)).toMatchObject({
      ok: true, cost: 75, tower: { level: 2, damage: 24, totalInvested: 175 },
    })
    expect(sim.upgradeTower(tower.id)).toMatchObject({
      ok: true, cost: 120, tower: { level: 3, damage: 35, totalInvested: 295 },
    })
    expect(sim.upgradeTower(tower.id)).toEqual({ ok: false, reason: 'max_level' })
    expect(sim.gold).toBe(5)
    expect(getUpgradeCost(102, 1)).toBe(77)
    expect(getUpgradeCost(103, 2)).toBe(124)
    expect(getUpgradeCost(100, 0)).toBeNull()
    expect(getSellRefund(103)).toBe(61)
  })

  it.each(TOWER_IDS)('loses gold on every %s resale at every level', type => {
    for (const level of [1, 2, 3]) {
      const sim = new GameSimulation({ initialGold: 1000 })
      const tower = sim.placeTower(1, 1, type).tower!
      for (let i = 1; i < level; i++) expect(sim.upgradeTower(tower.id).ok).toBe(true)
      const spent = 1000 - sim.gold
      const refund = Math.floor(spent * 0.6)
      expect(sim.sellTower(tower.id)).toEqual({ ok: true, refund })
      expect(sim.getTowerAt(1, 1)).toBeUndefined()
      expect(sim.sellTower(tower.id)).toEqual({ ok: false, reason: 'not_found' })
      expect(sim.upgradeTower(tower.id)).toEqual({ ok: false, reason: 'not_found' })
      expect(sim.gold).toBe(1000 - spent + refund)
      expect(sim.gold).toBeLessThan(1000)
    }
  })

  it('blocks unaffordable upgrades and locks transactions after defeat', () => {
    const sim = new GameSimulation({ initialGold: 100, initialCoreHp: 1, waypoints, waves: [wave()] })
    sim.placeTower(15, 9)
    expect(sim.upgradeTower(1)).toEqual({ ok: false, reason: 'insufficient_gold' })
    sim.startWave()
    advance(sim, 60)
    expect(sim.sellTower(1)).toEqual({ ok: false, reason: 'game_over' })
    expect(sim.upgradeTower(1)).toEqual({ ok: false, reason: 'game_over' })
    expect(sim.gold).toBe(0)
    expect(sim.towers[0].level).toBe(1)
  })
})

describe('special attacks', () => {
  it('fires a long-range Railgun shot every 108 ticks with launch-time damage', () => {
    const sim = new GameSimulation({ waves: [wave(1, 10)] })
    sim.placeTower(0, 5, 'railgun')
    sim.startWave()
    advance(sim, 1)
    expect(sim.projectiles[0]).toMatchObject({ speed: 18, damage: 70, towerTypeId: 'railgun' })
    sim.enemies[0].speed = 0
    sim.upgradeTower(1)
    advance(sim, 107)
    expect(sim.enemies[0].hp).toBe(480)
    expect(sim.projectiles).toHaveLength(0)
    advance(sim, 1)
    expect(sim.projectiles[0].damage).toBe(105)
  })

  it('refreshes Cryo without stacking and restores speed after slow duration', () => {
    const sim = new GameSimulation({ waves: [wave()] })
    sim.placeTower(1, 1, 'cryo_emitter')
    sim.startWave()
    advance(sim, 1)
    const enemy = sim.enemies[0]
    for (const hp of [47, 39]) {
      for (let tick = 0; tick < 65 && enemy.hp > hp; tick++) advance(sim, 1)
      expect(enemy).toMatchObject({ hp, slowRemainingSec: 1.7, slowMultiplier: 0.68 })
      expect(sim.consumeHitEvents()).toMatchObject([{ slowed: true, towerTypeId: 'cryo_emitter' }])
    }
    sim.sellTower(1)
    const start = enemy.pathProgress
    advance(sim, 101)
    expect(enemy.slowRemainingSec).toBeCloseTo(FIXED_STEP_SEC)
    advance(sim, 1)
    expect(enemy.pathProgress - start).toBeCloseTo(1.1 * 0.68 * 1.7)
    expect(enemy).toMatchObject({ slowRemainingSec: 0, slowMultiplier: 1 })
    const end = enemy.pathProgress
    advance(sim, 1)
    expect(enemy.pathProgress - end).toBeCloseTo(1.1 * FIXED_STEP_SEC)
  })

  it('damages each target once up to and including the 1.0-cell boundary', () => {
    const sim = new GameSimulation({ waves: [wave(4)] })
    sim.startWave()
    advance(sim, 1)
    sim.enemies.forEach((enemy, i) => {
      enemy.speed = 0
      enemy.pathProgress = [1, 0.5, 0, -0.001][i]
    })
    sim.enemies[3].pathProgress = 2.001
    sim.setTowerTargeting(sim.placeTower(1, 1, 'plasma_mortar').tower!.id, 'weakest')
    sim.enemies.forEach((e, i) => { if (i > 0) e.hp = 54 })
    sim.enemies[0].hp = 50
    advance(sim, 20)
    expect(sim.enemies.map(e => e.hp)).toEqual([12, 16, 16, 54])
    expect(sim.consumeHitEvents()).toMatchObject([{
      towerTypeId: 'plasma_mortar', splashRadius: 1, x: 1.5, y: 2.5,
      sourceX: 1.5, sourceY: 1.5, slowed: false,
    }])
  })

  it('detonates at the last tracked position after a faster shot kills the primary', () => {
    const sim = new GameSimulation({ waves: [wave(2)], initialGold: 340 })
    sim.placeTower(0, 4, 'plasma_mortar')
    sim.placeTower(0, 1, 'railgun')
    sim.startWave()
    advance(sim, 5)
    expect(sim.kills).toBe(1)
    const [shot] = sim.projectiles
    expect(shot.lastTargetX).toBeGreaterThan(0.5 + 1.1 * FIXED_STEP_SEC)
    advance(sim, 20)
    expect(sim.enemies[0].hp).toBe(17)
    expect(sim.consumeHitEvents()).toMatchObject([
      { towerTypeId: 'railgun' },
      { x: shot.lastTargetX, y: shot.lastTargetY, splashRadius: 1 },
    ])
    expect(sim.gold).toBe(27)
    expect(sim.kills).toBe(1)
  })

  it('discards a single-target shot when its target escapes', () => {
    const sim = new GameSimulation({ waypoints, waves: [wave()] })
    sim.startWave()
    advance(sim, 52)
    sim.placeTower(0, 1)
    advance(sim, 1)
    expect(sim.projectiles).toHaveLength(1)
    advance(sim, 10)
    expect(sim.projectiles).toHaveLength(0)
    expect(sim.consumeHitEvents()).toEqual([])
    expect(sim.kills).toBe(0)
  })

  it('loses five core HP when the boss escapes', () => {
    const boss = wave()
    boss.groups[0].enemyTypeId = 'rift_colossus'
    const sim = new GameSimulation({ waypoints, waves: [boss] })
    sim.startWave()
    advance(sim, 140)
    expect(sim.coreHp).toBe(15)
    expect(sim.gold).toBe(INITIAL_GOLD)
    expect(sim.kills).toBe(0)
  })
})
