// =============================================================================
// tests/unit/meals-cache.test.ts — Offline meal cache unit tests
// VibeMacros V2
// =============================================================================

import {
  localStore,
  fetchMealsWithCache,
  MEALS_CACHE_KEY,
} from '../../frontend/src/lib/local-storage'
import type { MealLog } from '../../frontend/src/lib/types'

function makeMeal(id: string, overrides: Partial<MealLog> = {}): MealLog {
  return {
    id,
    collectionId: 'meal_logs',
    collectionName: 'meal_logs',
    created: '2026-12-26T08:00:00.000Z',
    updated: '2026-12-26T08:00:00.000Z',
    user: 'usr_1',
    date: '2026-12-26 00:00:00',
    meal_slot: 'breakfast',
    amount_g: 100,
    calories: 350,
    protein_g: 30,
    carbs_g: 40,
    fat_g: 8,
    ...overrides,
  }
}

describe('Offline meals cache (vibemacros_meals_cache)', () => {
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

  it('populates localStorage cache on successful fetch', async () => {
    const meals = [makeMeal('m1'), makeMeal('m2', { meal_slot: 'lunch', calories: 500 })]
    const result = await fetchMealsWithCache('2026-12-26', 'usr_1', async () => meals)

    expect(result).toEqual({ meals, fromCache: false })
    expect(mockStorage[MEALS_CACHE_KEY]).toBeDefined()
    expect(localStore.getCachedMealsForDate('2026-12-26', 'usr_1')).toEqual(meals)
  })

  it('returns cached meals instead of [] when network fetch fails', async () => {
    const cached = [makeMeal('m1', { calories: 420 })]
    localStore.setCachedMealsForDate('2026-12-26', cached, 'usr_1')

    const result = await fetchMealsWithCache('2026-12-26', 'usr_1', async () => {
      throw new Error('Network unreachable')
    })

    expect(result).toEqual({ meals: cached, fromCache: true })
  })

  it('returns empty array with fromCache=true when offline and nothing cached yet', async () => {
    const result = await fetchMealsWithCache('2026-12-27', 'usr_1', async () => {
      throw new Error('Offline')
    })

    expect(result).toEqual({ meals: [], fromCache: true })
  })

  it('updates cache immediately when creating, editing, and deleting meals', () => {
    const m1 = makeMeal('m1', { calories: 300, protein_g: 25 })
    const m2 = makeMeal('m2', { calories: 600, protein_g: 50, meal_slot: 'dinner' })

    // Create
    localStore.upsertCachedMeal(m1, 'usr_1')
    localStore.upsertCachedMeal(m2, 'usr_1')
    expect(localStore.getCachedMealsForDate('2026-12-26', 'usr_1')).toHaveLength(2)

    // Edit (same id updates in place)
    localStore.upsertCachedMeal({ ...m1, calories: 450, protein_g: 38, meal_slot: 'lunch' }, 'usr_1')
    const afterEdit = localStore.getCachedMealsForDate('2026-12-26', 'usr_1')
    expect(afterEdit).toHaveLength(2)
    expect(afterEdit.find((m) => m.id === 'm1')?.calories).toBe(450)
    expect(afterEdit.find((m) => m.id === 'm1')?.meal_slot).toBe('lunch')

    // Delete
    localStore.deleteCachedMeal('m1', '2026-12-26', 'usr_1')
    const afterDelete = localStore.getCachedMealsForDate('2026-12-26', 'usr_1')
    expect(afterDelete).toHaveLength(1)
    expect(afterDelete[0].id).toBe('m2')
  })

  it('isolates cached meals by userId and preserves them across clearGuestData()', () => {
    localStore.upsertCachedMeal(makeMeal('m_u1', { user: 'usr_1' }), 'usr_1')
    localStore.upsertCachedMeal(makeMeal('m_u2', { user: 'usr_2' }), 'usr_2')

    expect(localStore.getCachedMealsForDate('2026-12-26', 'usr_1').map((m) => m.id)).toEqual(['m_u1'])
    expect(localStore.getCachedMealsForDate('2026-12-26', 'usr_2').map((m) => m.id)).toEqual(['m_u2'])

    localStore.clearGuestData()
    expect(localStore.getCachedMealsForDate('2026-12-26', 'usr_1')).toHaveLength(1)
    expect(localStore.getCachedMealsForDate('2026-12-26', 'usr_2')).toHaveLength(1)
  })
})
