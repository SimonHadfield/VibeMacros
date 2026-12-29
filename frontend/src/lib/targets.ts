// =============================================================================
// lib/targets.ts — Single Source of Truth for Daily Targets & Active Phase Edits
// VibeMacros
//
// Resolution order (deterministic across /dashboard, /phase, /settings, /log/meal):
//   1. Active Phase (`status === 'active'`) if one exists
//   2. Standalone user targets (`vibemacros_standalone_targets`) fallback
//
// All storage keys live outside localStore's guest KEYS so clearGuestData()
// never wipes signed-in users' cached phase, extras, or standalone targets.
// =============================================================================

import type { Phase, PhaseEditInput, PhaseLocalExtras, StandaloneTargets } from './types'
import { localStore } from './local-storage'
import type { PhaseTargets } from './macros'

export const STANDALONE_TARGETS_KEY = 'vibemacros_standalone_targets'
export const ACTIVE_PHASE_CACHE_KEY = 'vibemacros_active_phase_cache'
export const PHASE_EXTRAS_KEY = 'vibemacros_phase_extras'
export const TARGETS_UPDATED_EVENT = 'vibemacros:targets-updated'

export interface ResolvedDailyTargets {
  source: 'phase' | 'standalone'
  phaseId?: string
  phaseName?: string
  targets: PhaseTargets
}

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
    console.warn(`[Targets] Failed to persist "${key}":`, err)
  }
}

function isValidPositiveNumber(val: unknown): val is number {
  return typeof val === 'number' && !isNaN(val) && val > 0
}

function isValidDateOnly(str: unknown): str is string {
  return typeof str === 'string' && /^\d{4}-\d{2}-\d{2}/.test(str.trim())
}

/**
 * Dispatches a cross-component event so /dashboard, /phase, /settings, and
 * /log/meal immediately refresh their displayed targets without a restart.
 */
export function notifyTargetsUpdated(): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  try {
    if (typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent(TARGETS_UPDATED_EVENT))
    } else if (typeof Event === 'function') {
      window.dispatchEvent(new Event(TARGETS_UPDATED_EVENT))
    }
  } catch {
    // Ignore environments without DOM Event constructors
  }
}

/**
 * Single deterministic target resolver.
 * Priority 1: Active Phase (if status === 'active')
 * Priority 2: Standalone user targets (when train_calories > 0 && train_protein_g > 0)
 */
export function resolveDailyTargets(
  activePhase: Phase | null | undefined,
  standaloneTargets: StandaloneTargets | null | undefined
): ResolvedDailyTargets | null {
  if (activePhase && activePhase.status === 'active') {
    const restCal = isValidPositiveNumber(activePhase.rest_calories)
      ? activePhase.rest_calories
      : activePhase.train_calories
    const restProt = isValidPositiveNumber(activePhase.rest_protein_g)
      ? activePhase.rest_protein_g
      : activePhase.train_protein_g
    return {
      source: 'phase',
      phaseId: activePhase.id,
      phaseName: activePhase.name,
      targets: {
        training: {
          calories: activePhase.train_calories,
          protein_g: activePhase.train_protein_g,
          carbs_g: activePhase.train_carbs_g ?? null,
          fat_g: activePhase.train_fat_g ?? null,
        },
        rest: {
          calories: restCal,
          protein_g: restProt,
          carbs_g: activePhase.rest_carbs_g ?? null,
          fat_g: activePhase.rest_fat_g ?? null,
        },
      },
    }
  }

  if (
    standaloneTargets &&
    isValidPositiveNumber(standaloneTargets.train_calories) &&
    isValidPositiveNumber(standaloneTargets.train_protein_g)
  ) {
    const restCal = isValidPositiveNumber(standaloneTargets.rest_calories)
      ? standaloneTargets.rest_calories
      : standaloneTargets.train_calories
    const restProt = isValidPositiveNumber(standaloneTargets.rest_protein_g)
      ? standaloneTargets.rest_protein_g
      : standaloneTargets.train_protein_g
    return {
      source: 'standalone',
      targets: {
        training: {
          calories: standaloneTargets.train_calories,
          protein_g: standaloneTargets.train_protein_g,
          carbs_g: standaloneTargets.train_carbs_g ?? null,
          fat_g: standaloneTargets.train_fat_g ?? null,
        },
        rest: {
          calories: restCal,
          protein_g: restProt,
          carbs_g: standaloneTargets.rest_carbs_g ?? null,
          fat_g: standaloneTargets.rest_fat_g ?? null,
        },
      },
    }
  }

  return null
}

// ---------------------------------------------------------------------------
// Local extras for optional fields PocketBase 002_phases.js may drop
// (goal_weight_kg, cardio_target_minutes, cardio_default_speed_kph, incline)
// ---------------------------------------------------------------------------

export function getPhaseLocalExtras(phaseId: string): PhaseLocalExtras {
  if (!phaseId) return {}
  const map = readJson<Record<string, PhaseLocalExtras>>(PHASE_EXTRAS_KEY, {})
  return map[phaseId] ?? {}
}

export function savePhaseLocalExtras(
  phaseId: string,
  patch: Partial<PhaseLocalExtras>
): PhaseLocalExtras {
  if (!phaseId) return {}
  const map = readJson<Record<string, PhaseLocalExtras>>(PHASE_EXTRAS_KEY, {})
  const current: PhaseLocalExtras = { ...(map[phaseId] ?? {}) }

  if ('goal_weight_kg' in patch) {
    if (typeof patch.goal_weight_kg === 'number' && !isNaN(patch.goal_weight_kg) && patch.goal_weight_kg > 0) {
      current.goal_weight_kg = patch.goal_weight_kg
    } else if (patch.goal_weight_kg === undefined) {
      delete current.goal_weight_kg
    }
  }
  if ('cardio_target_minutes' in patch) {
    if (typeof patch.cardio_target_minutes === 'number' && !isNaN(patch.cardio_target_minutes) && patch.cardio_target_minutes >= 0) {
      current.cardio_target_minutes = patch.cardio_target_minutes
    }
  }
  if ('cardio_default_speed_kph' in patch) {
    if (typeof patch.cardio_default_speed_kph === 'number' && !isNaN(patch.cardio_default_speed_kph) && patch.cardio_default_speed_kph > 0) {
      current.cardio_default_speed_kph = patch.cardio_default_speed_kph
    }
  }
  if ('cardio_default_incline_pct' in patch) {
    const inc = patch.cardio_default_incline_pct
    if (inc === 0 || inc === 5 || inc === 10) {
      current.cardio_default_incline_pct = inc
    }
  }

  map[phaseId] = current
  writeJson(PHASE_EXTRAS_KEY, map)
  return current
}

export function mergePhaseWithLocalExtras(phase: Phase): Phase {
  const extras = getPhaseLocalExtras(phase.id)
  return {
    ...phase,
    goal_weight_kg: phase.goal_weight_kg ?? extras.goal_weight_kg,
    cardio_target_minutes: phase.cardio_target_minutes ?? extras.cardio_target_minutes,
    cardio_default_speed_kph: phase.cardio_default_speed_kph ?? extras.cardio_default_speed_kph,
    cardio_default_incline_pct: phase.cardio_default_incline_pct ?? extras.cardio_default_incline_pct,
  }
}

// ---------------------------------------------------------------------------
// Active phase offline cache (keyed by userId)
// ---------------------------------------------------------------------------

export function getCachedActivePhase(userId?: string): Phase | null {
  const key = userId || 'default'
  const store = readJson<Record<string, Phase | null>>(ACTIVE_PHASE_CACHE_KEY, {})
  const cached = store[key] ?? null
  return cached ? mergePhaseWithLocalExtras(cached) : null
}

export function setCachedActivePhase(phase: Phase | null, userId?: string): void {
  const key = userId || 'default'
  const store = readJson<Record<string, Phase | null>>(ACTIVE_PHASE_CACHE_KEY, {})
  if (phase) {
    store[key] = phase
  } else {
    delete store[key]
  }
  writeJson(ACTIVE_PHASE_CACHE_KEY, store)
}

// ---------------------------------------------------------------------------
// Standalone daily targets (used when no active Phase exists)
// ---------------------------------------------------------------------------

export function getStandaloneTargets(): StandaloneTargets | null {
  const raw = readJson<StandaloneTargets | null>(STANDALONE_TARGETS_KEY, null)
  if (!raw || !isValidPositiveNumber(raw.train_calories) || !isValidPositiveNumber(raw.train_protein_g)) {
    return null
  }
  return raw
}

export function saveStandaloneTargets(targets: StandaloneTargets): StandaloneTargets {
  const normalized: StandaloneTargets = {
    train_calories: Math.round(targets.train_calories),
    train_protein_g: Math.round(targets.train_protein_g * 10) / 10,
    train_carbs_g: targets.train_carbs_g ?? null,
    train_fat_g: targets.train_fat_g ?? null,
    rest_calories: isValidPositiveNumber(targets.rest_calories)
      ? Math.round(targets.rest_calories)
      : Math.round(targets.train_calories),
    rest_protein_g: isValidPositiveNumber(targets.rest_protein_g)
      ? Math.round(targets.rest_protein_g * 10) / 10
      : Math.round(targets.train_protein_g * 10) / 10,
    rest_carbs_g: targets.rest_carbs_g ?? null,
    rest_fat_g: targets.rest_fat_g ?? null,
  }
  writeJson(STANDALONE_TARGETS_KEY, normalized)
  notifyTargetsUpdated()
  return normalized
}

// ---------------------------------------------------------------------------
// Non-destructive partial patch builder & updater for active Phase
// ---------------------------------------------------------------------------

export interface BuiltPhasePatch {
  pbPatch: Record<string, unknown>
  mergedPhase: Phase
  extrasPatch: Partial<PhaseLocalExtras>
}

/**
 * Builds a minimal partial patch containing ONLY fields explicitly changed in `edits`.
 * Never wipes untouched fields (`start_date`, `end_date`, `status`, `goal_weight_kg`,
 * `cardio_target_minutes`, `start_weight_kg`, `notes`, etc.).
 */
export function buildPhasePatch(existing: Phase, edits: PhaseEditInput): BuiltPhasePatch {
  const pbPatch: Record<string, unknown> = {}
  const extrasPatch: Partial<PhaseLocalExtras> = {}
  const mergedPhase: Phase = {
    ...existing,
    updated: new Date().toISOString(),
  }

  if (typeof edits.name === 'string') {
    const cleanName = edits.name.trim()
    if (cleanName && cleanName !== existing.name) {
      pbPatch.name = cleanName
      mergedPhase.name = cleanName
    }
  }

  if (
    edits.phase_type &&
    ['bulk', 'cut', 'maintenance', 'recomp'].includes(edits.phase_type) &&
    edits.phase_type !== existing.phase_type
  ) {
    pbPatch.phase_type = edits.phase_type
    mergedPhase.phase_type = edits.phase_type
  }

  if (edits.start_date !== undefined && isValidDateOnly(edits.start_date)) {
    const formatted = `${edits.start_date.trim().slice(0, 10)} 00:00:00`
    if (edits.start_date.trim().slice(0, 10) !== existing.start_date.slice(0, 10)) {
      pbPatch.start_date = formatted
      mergedPhase.start_date = formatted
    }
  }

  const numericSchemaFields: Array<
    'train_calories' | 'train_protein_g' | 'rest_calories' | 'rest_protein_g'
  > = ['train_calories', 'train_protein_g', 'rest_calories', 'rest_protein_g']

  for (const field of numericSchemaFields) {
    const val = edits[field]
    if (isValidPositiveNumber(val)) {
      const rounded =
        field.endsWith('calories') ? Math.round(val) : Math.round(val * 10) / 10
      if (rounded !== existing[field]) {
        pbPatch[field] = rounded
        mergedPhase[field] = rounded
      }
    }
  }

  const optionalNumericSchemaFields: Array<
    'train_carbs_g' | 'train_fat_g' | 'rest_carbs_g' | 'rest_fat_g'
  > = ['train_carbs_g', 'train_fat_g', 'rest_carbs_g', 'rest_fat_g']

  for (const field of optionalNumericSchemaFields) {
    if (!(field in edits)) continue
    const val = edits[field]
    if (val === null) {
      pbPatch[field] = null
      mergedPhase[field] = undefined
    } else if (typeof val === 'number' && !isNaN(val) && val >= 0) {
      const rounded = Math.round(val * 10) / 10
      if (rounded !== existing[field]) {
        pbPatch[field] = rounded
        mergedPhase[field] = rounded
      }
    }
  }

  // Optional fields that PocketBase 002_phases.js may drop — always persist in extras too
  if ('goal_weight_kg' in edits) {
    if (edits.goal_weight_kg === null) {
      extrasPatch.goal_weight_kg = undefined
      mergedPhase.goal_weight_kg = undefined
    } else if (isValidPositiveNumber(edits.goal_weight_kg)) {
      const rounded = Math.round(edits.goal_weight_kg * 10) / 10
      extrasPatch.goal_weight_kg = rounded
      mergedPhase.goal_weight_kg = rounded
    }
  }

  if (typeof edits.cardio_target_minutes === 'number' && !isNaN(edits.cardio_target_minutes) && edits.cardio_target_minutes >= 0) {
    extrasPatch.cardio_target_minutes = edits.cardio_target_minutes
    mergedPhase.cardio_target_minutes = edits.cardio_target_minutes
  }

  if (isValidPositiveNumber(edits.cardio_default_speed_kph)) {
    extrasPatch.cardio_default_speed_kph = edits.cardio_default_speed_kph
    mergedPhase.cardio_default_speed_kph = edits.cardio_default_speed_kph
  }

  if (
    edits.cardio_default_incline_pct === 0 ||
    edits.cardio_default_incline_pct === 5 ||
    edits.cardio_default_incline_pct === 10
  ) {
    extrasPatch.cardio_default_incline_pct = edits.cardio_default_incline_pct
    mergedPhase.cardio_default_incline_pct = edits.cardio_default_incline_pct
  }

  return { pbPatch, mergedPhase, extrasPatch }
}

export interface UpdateActivePhaseParams {
  existing: Phase
  edits: PhaseEditInput
  isGuest: boolean
  userId?: string
  updateRemote?: (id: string, patch: Record<string, unknown>) => Promise<Phase>
}

export interface UpdateActivePhaseResult {
  phase: Phase
  usedOfflineFallback: boolean
}

/**
 * Updates an active phase non-destructively (partial patch only).
 * Never creates a duplicate phase, never changes `status` or clears historical data,
 * preserves PocketBase-dropped optional fields via `PHASE_EXTRAS_KEY`, updates the
 * active-phase cache, and notifies all screens immediately.
 */
export async function updateActivePhase(
  params: UpdateActivePhaseParams
): Promise<UpdateActivePhaseResult> {
  const { existing, edits, isGuest, userId, updateRemote } = params
  const resolvedUserId = userId || existing.user
  const { pbPatch, mergedPhase, extrasPatch } = buildPhasePatch(existing, edits)

  // Persist optional extras immediately so PB schema drops never wipe them
  if (Object.keys(extrasPatch).length > 0) {
    savePhaseLocalExtras(existing.id, extrasPatch)
  }

  if (isGuest) {
    localStore.savePhase(mergedPhase)
    setCachedActivePhase(mergedPhase, resolvedUserId)
    notifyTargetsUpdated()
    return { phase: mergedPhase, usedOfflineFallback: false }
  }

  // Optimistically cache the merged phase immediately
  setCachedActivePhase(mergedPhase, resolvedUserId)

  let usedOfflineFallback = false
  let finalPhase = mergedPhase

  if (Object.keys(pbPatch).length > 0 && updateRemote) {
    try {
      const serverUpdated = await updateRemote(existing.id, pbPatch)
      // Re-attach local extras & preserve any untouched optional fields
      finalPhase = mergePhaseWithLocalExtras({
        ...existing,
        ...serverUpdated,
        goal_weight_kg: mergedPhase.goal_weight_kg,
        cardio_target_minutes: mergedPhase.cardio_target_minutes,
        cardio_default_speed_kph: mergedPhase.cardio_default_speed_kph,
        cardio_default_incline_pct: mergedPhase.cardio_default_incline_pct,
      })
      setCachedActivePhase(finalPhase, resolvedUserId)
    } catch {
      usedOfflineFallback = true
      setCachedActivePhase(mergedPhase, resolvedUserId)
    }
  }

  notifyTargetsUpdated()
  return { phase: finalPhase, usedOfflineFallback }
}
