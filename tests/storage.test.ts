import { describe, expect, it } from 'vitest'
import storageService, { createStorageService, STORAGE_KEY } from '../src/game/systems/storage'

const defaults = { highScore: 0, bestWave: 0, settings: { muted: false, preferredSpeed: 1 } }

function memory(raw?: string) {
  const values = new Map<string, string>()
  if (raw) values.set(STORAGE_KEY, raw)
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
}

describe('save data', () => {
  it('returns independent defaults without browser storage', () => {
    storageService.load().settings.muted = true
    expect(storageService.load()).toEqual(defaults)
    expect(storageService.save(storageService.load())).toBe(false)
    expect(createStorageService(memory()).load()).toEqual(defaults)
  })

  it('persists independent records and merges settings across sessions', () => {
    const backend = memory()
    const service = createStorageService(backend)
    expect(service.recordRunResult(100, 4).isNewHighScore).toBe(true)
    service.updateSettings({ preferredSpeed: 2 })
    expect(service.recordRunResult(100, 5).isNewHighScore).toBe(false)
    expect(service.recordRunResult(90, 6).isNewHighScore).toBe(false)
    service.updateSettings({ muted: true })
    const expected = { highScore: 120, bestWave: 6, settings: { muted: true, preferredSpeed: 2 } }
    expect(service.recordRunResult(120, 2)).toEqual({ data: expected, isNewHighScore: true })
    expect(createStorageService(backend).load()).toEqual(expected)
    expect(JSON.parse(backend.getItem('rift-bastion:save:v1')!)).toEqual(expected)
  })

  it.each(['{', 'null', '[]', '{}', JSON.stringify({ ...defaults, highScore: -1 }),
    JSON.stringify({ ...defaults, bestWave: '3' }),
    JSON.stringify({ ...defaults, settings: { muted: false, preferredSpeed: 3 } }),
  ])('recovers from invalid data %s', raw => {
    const service = createStorageService(memory(raw))
    expect(service.load()).toEqual(defaults)
    expect(service.save({ ...service.load(), highScore: NaN })).toBe(false)
    expect(service.save(service.load())).toBe(true)
  })

  it('handles denied reads and writes', () => {
    const fail = () => { throw new Error('Storage denied') }
    const service = createStorageService({ getItem: fail, setItem: fail })
    expect(service.load()).toEqual(defaults)
    expect(service.save(service.load())).toBe(false)
    expect(service.recordRunResult(80, 2).data.highScore).toBe(80)
    expect(service.updateSettings({ muted: true }).settings.muted).toBe(true)
  })
})
