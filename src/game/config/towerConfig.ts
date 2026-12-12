import { CRYO_SLOW_DURATION_SEC, CRYO_SLOW_MULTIPLIER, MORTAR_SPLASH_RADIUS, SELL_REFUND_RATE } from './constants'

export type TowerTypeId = 'pulse_cannon' | 'railgun' | 'cryo_emitter' | 'plasma_mortar'
export const TOWER_IDS: TowerTypeId[] = ['pulse_cannon', 'railgun', 'cryo_emitter', 'plasma_mortar']
export const M1_TOWER_IDS: TowerTypeId[] = ['pulse_cannon']

export const TOWER_CONFIGS = {
  pulse_cannon: {
    id: 'pulse_cannon', nameKo: '펄스 캐논', nameEn: 'Pulse Cannon',
    roleKo: '기본 단일 공격', hotkey: '1', accentColor: '#22d3ee',
    cost: 100, damage: 18, range: 2.5, cooldown: 0.65, projectileSpeed: 11,
    slowMultiplier: null, slowDurationSec: 0, splashRadius: 0,
  },
  railgun: {
    id: 'railgun', nameKo: '레일건', nameEn: 'Railgun',
    roleKo: '저속 고화력', hotkey: '2', accentColor: '#38bdf8',
    cost: 160, damage: 70, range: 3.5, cooldown: 1.8, projectileSpeed: 18,
    slowMultiplier: null, slowDurationSec: 0, splashRadius: 0,
  },
  cryo_emitter: {
    id: 'cryo_emitter', nameKo: '크라이오 방출기', nameEn: 'Cryo Emitter',
    roleKo: '공격 및 감속', hotkey: '3', accentColor: '#60a5fa',
    cost: 120, damage: 8, range: 2.3, cooldown: 0.8, projectileSpeed: 10,
    slowMultiplier: CRYO_SLOW_MULTIPLIER, slowDurationSec: CRYO_SLOW_DURATION_SEC, splashRadius: 0,
  },
  plasma_mortar: {
    id: 'plasma_mortar', nameKo: '플라즈마 박격포', nameEn: 'Plasma Mortar',
    roleKo: '범위 공격', hotkey: '4', accentColor: '#fb923c',
    cost: 180, damage: 36, range: 3, cooldown: 1.6, projectileSpeed: 8.5,
    slowMultiplier: null, slowDurationSec: 0, splashRadius: MORTAR_SPLASH_RADIUS,
  },
} as const

export function getUpgradeCost(baseCost: number, currentLevel: number): number | null {
  if (currentLevel === 1) return Math.round(baseCost * 0.75)
  if (currentLevel === 2) return Math.round(baseCost * 1.2)
  return null
}

export function getTowerDamageForLevel(baseDamage: number, level: number): number {
  if (level <= 1) return baseDamage
  return Math.round(baseDamage * (level === 2 ? 1.5 : 2.2))
}

export function getSellRefund(totalInvested: number): number {
  return Math.floor(totalInvested * SELL_REFUND_RATE)
}
