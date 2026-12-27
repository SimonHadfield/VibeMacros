'use client'

import { useState, useRef, useEffect } from 'react'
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

function formatLocalWeightDate(dateStr: string): string {
  const datePart = dateStr.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return datePart

  const [y, m, d] = datePart.split('-').map(Number)
  const localDate = new Date(y, m - 1, d)
  if (isNaN(localDate.getTime())) return datePart

  const base = localDate.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })

  const now = new Date()
  if (datePart === todayDateString()) return `${base} (Today)`

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const yStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`
  if (datePart === yStr) return `${base} (Yesterday)`

  return base
}

export default function WeightLogPage() {
  const { user } = useAuth()
  const { weightLogs, latestTrend, isLoading: trendLoading, refresh: refreshTrend } = useWeightTrend()

  const [selectedDate, setSelectedDate] = useState<string>(() => todayDateString())
  const [editingLogId, setEditingLogId] = useState<string | null>(null)
  const [weightInput, setWeightInput] = useState('')
  const [bodyCompOpen, setBodyCompOpen] = useState(false)
  const [bfPct, setBfPct] = useState('')
  const [waistCm, setWaistCm] = useState('')
  const [muscleMassKg, setMuscleMassKg] = useState('')
  const [isCycleDay1, setIsCycleDay1] = useState(false)
  const [notes, setNotes] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)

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

  const resetForm = () => {
    setEditingLogId(null)
    setWeightInput('')
    setBfPct('')
    setWaistCm('')
    setMuscleMassKg('')
    setIsCycleDay1(false)
    setNotes('')
    setBodyCompOpen(false)
  }

  const handleSubmit = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      setError('Please select a valid date')
      return
    }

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
    setSavedNotice(null)

    try {
      const targetDateStr = `${selectedDate} 00:00:00`
      const cycleAware = user?.cycle_tracking_enabled ?? false

      if (isGuest) {
        const allGuest = localStore.getWeightLogs()
        const existingMatch = allGuest.find(
          (l) => l.id === editingLogId || l.date.slice(0, 10) === selectedDate
        )
        const others = allGuest.filter(
          (l) => l.id !== editingLogId && l.date.slice(0, 10) !== selectedDate
        )

        const draftRecord: WeightLog = {
          id: editingLogId || existingMatch?.id || `guest-weight-${Date.now()}`,
          collectionId: 'weight_logs',
          collectionName: 'weight_logs',
          created: existingMatch?.created || new Date().toISOString(),
          updated: new Date().toISOString(),
          user: GUEST_USER_ID,
          date: targetDateStr,
          weight_kg: parsedWeight,
          is_cycle_day1: isCycleDay1,
          notes: notes.trim() || undefined,
          bf_pct: bfPct.trim() ? parseFloat(bfPct) : undefined,
          waist_cm: waistCm.trim() ? parseFloat(waistCm) : undefined,
          muscle_kg: muscleMassKg.trim() ? parseFloat(muscleMassKg) : undefined,
        }

        const combined = [...others, draftRecord].sort((a, b) =>
          a.date.slice(0, 10).localeCompare(b.date.slice(0, 10))
        )
        const series = calculateEMASeries(
          combined.map((l) => ({
            date: l.date.slice(0, 10),
            weight_kg: l.weight_kg,
            is_cycle_day1: l.is_cycle_day1,
          })),
          span,
          cycleAware
        )
        const trendByDate = new Map(series.map((r) => [r.date.slice(0, 10), r]))

        // Remove stale old date if editing moved the entry to a different date
        if (editingLogId && existingMatch && existingMatch.date.slice(0, 10) !== selectedDate) {
          localStore.deleteWeightLog(editingLogId)
        }

        // Persist all entries with refreshed EMA trend weights
        for (const rec of combined) {
          const ema = trendByDate.get(rec.date.slice(0, 10))
          localStore.saveWeightLog({
            ...rec,
            trend_weight_kg: ema ? ema.trend_weight_kg : rec.weight_kg,
            ema_span_used: ema ? ema.ema_span_used : span,
          })
        }

        const wasEdit = Boolean(editingLogId)
        resetForm()
        setSavedNotice(wasEdit ? `Updated weight for ${selectedDate}` : `Saved ${parsedWeight} kg for ${selectedDate}`)
        refreshTrend()
        return
      }

      // PocketBase mode: fetch up to 200 recent logs to compute EMA cleanly across backfills/edits
      const result = await pb.collection('weight_logs').getList(1, 200, {
        filter: pb.filter('user = {:userId}', { userId }),
        sort: '-date',
      })
      const historical = (result.items as WeightLog[]).filter(
        (l) => l.id !== editingLogId && l.date.slice(0, 10) !== selectedDate
      )

      const entries: WeightEntry[] = [
        ...historical.map((l) => ({
          date: l.date.slice(0, 10),
          weight_kg: l.weight_kg,
          is_cycle_day1: l.is_cycle_day1,
        })),
        {
          date: selectedDate,
          weight_kg: parsedWeight,
          is_cycle_day1: isCycleDay1,
        },
      ].sort((a, b) => a.date.localeCompare(b.date))

      const series = calculateEMASeries(entries, span, cycleAware)
      const computed =
        series.find((r) => r.date.slice(0, 10) === selectedDate) ?? series[series.length - 1]
      const trendWeight = computed ? computed.trend_weight_kg : Math.round(parsedWeight * 100) / 100
      const emaSpanUsed = computed ? computed.ema_span_used : span

      const payload = formatWeightLogPayload({
        user: userId,
        date: targetDateStr,
        weight_kg: parsedWeight,
        trend_weight_kg: trendWeight,
        ema_span_used: emaSpanUsed,
        is_cycle_day1: isCycleDay1,
        notes: notes.trim() || undefined,
        bf_pct: bfPct.trim() ? parseFloat(bfPct) : undefined,
        waist_cm: waistCm.trim() ? parseFloat(waistCm) : undefined,
        muscle_kg: muscleMassKg.trim() ? parseFloat(muscleMassKg) : undefined,
      })

      if (editingLogId) {
        await pb.collection('weight_logs').update(editingLogId, payload)
      } else {
        // Upsert by selectedDate
        try {
          const existing = await pb
            .collection('weight_logs')
            .getFirstListItem(
              pb.filter('user = {:userId} && date >= {:startDate} && date <= {:endDate}', {
                userId,
                startDate: `${selectedDate} 00:00:00`,
                endDate: `${selectedDate} 23:59:59`,
              })
            )
          await pb.collection('weight_logs').update(existing.id, payload)
        } catch {
          await pb.collection('weight_logs').create(payload)
        }
      }

      const wasEdit = Boolean(editingLogId)
      resetForm()
      setSavedNotice(wasEdit ? `Updated weight for ${selectedDate}` : `Saved ${parsedWeight} kg for ${selectedDate}`)
      refreshTrend()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save — please try again')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleEditLog = (log: WeightLog) => {
    setEditingLogId(log.id)
    setSelectedDate(log.date.slice(0, 10))
    setWeightInput(String(log.weight_kg))
    setBfPct(log.bf_pct != null ? String(log.bf_pct) : '')
    setWaistCm(log.waist_cm != null ? String(log.waist_cm) : '')
    setMuscleMassKg(log.muscle_kg != null ? String(log.muscle_kg) : '')
    setIsCycleDay1(Boolean(log.is_cycle_day1))
    setNotes(log.notes ?? '')
    if (log.bf_pct != null || log.waist_cm != null || log.muscle_kg != null) {
      setBodyCompOpen(true)
    }
    setError(null)
    setSavedNotice(null)
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const handleDeleteLog = async (id: string) => {
    setError(null)
    setSavedNotice(null)
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid

    try {
      if (isGuest) {
        localStore.deleteWeightLog(id)
        // Recompute EMA for remaining guest entries
        const remaining = localStore.getWeightLogs().sort((a, b) =>
          a.date.slice(0, 10).localeCompare(b.date.slice(0, 10))
        )
        if (remaining.length > 0) {
          const series = calculateEMASeries(
            remaining.map((l) => ({
              date: l.date.slice(0, 10),
              weight_kg: l.weight_kg,
              is_cycle_day1: l.is_cycle_day1,
            })),
            span,
            user?.cycle_tracking_enabled ?? false
          )
          const byDate = new Map(series.map((r) => [r.date.slice(0, 10), r]))
          for (const rec of remaining) {
            const ema = byDate.get(rec.date.slice(0, 10))
            if (ema) {
              localStore.saveWeightLog({
                ...rec,
                trend_weight_kg: ema.trend_weight_kg,
                ema_span_used: ema.ema_span_used,
              })
            }
          }
        }
      } else {
        await pb.collection('weight_logs').delete(id)
      }

      if (editingLogId === id) {
        resetForm()
        setSelectedDate(todayDateString())
      }
      refreshTrend()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete entry')
    }
  }

  const cycleEnabled = user?.cycle_tracking_enabled === true

  const recentLogs = [...weightLogs]
    .sort((a, b) => b.date.slice(0, 10).localeCompare(a.date.slice(0, 10)))
    .slice(0, 15)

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

      <h1 style={{ color: 'var(--text-primary)' }} className="text-xl font-bold mb-6">
        {editingLogId ? 'Edit Weight' : 'Log Weight'}
      </h1>

      {/* Date Picker */}
      <div
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
        className="rounded-2xl px-5 py-4 mb-6 flex items-center justify-between gap-3"
      >
        <label
          htmlFor="weight-date"
          style={{ color: 'var(--text-muted)' }}
          className="text-xs uppercase tracking-widest font-medium shrink-0"
        >
          Date
        </label>
        <input
          id="weight-date"
          type="date"
          value={selectedDate}
          onChange={(e) => {
            setSelectedDate(e.target.value)
            setSavedNotice(null)
          }}
          style={{
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          className="rounded-lg px-3 py-2 text-sm outline-none"
        />
      </div>

      {/* Weight input */}
      <div className="flex items-center justify-center gap-3 mb-4">
        <input
          ref={inputRef}
          type="number"
          inputMode="decimal"
          step="0.1"
          value={weightInput}
          onChange={(e) => {
            setWeightInput(e.target.value)
            setSavedNotice(null)
          }}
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
          type="button"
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
              type="button"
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
          style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
          className="text-sm rounded-xl px-4 py-3 mb-4"
        >
          {error}
        </p>
      )}

      {/* Saved notice */}
      {savedNotice && (
        <p
          style={{ color: 'var(--accent)', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
          className="text-sm rounded-xl px-4 py-3 mb-4 font-medium"
        >
          {savedNotice}
        </p>
      )}

      {/* Submit */}
      <div className={editingLogId ? 'grid grid-cols-2 gap-3 mb-8' : 'mb-8'}>
        {editingLogId && (
          <button
            type="button"
            onClick={() => {
              resetForm()
              setSelectedDate(todayDateString())
            }}
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
            className="w-full rounded-xl py-4 text-sm font-semibold"
          >
            Cancel Edit
          </button>
        )}
        <button
          type="button"
          onClick={handleSubmit}
          disabled={isSubmitting || !weightValid}
          style={{
            backgroundColor: 'var(--accent)',
            opacity: isSubmitting || !weightValid ? 0.5 : 1,
          }}
          className="w-full rounded-xl py-4 text-sm font-semibold text-white transition-opacity"
        >
          {isSubmitting ? 'Saving…' : editingLogId ? 'Update Weight' : 'Log Weight'}
        </button>
      </div>

      {/* Recent Weight Entries */}
      <section>
        <h2
          style={{ color: 'var(--text-muted)' }}
          className="text-xs font-semibold uppercase tracking-widest mb-3"
        >
          Recent Weight Entries
        </h2>

        {trendLoading ? (
          <p style={{ color: 'var(--text-muted)' }} className="text-sm animate-pulse">
            Loading entries…
          </p>
        ) : recentLogs.length === 0 ? (
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
            className="rounded-2xl p-5 text-sm text-center"
          >
            No weight entries yet
          </div>
        ) : (
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="rounded-xl overflow-hidden"
          >
            {recentLogs.map((log, idx) => (
              <div
                key={log.id}
                style={idx < recentLogs.length - 1 ? { borderBottom: '1px solid var(--border)' } : undefined}
                className="flex items-center justify-between px-4 py-3 gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p style={{ color: 'var(--text-primary)' }} className="text-sm font-semibold tabular-nums">
                    {log.weight_kg} kg
                  </p>
                  <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
                    {formatLocalWeightDate(log.date)}
                    {typeof log.trend_weight_kg === 'number' ? ` · trend ${log.trend_weight_kg} kg` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleEditLog(log)}
                    style={{ color: 'var(--accent)', border: '1px solid var(--border)' }}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium active:opacity-70"
                    aria-label={`Edit weight entry for ${log.date.slice(0, 10)}`}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteLog(log.id)}
                    style={{ color: 'var(--text-muted)', border: '1px solid var(--border)' }}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium active:opacity-70"
                    aria-label={`Delete weight entry for ${log.date.slice(0, 10)}`}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
