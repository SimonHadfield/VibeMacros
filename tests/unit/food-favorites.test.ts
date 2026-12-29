// =============================================================================
// tests/unit/food-favorites.test.ts — Pinned foods & serving presets unit tests
// VibeMacros
// =============================================================================

import {
  getFoodKey,
  getPinnedFoods,
  isFoodPinned,
  togglePinnedFood,
  getServingPresets,
  addServingPreset,
  removeServingPreset,
  PINNED_FOODS_STORAGE_KEY,
  SERVING_PRESETS_STORAGE_KEY,
} from '../../frontend/src/lib/food-favorites'
import { localStore } from '../../frontend/src/lib/local-storage'

describe('food-favorites (pinned foods & serving presets)', () => {
  let mockStorage: Record<string, string> = {}
  const origWindow = (global as any).window
  const origLocalStorage = (global as any).localStorage

  beforeEach(() => {
    mockStorage = {}
    const localStorageMock = {
      getItem: (key: string) => (key in mockStorage ? mockStorage[key] : null),
      setItem: (key: string, value: string) => { mockStorage[key] = String(value) },
      removeItem: (key: string) => { delete mockStorage[key] },
      clear: () => { mockStorage = {} },
    }
    ;(global as any).localStorage = localStorageMock
    ;(global as any).window = { localStorage: localStorageMock }
  })

  afterEach(() => {
    if (origWindow === undefined) delete (global as any).window
    else (global as any).window = origWindow
    if (origLocalStorage === undefined) delete (global as any).localStorage
    else (global as any).localStorage = origLocalStorage
  })

  it('generates stable keys prioritizing barcode over name', () => {
    expect(getFoodKey({ barcode: ' 5012345 67890 ', name: 'Milk' })).toBe('bc:501234567890')
    expect(getFoodKey({ name: '  Greek   Yogurt ' })).toBe('nm:greek yogurt')
  })

  it('pins and unpins foods and survives clearGuestData()', () => {
    const oats = {
      name: 'Organic Rolled Oats',
      calories_per_100g: 375,
      protein_per_100g: 13,
      barcode: '5000123456',
    }

    expect(isFoodPinned(oats)).toBe(false)
    const pinRes = togglePinnedFood(oats)
    expect(pinRes.pinned).toBe(true)
    expect(isFoodPinned(oats)).toBe(true)
    expect(getPinnedFoods()).toHaveLength(1)
    expect(mockStorage[PINNED_FOODS_STORAGE_KEY]).toBeDefined()

    // Survives clearGuestData()
    localStore.clearGuestData()
    expect(getPinnedFoods()).toHaveLength(1)

    // Toggle off unpins
    const unpinRes = togglePinnedFood(oats)
    expect(unpinRes.pinned).toBe(false)
    expect(isFoodPinned(oats)).toBe(false)
    expect(getPinnedFoods()).toHaveLength(0)
  })

  it('adds, deduplicates by label, retrieves, and removes serving presets', () => {
    const key = 'nm:whey protein'
    addServingPreset(key, '1 scoop', 30)
    addServingPreset(key, '100g', 100)
    // Case-insensitive update in place
    addServingPreset(key, '1 Scoop', 32)

    const presets = getServingPresets(key)
    expect(presets).toHaveLength(2)
    expect(presets.find((p) => p.label.toLowerCase() === '1 scoop')?.grams).toBe(32)
    expect(mockStorage[SERVING_PRESETS_STORAGE_KEY]).toBeDefined()

    const presetToRemove = presets[0].id
    removeServingPreset(key, presetToRemove)
    expect(getServingPresets(key)).toHaveLength(1)

    // Preserved across clearGuestData()
    localStore.clearGuestData()
    expect(getServingPresets(key)).toHaveLength(1)
  })
})
