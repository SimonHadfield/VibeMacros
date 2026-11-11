'use client'

import { useState, useEffect } from 'react'
import { pb } from '@/lib/pocketbase'
import type { WeightLog } from '@/lib/pocketbase'
import { calculateEMASeries } from '@/lib/ema'
import type { EMAResult, WeightEntry } from '@/lib/ema'
import { useAuth } from './useAuth'

interface UseWeightTrendResult {
  weightLogs: WeightLog[]
  emaSeries: EMAResult[]
  latestTrend: EMAResult | null
  isLoading: boolean
}

export function useWeightTrend(): UseWeightTrendResult {
  const { user } = useAuth()
  const [weightLogs, setWeightLogs] = useState<WeightLog[]>([])
  const [emaSeries, setEmaSeries] = useState<EMAResult[]>([])
  const [latestTrend, setLatestTrend] = useState<EMAResult | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const userId = pb.authStore.model?.id || user?.id
    if (!userId || !pb.authStore.isValid) {
      setIsLoading(false)
      setWeightLogs([])
      setEmaSeries([])
      setLatestTrend(null)
      return
    }

    let cancelled = false

    const fetchLogs = async () => {
      try {
        const result = await pb.collection('weight_logs').getList(1, 30, {
          filter: pb.filter('user = {:userId}', { userId }),
          sort: '+date',
        })

        if (cancelled) return

        const logs = result.items as WeightLog[]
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
  }, [user])

  return { weightLogs, emaSeries, latestTrend, isLoading }
}
