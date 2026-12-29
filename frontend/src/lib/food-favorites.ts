// =============================================================================
// lib/food-favorites.ts — Pinned Foods & Per-Food Serving Presets
// VibeMacros
//
// Stored under dedicated localStorage keys preserved across clearGuestData().
// =============================================================================

import type { PinnedFood, ServingPreset } from './types'

export const PINNED_FOODS_STORAGE_KEY = 'vibemacros_pinned_foods'
export const SERVING_PRESETS_STORAGE_KEY = 'vibemacros_serving_presets'

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch (err) {
    console.warn(`[FoodFavorites] Failed to write key "${key}":`, err)
  }
}

/**
 * Generates a stable deduplication key for a food item.
 * Prefers normalized barcode when present, otherwise lowercased collapsed name.
 */
export function getFoodKey(food: { barcode?: string; name: string }): string {
  const bc = typeof food.barcode === 'string' ? food.barcode.trim().replace(/\s+/g, '') : ''
  if (bc) return `bc:${bc}`
  const name = food.name.trim().toLowerCase().replace(/\s+/g, ' ')
  return `nm:${name}`
}

export function getPinnedFoods(): PinnedFood[] {
  const list = readJson<PinnedFood[]>(PINNED_FOODS_STORAGE_KEY, [])
  if (!Array.isArray(list)) return []
  return [...list].sort((a, b) => (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0))
}

export function isFoodPinned(food: { barcode?: string; name: string }): boolean {
  const key = getFoodKey(food)
  return getPinnedFoods().some((item) => item.key === key)
}

export function togglePinnedFood(
  food: Omit<PinnedFood, 'key' | 'pinnedAt'>
): { pinned: boolean; list: PinnedFood[] } {
  const key = getFoodKey(food)
  const existing = getPinnedFoods()
  const idx = existing.findIndex((item) => item.key === key)

  if (idx >= 0) {
    const next = existing.filter((item) => item.key !== key)
    writeJson(PINNED_FOODS_STORAGE_KEY, next)
    return { pinned: false, list: next }
  }

  const newEntry: PinnedFood = {
    ...food,
    key,
    pinnedAt: Date.now(),
  }
  const next = [newEntry, ...existing]
  writeJson(PINNED_FOODS_STORAGE_KEY, next)
  return { pinned: true, list: next }
}

export function getAllServingPresets(): Record<string, ServingPreset[]> {
  const raw = readJson<Record<string, ServingPreset[]>>(SERVING_PRESETS_STORAGE_KEY, {})
  return raw && typeof raw === 'object' ? raw : {}
}

export function getServingPresets(foodKey: string): ServingPreset[] {
  const all = getAllServingPresets()
  const list = all[foodKey]
  return Array.isArray(list) ? list : []
}

export function addServingPreset(
  foodKey: string,
  label: string,
  grams: number
): ServingPreset[] {
  const cleanLabel = label.trim()
  if (!foodKey || !cleanLabel || typeof grams !== 'number' || isNaN(grams) || grams <= 0) {
    return getServingPresets(foodKey)
  }

  const roundedGrams = Math.round(grams * 100) / 100
  const all = getAllServingPresets()
  const existing = Array.isArray(all[foodKey]) ? [...all[foodKey]] : []
  const lowerLabel = cleanLabel.toLowerCase()
  const matchIdx = existing.findIndex((p) => p.label.toLowerCase() === lowerLabel)

  if (matchIdx >= 0) {
    existing[matchIdx] = { ...existing[matchIdx], label: cleanLabel, grams: roundedGrams }
  } else {
    existing.push({
      id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: cleanLabel,
      grams: roundedGrams,
    })
  }

  all[foodKey] = existing
  writeJson(SERVING_PRESETS_STORAGE_KEY, all)
  return existing
}

export function removeServingPreset(foodKey: string, presetId: string): ServingPreset[] {
  const all = getAllServingPresets()
  const existing = Array.isArray(all[foodKey]) ? all[foodKey] : []
  const next = existing.filter((p) => p.id !== presetId)
  if (next.length === 0) {
    delete all[foodKey]
  } else {
    all[foodKey] = next
  }
  writeJson(SERVING_PRESETS_STORAGE_KEY, all)
  return next
}
