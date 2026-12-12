export type DifficultyId = 'normal' | 'hard' | 'extreme'
export const DIFFICULTY_IDS: DifficultyId[] = ['normal', 'hard', 'extreme']

export interface DifficultyDefinition {
  id: DifficultyId
  nameKo: string
  descKo: string
  initialGold: number
  initialCoreHp: number
  enemyHpMultiplier: number
  enemySpeedMultiplier: number
  scoreMultiplier: number
  shieldMultiplier: number
  bossPhase2Mode: 'none' | 'shield_surge' | 'summon_and_jam'
}

export const DIFFICULTY_CONFIGS: Record<DifficultyId, DifficultyDefinition> = {
  normal: {
    id: 'normal', nameKo: '보통', descKo: '표준 전술 · 안정적 입문',
    initialGold: 300, initialCoreHp: 20, enemyHpMultiplier: 1, enemySpeedMultiplier: 1,
    scoreMultiplier: 1, shieldMultiplier: 1, bossPhase2Mode: 'none',
  },
  hard: {
    id: 'hard', nameKo: '어려움', descKo: '강화 방어막 · 보스 2페이즈 실드',
    initialGold: 280, initialCoreHp: 16, enemyHpMultiplier: 1.24, enemySpeedMultiplier: 1.07,
    scoreMultiplier: 1.35, shieldMultiplier: 1.5, bossPhase2Mode: 'shield_surge',
  },
  extreme: {
    id: 'extreme', nameKo: '극한', descKo: '보스 드론 소환 · 포탑 EMP 교란',
    initialGold: 290, initialCoreHp: 12, enemyHpMultiplier: 1.44, enemySpeedMultiplier: 1.1,
    scoreMultiplier: 1.75, shieldMultiplier: 1.8, bossPhase2Mode: 'summon_and_jam',
  },
}
