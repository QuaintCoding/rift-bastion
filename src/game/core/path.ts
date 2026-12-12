import { cellKey } from '../config/mapConfig'
import type { GridCoord, WorldPoint } from './types'

interface Segment extends WorldPoint {
  dx: number
  dy: number
  startDistance: number
  endDistance: number
}

export class CompiledPath {
  readonly pathCellKeys = new Set<string>()
  readonly totalLength: number
  private readonly segments: Segment[] = []
  private readonly end: WorldPoint

  constructor(waypoints: GridCoord[]) {
    if (!waypoints.length || waypoints.some(p => !Number.isSafeInteger(p.col) || !Number.isSafeInteger(p.row))) {
      throw new Error('A path requires integer grid coordinates')
    }

    let length = 0
    let previous = waypoints[0]
    this.pathCellKeys.add(cellKey(previous.col, previous.row))
    for (const point of waypoints.slice(1)) {
      const width = point.col - previous.col
      const height = point.row - previous.row
      if (width && height) throw new Error('Path segments must be orthogonal')
      const dx = Math.sign(width)
      const dy = Math.sign(height)
      const size = Math.abs(width) + Math.abs(height)
      if (!size) continue

      this.segments.push({
        x: previous.col + 0.5, y: previous.row + 0.5, dx, dy,
        startDistance: length, endDistance: length + size,
      })
      for (let i = 1; i <= size; i++) {
        this.pathCellKeys.add(cellKey(previous.col + dx * i, previous.row + dy * i))
      }
      length += size
      previous = point
    }
    this.totalLength = length
    this.end = { x: previous.col + 0.5, y: previous.row + 0.5 }
  }

  isPathCell(col: number, row: number): boolean {
    return this.pathCellKeys.has(cellKey(col, row))
  }

  samplePositionAtDistance(distance: number): WorldPoint & { reachedEnd: boolean } {
    const segment = this.segments.find(s => distance < s.endDistance)
    if (!segment) return { ...this.end, reachedEnd: true }
    const offset = Math.max(0, distance) - segment.startDistance
    return {
      x: segment.x + segment.dx * offset,
      y: segment.y + segment.dy * offset,
      reachedEnd: false,
    }
  }
}

export function compilePath(waypoints: GridCoord[]): CompiledPath {
  return new CompiledPath(waypoints)
}
