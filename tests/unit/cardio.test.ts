// =============================================================================
// tests/unit/cardio.test.ts — Unit tests for Cardio / Treadmill calculations
// VibeMacros V2
// =============================================================================

import {
  calculateTreadmillCalories,
  getCardioProgress,
  resolveCardioTarget,
} from '../../frontend/src/lib/cardio'
import { localStore, CARDIO_SETTINGS_KEY } from '../../frontend/src/lib/local-storage'
import type { CardioLog } from '../../frontend/src/lib/types'

function makeLog(duration_minutes: number, overrides: Partial<CardioLog> = {}): CardioLog {
  return {
    id: `log-${Math.random().toString(36).slice(2, 8)}`,
    collectionId: 'cardio_logs',
    collectionName: 'cardio_logs',
    created: '2026-12-26T08:00:00.000Z',
    updated: '2026-12-26T08:00:00.000Z',
    user: 'usr_test',
    date: '2026-12-26 00:00:00',
    speed_kph: 4.0,
    incline_pct: 5,
    duration_minutes,
    ...overrides,
  }
}

describe('calculateTreadmillCalories', () => {
  it('calculates ACSM walking calories accurately for incline walk (80kg, 4.0 kph, 5%, 30 min -> 194 kcal)', () => {
    expect(calculateTreadmillCalories(80, 4.0, 5, 30)).toBe(194)
  })

  it('calculates flat walk calories accurately (80kg, 4.0 kph, 0%, 30 min -> 122 kcal)', () => {
    expect(calculateTreadmillCalories(80, 4.0, 0, 30)).toBe(122)
  })

  it('returns 0 kcal for 0 duration', () => {
    expect(calculateTreadmillCalories(80, 4.0, 5, 0)).toBe(0)
  })
})

describe('getCardioProgress', () => {
  it('sums multiple logs and computes percentage', () => {
    const logs = [makeLog(15), makeLog(15)]
    expect(getCardioProgress(logs, 60)).toEqual({
      target_minutes: 60,
      achieved_minutes: 30,
      pct: 50,
    })
  })

  it('caps percentage at 100 when achieved exceeds target', () => {
    const logs = [makeLog(45), makeLog(30)]
    expect(getCardioProgress(logs, 60)).toEqual({
      target_minutes: 60,
      achieved_minutes: 75,
      pct: 100,
    })
  })

  it('returns pct 0 when target_minutes is 0 or negative', () => {
    const logs = [makeLog(30)]
    expect(getCardioProgress(logs, 0)).toEqual({
      target_minutes: 0,
      achieved_minutes: 30,
      pct: 0,
    })
    expect(getCardioProgress(logs, -10)).toEqual({
      target_minutes: -10,
      achieved_minutes: 30,
      pct: 0,
    })
  })
})

describe('resolveCardioTarget', () => {
  it('falls back to defaults when neither phase nor standalone settings exist', () => {
    expect(resolveCardioTarget(null, null)).toEqual({
      cardio_target_minutes: 0,
      cardio_default_speed_kph: 4.0,
      cardio_default_incline_pct: 5,
    })
  })

  it('falls back to standalone settings when no phase is active or phase omits cardio fields', () => {
    const standalone = {
      cardio_target_minutes: 45,
      cardio_default_speed_kph: 4.5,
      cardio_default_incline_pct: 10 as const,
    }
    expect(resolveCardioTarget(null, standalone)).toEqual(standalone)
    expect(resolveCardioTarget({ cardio_target_minutes: 0 }, standalone)).toEqual(standalone)
  })

  it('allows an active phase with cardio fields to override standalone settings', () => {
    const standalone = {
      cardio_target_minutes: 30,
      cardio_default_speed_kph: 4.0,
      cardio_default_incline_pct: 5 as const,
    }
    const phase = {
      cardio_target_minutes: 60,
      cardio_default_speed_kph: 5.2,
      cardio_default_incline_pct: 10,
    }
    expect(resolveCardioTarget(phase, standalone)).toEqual({
      cardio_target_minutes: 60,
      cardio_default_speed_kph: 5.2,
      cardio_default_incline_pct: 10,
    })
  })
})

describe('localStore cardio CRUD and standalone cardio settings', () => {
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

  it('saves, filters by date, edits (updates), and deletes cardio logs', () => {
    const log1 = makeLog(30, { id: 'c1', date: '2026-12-26 00:00:00', notes: 'morning walk' })
    const log2 = makeLog(20, { id: 'c2', date: '2026-12-25 00:00:00' })
    localStore.saveCardioLog(log1)
    localStore.saveCardioLog(log2)

    expect(localStore.getCardioLogsByDate('2026-12-26')).toHaveLength(1)
    expect(localStore.getCardioLogsByDate('2026-12-25')).toHaveLength(1)

    localStore.updateCardioLog({
      ...log1,
      duration_minutes: 45,
      speed_kph: 4.5,
      incline_pct: 10,
      date: '2026-12-25 00:00:00',
      notes: 'updated session',
    })

    expect(localStore.getCardioLogsByDate('2026-12-26')).toHaveLength(0)
    const moved = localStore.getCardioLogsByDate('2026-12-25')
    expect(moved).toHaveLength(2)
    const edited = moved.find((l) => l.id === 'c1')
    expect(edited?.duration_minutes).toBe(45)
    expect(edited?.speed_kph).toBe(4.5)
    expect(edited?.incline_pct).toBe(10)
    expect(edited?.notes).toBe('updated session')

    localStore.deleteCardioLog('c1')
    expect(localStore.getCardioLogsByDate('2026-12-25')).toHaveLength(1)
    expect(localStore.getCardioLogs()).toHaveLength(1)
  })

  it('persists standalone cardio settings independently of clearGuestData()', () => {
    localStore.saveCardioSettings({
      cardio_target_minutes: 40,
      cardio_default_speed_kph: 4.8,
      cardio_default_incline_pct: 10,
    })
    expect(mockStorage[CARDIO_SETTINGS_KEY]).toBeDefined()
    expect(localStore.getCardioSettings()).toEqual({
      cardio_target_minutes: 40,
      cardio_default_speed_kph: 4.8,
      cardio_default_incline_pct: 10,
    })

    localStore.clearGuestData()
    expect(localStore.getCardioSettings()).toEqual({
      cardio_target_minutes: 40,
      cardio_default_speed_kph: 4.8,
      cardio_default_incline_pct: 10,
    })
  })
})
