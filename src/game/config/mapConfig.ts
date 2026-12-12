import type { TowerTypeId } from './towerConfig'
import { GRID_COLS, GRID_ROWS } from './constants'
import type { GridCoord } from '../core/types'

export type MapId = 'alpha_sector' | 'obsidian_spiral' | 'crimson_nexus'
export type TacticalTileType = 'range_boost' | 'speed_boost' | 'blocked'
export interface TacticalTile extends GridCoord { type: TacticalTileType }
export type MapGimmickId = 'high_ground' | 'overcharge_grid' | 'rift_surge'

export interface MapDefinition {
  gimmickId: MapGimmickId
  gimmickNameKo: string
  gimmickDescKo: string
  tacticalTiles: TacticalTile[]
  unlockRewardTower?: TowerTypeId
  enemyHpMultiplier: number
  enemySpeedMultiplier: number
  tierLabelKo: string
  id: MapId
  nameKo: string
  subtitleKo: string
  cols: number
  rows: number
  waypoints: GridCoord[]
}

export const MAP_IDS: MapId[] = ['alpha_sector', 'obsidian_spiral', 'crimson_nexus']
export const MAP_CONFIGS: Record<MapId, MapDefinition> = {
  alpha_sector: {
    id: 'alpha_sector', nameKo: '알파 섹터', subtitleKo: '표준 전술 방어선 (27셀)',
    cols: GRID_COLS, rows: GRID_ROWS,
    gimmickId: 'high_ground', gimmickNameKo: '고지대 화망', gimmickDescKo: '고지대 타일 사거리 +20%',
    unlockRewardTower: 'arc_tesla',
    enemyHpMultiplier: 1.0, enemySpeedMultiplier: 1.0, tierLabelKo: '표준 난이도',
    tacticalTiles: [
      { col: 3, row: 4, type: 'range_boost' }, { col: 6, row: 5, type: 'range_boost' },
      { col: 11, row: 5, type: 'range_boost' }, { col: 7, row: 2, type: 'range_boost' },
    ],
    waypoints: [
      { col: 0, row: 2 }, { col: 4, row: 2 }, { col: 4, row: 7 }, { col: 9, row: 7 },
      { col: 9, row: 3 }, { col: 13, row: 3 }, { col: 13, row: 6 }, { col: 15, row: 6 },
    ],
  },
  obsidian_spiral: {
    id: 'obsidian_spiral', nameKo: '옵시디언 회랑', subtitleKo: '이중 굴절 화망 (33셀)',
    cols: GRID_COLS, rows: GRID_ROWS,
    gimmickId: 'overcharge_grid', gimmickNameKo: '과충전 회랑', gimmickDescKo: '과충전 타일 공속 +20%',
    unlockRewardTower: 'orbital_beacon',
    enemyHpMultiplier: 1.15, enemySpeedMultiplier: 1.04, tierLabelKo: '중급 · 강화 장갑',
    tacticalTiles: [
      { col: 4, row: 5, type: 'speed_boost' }, { col: 7, row: 4, type: 'speed_boost' },
      { col: 8, row: 3, type: 'speed_boost' }, { col: 11, row: 5, type: 'speed_boost' },
      { col: 1, row: 7, type: 'blocked' }, { col: 14, row: 1, type: 'blocked' },
    ],
    waypoints: [
      { col: 0, row: 8 }, { col: 5, row: 8 }, { col: 5, row: 1 }, { col: 10, row: 1 },
      { col: 10, row: 8 }, { col: 13, row: 8 }, { col: 13, row: 4 }, { col: 15, row: 4 },
    ],
  },
  crimson_nexus: {
    id: 'crimson_nexus', nameKo: '크림슨 넥서스', subtitleKo: '이중 교차 화망 (34셀)',
    cols: GRID_COLS, rows: GRID_ROWS,
    gimmickId: 'rift_surge', gimmickNameKo: '균열 폭주',
    gimmickDescKo: '20초마다 적 +25% 가속 · 처치 +2G · 복합 버프 타일',
    enemyHpMultiplier: 1.38, enemySpeedMultiplier: 1.09, tierLabelKo: '상급 · 최전선',
    tacticalTiles: [
      { col: 5, row: 4, type: 'range_boost' }, { col: 9, row: 3, type: 'range_boost' },
      { col: 9, row: 5, type: 'speed_boost' }, { col: 5, row: 6, type: 'speed_boost' },
      { col: 1, row: 5, type: 'blocked' }, { col: 14, row: 3, type: 'blocked' },
    ],
    waypoints: [
      { col: 0, row: 1 }, { col: 3, row: 1 }, { col: 3, row: 8 }, { col: 7, row: 8 },
      { col: 7, row: 2 }, { col: 11, row: 2 }, { col: 11, row: 8 }, { col: 15, row: 8 },
    ],
  },
}

export const DEFAULT_MAP_CONFIG = MAP_CONFIGS.alpha_sector

export function cellKey(col: number, row: number): string {
  return `${col},${row}`
}

export function getTacticalTile(mapId: MapId, col: number, row: number): TacticalTile | undefined {
  return MAP_CONFIGS[mapId].tacticalTiles.find(tile => tile.col === col && tile.row === row)
}
