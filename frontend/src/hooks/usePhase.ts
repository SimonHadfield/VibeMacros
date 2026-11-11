'use client'

import { useState, useEffect, useCallback } from 'react'
import { pb, localStore, GUEST_USER_ID } from '@/lib/pocketbase'
import type { Phase, TrainingDay } from '@/lib/pocketbase'
import { useAuth } from './useAuth'

interface UsePhaseResult {
  activePhase: Phase | null
  isLoading: boolean
  error: string | null
  isTrainingDay: boolean
  toggleTrainingDay: () => Promise<void>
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
  const [trainingDay, setTrainingDay] = useState<TrainingDay | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const selectedDate = targetDate ?? todayDateString()

  useEffect(() => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const userId = pb.authStore.model?.id || user?.id
    if (!isGuest && !userId) {
      setIsLoading(false)
      setActivePhase(null)
      setTrainingDay(null)
      return
    }

    let cancelled = false

    const fetchData = async () => {
      try {
        setIsLoading(true)
        setError(null)

        if (isGuest) {
          const phases = localStore.getPhases()
          const active = phases.find((p) => p.status === 'active') || null
          if (!cancelled) setActivePhase(active)
          if (!cancelled) setTrainingDay(null)
        } else {
          const phases = await pb.collection('phases').getList(1, 1, {
            filter: pb.filter('user = {:userId} && status = "active"', { userId }),
            sort: '-start_date',
          })
          if (!cancelled) setActivePhase((phases.items[0] as Phase) ?? null)

          try {
            const td = await pb.collection('training_days').getFirstListItem(
              pb.filter('user = {:userId} && date >= {:startDate} && date <= {:endDate}', {
                userId,
                startDate: `${selectedDate} 00:00:00`,
                endDate: `${selectedDate} 23:59:59`,
              })
            )
            if (!cancelled) setTrainingDay(td as TrainingDay)
          } catch {
            // No training_day record for target date yet — default to rest
            if (!cancelled) setTrainingDay(null)
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load phase data')
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    fetchData()
    return () => {
      cancelled = true
    }
  }, [user, selectedDate])

  const toggleTrainingDay = useCallback(async (): Promise<void> => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const userId = pb.authStore.model?.id || user?.id

    if (isGuest) {
      setTrainingDay((prev) =>
        prev
          ? null
          : ({
              id: 'guest-td',
              user: GUEST_USER_ID,
              date: `${selectedDate} 00:00:00`,
              is_training: true,
              collectionId: 'training_days',
              collectionName: 'training_days',
              created: new Date().toISOString(),
              updated: new Date().toISOString(),
            } as TrainingDay)
      )
      return
    }

    if (!userId || !pb.authStore.isValid) return
    const newIsTraining = !(trainingDay?.is_training ?? false)

    if (trainingDay) {
      const updated = await pb.collection('training_days').update(trainingDay.id, {
        is_training: newIsTraining,
      })
      setTrainingDay(updated as TrainingDay)
    } else {
      const created = await pb.collection('training_days').create({
        user: userId,
        date: `${selectedDate} 00:00:00`,
        is_training: newIsTraining,
        ...(activePhase ? { phase: activePhase.id } : {}),
      })
      setTrainingDay(created as TrainingDay)
    }
  }, [user, trainingDay, activePhase, selectedDate])

  const isTrainingDay = trainingDay?.is_training ?? false

  return { activePhase, isLoading, error, isTrainingDay, toggleTrainingDay }
}
