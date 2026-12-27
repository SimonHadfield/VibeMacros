'use client'

import { useState, useEffect, useCallback } from 'react'
import { pb, localStore, GUEST_USER_ID } from '@/lib/pocketbase'
import type { WeightLog } from '@/lib/pocketbase'
import { calculateEMASeries } from '@/lib/ema'
import type { EMAResult, WeightEntry } from '@/lib/ema'
import { useAuth } from './useAuth'

interface UseWeightTrendResult {
  weightLogs: WeightLog[]
  emaSeries: EMAResult[]
  latestTrend: EMAResult | null
  isLoading: boolean
  refresh: () => void
}

export function useWeightTrend(): UseWeightTrendResult {
  const { user } = useAuth()
  const [weightLogs, setWeightLogs] = useState<WeightLog[]>([])
  const [emaSeries, setEmaSeries] = useState<EMAResult[]>([])
  const [latestTrend, setLatestTrend] = useState<EMAResult | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [refreshKey, setRefreshKey] = useState(0)

  const refresh = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  useEffect(() => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const userId = pb.authStore.model?.id || user?.id

    if (!isGuest && !userId) {
      setIsLoading(false)
      setWeightLogs([])
      setEmaSeries([])
      setLatestTrend(null)
      return
    }

    let cancelled = false

    const fetchLogs = async () => {
      try {
        let logs: WeightLog[] = []
        if (isGuest) {
          logs = localStore.getWeightLogs().sort((a, b) => a.date.localeCompare(b.date))
        } else {
          const result = await pb.collection('weight_logs').getList(1, 100, {
            filter: pb.filter('user = {:userId}', { userId }),
            sort: '+date',
          })
          logs = result.items as WeightLog[]
        }

        if (cancelled) return

        setWeightLogs(logs)

        const entries: WeightEntry[] = logs.map((log) => ({
          date: log.date,
          weight_kg: log.weight_kg,
          is_cycle_day1: log.is_cycle_day1,
        }))

        const cycleAware = user?.cycle_tracking_enabled ?? false
        const span = user?.ema_span_default ?? 7
        const series = calculateEMASeries(entries, span, cycleAware)
        setEmaSeries(series)
        setLatestTrend(series.length > 0 ? series[series.length - 1] : null)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    fetchLogs()
    return () => {
      cancelled = true
    }
  }, [user, refreshKey])

  return { weightLogs, emaSeries, latestTrend, isLoading, refresh }
}
