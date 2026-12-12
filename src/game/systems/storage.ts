import { DIFFICULTY_IDS, type DifficultyId } from '../config/difficultyConfig'
import { TOWER_CONFIGS, TOWER_IDS, type TowerTypeId } from '../config/towerConfig'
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

type RunRecord = { highScore: number; bestWave: number }

export interface ExtendedPrefs {
  selectedDifficultyId: DifficultyId
  clearedMaps: MapId[]
  sandboxUnlockAll: boolean
  difficultyRecords: Partial<Record<string, RunRecord>>
  selectedMapId: MapId
  autoWave: boolean
  speedMultiplier: 1 | 2 | 3
  mapRecords: Partial<Record<MapId, RunRecord>>
}

export function getUnlockedTowers(prefs: Pick<ExtendedPrefs, 'clearedMaps' | 'sandboxUnlockAll' | 'mapRecords'>): TowerTypeId[] {
  return TOWER_IDS.filter(id => {
    const map = TOWER_CONFIGS[id].unlockByMap
    return !map || prefs.sandboxUnlockAll || prefs.clearedMaps.includes(map) || (prefs.mapRecords[map]?.bestWave ?? 0) >= 15
  })
}

function mergeRecord<K extends string>(records: Partial<Record<K, RunRecord>>, key: K, record?: RunRecord) {
  if (!record || !validCount(record.highScore) || !validCount(record.bestWave)) return
  records[key] = {
    highScore: Math.max(records[key]?.highScore ?? 0, record.highScore),
    bestWave: Math.max(records[key]?.bestWave ?? 0, record.bestWave),
  }
}

function mergePrefs(data: ExtendedPrefs, partial: Partial<ExtendedPrefs>): ExtendedPrefs {
  const { selectedMapId, autoWave, speedMultiplier, mapRecords } = partial
  if (selectedMapId && MAP_IDS.includes(selectedMapId)) data.selectedMapId = selectedMapId
  if (typeof autoWave === 'boolean') data.autoWave = autoWave
  if (speedMultiplier === 1 || speedMultiplier === 2 || speedMultiplier === 3) {
    data.speedMultiplier = speedMultiplier
  }
  if (partial.selectedDifficultyId && DIFFICULTY_IDS.includes(partial.selectedDifficultyId)) {
    data.selectedDifficultyId = partial.selectedDifficultyId
  }
  if (typeof partial.sandboxUnlockAll === 'boolean') data.sandboxUnlockAll = partial.sandboxUnlockAll
  for (const id of MAP_IDS) {
    mergeRecord(data.mapRecords, id, mapRecords?.[id])
    for (const difficulty of DIFFICULTY_IDS) {
      const key = `${id}:${difficulty}`
      mergeRecord(data.difficultyRecords, key, partial.difficultyRecords?.[key])
    }
  }
  const cleared = Array.isArray(partial.clearedMaps) ? partial.clearedMaps : data.clearedMaps
  data.clearedMaps = MAP_IDS.filter(id => cleared.includes(id) || (data.mapRecords[id]?.bestWave ?? 0) >= 15)
  return data
}

export function createPrefsService(backend?: Pick<Storage, 'getItem' | 'setItem'>) {
  let memoryFallback: ExtendedPrefs | null = null
  // Keep legacy object spreads and JSON unchanged until an M8 preference is written.
  const expansionKeys = ['selectedDifficultyId', 'clearedMaps', 'sandboxUnlockAll', 'difficultyRecords'] as const

  function load(): ExtendedPrefs {
    const data: ExtendedPrefs = {
      selectedDifficultyId: 'normal', clearedMaps: [], sandboxUnlockAll: false, difficultyRecords: {},
      selectedMapId: 'alpha_sector', autoWave: false, speedMultiplier: 1, mapRecords: {},
    }
    try {
      const raw = memoryFallback ? null : backend?.getItem(PREFS_KEY)
      const saved = memoryFallback ?? (raw && JSON.parse(raw))
      if (saved) {
        mergePrefs(data, saved)
        if (expansionKeys.some(key => Object.prototype.propertyIsEnumerable.call(saved, key))) return data
      }
    } catch {
      // Missing permissions or malformed JSON leave the defaults intact.
    }
    for (const key of expansionKeys) Object.defineProperty(data, key, { enumerable: false })
    return data
  }

  function update(partial: Partial<ExtendedPrefs>): ExtendedPrefs {
    const data = load()
    try {
      mergePrefs(data, partial)
      if (expansionKeys.some(key => key in partial)) {
        for (const key of expansionKeys) Object.defineProperty(data, key, { enumerable: true })
      }
      if (backend) {
        backend.setItem(PREFS_KEY, JSON.stringify(data))
        memoryFallback = null
        return data
      }
    } catch {
      // Prefer the unsaved session state over stale values until a write succeeds.
    }
    memoryFallback = data
    return data
  }

  function recordMapRun(mapId: MapId, score: number, clearedWave: number, difficultyId?: DifficultyId): ExtendedPrefs {
    if (!MAP_IDS.includes(mapId)) return load()
    const record = {
      highScore: validCount(score) ? score : 0,
      bestWave: validCount(clearedWave) ? clearedWave : 0,
    }
    const partial: Partial<ExtendedPrefs> = { mapRecords: { [mapId]: record } }
    if (difficultyId && DIFFICULTY_IDS.includes(difficultyId)) {
      partial.difficultyRecords = { [`${mapId}:${difficultyId}`]: record }
    }
    return update(partial)
  }

  return { load, update, recordMapRun }
}

export const prefsService = createPrefsService(browserStorage())
