import {
  isRequiredFalseBoolError,
  makeSyntheticTrainingDay,
  toggleTrainingDayRecord,
  type TrainingDayRemoteAdapter,
} from '../../frontend/src/lib/training-day'
import {
  localStore,
  TRAINING_DAYS_CACHE_KEY,
} from '../../frontend/src/lib/local-storage'
import { formatPocketBaseError } from '../../frontend/src/lib/types'

function createMockLocalStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    },
  }
}

describe('training-day toggle helpers', () => {
  const originalWindow = (global as { window?: unknown }).window

  beforeEach(() => {
    ;(global as { window?: { localStorage: Storage } }).window = {
      localStorage: createMockLocalStorage(),
    }
  })

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (global as { window?: unknown }).window
    } else {
      ;(global as { window?: unknown }).window = originalWindow
    }
  })

  describe('isRequiredFalseBoolError', () => {
    it('returns true for PocketBase HTTP 400 validation_required on is_training (data.data shape)', () => {
      const err = {
        status: 400,
        data: {
          code: 400,
          message: 'Failed to update record.',
          data: {
            is_training: {
              code: 'validation_required',
              message: 'Cannot be blank.',
            },
          },
        },
      }
      expect(isRequiredFalseBoolError(err)).toBe(true)
    })

    it('returns true for PocketBase HTTP 400 validation_required on is_training (response.data shape)', () => {
      const err = {
        response: {
          code: 400,
          message: 'Failed to update record.',
          data: {
            is_training: {
              code: 'validation_required',
              message: 'Cannot be blank.',
            },
          },
        },
      }
      expect(isRequiredFalseBoolError(err)).toBe(true)
    })

    it('returns false for other fields, multiple fields, other error codes, or non-400 status', () => {
      expect(
        isRequiredFalseBoolError({
          status: 400,
          data: {
            code: 400,
            data: {
              user: { code: 'validation_required', message: 'Cannot be blank.' },
            },
          },
        })
      ).toBe(false)

      expect(
        isRequiredFalseBoolError({
          status: 400,
          data: {
            code: 400,
            data: {
              is_training: { code: 'validation_required', message: 'Cannot be blank.' },
              date: { code: 'validation_required', message: 'Cannot be blank.' },
            },
          },
        })
      ).toBe(false)

      expect(
        isRequiredFalseBoolError({
          status: 400,
          data: {
            code: 400,
            data: {
              is_training: { code: 'validation_invalid', message: 'Invalid.' },
            },
          },
        })
      ).toBe(false)

      expect(
        isRequiredFalseBoolError({
          status: 403,
          data: {
            code: 403,
            data: {
              is_training: { code: 'validation_required', message: 'Cannot be blank.' },
            },
          },
        })
      ).toBe(false)
    })
  })

  describe('PocketBase round-trip', () => {
    it('toggles Rest -> Training -> Rest -> Training and updates offline cache each step', async () => {
      const date = '2026-12-28'
      const userId = 'u1'
      const createMock = jest.fn(async (payload: Record<string, unknown>) =>
        makeSyntheticTrainingDay(date, userId, Boolean(payload.is_training), 'pb-td-1')
      )
      const updateMock = jest.fn(async (id: string, payload: Record<string, unknown>) =>
        makeSyntheticTrainingDay(date, userId, Boolean(payload.is_training), id)
      )
      const deleteMock = jest.fn(async () => undefined)
      const remote: TrainingDayRemoteAdapter = {
        create: createMock,
        update: updateMock,
        delete: deleteMock,
      }

      // Rest -> Training (create)
      const step1 = await toggleTrainingDayRecord({
        date,
        userId,
        isGuest: false,
        currentRecord: null,
        currentIsTraining: false,
        activePhaseId: 'phase-1',
        remote,
      })
      expect(createMock).toHaveBeenCalledWith({
        user: userId,
        date: `${date} 00:00:00`,
        is_training: true,
        phase: 'phase-1',
      })
      expect(step1.isTraining).toBe(true)
      expect(step1.record?.id).toBe('pb-td-1')
      expect(localStore.getCachedTrainingDay(date, userId)).toBe(true)

      // Training -> Rest (update to false)
      const step2 = await toggleTrainingDayRecord({
        date,
        userId,
        isGuest: false,
        currentRecord: step1.record,
        currentIsTraining: step1.isTraining,
        remote,
      })
      expect(updateMock).toHaveBeenCalledWith('pb-td-1', { is_training: false })
      expect(deleteMock).not.toHaveBeenCalled()
      expect(step2.isTraining).toBe(false)
      expect(step2.record?.is_training).toBe(false)
      expect(localStore.getCachedTrainingDay(date, userId)).toBe(false)

      // Rest -> Training (update existing record back to true)
      const step3 = await toggleTrainingDayRecord({
        date,
        userId,
        isGuest: false,
        currentRecord: step2.record,
        currentIsTraining: step2.isTraining,
        remote,
      })
      expect(updateMock).toHaveBeenLastCalledWith('pb-td-1', { is_training: true })
      expect(step3.isTraining).toBe(true)
      expect(localStore.getCachedTrainingDay(date, userId)).toBe(true)
    })

    it('falls back to delete() when un-migrated PocketBase rejects is_training: false with 400 validation_required', async () => {
      const date = '2026-12-28'
      const userId = 'u1'
      const existing = makeSyntheticTrainingDay(date, userId, true, 'pb-td-2')
      const updateMock = jest.fn(async () => {
        throw {
          status: 400,
          data: {
            code: 400,
            message: 'Failed to update record.',
            data: {
              is_training: {
                code: 'validation_required',
                message: 'Cannot be blank.',
              },
            },
          },
        }
      })
      const deleteMock = jest.fn(async () => undefined)
      const remote: TrainingDayRemoteAdapter = {
        create: jest.fn(),
        update: updateMock,
        delete: deleteMock,
      }

      const result = await toggleTrainingDayRecord({
        date,
        userId,
        isGuest: false,
        currentRecord: existing,
        currentIsTraining: true,
        remote,
      })

      expect(updateMock).toHaveBeenCalledWith('pb-td-2', { is_training: false })
      expect(deleteMock).toHaveBeenCalledWith('pb-td-2')
      expect(result).toEqual({ record: null, isTraining: false })
      expect(localStore.getCachedTrainingDay(date, userId)).toBe(false)
    })

    it('throws real errors (403/500) without calling delete() and formats readable message', async () => {
      const date = '2026-12-28'
      const userId = 'u1'
      const existing = makeSyntheticTrainingDay(date, userId, true, 'pb-td-3')
      const forbiddenErr = {
        status: 403,
        data: {
          code: 403,
          message: 'Only record owner can update.',
          data: {},
        },
      }
      const deleteMock = jest.fn(async () => undefined)
      const remote: TrainingDayRemoteAdapter = {
        create: jest.fn(),
        update: jest.fn(async () => {
          throw forbiddenErr
        }),
        delete: deleteMock,
      }

      await expect(
        toggleTrainingDayRecord({
          date,
          userId,
          isGuest: false,
          currentRecord: existing,
          currentIsTraining: true,
          remote,
        })
      ).rejects.toBe(forbiddenErr)

      expect(deleteMock).not.toHaveBeenCalled()
      expect(formatPocketBaseError(forbiddenErr, 'Could not update day type')).toBe(
        'Only record owner can update.'
      )
    })

    it('recovers from unique-index HTTP 400 on create via findExisting + update', async () => {
      const date = '2026-12-28'
      const userId = 'u1'
      const serverExisting = makeSyntheticTrainingDay(date, userId, false, 'pb-existing-1')
      const createMock = jest.fn(async () => {
        throw {
          status: 400,
          data: {
            code: 400,
            message: 'Failed to create record.',
            data: {
              date: { code: 'validation_not_unique', message: 'Value must be unique.' },
            },
          },
        }
      })
      const findExistingMock = jest.fn(async () => serverExisting)
      const updateMock = jest.fn(async (id: string, payload: Record<string, unknown>) =>
        makeSyntheticTrainingDay(date, userId, Boolean(payload.is_training), id)
      )
      const remote: TrainingDayRemoteAdapter = {
        create: createMock,
        update: updateMock,
        delete: jest.fn(),
        findExisting: findExistingMock,
      }

      const result = await toggleTrainingDayRecord({
        date,
        userId,
        isGuest: false,
        currentRecord: null,
        currentIsTraining: false,
        remote,
      })

      expect(createMock).toHaveBeenCalled()
      expect(findExistingMock).toHaveBeenCalled()
      expect(updateMock).toHaveBeenCalledWith('pb-existing-1', { is_training: true })
      expect(result.isTraining).toBe(true)
      expect(result.record?.id).toBe('pb-existing-1')
      expect(localStore.getCachedTrainingDay(date, userId)).toBe(true)
    })
  })

  describe('Guest mode persistence and cache isolation', () => {
    it('toggles Rest -> Training -> Rest in guest mode and isolates signed-in cache from clearGuestData', async () => {
      const date = '2026-12-28'
      const signedInUserId = 'pb-user-99'

      // Populate signed-in cache
      localStore.setCachedTrainingDay(date, true, signedInUserId)
      expect(localStore.getCachedTrainingDay(date, signedInUserId)).toBe(true)

      // Guest: Rest -> Training
      const r1 = await toggleTrainingDayRecord({
        date,
        userId: 'local-guest-user',
        isGuest: true,
        currentRecord: null,
        currentIsTraining: false,
      })
      expect(r1.isTraining).toBe(true)
      expect(r1.record?.id).toBe(`guest-td-${date}`)
      expect(localStore.getGuestTrainingDay(date)).toBe(true)

      // Guest: Training -> Rest
      const r2 = await toggleTrainingDayRecord({
        date,
        userId: 'local-guest-user',
        isGuest: true,
        currentRecord: r1.record,
        currentIsTraining: r1.isTraining,
      })
      expect(r2.isTraining).toBe(false)
      expect(r2.record).toBeNull()
      expect(localStore.getGuestTrainingDay(date)).toBe(false)

      // Set guest back to true, then verify clearGuestData clears guest key but keeps signed-in cache
      localStore.setGuestTrainingDay(date, true)
      localStore.clearGuestData()

      expect(localStore.getGuestTrainingDay(date)).toBe(false)
      expect(localStore.getCachedTrainingDay(date, signedInUserId)).toBe(true)
      expect(window.localStorage.getItem(TRAINING_DAYS_CACHE_KEY)).not.toBeNull()
    })
  })
})
