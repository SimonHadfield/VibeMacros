'use client'

import { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { useWeightTrend } from '@/hooks/useWeightTrend'
import { pb, formatWeightLogPayload, localStore, GUEST_USER_ID } from '@/lib/pocketbase'
import type { WeightLog } from '@/lib/pocketbase'
import { calculateEMASeries, predictNextEMA } from '@/lib/ema'
import type { WeightEntry } from '@/lib/ema'

function todayDateString(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export default function WeightLogPage() {
  const router = useRouter()
  const { user } = useAuth()
  const { latestTrend, isLoading: trendLoading } = useWeightTrend()

  const [weightInput, setWeightInput] = useState('')
  const [bodyCompOpen, setBodyCompOpen] = useState(false)
  const [bfPct, setBfPct] = useState('')
  const [waistCm, setWaistCm] = useState('')
  const [muscleMassKg, setMuscleMassKg] = useState('')
  const [isCycleDay1, setIsCycleDay1] = useState(false)
  const [notes, setNotes] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const rawSpan = user?.ema_span_default ?? (user as any)?.ema_span ?? (user as any)?.smoothing_span
  const span = typeof rawSpan === 'number' && !isNaN(rawSpan) && rawSpan >= 1 ? rawSpan : 7
  const parsedWeight = parseFloat(weightInput)
  const weightValid = !isNaN(parsedWeight) && parsedWeight > 0

  const emaPreview =
    weightValid && latestTrend
      ? predictNextEMA(latestTrend.trend_weight_kg, parsedWeight, span)
      : weightValid
      ? parsedWeight
      : null

  const handleSubmit = async () => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const userId = pb.authStore.model?.id || user?.id || (isGuest ? GUEST_USER_ID : undefined)

    if (!isGuest && (!userId || !pb.authStore.isValid)) {
      setError('Session expired. Please log in again.')
      return
    }
    if (!weightValid) {
      setError('Please enter a valid weight in kg')
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      const today = todayDateString()

      if (isGuest) {
        // Guest mode - local storage pipeline
        const historical = localStore
          .getWeightLogs()
          .filter((l) => !l.date.startsWith(today))
          .sort((a, b) => a.date.localeCompare(b.date))

        const entries: WeightEntry[] = historical.map((l) => ({
          date: l.date,
          weight_kg: l.weight_kg,
          is_cycle_day1: l.is_cycle_day1,
        }))
        entries.push({
          date: `${today} 00:00:00`,
          weight_kg: parsedWeight,
          is_cycle_day1: isCycleDay1,
        })

        let trendWeight: number
        let emaSpanUsed: number

        if (entries.length === 1) {
          trendWeight = Math.round(parsedWeight * 100) / 100
          emaSpanUsed = span
        } else {
          const series = calculateEMASeries(entries, span, user?.cycle_tracking_enabled ?? false)
          const todayResult = series[series.length - 1]
          trendWeight = todayResult.trend_weight_kg
          emaSpanUsed = todayResult.ema_span_used
        }

        const logRecord: WeightLog = {
          id: `guest-weight-${Date.now()}`,
          collectionId: 'weight_logs',
          collectionName: 'weight_logs',
          created: new Date().toISOString(),
          updated: new Date().toISOString(),
          user: GUEST_USER_ID,
          date: `${today} 00:00:00`,
          weight_kg: parsedWeight,
          trend_weight_kg: trendWeight,
          ema_span_used: emaSpanUsed,
          is_cycle_day1: isCycleDay1,
          notes: notes.trim() || undefined,
          bf_pct: bfPct.trim() ? parseFloat(bfPct) : undefined,
          waist_cm: waistCm.trim() ? parseFloat(waistCm) : undefined,
          muscle_kg: muscleMassKg.trim() ? parseFloat(muscleMassKg) : undefined,
        }

        localStore.saveWeightLog(logRecord)
        router.push('/dashboard')
        return
      }

      // Fetch recent logs to compute EMA (exclude today if present)
      const result = await pb.collection('weight_logs').getList(1, 30, {
        filter: pb.filter('user = {:userId}', { userId }),
        sort: '-date',
      })
      const historical = (result.items as WeightLog[])
        .reverse()
        .filter((l) => !l.date.startsWith(today))

      const entries: WeightEntry[] = historical.map((l) => ({
        date: l.date,
        weight_kg: l.weight_kg,
        is_cycle_day1: l.is_cycle_day1,
      }))
      entries.push({
        date: `${today} 00:00:00`,
        weight_kg: parsedWeight,
        is_cycle_day1: isCycleDay1,
      })

      // For a user's first weight entry, trend weight simply equals the raw scale weight
      let trendWeight: number
      let emaSpanUsed: number

      if (entries.length === 1) {
        trendWeight = Math.round(parsedWeight * 100) / 100
        emaSpanUsed = span
      } else {
        const series = calculateEMASeries(entries, span, user?.cycle_tracking_enabled ?? false)
        const todayResult = series[series.length - 1]
        trendWeight = todayResult.trend_weight_kg
        emaSpanUsed = todayResult.ema_span_used
      }

      const payload = formatWeightLogPayload({
        user: userId,
        date: `${today} 00:00:00`,
        weight_kg: parsedWeight,
        trend_weight_kg: trendWeight,
        ema_span_used: emaSpanUsed,
        is_cycle_day1: isCycleDay1,
        notes: notes.trim() || undefined,
        bf_pct: bfPct.trim() ? parseFloat(bfPct) : undefined,
        waist_cm: waistCm.trim() ? parseFloat(waistCm) : undefined,
        muscle_kg: muscleMassKg.trim() ? parseFloat(muscleMassKg) : undefined,
      })

      // Upsert: update if today's record exists, else create
      try {
        const existing = await pb
          .collection('weight_logs')
          .getFirstListItem(
            pb.filter('user = {:userId} && date >= {:startDate} && date <= {:endDate}', {
              userId,
              startDate: `${today} 00:00:00`,
              endDate: `${today} 23:59:59`,
            })
          )
        await pb.collection('weight_logs').update(existing.id, payload)
      } catch {
        await pb.collection('weight_logs').create(payload)
      }

      router.push('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save — please try again')
    } finally {
      setIsSubmitting(false)
    }
  }

  const cycleEnabled = user?.cycle_tracking_enabled === true

  return (
    <main
      style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
      className="max-w-lg mx-auto px-4 py-6 pb-24"
    >
      {/* Back */}
      <div className="mb-6">
        <Link
          href="/dashboard"
          style={{ color: 'var(--text-muted)' }}
          className="text-sm"
        >
          ← Back
        </Link>
      </div>

      <h1 style={{ color: 'var(--text-primary)' }} className="text-xl font-bold mb-8">
        Log Weight
      </h1>

      {/* Weight input */}
      <div className="flex items-center justify-center gap-3 mb-4">
        <input
          ref={inputRef}
          type="number"
          inputMode="decimal"
          value={weightInput}
          onChange={(e) => setWeightInput(e.target.value)}
          placeholder={
            !trendLoading && latestTrend
              ? String(latestTrend.trend_weight_kg)
              : '0.0'
          }
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          className="w-40 text-5xl font-bold text-center rounded-2xl px-4 py-4 outline-none tabular-nums"
        />
        <span style={{ color: 'var(--text-muted)' }} className="text-2xl font-medium">
          kg
        </span>
      </div>

      {/* EMA preview */}
      <div className="text-center mb-8">
        {emaPreview !== null ? (
          <p style={{ color: 'var(--text-muted)' }} className="text-sm">
            New trend weight will be:{' '}
            <span style={{ color: 'var(--text-primary)' }} className="font-semibold">
              {emaPreview} kg
            </span>
          </p>
        ) : weightValid ? (
          <p style={{ color: 'var(--text-muted)' }} className="text-sm">
            This will be your first entry — trend starts here
          </p>
        ) : (
          <p style={{ color: 'var(--text-muted)' }} className="text-sm">
            Enter your weight above
          </p>
        )}
      </div>

      {/* Body composition (collapsible) */}
      <div
        style={{
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border)',
        }}
        className="rounded-2xl mb-4 overflow-hidden"
      >
        <button
          onClick={() => setBodyCompOpen((o) => !o)}
          className="w-full flex items-center justify-between px-5 py-4"
        >
          <span style={{ color: 'var(--text-muted)' }} className="text-sm">
            Body composition (optional)
          </span>
          <span style={{ color: 'var(--text-muted)' }} className="text-lg leading-none">
            {bodyCompOpen ? '−' : '+'}
          </span>
        </button>

        {bodyCompOpen && (
          <div
            style={{ borderTop: '1px solid var(--border)' }}
            className="px-5 pb-5 flex flex-col gap-4"
          >
            {[
              { label: 'Body fat %', value: bfPct, setter: setBfPct, placeholder: 'e.g. 14' },
              { label: 'Waist cm', value: waistCm, setter: setWaistCm, placeholder: 'e.g. 82' },
              { label: 'Muscle mass kg', value: muscleMassKg, setter: setMuscleMassKg, placeholder: 'e.g. 72' },
            ].map(({ label, value, setter, placeholder }) => (
              <div key={label} className="flex flex-col gap-1.5">
                <label style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-medium">
                  {label}
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => setter(e.target.value)}
                  placeholder={placeholder}
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="rounded-lg px-4 py-3 text-sm outline-none"
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cycle Day 1 toggle — only for female users with cycle tracking enabled */}
      {cycleEnabled && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
          }}
          className="rounded-2xl px-5 py-4 mb-4"
        >
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-primary)' }} className="text-sm">
              Mark as Cycle Day 1
            </span>
            <button
              onClick={() => setIsCycleDay1((v) => !v)}
              style={
                isCycleDay1
                  ? { backgroundColor: 'var(--accent)' }
                  : { backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)' }
              }
              className="w-12 h-6 rounded-full transition-colors relative shrink-0"
              aria-pressed={isCycleDay1}
            >
              <span
                style={{ backgroundColor: '#fff' }}
                className={`absolute top-1 w-4 h-4 rounded-full transition-all ${
                  isCycleDay1 ? 'left-7' : 'left-1'
                }`}
              />
            </button>
          </div>
          {isCycleDay1 && (
            <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-2">
              EMA smoothing will be increased for 5 days
            </p>
          )}
        </div>
      )}

      {/* Notes */}
      <div className="mb-6">
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional note…"
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          className="w-full rounded-xl px-4 py-3 text-sm outline-none"
        />
      </div>

      {/* Error */}
      {error && (
        <p
          style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-card)' }}
          className="text-sm rounded-xl px-4 py-3 mb-4"
        >
          {error}
        </p>
      )}

      {/* Submit */}
      <button
        onClick={handleSubmit}
        disabled={isSubmitting || !weightValid}
        style={{
          backgroundColor: 'var(--accent)',
          opacity: isSubmitting || !weightValid ? 0.5 : 1,
        }}
        className="w-full rounded-xl py-4 text-sm font-semibold text-white transition-opacity"
      >
        {isSubmitting ? 'Saving…' : 'Log Weight'}
      </button>
    </main>
  )
}
