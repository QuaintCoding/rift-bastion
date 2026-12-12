import { describe, expect, it } from 'vitest'
import type { DifficultyId } from '../src/game/config/difficultyConfig'
import type { EnemyTypeId } from '../src/game/config/enemyConfig'
import { getTacticalTile, MAP_CONFIGS, MAP_IDS } from '../src/game/config/mapConfig'
import type { Lv3Branch, TowerTypeId } from '../src/game/config/towerConfig'
import { GameSimulation } from '../src/game/core/simulation'
import { createPrefsService, getUnlockedTowers, PREFS_KEY } from '../src/game/systems/storage'

function wave(enemyTypeId: EnemyTypeId, count = 1, hpMultiplier = 1, waveNumber = 1) {
  return { waveNumber, groups: [{ enemyTypeId, count, hpMultiplier, initialDelay: 0, spawnInterval: 0 }] }
}

function battle(type: EnemyTypeId = 'drone', count = 1, hp = 10, difficultyId: DifficultyId = 'normal') {
  const sim = new GameSimulation({ initialGold: 5000, difficultyId, waves: [wave(type, count, hp)] })
  sim.startWave()
  sim.step(0)
  for (const enemy of sim.enemies) enemy.speed = 0
  return sim
}

function build(sim: GameSimulation, type: TowerTypeId, branch?: Lv3Branch, col = 0, row = 1) {
  const tower = sim.placeTower(col, row, type).tower!
  if (branch) {
    expect(sim.upgradeTower(tower.id).ok).toBe(true)
    expect(tower.branch).toBeNull()
    expect(sim.upgradeTower(tower.id, branch).ok).toBe(true)
    expect(tower.branch).toBe(branch)
    expect(sim.canUpgradeTower(tower.id)).toEqual({ ok: false, reason: 'max_level' })
  }
  return tower
}

describe('difficulty and phases', () => {
  it.each([
    ['normal', 300, 20, 1, 1, 1, 20],
    ['hard', 280, 16, 1.24, 1.07, 1.5, 27],
    ['extreme', 290, 12, 1.44, 1.1, 1.8, 35],
  ] as const)('%s scales combat and respects overrides', (difficultyId, gold, coreHp, hp, speed, shield, score) => {
    const sim = new GameSimulation({ difficultyId, waves: [wave('juggernaut')] })
    expect(sim.getSnapshot()).toMatchObject({ difficultyId, gold, coreHp, maxCoreHp: coreHp })
    sim.startWave()
    sim.step(0)
    const enemy = sim.enemies[0]
    expect(enemy.maxHp).toBeCloseTo(180 * hp)
    expect(enemy.speed).toBeCloseTo(0.65 * speed)
    expect(enemy.shield).toBe(Math.round(enemy.maxHp * 0.2 * shield))
    expect(enemy.maxShield).toBe(enemy.shield)
    const custom = new GameSimulation({ difficultyId, initialGold: 90, initialCoreHp: 7, waves: [wave('drone', 1, 0.1)] })
    custom.startWave()
    custom.step(0)
    custom.useSkill('emp_overload')
    expect(custom.score).toBe(score)
    custom.reset()
    expect(custom.getSnapshot()).toMatchObject({ gold: 90, coreHp: 7, difficultyId })
  })

  it('keeps the normal boss in phase one', () => {
    const sim = battle('rift_colossus', 1, 1)
    sim.enemies[0].hp = 1100
    sim.step(0)
    expect(sim.enemies[0]).toMatchObject({ phase2Triggered: false, shield: 0 })
    expect(sim.consumeBossPhaseEvents()).toEqual([])
  })

  it('triggers hard phase once on damage and expires its speed boost', () => {
    const sim = battle('rift_colossus', 1, 1, 'hard')
    const boss = sim.enemies[0]
    boss.hp = boss.maxHp / 2 + 1
    build(sim, 'pulse_cannon')
    sim.step(0.1)
    expect(boss).toMatchObject({ phase2Triggered: true, shield: Math.round(boss.maxHp * 0.3), speedBoostRemainingSec: 3.5 })
    expect(sim.consumeBossPhaseEvents()).toMatchObject([{ mode: 'shield_surge', waveNumber: 1, summonedCount: 0 }])
    boss.speed = 1
    sim.step(3.5)
    expect(boss.pathProgress).toBeCloseTo(4.55)
    sim.step(1)
    expect(boss.pathProgress).toBeCloseTo(5.55)
    expect(sim.consumeBossPhaseEvents()).toEqual([])
  })

  it('summons four drones and jams only the two nearest eligible towers on extreme', () => {
    const sim = battle('rift_colossus', 1, 1, 'extreme')
    const boss = sim.enemies[0]
    boss.hp /= 2
    boss.pathProgress = 2
    for (const col of [5, 2, 1, 3]) build(sim, 'pulse_cannon', undefined, col)
    sim.towers[1].jammedRemainingSec = 1
    sim.step(0)
    expect(boss.shield).toBe(Math.round(boss.maxHp * 0.25))
    expect(sim.enemies.slice(1)).toHaveLength(4)
    for (const drone of sim.enemies.slice(1)) {
      expect(drone.typeId).toBe('drone')
      expect(drone.maxHp).toBeCloseTo(55 * 1.4 * 1.44)
      expect(Math.abs(drone.pathProgress - boss.pathProgress)).toBeLessThan(1)
    }
    expect(sim.consumeBossPhaseEvents()).toMatchObject([{ mode: 'summon_and_jam', summonedCount: 4, jammedTowerIds: [3, 4] }])
    expect(sim.towers.map(t => t.jammedRemainingSec)).toEqual([0, 1, 2, 2])
    expect(sim.projectiles).toHaveLength(0)
    sim.step(2)
    expect(sim.towers[2].cooldownRemaining).toBeGreaterThan(0)
    expect(sim.consumeBossPhaseEvents()).toEqual([])
  })
})

describe('map mechanics', () => {
  it.each(MAP_IDS)('checks every %s tile against its path and placement result', mapId => {
    const sim = new GameSimulation({ mapId, initialGold: 5000 })
    for (const tile of MAP_CONFIGS[mapId].tacticalTiles) {
      const { col, row, type } = tile
      expect(getTacticalTile(mapId, col, row)).toEqual(tile)
      expect(sim.path.isPathCell(col, row)).toBe(false)
      const result = sim.placeTower(col, row)
      if (type === 'blocked') expect(result).toEqual({ ok: false, reason: 'blocked' })
      else {
        expect(result.tower?.tileBuff).toBe(type)
        expect(result.tower?.range).toBeCloseTo(type === 'range_boost' ? 3 : 2.5)
        expect(result.tower?.cooldown).toBeCloseTo(type === 'speed_boost' ? 0.7 * 0.833 : 0.7)
      }
    }
  })

  it('counts only the portion of a large movement step inside the surge', () => {
    const sim = new GameSimulation({ mapId: 'crimson_nexus', waves: [wave('drone')] })
    const mapSpeed = MAP_CONFIGS.crimson_nexus.enemySpeedMultiplier
    sim.startWave()
    sim.step(20)
    const enemy = sim.enemies[0]
    expect(enemy.pathProgress).toBeCloseTo(1.1 * mapSpeed * 20)
    sim.step(7)
    expect(enemy.pathProgress).toBeCloseTo(1.1 * mapSpeed * (20 + 6 * 1.25 + 1))
  })

  it('accelerates movement and pays an extra 2G only during recurring surges', () => {
    const sim = new GameSimulation({ mapId: 'crimson_nexus', waves: [wave('drone', 2)] })
    sim.startWave()
    sim.step(0)
    const [first, second] = sim.enemies
    first.speed = second.speed = 0
    sim.step(20)
    expect(sim.getSnapshot()).toMatchObject({ riftSurgeActive: true, riftSurgeRemainingSec: 6 })
    second.speed = 1
    sim.step(1)
    expect(second.pathProgress).toBeCloseTo(1.25)
    first.hp = 1
    sim.useSkill('emp_overload')
    expect(sim.gold).toBe(300 - 55 + 14)
    expect(sim.consumeKillEvents()[0].rewardGold).toBe(14)
    sim.step(5)
    expect(sim.riftSurgeActive).toBe(false)
    sim.step(14)
    expect(sim.riftSurgeActive).toBe(true)
    sim.step(6)
    second.hp = 1
    sim.useSkill('emp_overload')
    expect(sim.consumeKillEvents()[0].rewardGold).toBe(12)
  })
})

describe('tower specializations', () => {
  it('overclocks Pulse A and combines distinct non-stacking Pulse B and Beacon B auras', () => {
    const sim = battle()
    const pulse = build(sim, 'pulse_cannon', 'A')
    expect(pulse.cooldown).toBeCloseTo(0.7 * 0.8)
    const relay = build(sim, 'pulse_cannon', 'B', 1)
    build(sim, 'pulse_cannon', 'B', 2)
    const beacon = build(sim, 'orbital_beacon', 'B', 0, 0)
    sim.step(0)
    expect(pulse.effectiveCooldown).toBeCloseTo(pulse.cooldown / 1.18)
    expect(pulse.effectiveRange).toBeCloseTo(pulse.range * 1.1)
    expect(sim.projectiles[0].damage).toBeCloseTo(35 * 1.15)
    expect(pulse.cooldownRemaining).toBe(pulse.effectiveCooldown)
    sim.sellTower(beacon.id)
    sim.sellTower(relay.id)
    sim.sellTower(3)
    expect(pulse.effectiveDamage).toBe(35)
    expect(pulse.effectiveRange).toBe(3.13)
    expect(pulse.effectiveCooldown).toBe(pulse.cooldown)
  })

  it('pierces two aligned secondary targets at 70% with Railgun A', () => {
    const sim = battle('drone', 5)
    sim.enemies.forEach((e, i) => { e.pathProgress = i === 4 ? 1 : i * 0.1 })
    build(sim, 'railgun', 'A')
    sim.setTowerTargeting(1, 'closest')
    sim.step(0.1)
    expect(sim.consumeHitEvents()[0].piercePoints).toHaveLength(2)
    expect(sim.enemies.map(e => e.hp)).toEqual([396, 550 - 154 * 0.7, 550 - 154 * 0.7, 550, 550])
  })

  it.each(['elite', 'rift_colossus'] as const)('applies Railgun B bonus to %s', type => {
    const sim = battle(type)
    build(sim, 'railgun', 'B')
    sim.step(0.1)
    const bonusDamage = 154 * 1.55
    const absorbed = Math.min(sim.enemies[0].maxShield, bonusDamage * 1.5)
    const expectedHp = sim.enemies[0].maxHp - (bonusDamage - absorbed / 1.5)
    expect(sim.enemies[0].hp).toBeCloseTo(expectedHp)
    expect(sim.consumeHitEvents()[0]).toMatchObject({ isCritOrBonus: true })
  })

  it.each([
    ['railgun', undefined, 70 * 1.5], ['railgun', 'B', 154 * 1.55 * 1.5],
    ['arc_tesla', undefined, 22 * 1.7], ['arc_tesla', 'A', 48 * 2.2],
  ] as const)('scales %s %s shield damage', (type, branch, amount) => {
    const sim = battle('juggernaut')
    build(sim, type, branch)
    sim.step(0.1)
    expect(sim.enemies[0].shield).toBeCloseTo(Math.max(0, 360 - amount))
    expect(sim.enemies[0].hp).toBe(1800)
  })

  it('breaks a shield once and converts only unspent damage to HP loss', () => {
    const sim = battle('juggernaut', 1, 1)
    build(sim, 'railgun')
    sim.step(0.1)
    expect(sim.enemies[0]).toMatchObject({ shield: 0, shieldBrokenTriggered: true, hp: 134 })
    expect(sim.consumeHitEvents()[0]).toMatchObject({ shieldBroken: true, damage: 82 })
    const emp = battle('juggernaut')
    emp.useSkill('emp_overload')
    const empDmg = Math.round(emp.enemies[0].maxHp * 0.08)
    expect(emp.enemies[0].shield).toBe(Math.max(0, 360 - empDmg * 3))
  })

  it('slows an entire one-cell field with Cryo A', () => {
    const sim = battle('drone', 3)
    sim.enemies[0].pathProgress = 1.1
    sim.enemies[1].pathProgress = 0.1
    build(sim, 'cryo_emitter', 'A')
    sim.step(0.2)
    expect(sim.enemies.map(e => e.slowMultiplier)).toEqual([0.55, 0.55, 1])
  })

  it.each([
    ['cryo_emitter', 'B', 1.25, 3, 1],
    ['orbital_beacon', undefined, 1.15, 2.5, 6],
  ] as const)('applies and expires %s vulnerability', (type, branch, multiplier, duration, row) => {
    const sim = battle()
    const tower = build(sim, type, branch, 0, row)
    sim.step(0.2)
    const enemy = sim.enemies[0]
    expect(enemy.vulnerableRemainingSec).toBe(duration)
    expect(enemy.vulnerableMultiplier).toBe(multiplier)
    const hp = enemy.hp
    const empDmg = Math.round(enemy.maxHp * 0.08)
    sim.useSkill('emp_overload')
    expect(enemy.hp).toBeCloseTo(hp - empDmg * multiplier)
    sim.sellTower(tower.id)
    sim.step(duration)
    expect(enemy.vulnerableMultiplier).toBe(1)
  })

  it('reports amplified Beacon damage without extending Cryo B vulnerability', () => {
    const sim = battle()
    const cryo = build(sim, 'cryo_emitter', 'B')
    sim.step(0.2)
    sim.sellTower(cryo.id)
    sim.consumeHitEvents()
    const beacon = build(sim, 'orbital_beacon', undefined, 0, 6)
    sim.step(2)
    expect(sim.consumeHitEvents()[0].damage).toBeCloseTo(beacon.damage * 1.25)
    expect(sim.enemies[0]).toMatchObject({ vulnerableMultiplier: 1.25, vulnerableRemainingSec: 1 })
    sim.step(1)
    expect(sim.enemies[0].vulnerableMultiplier).toBe(1)
  })

  it('credits 3.5 seconds of Mortar A burn even after the target moves out of range', () => {
    const sim = battle()
    const tower = build(sim, 'plasma_mortar', 'A')
    sim.step(0.2)
    const enemy = sim.enemies[0]
    expect(enemy).toMatchObject({ burnRemainingSec: 3.5, burnDps: 38, burnSourceTowerId: tower.id })
    enemy.pathProgress = 12
    sim.step(4)
    expect(tower.totalDamageDealt).toBe(tower.damage + 38 * 3.5)
    expect(enemy.burnRemainingSec).toBe(0)
  })

  it('expands and slows Mortar B splash', () => {
    const sim = battle('drone', 2)
    sim.enemies[0].pathProgress = 1.45
    build(sim, 'plasma_mortar', 'B')
    sim.step(0.25)
    expect(sim.enemies.map(e => e.slowMultiplier)).toEqual([0.6, 0.6])
    expect(sim.consumeHitEvents()[0].splashRadius).toBe(1.45)
  })

  it.each([[undefined, 2], ['A', 4], ['B', 2]] as const)('chains Tesla %s to distinct targets', (branch, hops) => {
    const sim = battle('drone', 6)
    const tower = build(sim, 'arc_tesla', branch)
    sim.step(0.1)
    expect(sim.consumeHitEvents()[0].chainPoints).toHaveLength(hops)
    sim.enemies.forEach((enemy, i) => {
      expect(enemy.hp).toBeCloseTo(550 - (i <= hops ? tower.damage * 0.78 ** i : 0))
      if (branch === 'B' && i <= hops) expect(enemy).toMatchObject({ slowMultiplier: 0.75, vulnerableMultiplier: 1.15 })
    })
  })

  it('caps Beacon A at 2.25x damage and resets on a target change', () => {
    const sim = battle('drone', 2, 50)
    const tower = build(sim, 'orbital_beacon', 'A')
    for (const factor of [1, 1.25, 1.5, 1.75, 2, 2.25, 2.25]) {
      sim.step(1.4)
      const vulnerability = factor === 1 ? 1 : 1.15
      expect(sim.consumeHitEvents()[0].damage).toBeCloseTo(tower.damage * factor * vulnerability)
    }
    sim.enemies[1].pathProgress = 1
    sim.step(1.4)
    expect(sim.consumeHitEvents()[0].damage).toBe(tower.damage)
  })
})

describe('wave support and progression', () => {
  it('does not credit unfinished wave one when an early runner causes defeat', () => {
    const sim = new GameSimulation({ initialCoreHp: 1, waves: [wave('drone'), wave('runner', 1, 1, 2)] })
    sim.startWave()
    sim.step(5)
    sim.enemies[0].speed = 0
    expect(sim.earlyCallWave().ok).toBe(true)
    sim.step(60)
    expect(sim.getSnapshot()).toMatchObject({ status: 'defeat', currentWaveIndex: 1, clearedWaves: 0 })
    expect(sim.enemies).toMatchObject([{ waveNumber: 1, alive: true }])
  })

  it('blocks early calls and bonuses while paused', () => {
    const sim = new GameSimulation({ waves: [wave('drone'), wave('runner', 1, 1, 2)] })
    sim.startWave()
    sim.step(5)
    sim.setPaused(true)
    expect(sim.canEarlyCallWave()).toBe(false)
    expect(sim.earlyCallBonusGold).toBe(0)
    expect(sim.earlyCallWave().ok).toBe(false)
    sim.setPaused(false)
    expect(sim.canEarlyCallWave()).toBe(true)
  })

  it('waits for queued spawns before crediting overlapping waves and resets on restart', () => {
    const first = wave('drone')
    first.groups[0].initialDelay = 8
    const sim = new GameSimulation({ waves: [first, wave('runner', 1, 1, 2)] })
    sim.startWave()
    sim.step(5)
    sim.earlyCallWave()
    sim.step(0)
    expect(sim.clearedWaves).toBe(0)
    sim.enemies[0].speed = 0
    sim.step(3)
    expect(sim.enemies.map(e => e.waveNumber)).toEqual([2, 1])
    sim.step(60)
    expect(sim.clearedWaves).toBe(1)
    sim.enemies[0].speed = 1
    sim.step(60)
    expect(sim.getSnapshot()).toMatchObject({ status: 'victory', clearedWaves: 2 })
    sim.reset()
    expect(sim.clearedWaves).toBe(0)
  })

  it.each(['missing', 'denied', 'stale'])('retains progression with %s storage', mode => {
    const fail = () => { throw new Error('Storage denied') }
    const prefs = createPrefsService(mode === 'missing' ? undefined : {
      getItem: mode === 'denied' ? fail : () => '{"selectedDifficultyId":"normal"}',
      setItem: fail,
    })
    prefs.update({ selectedDifficultyId: 'hard', sandboxUnlockAll: true })
    prefs.recordMapRun('alpha_sector', 90, 15, 'hard')
    prefs.recordMapRun('alpha_sector', 100, 8, 'hard')
    expect(prefs.load()).toMatchObject({
      selectedDifficultyId: 'hard', sandboxUnlockAll: true, clearedMaps: ['alpha_sector'],
      mapRecords: { alpha_sector: { highScore: 100, bestWave: 15 } },
      difficultyRecords: { 'alpha_sector:hard': { highScore: 100, bestWave: 15 } },
    })
    prefs.update({ sandboxUnlockAll: false })
    expect(getUnlockedTowers(prefs.load())).toContain('arc_tesla')
  })

  it('heals wounded allies in range every two seconds with a cap', () => {
    const sim = new GameSimulation({ waves: [{ waveNumber: 1, groups: [
      ...wave('elite').groups, ...wave('drone', 3).groups,
    ] }] })
    sim.startWave()
    sim.step(0)
    for (const e of sim.enemies) e.speed = 0
    const [, near, full, far] = sim.enemies
    near.hp = far.hp = 40
    full.hp = 54
    far.pathProgress = 2
    sim.step(1.9)
    expect(near.hp).toBe(40)
    sim.step(0.1)
    expect([near.hp, full.hp, far.hp]).toEqual([43, 55, 40])
    expect(sim.consumeSupportEvents()).toMatchObject([{ targetCount: 2 }])
    expect(sim.consumeSupportEvents()).toEqual([])
    sim.step(2)
    expect(near.hp).toBe(46)
  })

  it('merges outstanding spawns without replay and reduces both cooldowns', () => {
    const first = wave('drone', 2)
    first.groups[0].spawnInterval = 8
    const next = wave('runner', 1, 1, 2)
    next.groups[0].initialDelay = 1
    const sim = new GameSimulation({ waves: [first, next, wave('elite', 1, 1, 3)] })
    expect(sim.canEarlyCallWave()).toBe(false)
    sim.startWave()
    sim.step(4)
    expect(sim.earlyCallWave().ok).toBe(false)
    sim.step(1)
    sim.coreHp--
    sim.useSkill('core_repair')
    sim.useSkill('emp_overload')
    expect(sim.getSnapshot()).toMatchObject({ earlyCallAvailable: true, earlyCallBonusGold: 35 })
    const before = sim.gold
    expect(sim.earlyCallWave()).toEqual({ ok: true, waveNumber: 2, bonusGold: 35, cooldownReductionSec: 6 })
    expect(sim.getSnapshot()).toMatchObject({ gold: before + 35, empCooldownRemaining: 14, repairCooldownRemaining: 22 })
    expect(sim.canEarlyCallWave()).toBe(false)
    sim.step(1)
    expect(sim.enemies.map(e => e.typeId)).toEqual(['drone', 'runner'])
    sim.step(2)
    expect(sim.enemies.map(e => e.typeId)).toEqual(['drone', 'runner', 'drone'])
    sim.step(7)
    expect(sim.earlyCallWave()).toMatchObject({ ok: true, bonusGold: 31 })
    sim.step(5)
    expect(sim.canEarlyCallWave()).toBe(false)
  })

  it('migrates legacy clears and retains independent difficulty maxima and unlocks', () => {
    let raw = ''
    const backend = {
      getItem: (key: string) => key === PREFS_KEY ? raw : null,
      setItem: (_key: string, value: string) => { raw = value },
    }
    const prefs = createPrefsService(backend)
    const defaults = prefs.load()
    expect(defaults.selectedDifficultyId).toBe('normal')
    expect(defaults.sandboxUnlockAll).toBe(false)
    expect(defaults.clearedMaps).toEqual([])
    expect(defaults.difficultyRecords).toEqual({})
    expect(getUnlockedTowers(defaults)).toHaveLength(4)
    raw = JSON.stringify({ mapRecords: { alpha_sector: { highScore: 40, bestWave: 15 } } })
    expect(prefs.load().clearedMaps).toEqual(['alpha_sector'])
    expect(getUnlockedTowers(prefs.load())).toContain('arc_tesla')
    prefs.update({ selectedDifficultyId: 'hard', sandboxUnlockAll: true })
    expect(getUnlockedTowers(prefs.load())).toHaveLength(6)
    prefs.update({ sandboxUnlockAll: false })
    expect(getUnlockedTowers(prefs.load())).toHaveLength(5)
    prefs.recordMapRun('obsidian_spiral', 80, 10, 'hard')
    prefs.recordMapRun('obsidian_spiral', 70, 15, 'hard')
    prefs.recordMapRun('obsidian_spiral', 90, 3, 'extreme')
    const saved = createPrefsService(backend).load()
    expect(saved.selectedDifficultyId).toBe('hard')
    expect(saved.difficultyRecords).toEqual({
      'obsidian_spiral:hard': { highScore: 80, bestWave: 15 },
      'obsidian_spiral:extreme': { highScore: 90, bestWave: 3 },
    })
    expect(saved.mapRecords.obsidian_spiral).toEqual({ highScore: 90, bestWave: 15 })
    expect(getUnlockedTowers(saved)).toContain('orbital_beacon')
  })
})
