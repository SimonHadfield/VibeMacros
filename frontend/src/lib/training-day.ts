// =============================================================================
// lib/training-day.ts — Pure Training / Rest Day Toggle Helpers
// VibeMacros V2
//
// Keeps Rest <-> Training persistence logic pure and unit-testable (relative
// imports only, no React imports). Handles:
//   - Guest Mode persistence via localStorage
//   - PocketBase create / update with offline cache sync
//   - Safe fallback to delete() if an un-migrated PocketBase server still
//     has `is_training` marked `required: true` (rejects `false` with HTTP 400)
//   - Recovery from unique-index conflicts on (user, date)
// =============================================================================

import type { TrainingDay } from './types'
import { localStore } from './local-storage'

export interface TrainingDayRemoteAdapter {
  create: (payload: Record<string, unknown>) => Promise<TrainingDay>
  update: (id: string, payload: Record<string, unknown>) => Promise<TrainingDay>
  delete: (id: string) => Promise<void>
  findExisting?: () => Promise<TrainingDay | null>
}

export interface ToggleTrainingDayOptions {
  date: string
  userId: string
  isGuest: boolean
  currentRecord: TrainingDay | null
  currentIsTraining: boolean
  activePhaseId?: string
  remote?: TrainingDayRemoteAdapter
}

export interface ToggleTrainingDayResult {
  record: TrainingDay | null
  isTraining: boolean
}

function extractErrorData(err: unknown): Record<string, unknown> | null {
  if (!err || typeof err !== 'object') return null
  const record = err as Record<string, unknown>
  if (record.data && typeof record.data === 'object') {
    return record.data as Record<string, unknown>
  }
  if (record.response && typeof record.response === 'object') {
    return record.response as Record<string, unknown>
  }
  return null
}

function getErrorStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null
  const record = err as Record<string, unknown>
  if (typeof record.status === 'number') return record.status
  const dataObj = extractErrorData(err)
  if (typeof dataObj?.code === 'number') return dataObj.code
  return null
}

export function isNotFoundError(err: unknown): boolean {
  return getErrorStatus(err) === 404
}

/**
 * Returns true ONLY when PocketBase returns HTTP 400 with a single
 * `validation_required` error on the given boolean field (default `is_training`).
 */
export function isRequiredFalseBoolError(
  err: unknown,
  fieldName = 'is_training'
): boolean {
  if (getErrorStatus(err) !== 400) return false
  const dataObj = extractErrorData(err)
  if (!dataObj) return false
  const fieldMap = dataObj.data
  if (!fieldMap || typeof fieldMap !== 'object' || Array.isArray(fieldMap)) {
    return false
  }
  const entries = Object.entries(fieldMap as Record<string, unknown>)
  if (entries.length !== 1) return false
  const [field, detail] = entries[0]
  if (field !== fieldName || !detail || typeof detail !== 'object') {
    return false
  }
  return (detail as { code?: unknown }).code === 'validation_required'
}

export function makeSyntheticTrainingDay(
  date: string,
  userId: string,
  isTraining: boolean,
  id = 'local-td'
): TrainingDay {
  const now = new Date().toISOString()
  return {
    id,
    user: userId,
    date: `${date.slice(0, 10)} 00:00:00`,
    is_training: isTraining,
    collectionId: 'training_days',
    collectionName: 'training_days',
    created: now,
    updated: now,
  } as TrainingDay
}

function isRealRemoteRecord(record: TrainingDay | null | undefined): record is TrainingDay {
  if (!record || !record.id) return false
  return !record.id.startsWith('cached-') && !record.id.startsWith('guest-')
}

async function updateRemoteToValue(
  remote: TrainingDayRemoteAdapter,
  record: TrainingDay,
  nextIsTraining: boolean,
  date: string,
  userId: string
): Promise<ToggleTrainingDayResult> {
  try {
    const updated = await remote.update(record.id, {
      is_training: nextIsTraining,
    })
    const finalVal = Boolean(updated.is_training)
    localStore.setCachedTrainingDay(date, finalVal, userId)
    return { record: updated, isTraining: finalVal }
  } catch (err) {
    if (nextIsTraining === false && isRequiredFalseBoolError(err, 'is_training')) {
      await remote.delete(record.id)
      localStore.setCachedTrainingDay(date, false, userId)
      return { record: null, isTraining: false }
    }
    throw err
  }
}

export async function toggleTrainingDayRecord(
  options: ToggleTrainingDayOptions
): Promise<ToggleTrainingDayResult> {
  const {
    date,
    userId,
    isGuest,
    currentRecord,
    currentIsTraining,
    activePhaseId,
    remote,
  } = options

  const dateStr = date.slice(0, 10)
  const nextIsTraining = !currentIsTraining

  if (isGuest) {
    localStore.setGuestTrainingDay(dateStr, nextIsTraining)
    return {
      record: nextIsTraining
        ? makeSyntheticTrainingDay(dateStr, userId, true, `guest-td-${dateStr}`)
        : null,
      isTraining: nextIsTraining,
    }
  }

  if (!remote) {
    throw new Error('Remote adapter is required when toggling training day online')
  }

  // Case A: Real remote PocketBase record exists
  if (isRealRemoteRecord(currentRecord)) {
    return updateRemoteToValue(remote, currentRecord, nextIsTraining, dateStr, userId)
  }

  // Case B: No real remote record in local state
  if (nextIsTraining === false) {
    if (remote.findExisting) {
      const existing = await remote.findExisting()
      if (existing) {
        return updateRemoteToValue(remote, existing, false, dateStr, userId)
      }
    }
    localStore.setCachedTrainingDay(dateStr, false, userId)
    return { record: null, isTraining: false }
  }

  const payload: Record<string, unknown> = {
    user: userId,
    date: `${dateStr} 00:00:00`,
    is_training: true,
    ...(activePhaseId ? { phase: activePhaseId } : {}),
  }

  try {
    const created = await remote.create(payload)
    localStore.setCachedTrainingDay(dateStr, true, userId)
    return { record: created, isTraining: true }
  } catch (err) {
    if (getErrorStatus(err) === 400 && remote.findExisting) {
      const existing = await remote.findExisting()
      if (existing) {
        return updateRemoteToValue(remote, existing, true, dateStr, userId)
      }
    }
    throw err
  }
}
