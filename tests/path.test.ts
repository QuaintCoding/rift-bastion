import { describe, expect, it } from 'vitest'
import { DEFAULT_MAP_CONFIG } from '../src/game/config/mapConfig'
import { CompiledPath, compilePath } from '../src/game/core/path'

describe('CompiledPath', () => {
  const path = compilePath(DEFAULT_MAP_CONFIG.waypoints)

  it('counts endpoints and turns exactly once', () => {
    expect(path).toBeInstanceOf(CompiledPath)
    expect(path.totalLength).toBe(27)
    expect(path.pathCellKeys.size).toBe(28)
    for (const [col, row] of [[0, 2], [3, 2], [4, 6], [7, 7], [9, 5], [12, 3], [13, 4], [15, 6]]) {
      expect(path.isPathCell(col, row)).toBe(true)
    }
    expect(path.isPathCell(3, 3)).toBe(false)
    expect(path.isPathCell(10, 4)).toBe(false)
  })

  it.each([
    [0, 0.5, 2.5, false],
    [13.5, 9, 7.5, false],
    [15, 9.5, 6.5, false],
    [27, 15.5, 6.5, true],
    [28, 15.5, 6.5, true],
  ] as const)('samples distance %s', (distance, x, y, reachedEnd) => {
    expect(path.samplePositionAtDistance(distance)).toEqual({ x, y, reachedEnd })
  })

  it('rejects missing points and diagonals', () => {
    expect(() => compilePath([])).toThrow()
    expect(() => compilePath([{ col: 0, row: 0 }, { col: 1, row: 1 }])).toThrow(/orthogonal/)
  })
})
