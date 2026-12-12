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
export const CRYO_SLOW_MULTIPLIER = 0.7
export const CRYO_SLOW_DURATION_SEC = 1.5
export const MORTAR_SPLASH_RADIUS = 0.8
export const EMP_COST = 60
export const EMP_COOLDOWN_SEC = 22
export const EMP_DAMAGE = 25
export const EMP_SLOW_MULTIPLIER = 0.65
export const EMP_SLOW_DURATION_SEC = 2.5
export const REPAIR_COST = 90
export const REPAIR_COOLDOWN_SEC = 30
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
