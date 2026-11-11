// =============================================================================
// lib/local-storage.ts — Foundational Local-First Storage Adapter
// VibeMacros V2
//
// Provides synchronous/asynchronous offline persistence for Guest / Local Mode
// using browser localStorage. Allows all app logging & calculation to proceed
// on-device without requiring an active PocketBase connection.
// =============================================================================

import type { UserProfile, Phase, WeightLog, MealLog, FoodItem } from './types'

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
    const logs = this.getWeightLogs()
    const idx = logs.findIndex((l) => l.id === log.id || l.date.slice(0, 10) === log.date.slice(0, 10))
    if (idx >= 0) {
      logs[idx] = { ...logs[idx], ...log, updated: new Date().toISOString() }
    } else {
      logs.push(log)
    }
    setSafeStorage(KEYS.GUEST_WEIGHT_LOGS, logs)
    return log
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
