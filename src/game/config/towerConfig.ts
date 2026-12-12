import type { MapId } from './mapConfig'
import { CRYO_SLOW_DURATION_SEC, CRYO_SLOW_MULTIPLIER, MORTAR_SPLASH_RADIUS, SELL_REFUND_RATE } from './constants'

export type TowerTypeId = 'pulse_cannon' | 'railgun' | 'cryo_emitter' | 'plasma_mortar' | 'arc_tesla' | 'orbital_beacon'
export type Lv3Branch = 'A' | 'B'
export const TOWER_IDS: TowerTypeId[] = ['pulse_cannon', 'railgun', 'cryo_emitter', 'plasma_mortar', 'arc_tesla', 'orbital_beacon']
export const M1_TOWER_IDS: TowerTypeId[] = ['pulse_cannon']

interface TowerDefinition {
  id: TowerTypeId
  nameKo: string
  nameEn: string
  roleKo: string
  hotkey: string
  accentColor: string
  cost: number
  damage: number
  range: number
  cooldown: number
  projectileSpeed: number
  slowMultiplier: number | null
  slowDurationSec: number
  splashRadius: number
  chainCount?: number
  chainRange?: number
  chainFalloff?: number
  shieldMultiplier?: number
  vulnerableDurationSec?: number
  vulnerableMultiplier?: number
  unlockByMap?: MapId
}

export const TOWER_CONFIGS: Record<TowerTypeId, Readonly<TowerDefinition>> = {
  pulse_cannon: {
    id: 'pulse_cannon', nameKo: '펄스 캐논', nameEn: 'Pulse Cannon',
    roleKo: '기본 단일 공격', hotkey: '1', accentColor: '#22d3ee',
    cost: 100, damage: 16, range: 2.5, cooldown: 0.7, projectileSpeed: 11,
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
    cost: 165, damage: 38, range: 3, cooldown: 1.55, projectileSpeed: 8.5,
    slowMultiplier: null, slowDurationSec: 0, splashRadius: MORTAR_SPLASH_RADIUS,
  },
  arc_tesla: {
    id: 'arc_tesla', nameKo: '아크 테슬라', nameEn: 'Arc Tesla',
    roleKo: '연쇄·실드 파쇄', hotkey: '5', accentColor: '#a855f7',
    cost: 155, damage: 22, range: 2.6, cooldown: 0.95, projectileSpeed: 24,
    slowMultiplier: null, slowDurationSec: 0, splashRadius: 0,
    chainCount: 2, chainRange: 1.6, chainFalloff: 0.78, shieldMultiplier: 1.7, unlockByMap: 'alpha_sector',
  },
  orbital_beacon: {
    id: 'orbital_beacon', nameKo: '오비탈 비콘', nameEn: 'Orbital Beacon',
    roleKo: '초장거리·취약', hotkey: '6', accentColor: '#f59e0b',
    cost: 195, damage: 58, range: 4.2, cooldown: 1.4, projectileSpeed: 28,
    slowMultiplier: null, slowDurationSec: 0, splashRadius: 0,
    vulnerableDurationSec: 2.5, vulnerableMultiplier: 1.15, unlockByMap: 'obsidian_spiral',
  },
}

type BranchDefinition = { id: string; nameKo: string; descKo: string }
export const TOWER_BRANCHES: Record<TowerTypeId, Record<Lv3Branch, BranchDefinition>> = {
  pulse_cannon: {
    A: { id: 'rapid_overclock', nameKo: '초고속 연사', descKo: '공격 속도 +25%' },
    B: { id: 'tactical_relay', nameKo: '전술 지휘 중계', descKo: '주변 타워 공속 +18% 오라' },
  },
  railgun: {
    A: { id: 'pierce_beam', nameKo: '관통 빔', descKo: '경로 선상 최대 2기 70% 관통' },
    B: { id: 'colossus_slayer', nameKo: '거신 처형자', descKo: '보스·엘리트·실드 +55% 피해' },
  },
  cryo_emitter: {
    A: { id: 'frost_field', nameKo: '광역 동결 장판', descKo: '반경 1.0 광역 감속 0.55×' },
    B: { id: 'brittle_shatter', nameKo: '취약 파쇄', descKo: '피격 적 3초간 받는 피해 +25%' },
  },
  plasma_mortar: {
    A: { id: 'thermite_napalm', nameKo: '테르밋 소이탄', descKo: '3.5초간 초당 38 화상 지속피해' },
    B: { id: 'seismic_shockwave', nameKo: '초대형 충격파', descKo: '폭발 반경 1.45 + 0.6× 감속' },
  },
  arc_tesla: {
    A: { id: 'overvolt_storm', nameKo: '과전압 폭풍', descKo: '연쇄 4기 확대 · 실드 2.2× 피해' },
    B: { id: 'ion_disruptor', nameKo: '이온 교란기', descKo: '연쇄 적 감속 0.75× · 취약 +15%' },
  },
  orbital_beacon: {
    A: { id: 'solar_lance', nameKo: '솔라 랜스', descKo: '동일 표적 연속 타격마다 +25% (최대 2.25×)' },
    B: { id: 'orbital_grid', nameKo: '궤도 지원망', descKo: '주변 타워 공격력 +15% · 사거리 +10%' },
  },
}

export function getUpgradeCost(baseCost: number, currentLevel: number): number | null {
  if (currentLevel === 1) return Math.round(baseCost * 0.75)
  if (currentLevel === 2) return Math.round(baseCost * 1.2)
  return null
}

export function getTowerDamageForLevel(baseDamage: number, level: number): number {
  if (level <= 1) return baseDamage
  return Math.round(baseDamage * (level === 2 ? 1.5 : 2.2))
}

export function getTowerRangeForLevel(baseRange: number, level: number): number {
  if (level <= 1) return baseRange
  return Number((baseRange * (level === 2 ? 1.12 : 1.25)).toFixed(2))
}

export function getSellRefund(totalInvested: number): number {
  return Math.floor(totalInvested * SELL_REFUND_RATE)
}
