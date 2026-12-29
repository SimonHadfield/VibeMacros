// =============================================================================
// lib/local-storage.ts — Foundational Local-First Storage Adapter
// VibeMacros V2
//
// Provides synchronous/asynchronous offline persistence for Guest / Local Mode
// using browser localStorage. Allows all app logging & calculation to proceed
// on-device without requiring an active PocketBase connection.
// =============================================================================

import type { UserProfile, Phase, WeightLog, MealLog, FoodItem, CardioLog, CardioTargetSettings } from './types'

export const GUEST_USER_ID = 'local-guest-user'

export const DEFAULT_GUEST_PROFILE: UserProfile = {
  id: GUEST_USER_ID,
  collectionId: 'users',
  collectionName: 'users',
  created: new Date().toISOString(),
  updated: new Date().toISOString(),
  email: 'guest@vibemacros.local',
  display_name: 'Local Athlete',
  accent_theme: 'electric_blue',
  country: 'UK',
  sex: 'male',
  protein_goal_method: 'g_per_kg',
  protein_goal_value: 2.2,
  ema_span_default: 7,
  cycle_tracking_enabled: false,
  show_in_partner_dashboard: false,
}

const KEYS = {
  GUEST_MODE: 'vibemacros_guest_mode',
  GUEST_PROFILE: 'vibemacros_guest_profile',
  GUEST_PHASES: 'vibemacros_guest_phases',
  GUEST_WEIGHT_LOGS: 'vibemacros_guest_weight_logs',
  GUEST_MEAL_LOGS: 'vibemacros_guest_meal_logs',
  GUEST_FOOD_ITEMS: 'vibemacros_guest_food_items',
  GUEST_CARDIO_LOGS: 'vibemacros_guest_cardio_logs',
  GUEST_TRAINING_DAYS: 'vibemacros_guest_training_days',
}

// Standalone cardio target settings kept outside guest KEYS so clearGuestData()
// does not wipe a signed-in user's local cardio defaults.
export const CARDIO_SETTINGS_KEY = 'vibemacros_cardio_settings'

// Persistent offline meal cache for PocketBase users (kept outside guest KEYS
// so clearGuestData() does not wipe signed-in users' cached meals).
export const MEALS_CACHE_KEY = 'vibemacros_meals_cache'
const MAX_CACHED_MEAL_DATES = 60

// Persistent offline training-day cache for PocketBase users (kept outside
// guest KEYS so clearGuestData() does not wipe signed-in users' cached state).
export const TRAINING_DAYS_CACHE_KEY = 'vibemacros_training_days_cache'

function trainingDayCacheKey(date: string, userId?: string): string {
  return `${userId || 'default'}::${date.slice(0, 10)}`
}

interface CachedMealBucket {
  meals: MealLog[]
  cachedAt: number
}

type MealsCacheStore = Record<string, CachedMealBucket>

function mealCacheKey(date: string, userId?: string): string {
  return `${userId || 'default'}::${date.slice(0, 10)}`
}

function readMealsCache(): MealsCacheStore {
  return getSafeStorage<MealsCacheStore>(MEALS_CACHE_KEY, {})
}

function writeMealsCache(store: MealsCacheStore): void {
  const entries = Object.entries(store)
  if (entries.length > MAX_CACHED_MEAL_DATES) {
    entries.sort((a, b) => (b[1]?.cachedAt ?? 0) - (a[1]?.cachedAt ?? 0))
    const trimmed: MealsCacheStore = {}
    for (const [k, v] of entries.slice(0, MAX_CACHED_MEAL_DATES)) {
      trimmed[k] = v
    }
    setSafeStorage(MEALS_CACHE_KEY, trimmed)
    return
  }
  setSafeStorage(MEALS_CACHE_KEY, store)
}

const DEFAULT_CARDIO_SETTINGS: CardioTargetSettings = {
  cardio_target_minutes: 0,
  cardio_default_speed_kph: 4.0,
  cardio_default_incline_pct: 5,
}

function getSafeStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function setSafeStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch (err) {
    console.warn(`[LocalStore] Failed to save key "${key}":`, err)
  }
}

export const localStore = {
  isGuestMode(): boolean {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem(KEYS.GUEST_MODE) === 'true'
  },

  setGuestMode(enabled: boolean): void {
    if (typeof window === 'undefined') return
    if (enabled) {
      window.localStorage.setItem(KEYS.GUEST_MODE, 'true')
      if (!this.getGuestProfile()) {
        this.saveGuestProfile(DEFAULT_GUEST_PROFILE)
      }
    } else {
      window.localStorage.removeItem(KEYS.GUEST_MODE)
    }
  },

  getGuestProfile(): UserProfile | null {
    return getSafeStorage<UserProfile | null>(KEYS.GUEST_PROFILE, null)
  },

  saveGuestProfile(profile: Partial<UserProfile>): UserProfile {
    const current = this.getGuestProfile() || DEFAULT_GUEST_PROFILE
    const updated: UserProfile = {
      ...current,
      ...profile,
      updated: new Date().toISOString(),
    }
    setSafeStorage(KEYS.GUEST_PROFILE, updated)
    return updated
  },

  // Phases
  getPhases(): Phase[] {
    return getSafeStorage<Phase[]>(KEYS.GUEST_PHASES, [])
  },

  savePhase(phase: Phase): Phase {
    const phases = this.getPhases()
    const idx = phases.findIndex((p) => p.id === phase.id)
    if (idx >= 0) {
      phases[idx] = { ...phases[idx], ...phase, updated: new Date().toISOString() }
    } else {
      phases.push(phase)
    }
    setSafeStorage(KEYS.GUEST_PHASES, phases)
    return phase
  },

  // Weight Logs
  getWeightLogs(): WeightLog[] {
    return getSafeStorage<WeightLog[]>(KEYS.GUEST_WEIGHT_LOGS, [])
  },

  saveWeightLog(log: WeightLog): WeightLog {
    const targetDate = log.date.slice(0, 10)
    const nowIso = new Date().toISOString()
    const logs = this.getWeightLogs()
    const existingById = logs.find((l) => l.id === log.id)
    const existingByDate = logs.find((l) => l.date.slice(0, 10) === targetDate)
    const base = existingById || existingByDate

    const merged: WeightLog = base
      ? { ...base, ...log, updated: nowIso }
      : { ...log, updated: log.updated || nowIso }

    // Replace by id AND deduplicate any other entry matching the target calendar date
    const next = logs.filter((l) => l.id !== log.id && l.date.slice(0, 10) !== targetDate)
    next.push(merged)
    setSafeStorage(KEYS.GUEST_WEIGHT_LOGS, next)
    return merged
  },

  deleteWeightLog(id: string): void {
    const filtered = this.getWeightLogs().filter((l) => l.id !== id)
    setSafeStorage(KEYS.GUEST_WEIGHT_LOGS, filtered)
  },

  // Meal Logs
  getMealLogs(): MealLog[] {
    return getSafeStorage<MealLog[]>(KEYS.GUEST_MEAL_LOGS, [])
  },

  saveMealLog(log: MealLog): MealLog {
    const logs = this.getMealLogs()
    logs.push(log)
    setSafeStorage(KEYS.GUEST_MEAL_LOGS, logs)
    return log
  },

  // Offline Meal Cache (for PocketBase users when offline / Airplane Mode)
  getCachedMealsForDate(date: string, userId?: string): MealLog[] {
    const key = mealCacheKey(date, userId)
    const bucket = readMealsCache()[key]
    return bucket && Array.isArray(bucket.meals) ? bucket.meals : []
  },

  setCachedMealsForDate(date: string, meals: MealLog[], userId?: string): void {
    const key = mealCacheKey(date, userId)
    const store = readMealsCache()
    store[key] = {
      meals,
      cachedAt: Date.now(),
    }
    writeMealsCache(store)
  },

  upsertCachedMeal(meal: MealLog, userId?: string): void {
    const resolvedUserId = userId || meal.user
    const key = mealCacheKey(meal.date, resolvedUserId)
    const store = readMealsCache()
    const existing = store[key] && Array.isArray(store[key].meals) ? [...store[key].meals] : []
    const idx = existing.findIndex((m) => m.id === meal.id)
    if (idx >= 0) {
      existing[idx] = { ...existing[idx], ...meal }
    } else {
      existing.push(meal)
    }
    store[key] = {
      meals: existing,
      cachedAt: Date.now(),
    }
    writeMealsCache(store)
  },

  deleteCachedMeal(id: string, date?: string, userId?: string): void {
    const store = readMealsCache()
    if (date) {
      const key = mealCacheKey(date, userId)
      const bucket = store[key]
      if (!bucket || !Array.isArray(bucket.meals)) return
      store[key] = {
        meals: bucket.meals.filter((m) => m.id !== id),
        cachedAt: Date.now(),
      }
      writeMealsCache(store)
      return
    }

    const prefix = userId ? `${userId}::` : null
    let changed = false
    for (const [key, bucket] of Object.entries(store)) {
      if (prefix && !key.startsWith(prefix)) continue
      if (!bucket || !Array.isArray(bucket.meals)) continue
      const filtered = bucket.meals.filter((m) => m.id !== id)
      if (filtered.length !== bucket.meals.length) {
        store[key] = { meals: filtered, cachedAt: Date.now() }
        changed = true
      }
    }
    if (changed) writeMealsCache(store)
  },

  clearMealsCache(): void {
    if (typeof window === 'undefined') return
    window.localStorage.removeItem(MEALS_CACHE_KEY)
  },

  // Guest Training Days
  getGuestTrainingDay(date: string): boolean {
    const map = getSafeStorage<Record<string, boolean>>(KEYS.GUEST_TRAINING_DAYS, {})
    return Boolean(map[date.slice(0, 10)])
  },

  setGuestTrainingDay(date: string, isTraining: boolean): void {
    const map = getSafeStorage<Record<string, boolean>>(KEYS.GUEST_TRAINING_DAYS, {})
    map[date.slice(0, 10)] = Boolean(isTraining)
    setSafeStorage(KEYS.GUEST_TRAINING_DAYS, map)
  },

  // Offline Training Days Cache (for PocketBase users)
  getCachedTrainingDay(date: string, userId?: string): boolean | null {
    const map = getSafeStorage<Record<string, boolean>>(TRAINING_DAYS_CACHE_KEY, {})
    const val = map[trainingDayCacheKey(date, userId)]
    return typeof val === 'boolean' ? val : null
  },

  setCachedTrainingDay(date: string, isTraining: boolean, userId?: string): void {
    const map = getSafeStorage<Record<string, boolean>>(TRAINING_DAYS_CACHE_KEY, {})
    map[trainingDayCacheKey(date, userId)] = Boolean(isTraining)
    setSafeStorage(TRAINING_DAYS_CACHE_KEY, map)
  },

  clearTrainingDaysCache(): void {
    if (typeof window === 'undefined') return
    window.localStorage.removeItem(TRAINING_DAYS_CACHE_KEY)
  },

  // Cardio Logs
  getCardioLogs(): CardioLog[] {
    return getSafeStorage<CardioLog[]>(KEYS.GUEST_CARDIO_LOGS, [])
  },

  saveCardioLog(log: CardioLog): CardioLog {
    const logs = this.getCardioLogs()
    logs.push(log)
    setSafeStorage(KEYS.GUEST_CARDIO_LOGS, logs)
    return log
  },

  getCardioLogsByDate(date: string): CardioLog[] {
    return this.getCardioLogs().filter((l) => l.date.slice(0, 10) === date.slice(0, 10))
  },

  updateCardioLog(log: CardioLog): CardioLog {
    const logs = this.getCardioLogs()
    const idx = logs.findIndex((l) => l.id === log.id)
    const updated: CardioLog =
      idx >= 0
        ? { ...logs[idx], ...log, updated: new Date().toISOString() }
        : { ...log, updated: log.updated || new Date().toISOString() }
    if (idx >= 0) {
      logs[idx] = updated
    } else {
      logs.push(updated)
    }
    setSafeStorage(KEYS.GUEST_CARDIO_LOGS, logs)
    return updated
  },

  deleteCardioLog(id: string): void {
    const logs = this.getCardioLogs()
    const filtered = logs.filter((l) => l.id !== id)
    setSafeStorage(KEYS.GUEST_CARDIO_LOGS, filtered)
  },

  // Standalone Cardio Target Settings (works with or without an active Phase)
  getCardioSettings(): CardioTargetSettings | null {
    return getSafeStorage<CardioTargetSettings | null>(CARDIO_SETTINGS_KEY, null)
  },

  saveCardioSettings(settings: Partial<CardioTargetSettings>): CardioTargetSettings {
    const current = this.getCardioSettings() || DEFAULT_CARDIO_SETTINGS
    const rawIncline = settings.cardio_default_incline_pct ?? current.cardio_default_incline_pct
    const validIncline: 0 | 5 | 10 =
      rawIncline === 0 || rawIncline === 5 || rawIncline === 10 ? rawIncline : 5
    const rawTarget = settings.cardio_target_minutes ?? current.cardio_target_minutes
    const rawSpeed = settings.cardio_default_speed_kph ?? current.cardio_default_speed_kph
    const updated: CardioTargetSettings = {
      cardio_target_minutes:
        typeof rawTarget === 'number' && !isNaN(rawTarget) && rawTarget >= 0 ? rawTarget : 0,
      cardio_default_speed_kph:
        typeof rawSpeed === 'number' && !isNaN(rawSpeed) && rawSpeed > 0 ? rawSpeed : 4.0,
      cardio_default_incline_pct: validIncline,
    }
    setSafeStorage(CARDIO_SETTINGS_KEY, updated)
    return updated
  },

  // Local Food Items
  getFoodItems(): FoodItem[] {
    return getSafeStorage<FoodItem[]>(KEYS.GUEST_FOOD_ITEMS, [])
  },

  saveFoodItem(item: FoodItem): FoodItem {
    const items = this.getFoodItems()
    const idx = items.findIndex((f) => f.id === item.id)
    if (idx >= 0) {
      items[idx] = { ...items[idx], ...item, updated: new Date().toISOString() }
    } else {
      items.push(item)
    }
    setSafeStorage(KEYS.GUEST_FOOD_ITEMS, items)
    return item
  },

  clearGuestData(): void {
    if (typeof window === 'undefined') return
    Object.values(KEYS).forEach((k) => window.localStorage.removeItem(k))
  },
}

/**
 * Fetches PocketBase meal logs for a date and updates localStorage cache on success.
 * On network error / offline failure, returns previously cached meals instead of [].
 */
export async function fetchMealsWithCache(
  date: string,
  userId: string,
  fetcher: () => Promise<MealLog[]>
): Promise<{ meals: MealLog[]; fromCache: boolean }> {
  try {
    const fresh = await fetcher()
    localStore.setCachedMealsForDate(date, fresh, userId)
    return { meals: fresh, fromCache: false }
  } catch {
    const cached = localStore.getCachedMealsForDate(date, userId)
    return { meals: cached, fromCache: true }
  }
}
