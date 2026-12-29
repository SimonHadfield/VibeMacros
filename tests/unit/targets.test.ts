// =============================================================================
// tests/unit/targets.test.ts — Single source of truth & non-destructive phase edits
// VibeMacros
// =============================================================================

import {
  resolveDailyTargets,
  buildPhasePatch,
  updateActivePhase,
  getCachedActivePhase,
  getStandaloneTargets,
  saveStandaloneTargets,
  ACTIVE_PHASE_CACHE_KEY,
  STANDALONE_TARGETS_KEY,
  PHASE_EXTRAS_KEY,
} from '../../frontend/src/lib/targets'
import { localStore, GUEST_USER_ID } from '../../frontend/src/lib/local-storage'
import type { Phase, StandaloneTargets } from '../../frontend/src/lib/types'

function makePhase(overrides: Partial<Phase> = {}): Phase {
  return {
    id: 'phase_winter_cut',
    collectionId: 'phases',
    collectionName: 'phases',
    created: '2026-11-11T00:00:00.000Z',
    updated: '2026-11-11T00:00:00.000Z',
    user: 'usr_1',
    name: 'Winter cut',
    phase_type: 'cut',
    status: 'active',
    start_date: '2026-11-11 00:00:00',
    goal_weight_kg: 78.5,
    train_calories: 2300,
    train_protein_g: 190,
    train_carbs_g: 220,
    train_fat_g: 65,
    rest_calories: 2000,
    rest_protein_g: 190,
    rest_carbs_g: 160,
    rest_fat_g: 60,
    start_weight_kg: 84.0,
    cardio_target_minutes: 30,
    cardio_default_speed_kph: 4.5,
    cardio_default_incline_pct: 5,
    notes: 'Keep steps high',
    ...overrides,
  }
}

describe('Single source of truth (resolveDailyTargets)', () => {
  const standalone: StandaloneTargets = {
    train_calories: 2600,
    train_protein_g: 180,
    rest_calories: 2200,
    rest_protein_g: 180,
  }

  it('prefers active Phase over standalone targets for both Training and Rest days', () => {
    const resolved = resolveDailyTargets(makePhase(), standalone)
    expect(resolved?.source).toBe('phase')
    expect(resolved?.phaseId).toBe('phase_winter_cut')
    expect(resolved?.targets.training.calories).toBe(2300)
    expect(resolved?.targets.training.protein_g).toBe(190)
    expect(resolved?.targets.rest.calories).toBe(2000)
    expect(resolved?.targets.rest.protein_g).toBe(190)
  })

  it('falls back to standalone targets when no active Phase exists', () => {
    const resolved = resolveDailyTargets(null, standalone)
    expect(resolved?.source).toBe('standalone')
    expect(resolved?.targets.training.calories).toBe(2600)
    expect(resolved?.targets.rest.calories).toBe(2200)
  })

  it('returns null when neither active Phase nor standalone targets exist', () => {
    expect(resolveDailyTargets(null, null)).toBeNull()
  })
})

describe('Non-destructive active phase editing & persistence', () => {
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

  it('buildPhasePatch only includes changed fields and preserves start_date, goal_weight_kg, cardio, and notes', () => {
    const existing = makePhase()
    const { pbPatch, mergedPhase } = buildPhasePatch(existing, {
      train_calories: 2150,
      rest_protein_g: 200,
    })

    expect(pbPatch).toEqual({
      train_calories: 2150,
      rest_protein_g: 200,
    })
    expect('start_date' in pbPatch).toBe(false)
    expect('status' in pbPatch).toBe(false)
    expect('goal_weight_kg' in pbPatch).toBe(false)
    expect(mergedPhase.id).toBe(existing.id)
    expect(mergedPhase.status).toBe('active')
    expect(mergedPhase.start_date).toBe('2026-11-11 00:00:00')
    expect(mergedPhase.goal_weight_kg).toBe(78.5)
    expect(mergedPhase.cardio_target_minutes).toBe(30)
    expect(mergedPhase.start_weight_kg).toBe(84.0)
    expect(mergedPhase.notes).toBe('Keep steps high')
    expect(mergedPhase.train_calories).toBe(2150)
    expect(mergedPhase.rest_protein_g).toBe(200)
  })

  it('updates guest phase in place without creating duplicates or ending the phase', async () => {
    const initial = makePhase({ user: GUEST_USER_ID })
    localStore.savePhase(initial)

    const res = await updateActivePhase({
      existing: initial,
      edits: {
        name: 'Winter mini-cut',
        train_calories: 2100,
        rest_calories: 1850,
        goal_weight_kg: 77,
      },
      isGuest: true,
      userId: GUEST_USER_ID,
    })

    expect(res.usedOfflineFallback).toBe(false)
    const allPhases = localStore.getPhases()
    expect(allPhases).toHaveLength(1)
    expect(allPhases[0].id).toBe(initial.id)
    expect(allPhases[0].status).toBe('active')
    expect(allPhases[0].name).toBe('Winter mini-cut')
    expect(allPhases[0].start_date).toBe('2026-11-11 00:00:00')
    expect(allPhases[0].goal_weight_kg).toBe(77)
    expect(allPhases[0].cardio_target_minutes).toBe(30)
  })

  it('patches PocketBase cleanly, preserves optional extras dropped by PB, and survives clearGuestData()', async () => {
    const existing = makePhase({ user: 'usr_1' })
    const updateRemote = jest.fn(async (_id: string, patch: Record<string, unknown>) => {
      // Simulate PocketBase 002_phases.js dropping goal_weight_kg & cardio_* fields
      return {
        ...existing,
        ...patch,
        goal_weight_kg: undefined,
        cardio_target_minutes: undefined,
        cardio_default_speed_kph: undefined,
        cardio_default_incline_pct: undefined,
      } as Phase
    })

    const res = await updateActivePhase({
      existing,
      edits: {
        train_calories: 2200,
        train_protein_g: 195,
        goal_weight_kg: 76.5,
      },
      isGuest: false,
      userId: 'usr_1',
      updateRemote,
    })

    expect(updateRemote).toHaveBeenCalledWith('phase_winter_cut', {
      train_calories: 2200,
      train_protein_g: 195,
    })
    expect(res.usedOfflineFallback).toBe(false)
    expect(res.phase.goal_weight_kg).toBe(76.5)
    expect(res.phase.cardio_target_minutes).toBe(30)
    expect(mockStorage[ACTIVE_PHASE_CACHE_KEY]).toBeDefined()
    expect(mockStorage[PHASE_EXTRAS_KEY]).toBeDefined()

    // Clear guest data must not wipe signed-in user's cached phase or extras
    localStore.clearGuestData()
    const reloaded = getCachedActivePhase('usr_1')
    expect(reloaded?.train_calories).toBe(2200)
    expect(reloaded?.train_protein_g).toBe(195)
    expect(reloaded?.goal_weight_kg).toBe(76.5)
    expect(reloaded?.cardio_target_minutes).toBe(30)
  })

  it('falls back to local cache gracefully when PocketBase update fails offline', async () => {
    const existing = makePhase({ user: 'usr_1' })
    const res = await updateActivePhase({
      existing,
      edits: { rest_calories: 1900 },
      isGuest: false,
      userId: 'usr_1',
      updateRemote: async () => {
        throw new Error('Offline')
      },
    })

    expect(res.usedOfflineFallback).toBe(true)
    expect(getCachedActivePhase('usr_1')?.rest_calories).toBe(1900)
    expect(resolveDailyTargets(getCachedActivePhase('usr_1'), null)?.targets.rest.calories).toBe(1900)
  })

  it('persists standalone targets consistently across /settings, /dashboard, and /log/meal', () => {
    saveStandaloneTargets({
      train_calories: 2500,
      train_protein_g: 185,
      rest_calories: 2150,
      rest_protein_g: 185,
    })

    expect(mockStorage[STANDALONE_TARGETS_KEY]).toBeDefined()
    localStore.clearGuestData()
    const reloaded = getStandaloneTargets()
    expect(reloaded?.train_calories).toBe(2500)
    expect(resolveDailyTargets(null, reloaded)?.targets.rest.calories).toBe(2150)
  })
})
