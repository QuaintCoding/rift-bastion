export type EnemyTypeId = 'drone' | 'runner' | 'juggernaut' | 'elite' | 'rift_colossus'

export const ENEMY_CONFIGS = {
  drone: {
    id: 'drone', nameKo: '드론', nameEn: 'Drone',
    maxHp: 55, speed: 1.1, rewardGold: 12, coreDamage: 1, scoreValue: 20, isBoss: false,
  },
  runner: {
    id: 'runner', nameKo: '러너', nameEn: 'Runner',
    maxHp: 32, speed: 1.8, rewardGold: 10, coreDamage: 1, scoreValue: 25, isBoss: false,
  },
  juggernaut: {
    id: 'juggernaut', nameKo: '저거너트', nameEn: 'Juggernaut',
    maxHp: 180, speed: 0.65, rewardGold: 25, coreDamage: 1, scoreValue: 50, isBoss: false,
  },
  elite: {
    id: 'elite', nameKo: '엘리트', nameEn: 'Elite',
    maxHp: 300, speed: 0.85, rewardGold: 45, coreDamage: 1, scoreValue: 120, isBoss: false,
  },
  rift_colossus: {
    id: 'rift_colossus', nameKo: '리프트 콜로서스', nameEn: 'Rift Colossus',
    maxHp: 2200, speed: 0.45, rewardGold: 150, coreDamage: 5, scoreValue: 500, isBoss: true,
  },
} as const
