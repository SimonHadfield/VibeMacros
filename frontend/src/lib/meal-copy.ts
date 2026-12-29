// =============================================================================
// lib/meal-copy.ts — Copy Yesterday / Copy Meal Slot utilities
// VibeMacros
//
// Uses local date arithmetic exclusively to avoid UTC midnight drift.
// Supports both Guest / Offline mode and PocketBase with offline cache sync.
// =============================================================================

import { formatMealLogPayload } from './types'
import type { MealLog, MealLogInput } from './types'
import { localStore } from './local-storage'

/**
 * Returns the previous local calendar date (YYYY-MM-DD) for a given date string.
 * Uses pure local Date arithmetic — never toISOString().
 */
export function getPreviousDateString(dateStr: string): string {
  const part = dateStr.slice(0, 10)
  const [y, m, d] = part.split('-').map(Number)
  if (!y || !m || !d) return part
  const prev = new Date(y, m - 1, d - 1)
  const py = prev.getFullYear()
  const pm = String(prev.getMonth() + 1).padStart(2, '0')
  const pd = String(prev.getDate()).padStart(2, '0')
  return `${py}-${pm}-${pd}`
}

export interface CopiedMealPair {
  input: MealLogInput
  optimisticLog: MealLog
}

export interface BuildCopiedMealOptions {
  slotFilter?: MealLog['meal_slot']
  targetSlot?: MealLog['meal_slot']
  activePhaseId?: string
  isTrainingDay?: boolean
}

/**
 * Converts source meal logs into sanitized PocketBase MealLogInput payloads
 * and matching optimistic MealLog records targeting `targetDate`.
 */
export function buildCopiedMealRecords(
  sourceMeals: MealLog[],
  targetDate: string,
  userId: string,
  options: BuildCopiedMealOptions = {}
): CopiedMealPair[] {
  const { slotFilter, targetSlot, activePhaseId, isTrainingDay } = options
  const filtered = slotFilter
    ? sourceMeals.filter((m) => m.meal_slot === slotFilter)
    : sourceMeals

  const nowIso = new Date().toISOString()
  const cleanDate = targetDate.slice(0, 10)
  const storedDate = `${cleanDate} 00:00:00`

  return filtered.map((src, idx) => {
    const resolvedSlot = targetSlot ?? src.meal_slot
    const input: MealLogInput = {
      user: userId,
      phase: activePhaseId ?? src.phase ?? undefined,
      food_item: src.food_item ?? undefined,
      date: storedDate,
      meal_slot: resolvedSlot,
      amount_g: src.amount_g,
      calories: src.calories,
      protein_g: src.protein_g,
      carbs_g: src.carbs_g ?? undefined,
      fat_g: src.fat_g ?? undefined,
      quick_add_name: src.quick_add_name ?? undefined,
      is_training_day: isTrainingDay ?? src.is_training_day ?? undefined,
      notes: src.notes ?? undefined,
    }

    const optimisticLog: MealLog = {
      id: `copy-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      collectionId: 'meal_logs',
      collectionName: 'meal_logs',
      created: nowIso,
      updated: nowIso,
      user: userId,
      phase: input.phase ?? undefined,
      food_item: input.food_item ?? undefined,
      date: storedDate,
      meal_slot: resolvedSlot,
      amount_g: src.amount_g,
      calories: src.calories,
      protein_g: src.protein_g,
      carbs_g: src.carbs_g,
      fat_g: src.fat_g,
      quick_add_name: src.quick_add_name,
      is_training_day: input.is_training_day ?? undefined,
      notes: src.notes,
      expand: src.expand ? { ...src.expand } : undefined,
    }

    return { input, optimisticLog }
  })
}

export interface CopyMealsParams {
  sourceDate: string
  targetDate: string
  userId: string
  isGuest: boolean
  slotFilter?: MealLog['meal_slot']
  targetSlot?: MealLog['meal_slot']
  activePhaseId?: string
  isTrainingDay?: boolean
  fetchSourceMeals?: () => Promise<MealLog[]>
  createRemoteMeal?: (payload: Record<string, unknown>) => Promise<MealLog>
}

export interface CopyMealsResult {
  copiedCount: number
  copiedMeals: MealLog[]
  usedOfflineFallback: boolean
}

/**
 * Copies meals (entire day or a single meal slot) from sourceDate to targetDate.
 * Updates localStore immediately in guest mode, and PocketBase + vibemacros_meals_cache
 * in signed-in mode (with graceful offline fallback).
 */
export async function copyMealsBetweenDates(params: CopyMealsParams): Promise<CopyMealsResult> {
  const {
    sourceDate,
    targetDate,
    userId,
    isGuest,
    slotFilter,
    targetSlot,
    activePhaseId,
    isTrainingDay,
    fetchSourceMeals,
    createRemoteMeal,
  } = params

  const cleanSource = sourceDate.slice(0, 10)
  const cleanTarget = targetDate.slice(0, 10)

  if (isGuest) {
    const sourceMeals = localStore
      .getMealLogs()
      .filter((m) => m.date.slice(0, 10) === cleanSource)
    const pairs = buildCopiedMealRecords(sourceMeals, cleanTarget, userId, {
      slotFilter,
      targetSlot,
      activePhaseId,
      isTrainingDay,
    })

    const copiedMeals: MealLog[] = []
    for (const pair of pairs) {
      localStore.saveMealLog(pair.optimisticLog)
      copiedMeals.push(pair.optimisticLog)
    }

    return {
      copiedCount: copiedMeals.length,
      copiedMeals,
      usedOfflineFallback: false,
    }
  }

  let usedOfflineFallback = false
  let sourceMeals: MealLog[] = []

  if (fetchSourceMeals) {
    try {
      sourceMeals = await fetchSourceMeals()
      localStore.setCachedMealsForDate(cleanSource, sourceMeals, userId)
    } catch {
      sourceMeals = localStore.getCachedMealsForDate(cleanSource, userId)
      usedOfflineFallback = true
    }
  } else {
    sourceMeals = localStore.getCachedMealsForDate(cleanSource, userId)
  }

  const pairs = buildCopiedMealRecords(sourceMeals, cleanTarget, userId, {
    slotFilter,
    targetSlot,
    activePhaseId,
    isTrainingDay,
  })

  if (pairs.length === 0) {
    return {
      copiedCount: 0,
      copiedMeals: [],
      usedOfflineFallback,
    }
  }

  const copiedMeals: MealLog[] = []
  for (const pair of pairs) {
    if (createRemoteMeal) {
      try {
        const created = await createRemoteMeal(formatMealLogPayload(pair.input))
        const hydrated: MealLog = {
          ...created,
          expand: created.expand ?? pair.optimisticLog.expand,
        }
        localStore.upsertCachedMeal(hydrated, userId)
        copiedMeals.push(hydrated)
        continue
      } catch {
        usedOfflineFallback = true
      }
    }

    localStore.upsertCachedMeal(pair.optimisticLog, userId)
    copiedMeals.push(pair.optimisticLog)
  }

  return {
    copiedCount: copiedMeals.length,
    copiedMeals,
    usedOfflineFallback,
  }
}
