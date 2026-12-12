export const GRID_COLS = 16
export const GRID_ROWS = 10
export const INITIAL_GOLD = 300
export const INITIAL_CORE_HP = 20
export const FIXED_STEP_SEC = 1 / 60
export const MAX_FRAME_DELTA_SEC = 0.25
export const CANVAS_WIDTH = 1280
export const CANVAS_HEIGHT = 720
export const BOARD_OFFSET_X = 32
export const BOARD_OFFSET_Y = 112
export const CELL_SIZE = 56
export const MAX_TOWER_LEVEL = 3
export const SELL_REFUND_RATE = 0.6
export const CRYO_SLOW_MULTIPLIER = 0.68
export const CRYO_SLOW_DURATION_SEC = 1.7
export const MORTAR_SPLASH_RADIUS = 1.0
export const EMP_COST = 55
export const EMP_COOLDOWN_SEC = 20
export const EMP_DAMAGE = 35
export const EMP_HP_RATIO_NORMAL = 0.08
export const EMP_HP_RATIO_BOSS = 0.04
export const EMP_SHIELD_MULTIPLIER = 3.0
export const EMP_SLOW_MULTIPLIER = 0.55
export const EMP_SLOW_DURATION_SEC = 3.0
export const REPAIR_COST = 80
export const REPAIR_COOLDOWN_SEC = 28
export const REPAIR_AMOUNT = 3

export const COLORS = {
  background: '#070b14',
  grid: '#162238',
  path: '#1a2639',
  cyan: '#22d3ee',
  orange: '#f97316',
  red: '#ef4444',
  purple: '#a855f7',
  valid: '#10b981',
  invalid: '#f43f5e',
} as const
