'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { pb, localStore, GUEST_USER_ID, formatPocketBaseError } from '@/lib/pocketbase'
import type { Phase, StandaloneTargets, TrainingDay } from '@/lib/pocketbase'
import {
  TARGETS_UPDATED_EVENT,
  getCachedActivePhase,
  getStandaloneTargets,
  mergePhaseWithLocalExtras,
  resolveDailyTargets,
  setCachedActivePhase,
  type ResolvedDailyTargets,
} from '@/lib/targets'
import {
  isNotFoundError,
  makeSyntheticTrainingDay,
  toggleTrainingDayRecord,
} from '@/lib/training-day'
import { useAuth } from './useAuth'

interface UsePhaseResult {
  activePhase: Phase | null
  standaloneTargets: StandaloneTargets | null
  resolvedTargets: ResolvedDailyTargets | null
  isLoading: boolean
  error: string | null
  isTrainingDay: boolean
  isTogglingTrainingDay: boolean
  trainingDayError: string | null
  toggleTrainingDay: () => Promise<void>
  refreshPhase: () => Promise<void>
}

function todayDateString(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function usePhase(targetDate?: string): UsePhaseResult {
  const { user } = useAuth()
  const [activePhase, setActivePhase] = useState<Phase | null>(null)
  const [standaloneTargets, setStandaloneTargets] = useState<StandaloneTargets | null>(null)
  const [trainingDay, setTrainingDay] = useState<TrainingDay | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isTogglingTrainingDay, setIsTogglingTrainingDay] = useState(false)
  const [trainingDayError, setTrainingDayError] = useState<string | null>(null)
  const isTogglingRef = useRef(false)

  const selectedDate = targetDate ?? todayDateString()

  const readLocalTargetsSnapshot = useCallback(() => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const userId = pb.authStore.model?.id || user?.id
    setStandaloneTargets(getStandaloneTargets())

    if (isGuest) {
      const phases = localStore.getPhases()
      const active = phases.find((p) => p.status === 'active') || null
      setActivePhase(active ? mergePhaseWithLocalExtras(active) : null)
      return
    }

    if (userId) {
      const cached = getCachedActivePhase(userId)
      if (cached) setActivePhase(cached)
    }
  }, [user])

  const fetchData = useCallback(
    async (silent = false) => {
      const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
      const userId = pb.authStore.model?.id || user?.id

      setStandaloneTargets(getStandaloneTargets())

      if (!isGuest && !userId) {
        setIsLoading(false)
        setActivePhase(null)
        setTrainingDay(null)
        return
      }

      try {
        if (!silent) setIsLoading(true)
        setError(null)
        setTrainingDayError(null)

        if (isGuest) {
          const phases = localStore.getPhases()
          const active = phases.find((p) => p.status === 'active') || null
          const merged = active ? mergePhaseWithLocalExtras(active) : null
          setActivePhase(merged)
          setCachedActivePhase(merged, GUEST_USER_ID)
          const savedIsTraining = localStore.getGuestTrainingDay(selectedDate)
          setTrainingDay(
            savedIsTraining
              ? makeSyntheticTrainingDay(
                  selectedDate,
                  GUEST_USER_ID,
                  true,
                  `guest-td-${selectedDate}`
                )
              : null
          )
        } else {
          try {
            const phases = await pb.collection('phases').getList(1, 1, {
              filter: pb.filter('user = {:userId} && status = "active"', { userId }),
              sort: '-start_date',
            })
            const rawPhase = (phases.items[0] as Phase) ?? null
            const merged = rawPhase ? mergePhaseWithLocalExtras(rawPhase) : null
            setActivePhase(merged)
            setCachedActivePhase(merged, userId)
          } catch {
            // Network/offline failure — fall back to last cached active phase instead of clearing
            const cached = getCachedActivePhase(userId)
            setActivePhase(cached)
          }

          try {
            const td = await pb.collection('training_days').getFirstListItem(
              pb.filter('user = {:userId} && date >= {:startDate} && date <= {:endDate}', {
                userId,
                startDate: `${selectedDate} 00:00:00`,
                endDate: `${selectedDate} 23:59:59`,
              })
            )
            const tdRecord = td as TrainingDay
            setTrainingDay(tdRecord)
            localStore.setCachedTrainingDay(selectedDate, Boolean(tdRecord.is_training), userId)
          } catch (err) {
            if (isNotFoundError(err)) {
              setTrainingDay(null)
              localStore.setCachedTrainingDay(selectedDate, false, userId)
            } else {
              const cached = localStore.getCachedTrainingDay(selectedDate, userId)
              setTrainingDay(
                cached
                  ? makeSyntheticTrainingDay(
                      selectedDate,
                      userId,
                      true,
                      `cached-td-${selectedDate}`
                    )
                  : null
              )
            }
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load phase data')
      } finally {
        if (!silent) setIsLoading(false)
      }
    },
    [user, selectedDate]
  )

  useEffect(() => {
    void fetchData(false)
  }, [fetchData])

  // Instant cross-screen synchronization when targets are edited on /phase, /settings, or /dashboard
  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleTargetsUpdated = () => {
      readLocalTargetsSnapshot()
    }
    const handleFocus = () => {
      readLocalTargetsSnapshot()
    }
    window.addEventListener(TARGETS_UPDATED_EVENT, handleTargetsUpdated)
    window.addEventListener('focus', handleFocus)
    return () => {
      window.removeEventListener(TARGETS_UPDATED_EVENT, handleTargetsUpdated)
      window.removeEventListener('focus', handleFocus)
    }
  }, [readLocalTargetsSnapshot])

  const toggleTrainingDay = useCallback(async (): Promise<void> => {
    if (isTogglingRef.current) return
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const userId = pb.authStore.model?.id || user?.id

    if (!isGuest && (!userId || !pb.authStore.isValid)) return

    isTogglingRef.current = true
    setIsTogglingTrainingDay(true)
    setTrainingDayError(null)

    try {
      const result = await toggleTrainingDayRecord({
        date: selectedDate,
        userId: isGuest ? GUEST_USER_ID : (userId as string),
        isGuest,
        currentRecord: trainingDay,
        currentIsTraining: trainingDay?.is_training ?? false,
        activePhaseId: activePhase?.id,
        remote: isGuest
          ? undefined
          : {
              create: async (payload) =>
                (await pb.collection('training_days').create(payload)) as TrainingDay,
              update: async (id, payload) =>
                (await pb.collection('training_days').update(id, payload)) as TrainingDay,
              delete: async (id) => {
                await pb.collection('training_days').delete(id)
              },
              findExisting: async () => {
                try {
                  return (await pb.collection('training_days').getFirstListItem(
                    pb.filter('user = {:userId} && date >= {:startDate} && date <= {:endDate}', {
                      userId,
                      startDate: `${selectedDate} 00:00:00`,
                      endDate: `${selectedDate} 23:59:59`,
                    })
                  )) as TrainingDay
                } catch (err) {
                  if (isNotFoundError(err)) return null
                  throw err
                }
              },
            },
      })
      setTrainingDay(result.record)
    } catch (err) {
      setTrainingDayError(formatPocketBaseError(err, 'Could not update day type'))
    } finally {
      isTogglingRef.current = false
      setIsTogglingTrainingDay(false)
    }
  }, [user, trainingDay, activePhase, selectedDate])

  const isTrainingDay = trainingDay?.is_training ?? false
  const resolvedTargets = resolveDailyTargets(activePhase, standaloneTargets)

  const refreshPhase = useCallback(async () => {
    readLocalTargetsSnapshot()
    await fetchData(true)
  }, [readLocalTargetsSnapshot, fetchData])

  return {
    activePhase,
    standaloneTargets,
    resolvedTargets,
    isLoading,
    error,
    isTrainingDay,
    isTogglingTrainingDay,
    trainingDayError,
    toggleTrainingDay,
    refreshPhase,
  }
}
