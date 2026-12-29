// =============================================================================
// tests/unit/meal-copy.test.ts — Copy Yesterday / Copy Meal unit tests
// VibeMacros
// =============================================================================

import {
  getPreviousDateString,
  copyMealsBetweenDates,
} from '../../frontend/src/lib/meal-copy'
import { localStore, GUEST_USER_ID } from '../../frontend/src/lib/local-storage'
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
    calories: 380,
    protein_g: 32,
    carbs_g: 42,
    fat_g: 9,
    food_item: 'food_oats',
    expand: {
      food_item: {
        id: 'food_oats',
        collectionId: 'food_items',
        collectionName: 'food_items',
        created: '2026-01-01T00:00:00.000Z',
        updated: '2026-01-01T00:00:00.000Z',
        created_by: 'usr_1',
        name: 'Protein Oats',
        calories_per_100g: 380,
        protein_per_100g: 32,
      },
    },
    ...overrides,
  }
}

describe('getPreviousDateString (local calendar arithmetic)', () => {
  it('handles normal day rollover', () => {
    expect(getPreviousDateString('2026-12-27')).toBe('2026-12-26')
  })

  it('handles month and year boundaries without UTC drift', () => {
    expect(getPreviousDateString('2026-03-01')).toBe('2026-02-28')
    expect(getPreviousDateString('2026-01-01')).toBe('2025-12-31')
  })
})

describe('copyMealsBetweenDates', () => {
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

  it('copies full day from yesterday in guest mode', async () => {
    localStore.saveMealLog(makeMeal('m1', { user: GUEST_USER_ID, date: '2026-12-26 00:00:00', meal_slot: 'breakfast' }))
    localStore.saveMealLog(makeMeal('m2', { user: GUEST_USER_ID, date: '2026-12-26 00:00:00', meal_slot: 'dinner', calories: 600 }))
    localStore.saveMealLog(makeMeal('m_old', { user: GUEST_USER_ID, date: '2026-12-24 00:00:00' }))

    const res = await copyMealsBetweenDates({
      sourceDate: '2026-12-26',
      targetDate: '2026-12-27',
      userId: GUEST_USER_ID,
      isGuest: true,
    })

    expect(res.copiedCount).toBe(2)
    expect(res.usedOfflineFallback).toBe(false)
    const todayLogs = localStore.getMealLogs().filter((l) => l.date.slice(0, 10) === '2026-12-27')
    expect(todayLogs).toHaveLength(2)
    expect(todayLogs.map((l) => l.meal_slot).sort()).toEqual(['breakfast', 'dinner'])
  })

  it('copies only a specific meal slot to another date', async () => {
    localStore.saveMealLog(makeMeal('m1', { user: GUEST_USER_ID, date: '2026-12-26 00:00:00', meal_slot: 'breakfast' }))
    localStore.saveMealLog(makeMeal('m2', { user: GUEST_USER_ID, date: '2026-12-26 00:00:00', meal_slot: 'lunch' }))

    const res = await copyMealsBetweenDates({
      sourceDate: '2026-12-26',
      targetDate: '2026-12-29',
      userId: GUEST_USER_ID,
      isGuest: true,
      slotFilter: 'breakfast',
      targetSlot: 'breakfast',
    })

    expect(res.copiedCount).toBe(1)
    expect(res.copiedMeals[0].meal_slot).toBe('breakfast')
    expect(res.copiedMeals[0].date).toBe('2026-12-29 00:00:00')
  })

  it('updates PocketBase and vibemacros_meals_cache when online', async () => {
    const srcMeals = [makeMeal('m1', { user: 'usr_1', date: '2026-12-26 00:00:00' })]
    const createRemoteMeal = jest.fn(async (payload: Record<string, unknown>) =>
      makeMeal('pb_created_1', {
        user: String(payload.user),
        date: String(payload.date),
        meal_slot: payload.meal_slot as MealLog['meal_slot'],
        calories: Number(payload.calories),
        protein_g: Number(payload.protein_g),
        expand: undefined,
      })
    )

    const res = await copyMealsBetweenDates({
      sourceDate: '2026-12-26',
      targetDate: '2026-12-27',
      userId: 'usr_1',
      isGuest: false,
      fetchSourceMeals: async () => srcMeals,
      createRemoteMeal,
    })

    expect(createRemoteMeal).toHaveBeenCalledTimes(1)
    expect(res.copiedCount).toBe(1)
    expect(res.usedOfflineFallback).toBe(false)
    const cachedToday = localStore.getCachedMealsForDate('2026-12-27', 'usr_1')
    expect(cachedToday).toHaveLength(1)
    expect(cachedToday[0].id).toBe('pb_created_1')
    expect(cachedToday[0].expand?.food_item?.name).toBe('Protein Oats')
  })

  it('falls back gracefully to offline cache when source fetch and create fail', async () => {
    localStore.setCachedMealsForDate(
      '2026-12-26',
      [makeMeal('m_cached', { user: 'usr_1', date: '2026-12-26 00:00:00', calories: 510 })],
      'usr_1'
    )

    const res = await copyMealsBetweenDates({
      sourceDate: '2026-12-26',
      targetDate: '2026-12-27',
      userId: 'usr_1',
      isGuest: false,
      fetchSourceMeals: async () => {
        throw new Error('Offline')
      },
      createRemoteMeal: async () => {
        throw new Error('Offline')
      },
    })

    expect(res.copiedCount).toBe(1)
    expect(res.usedOfflineFallback).toBe(true)
    const cachedToday = localStore.getCachedMealsForDate('2026-12-27', 'usr_1')
    expect(cachedToday).toHaveLength(1)
    expect(cachedToday[0].calories).toBe(510)
  })
})
