import { MAP_IDS, type MapId } from '../config/mapConfig'

export interface SaveData {
  highScore: number
  bestWave: number
  settings: { muted: boolean; preferredSpeed: 1 | 2 }
}

export const STORAGE_KEY = 'rift-bastion:save:v1'

function defaults(): SaveData {
  return { highScore: 0, bestWave: 0, settings: { muted: false, preferredSpeed: 1 } }
}

function validCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function validSave(value: unknown): value is SaveData {
  if (!value || typeof value !== 'object') return false
  const { highScore, bestWave, settings } = value as Partial<SaveData>
  return validCount(highScore) && validCount(bestWave) && typeof settings?.muted === 'boolean'
    && (settings.preferredSpeed === 1 || settings.preferredSpeed === 2)
}

export function createStorageService(backend?: Pick<Storage, 'getItem' | 'setItem'>) {
  function load(): SaveData {
    try {
      const raw = backend?.getItem(STORAGE_KEY)
      const data: unknown = raw && JSON.parse(raw)
      return validSave(data) ? data : defaults()
    } catch {
      return defaults()
    }
  }

  function save(data: SaveData): boolean {
    try {
      if (!backend || !validSave(data)) return false
      backend.setItem(STORAGE_KEY, JSON.stringify(data))
      return true
    } catch {
      return false
    }
  }

  function recordRunResult(score: number, clearedWave: number) {
    const data = load()
    const isNewHighScore = validCount(score) && score > data.highScore
    if (isNewHighScore) data.highScore = score
    if (validCount(clearedWave)) data.bestWave = Math.max(data.bestWave, clearedWave)
    save(data)
    return { data, isNewHighScore }
  }

  function updateSettings(partial: Partial<SaveData['settings']>): SaveData {
    const data = load()
    if (typeof partial.muted === 'boolean') data.settings.muted = partial.muted
    if (partial.preferredSpeed === 1 || partial.preferredSpeed === 2) {
      data.settings.preferredSpeed = partial.preferredSpeed
    }
    save(data)
    return data
  }

  return { load, save, recordRunResult, updateSettings }
}

function browserStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined
  } catch {
    return undefined
  }
}

export const storageService = createStorageService(browserStorage())
export default storageService

export const PREFS_KEY = 'rift-bastion:prefs:v1'

export interface ExtendedPrefs {
  selectedMapId: MapId
  autoWave: boolean
  speedMultiplier: 1 | 2 | 3
  mapRecords: Partial<Record<MapId, { highScore: number; bestWave: number }>>
}

function mergePrefs(data: ExtendedPrefs, partial: Partial<ExtendedPrefs>): ExtendedPrefs {
  const { selectedMapId, autoWave, speedMultiplier, mapRecords } = partial
  if (selectedMapId && MAP_IDS.includes(selectedMapId)) data.selectedMapId = selectedMapId
  if (typeof autoWave === 'boolean') data.autoWave = autoWave
  if (speedMultiplier === 1 || speedMultiplier === 2 || speedMultiplier === 3) {
    data.speedMultiplier = speedMultiplier
  }
  for (const id of MAP_IDS) {
    const record = mapRecords?.[id]
    if (!record || !validCount(record.highScore) || !validCount(record.bestWave)) continue
    const previous = data.mapRecords[id]
    data.mapRecords[id] = {
      highScore: Math.max(previous?.highScore ?? 0, record.highScore),
      bestWave: Math.max(previous?.bestWave ?? 0, record.bestWave),
    }
  }
  return data
}

export function createPrefsService(backend?: Pick<Storage, 'getItem' | 'setItem'>) {
  function load(): ExtendedPrefs {
    const data: ExtendedPrefs = {
      selectedMapId: 'alpha_sector', autoWave: false, speedMultiplier: 1, mapRecords: {},
    }
    try {
      const raw = backend?.getItem(PREFS_KEY)
      if (raw) mergePrefs(data, JSON.parse(raw))
    } catch {
      // Missing permissions or malformed JSON leave the defaults intact.
    }
    return data
  }

  function update(partial: Partial<ExtendedPrefs>): ExtendedPrefs {
    const data = load()
    try {
      mergePrefs(data, partial)
      backend?.setItem(PREFS_KEY, JSON.stringify(data))
    } catch {
      // Return the usable preferences even if persistence is disabled.
    }
    return data
  }

  function recordMapRun(mapId: MapId, score: number, clearedWave: number): ExtendedPrefs {
    if (!MAP_IDS.includes(mapId)) return load()
    return update({ mapRecords: {
      [mapId]: {
        highScore: validCount(score) ? score : 0,
        bestWave: validCount(clearedWave) ? clearedWave : 0,
      },
    } })
  }

  return { load, update, recordMapRun }
}

export const prefsService = createPrefsService(browserStorage())
