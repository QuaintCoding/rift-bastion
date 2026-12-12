import { GRID_COLS, GRID_ROWS } from './constants'
import type { GridCoord } from '../core/types'

export type MapId = 'alpha_sector' | 'obsidian_spiral' | 'crimson_nexus'
export interface MapDefinition {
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
    waypoints: [
      { col: 0, row: 2 }, { col: 4, row: 2 }, { col: 4, row: 7 }, { col: 9, row: 7 },
      { col: 9, row: 3 }, { col: 13, row: 3 }, { col: 13, row: 6 }, { col: 15, row: 6 },
    ],
  },
  obsidian_spiral: {
    id: 'obsidian_spiral', nameKo: '옵시디언 회랑', subtitleKo: '이중 굴절 화망 (33셀)',
    cols: GRID_COLS, rows: GRID_ROWS,
    waypoints: [
      { col: 0, row: 8 }, { col: 5, row: 8 }, { col: 5, row: 1 }, { col: 10, row: 1 },
      { col: 10, row: 8 }, { col: 13, row: 8 }, { col: 13, row: 4 }, { col: 15, row: 4 },
    ],
  },
  crimson_nexus: {
    id: 'crimson_nexus', nameKo: '크림슨 넥서스', subtitleKo: '이중 교차 화망 (34셀)',
    cols: GRID_COLS, rows: GRID_ROWS,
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
