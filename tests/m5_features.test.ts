import { describe, expect, it } from 'vitest'
import { FIXED_STEP_SEC } from '../src/game/config/constants'
import { generateEndlessWave } from '../src/game/config/waveConfig'
import { GameSimulation } from '../src/game/core/simulation'
import { createPrefsService, PREFS_KEY, STORAGE_KEY } from '../src/game/systems/storage'

function activeWave(count = 1) {
  const sim = new GameSimulation({ waves: [{ waveNumber: 1, groups: [
    { enemyTypeId: 'drone', count, initialDelay: 0, spawnInterval: 0, hpMultiplier: 1 },
  ] }] })
  sim.startWave()
  sim.step(0)
  return sim
}

describe('tower targeting and statistics', () => {
  it.each([
    ['first', 1], ['strongest', 2], ['weakest', 3], ['closest', 4],
  ] as const)('selects by %s and breaks ties by progress then ID', (mode, expected) => {
    const sim = activeWave(4)
    const tower = sim.placeTower(2, 1).tower!
    sim.enemies.forEach((enemy, i) => {
      enemy.pathProgress = [4, 3, 0, 2][i]
      enemy.hp = [35, 55, 5, 20][i]
    })
    expect(sim.setTowerTargeting(tower.id, mode)).toBe(true)
    sim.step(0)
    expect(tower.targetEnemyId).toBe(expected)
    for (const enemy of sim.enemies) {
      enemy.hp = 20
      enemy.pathProgress = enemy.id === 1 ? 1 : 3
    }
    sim.enemies.reverse()
    sim.step(0)
    expect(tower.targetEnemyId).toBe(2)
  })

  it('cycles from first and handles missing towers', () => {
    const sim = new GameSimulation()
    const tower = sim.placeTower(0, 1).tower!
    expect(tower).toMatchObject({ targetingMode: 'first', totalDamageDealt: 0, killCount: 0 })
    expect(Array.from({ length: 4 }, () => sim.cycleTowerTargeting(tower.id)))
      .toEqual(['strongest', 'weakest', 'closest', 'first'])
    expect(sim.setTowerTargeting(99, 'closest')).toBe(false)
    expect(sim.cycleTowerTargeting(99)).toBeNull()
  })

  it('credits a direct kill only for remaining HP', () => {
    const sim = activeWave()
    const tower = sim.placeTower(0, 1, 'railgun').tower!
    sim.step(0.15)
    expect(tower).toMatchObject({ totalDamageDealt: 55, killCount: 1 })
    expect(sim.consumeKillEvents()).toHaveLength(1)
  })

  it('credits every splash victim including nonlethal damage', () => {
    const sim = activeWave(3)
    sim.enemies[0].hp = 10
    sim.enemies[1].hp = 15
    const tower = sim.placeTower(0, 1, 'plasma_mortar').tower!
    sim.step(0.2)
    expect(tower).toMatchObject({ totalDamageDealt: 61, killCount: 2 })
    expect(sim.enemies[0].hp).toBe(19)
    expect(sim.consumeKillEvents()).toHaveLength(2)
  })
})

describe('EMP overload and core repair', () => {
  it('checks wave, live targets and funds in order without charging', () => {
    const sim = new GameSimulation({ initialGold: 59 })
    expect(sim.useSkill('emp_overload')).toEqual({ ok: false, reason: 'not_in_wave' })
    sim.startWave()
    expect(sim.useSkill('emp_overload')).toEqual({ ok: false, reason: 'no_targets' })
    sim.step(0.3)
    expect(sim.useSkill('emp_overload')).toEqual({ ok: false, reason: 'insufficient_gold' })
    sim.enemies[0].escaped = true
    expect(sim.canUseSkill('emp_overload')).toEqual({ ok: false, reason: 'no_targets' })
    expect(sim.gold).toBe(59)
  })

  it('damages all live enemies and keeps the strongest and longest slow', () => {
    const sim = activeWave(3)
    Object.assign(sim.enemies[1], { slowMultiplier: 0.5, slowRemainingSec: 4 })
    Object.assign(sim.enemies[2], { slowMultiplier: 0.7, slowRemainingSec: 1 })
    const before = sim.getSnapshot()
    expect(sim.canUseSkill('emp_overload').ok).toBe(true)
    expect(sim.getSnapshot()).toEqual(before)
    expect(sim.useSkill('emp_overload')).toEqual({ ok: true, skillId: 'emp_overload', affectedCount: 3 })
    expect(sim.enemies.map(e => [e.hp, e.slowMultiplier, e.slowRemainingSec]))
      .toEqual([[30, 0.65, 2.5], [30, 0.5, 4], [30, 0.65, 2.5]])
    expect(sim.useSkill('emp_overload')).toEqual({ ok: false, reason: 'cooldown' })
    expect(sim.getSnapshot()).toMatchObject({ gold: 240, empCooldownRemaining: 22 })
  })

  it('settles an EMP kill once even with an incoming shot', () => {
    const sim = activeWave()
    const tower = sim.placeTower(0, 1).tower!
    sim.step(0)
    sim.enemies[0].hp = 25
    sim.useSkill('emp_overload')
    sim.step(1)
    expect(sim.getSnapshot()).toMatchObject({
      status: 'victory', kills: 1, score: 20, gold: 152, enemies: [], projectiles: [],
    })
    expect(tower).toMatchObject({ killCount: 0, totalDamageDealt: 0 })
    expect(sim.consumeKillEvents()).toEqual([
      { x: 0.5, y: 2.5, enemyTypeId: 'drone', rewardGold: 12, isBoss: false },
    ])
    expect(sim.consumeKillEvents()).toEqual([])
    expect(sim.useSkill('emp_overload')).toEqual({ ok: false, reason: 'game_over' })
  })

  it('preserves defeat priority and blocks repair after defeat', () => {
    const sim = activeWave()
    sim.coreHp = 0
    sim.enemies[0].hp = 1
    sim.useSkill('emp_overload')
    expect(sim.status).toBe('defeat')
    expect(sim.useSkill('core_repair')).toEqual({ ok: false, reason: 'game_over' })
  })

  it.each([[2, 3], [6, 1]])('repairs from %i HP up to the configured cap', (hp, restoredHp) => {
    const sim = new GameSimulation({ initialCoreHp: 7 })
    expect(sim.useSkill('core_repair')).toEqual({ ok: false, reason: 'core_full' })
    sim.coreHp = hp
    expect(sim.useSkill('core_repair')).toEqual({ ok: true, skillId: 'core_repair', restoredHp })
    expect(sim.useSkill('core_repair')).toEqual({ ok: false, reason: 'cooldown' })
    expect(sim.getSnapshot()).toMatchObject({
      coreHp: hp + restoredHp, maxCoreHp: 7, gold: 210, repairCooldownRemaining: 30,
    })
  })

  it('rejects unaffordable repair and ticks both cooldowns only during active play', () => {
    const sim = new GameSimulation({ initialGold: 89 })
    sim.coreHp = 10
    expect(sim.useSkill('core_repair')).toEqual({ ok: false, reason: 'insufficient_gold' })
    sim.gold = 500
    sim.useSkill('core_repair')
    sim.step(1)
    expect(sim.repairCooldownRemaining).toBe(30)
    sim.startWave()
    sim.step(0.3)
    sim.useSkill('emp_overload')
    sim.setPaused(true)
    sim.step(5)
    expect(sim.empCooldownRemaining).toBe(22)
    expect(sim.repairCooldownRemaining).toBeCloseTo(29.7)
    sim.setPaused(false)
    sim.step(22)
    expect(sim.canUseSkill('emp_overload').ok).toBe(true)
    expect(sim.repairCooldownRemaining).toBeCloseTo(7.7)
    sim.step(8)
    expect(sim.repairCooldownRemaining).toBe(0)
  })
})

describe('maps, endless waves and speed', () => {
  it('blocks the Crimson Nexus route and simulates the opening wave', () => {
    const sim = new GameSimulation({ mapId: 'crimson_nexus' })
    expect(sim.getSnapshot().mapId).toBe('crimson_nexus')
    expect(sim.path.totalLength).toBe(34)
    expect(sim.path.pathCellKeys.size).toBe(35)
    expect(sim.path.samplePositionAtDistance(34)).toEqual({ x: 15.5, y: 8.5, reachedEnd: true })
    for (const [col, row] of [[0, 1], [3, 5], [5, 8], [7, 4], [9, 2], [11, 6], [15, 8]]) {
      expect(sim.canPlaceTower(col, row)).toEqual({ ok: false, reason: 'on_path' })
    }
    expect(sim.placeTower(2, 2).ok).toBe(true)
    expect(sim.placeTower(5, 5, 'railgun').ok).toBe(true)
    expect(sim.startWave()).toBe(true)
    for (let i = 0; i < 2400; i++) sim.step(FIXED_STEP_SEC)
    expect(sim.status).toBe('wave_clear')
    expect(sim.kills).toBe(10)
  })

  it('plays on the 33-unit Obsidian path and honors explicit waypoints', () => {
    const mapId = 'obsidian_spiral'
    const sim = new GameSimulation({ mapId })
    expect(sim.getSnapshot().mapId).toBe(mapId)
    expect(sim.path.totalLength).toBe(33)
    expect(sim.path.pathCellKeys.size).toBe(34)
    expect(sim.path.samplePositionAtDistance(33)).toEqual({ x: 15.5, y: 4.5, reachedEnd: true })
    for (const [col, row] of [[0, 8], [5, 4], [7, 1], [10, 6], [13, 5], [15, 4]]) {
      expect(sim.canPlaceTower(col, row)).toEqual({ ok: false, reason: 'on_path' })
    }
    expect(sim.canPlaceTower(4, 2).ok).toBe(true)
    expect(sim.placeTower(0, 7, 'railgun').ok).toBe(true)
    sim.startWave()
    for (let i = 0; i < 2400; i++) sim.step(FIXED_STEP_SEC)
    expect(sim.kills).toBeGreaterThan(0)
    expect(sim.status).toBe('wave_clear')
    const custom = new GameSimulation({ mapId, waypoints: [{ col: 1, row: 1 }] })
    expect(custom.path.totalLength).toBe(0)
  })

  it('generates reproducible scaled waves with alternating elites and boss escorts', () => {
    const even = generateEndlessWave(16)
    expect(even).toEqual(generateEndlessWave(16))
    expect(even.isEliteWave).toBe(true)
    expect(even.groups.map(g => [g.enemyTypeId, g.count, g.spawnInterval, g.initialDelay])).toEqual([
      ['juggernaut', 7, 1.3, 0.3], ['drone', 7, 0.5, 2],
      ['runner', 7, 0.45, 5], ['elite', 2, 2.8, 1.8],
    ])
    expect(even.groups.every(g => g.hpMultiplier === Number((1.75 * 1.095).toFixed(2)))).toBe(true)
    const odd = generateEndlessWave(17)
    expect(odd.isEliteWave).toBe(false)
    expect(odd.groups.some(g => g.enemyTypeId === 'elite')).toBe(false)
    const boss = generateEndlessWave(20)
    expect(boss.isBossWave).toBe(true)
    expect(boss.groups.map(g => [g.enemyTypeId, g.count, g.spawnInterval, g.initialDelay])).toEqual([
      ['rift_colossus', 2, 5.5, 0.3], ['elite', 2, 2.8, 1.8],
      ['juggernaut', 9, 1.2, 2.2], ['runner', 13, 0.45, 4.2],
    ])
    const scale = Number((1.75 * 1.095 ** 5).toFixed(2))
    expect(boss.groups.map(g => g.hpMultiplier)).toEqual([Number((scale * 0.72).toFixed(2)), scale, scale, scale])
  })

  it('continues from campaign victory through the Wave 20 bosses and resets', () => {
    const sim = new GameSimulation({ initialCoreHp: 1000 })
    const initial = sim.getSnapshot()
    expect(sim.enableEndlessMode()).toBe(false)
    expect(sim.getWaveDefinition(15)).toBeUndefined()
    for (let i = 0; i < 15; i++) {
      expect(sim.startWave()).toBe(true)
      sim.step(100)
    }
    expect(sim.status).toBe('victory')
    expect(sim.enableEndlessMode()).toBe(true)
    expect(sim.status).toBe('wave_clear')
    for (let wave = 16; wave <= 20; wave++) {
      expect(sim.startWave()).toBe(true)
      sim.step(wave === 20 ? 6.5 : 4)
      expect(sim.currentWaveIndex).toBe(wave - 1)
      expect(sim.enemies.length).toBeGreaterThan(0)
      if (wave === 20) {
        const bosses = sim.enemies.filter(e => e.typeId === 'rift_colossus')
        expect(bosses).toHaveLength(2)
        bosses[0].hp = 1
        sim.useSkill('emp_overload')
        expect(sim.consumeKillEvents()).toMatchObject([{ isBoss: true, rewardGold: 150 }])
      }
      sim.step(100)
      expect(sim.status).toBe('wave_clear')
    }
    expect(sim.startWave()).toBe(true)
    sim.useSkill('core_repair')
    sim.reset()
    expect(sim.getSnapshot()).toEqual(initial)
    expect(sim.consumeKillEvents()).toEqual([])
  })

  it('cycles speeds and simulates three fixed ticks per frame at 3x', () => {
    const fast = new GameSimulation()
    const normal = new GameSimulation()
    expect(Array.from({ length: 3 }, () => fast.cycleSpeedMultiplier())).toEqual([2, 3, 1])
    fast.setSpeedMultiplier(3)
    for (const sim of [fast, normal]) {
      sim.placeTower(1, 1)
      sim.startWave()
    }
    for (let i = 0; i < 120; i++) {
      expect(fast.advanceFrame(FIXED_STEP_SEC)).toBe(3)
      for (let j = 0; j < 3; j++) normal.advanceFrame(FIXED_STEP_SEC)
    }
    fast.setSpeedMultiplier(1)
    expect(fast.getSnapshot()).toEqual(normal.getSnapshot())
  })
})

describe('extended preferences', () => {
  function memory() {
    const values = new Map<string, string>()
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
    }
  }

  it('persists settings and independent per-map maxima without changing legacy saves', () => {
    const backend = memory()
    backend.setItem(STORAGE_KEY, 'legacy')
    const prefs = createPrefsService(backend)
    prefs.update({ autoWave: true, selectedMapId: 'obsidian_spiral' })
    prefs.update({ speedMultiplier: 3 })
    prefs.recordMapRun('alpha_sector', 150, 3)
    prefs.recordMapRun('alpha_sector', 100, 7)
    prefs.recordMapRun('obsidian_spiral', 90, 16)
    expect(createPrefsService(backend).load()).toEqual({
      autoWave: true, selectedMapId: 'obsidian_spiral', speedMultiplier: 3,
      mapRecords: {
        alpha_sector: { highScore: 150, bestWave: 7 },
        obsidian_spiral: { highScore: 90, bestWave: 16 },
      },
    })
    expect(backend.getItem(STORAGE_KEY)).toBe('legacy')
  })

  it.each(['{', 'null', '{"selectedMapId":"other","speedMultiplier":4,"autoWave":1,"mapRecords":{"alpha_sector":{"highScore":-1,"bestWave":3}}}'])(
    'recovers from invalid data %s', raw => {
      const backend = memory()
      backend.setItem(PREFS_KEY, raw)
      const prefs = createPrefsService(backend)
      expect(prefs.load()).toEqual({
        selectedMapId: 'alpha_sector', autoWave: false, speedMultiplier: 1, mapRecords: {},
      })
      prefs.update({ autoWave: true })
      expect(prefs.load().autoWave).toBe(true)
    },
  )

  it('handles denied reads and writes', () => {
    function denied(): never { throw new Error('denied') }
    const prefs = createPrefsService({ getItem: denied, setItem: denied })
    expect(prefs.load()).toEqual(createPrefsService().load())
    expect(prefs.update({ speedMultiplier: 3 }).speedMultiplier).toBe(3)
    expect(prefs.recordMapRun('alpha_sector', 75, 2).mapRecords.alpha_sector?.highScore).toBe(75)
  })
})
