'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { usePhase } from '@/hooks/usePhase'
import { useWeightTrend } from '@/hooks/useWeightTrend'
import { MacroCard } from '@/components/macro-card'
import { pb, localStore } from '@/lib/pocketbase'
import type { MealLog, Phase } from '@/lib/pocketbase'
import { calcMacroProgress, scaleMacros, selectDayTargets } from '@/lib/macros'
import type { MacroTargets, MacroTotals, PhaseTargets } from '@/lib/macros'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function phaseToTargets(phase: Phase): PhaseTargets {
  return {
    training: {
      calories:  phase.train_calories,
      protein_g: phase.train_protein_g,
      carbs_g:   phase.train_carbs_g ?? null,
      fat_g:     phase.train_fat_g   ?? null,
    },
    rest: {
      calories:  phase.rest_calories,
      protein_g: phase.rest_protein_g,
      carbs_g:   phase.rest_carbs_g ?? null,
      fat_g:     phase.rest_fat_g   ?? null,
    },
  }
}

function formatDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function dateRange(dateStr: string): { start: string; end: string } {
  return {
    start: `${dateStr} 00:00:00`,
    end:   `${dateStr} 23:59:59`,
  }
}

function formatDisplayDate(dateStr: string): string {
  const todayStr = formatDate(new Date())
  if (dateStr === todayStr) return 'Today'

  const d = new Date(`${dateStr}T12:00:00`)
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  if (dateStr === formatDate(yesterday)) return 'Yesterday'

  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (dateStr === formatDate(tomorrow)) return 'Tomorrow'

  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

const MEAL_SLOT_LABELS: Record<MealLog['meal_slot'], string> = {
  breakfast:    'Breakfast',
  lunch:        'Lunch',
  dinner:       'Dinner',
  snack:        'Snack',
  pre_workout:  'Pre-Workout',
  post_workout: 'Post-Workout',
}

const MEAL_SLOT_ORDER: MealLog['meal_slot'][] = [
  'breakfast', 'lunch', 'dinner', 'snack', 'pre_workout', 'post_workout',
]

const PHASE_TYPE_COLOUR: Record<Phase['phase_type'], string> = {
  bulk:        '#3B82F6',
  cut:         '#F59E0B',
  maintenance: '#22C55E',
  recomp:      '#A78BFA',
}

function getMealDisplayName(log: MealLog): string {
  return log.expand?.food_item?.name ?? log.quick_add_name ?? 'Food item'
}

// Derive per-100g ratios from a stored meal log entry for edit recalculation
function logPer100g(log: MealLog): { calories: number; protein_g: number; carbs_g: number; fat_g: number } {
  const a = log.amount_g || 1
  return {
    calories:  (log.calories       / a) * 100,
    protein_g: (log.protein_g      / a) * 100,
    carbs_g:   ((log.carbs_g ?? 0) / a) * 100,
    fat_g:     ((log.fat_g   ?? 0) / a) * 100,
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DashboardPage() {
  const router = useRouter()
  const [selectedDate, setSelectedDate] = useState<string>(() => formatDate(new Date()))
  const { user, isLoading: authLoading }                                          = useAuth()
  const { activePhase, isTrainingDay, toggleTrainingDay, isLoading: phaseLoading } = usePhase(selectedDate)
  const { latestTrend, isLoading: trendLoading }                                  = useWeightTrend()

  const [mealLogs,        setMealLogs]        = useState<MealLog[]>([])
  const [logsLoading,     setLogsLoading]     = useState(true)
  const [openMenuId,      setOpenMenuId]      = useState<string | null>(null)
  const [editingLog,      setEditingLog]      = useState<{
    id: string; amountG: string; slot: MealLog['meal_slot']
  } | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const isToday = selectedDate === formatDate(new Date())

  function shiftDate(days: number) {
    const current = new Date(`${selectedDate}T12:00:00`)
    current.setDate(current.getDate() + days)
    setSelectedDate(formatDate(current))
  }

  useEffect(() => {
    if (!authLoading && !user) router.push('/login')
  }, [authLoading, user, router])

  // Stable fetch function — queries meals for selectedDate
  const refetchLogs = useCallback(() => {
    if (!user) return
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    if (isGuest) {
      const allGuestLogs = localStore.getMealLogs()
      const dayLogs = allGuestLogs.filter((l) => l.date.slice(0, 10) === selectedDate.slice(0, 10))
      setMealLogs(dayLogs)
      setLogsLoading(false)
      return
    }

    const { start, end } = dateRange(selectedDate)
    pb.collection('meal_logs')
      .getList(1, 200, {
        filter: pb.filter('user = {:userId} && date >= {:start} && date <= {:end}', {
          userId: user.id,
          start,
          end,
        }),
        sort:   'meal_slot,-id',
        expand: 'food_item',
      })
      .then((result) => setMealLogs(result.items as MealLog[]))
      .catch(() => setMealLogs([]))
      .finally(() => setLogsLoading(false))
  }, [user, selectedDate])

  useEffect(() => {
    if (!user) return
    setLogsLoading(true)
    refetchLogs()
  }, [user, refetchLogs])

  // Real-time subscription — re-fetch whenever any meal_log record changes
  useEffect(() => {
    if (!user || localStore.isGuestMode() || !pb.authStore.isValid) return
    const unsub = pb.collection('meal_logs').subscribe('*', () => refetchLogs())
    return () => { unsub.then((fn) => fn()) }
  }, [user, refetchLogs])

  // ---------------------------------------------------------------------------
  // Edit / delete handlers
  // ---------------------------------------------------------------------------

  async function handleDeleteLog(id: string) {
    // Optimistic removal
    setMealLogs((prev) => prev.filter((l) => l.id !== id))
    setConfirmDeleteId(null)
    setOpenMenuId(null)

    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    if (isGuest) {
      const remainingLogs = localStore.getMealLogs().filter((l) => l.id !== id)
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('vibemacros_guest_meal_logs', JSON.stringify(remainingLogs))
      }
      return
    }

    try {
      await pb.collection('meal_logs').delete(id)
    } catch {
      // Server delete failed — revert by re-fetching
      refetchLogs()
    }
  }

  async function handleSaveEdit() {
    if (!editingLog) return
    const log = mealLogs.find((l) => l.id === editingLog.id)
    if (!log) return

    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid

    // Quick-add entries have no food_item relation — only meal_slot can change
    if (!log.food_item) {
      if (isGuest) {
        const logs = localStore.getMealLogs()
        const idx = logs.findIndex((l) => l.id === editingLog.id)
        if (idx >= 0) {
          logs[idx] = { ...logs[idx], meal_slot: editingLog.slot, updated: new Date().toISOString() }
          if (typeof window !== 'undefined') {
            window.localStorage.setItem('vibemacros_guest_meal_logs', JSON.stringify(logs))
          }
        }
        setEditingLog(null)
        setOpenMenuId(null)
        refetchLogs()
        return
      }
      await pb.collection('meal_logs').update(editingLog.id, {
        meal_slot: editingLog.slot,
      })
      setEditingLog(null)
      setOpenMenuId(null)
      refetchLogs()
      return
    }

    // food_item entry — safe to re-scale macros from per-100g ratio
    const amountG = parseFloat(editingLog.amountG)
    if (isNaN(amountG) || amountG <= 0) return
    const scaled: MacroTotals = scaleMacros(logPer100g(log), amountG)

    if (isGuest) {
      const logs = localStore.getMealLogs()
      const idx = logs.findIndex((l) => l.id === editingLog.id)
      if (idx >= 0) {
        logs[idx] = {
          ...logs[idx],
          amount_g: amountG,
          meal_slot: editingLog.slot,
          calories: Math.round(scaled.calories),
          protein_g: Math.round(scaled.protein_g * 10) / 10,
          carbs_g: Math.round(scaled.carbs_g * 10) / 10,
          fat_g: Math.round(scaled.fat_g * 10) / 10,
          updated: new Date().toISOString(),
        }
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('vibemacros_guest_meal_logs', JSON.stringify(logs))
        }
      }
      setEditingLog(null)
      setOpenMenuId(null)
      refetchLogs()
      return
    }

    await pb.collection('meal_logs').update(editingLog.id, {
      amount_g:  amountG,
      meal_slot: editingLog.slot,
      calories:  Math.round(scaled.calories),
      protein_g: Math.round(scaled.protein_g * 10) / 10,
      carbs_g:   Math.round(scaled.carbs_g   * 10) / 10,
      fat_g:     Math.round(scaled.fat_g     * 10) / 10,
    })
    setEditingLog(null)
    setOpenMenuId(null)
    refetchLogs()
  }

  // ---------------------------------------------------------------------------
  // Derived
  // ---------------------------------------------------------------------------

  const macroProgress = (() => {
    if (!activePhase) return null
    const targets  = phaseToTargets(activePhase)
    const dayTarget: MacroTargets = selectDayTargets(targets, isTrainingDay ? 'training' : 'rest')
    return calcMacroProgress(dayTarget, mealLogs)
  })()

  if (authLoading || phaseLoading) {
    return (
      <div
        style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
        className="flex items-center justify-center"
      >
        <div style={{ color: 'var(--text-muted)' }} className="text-sm animate-pulse">
          Loading…
        </div>
      </div>
    )
  }

  if (!user) return null

  const logsBySlot = MEAL_SLOT_ORDER.reduce<Record<string, MealLog[]>>((acc, slot) => {
    const entries = mealLogs.filter((l) => l.meal_slot === slot)
    if (entries.length > 0) acc[slot] = entries
    return acc
  }, {})

  const phaseTypeColour = activePhase
    ? PHASE_TYPE_COLOUR[activePhase.phase_type]
    : 'var(--accent)'

  return (
    <main
      style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
      className="max-w-lg mx-auto px-4 py-6 pb-24"
    >
      {/* ── HEADER ── */}
      <header className="flex items-start justify-between mb-4">
        <div>
          <h1 style={{ color: 'var(--text-primary)' }} className="text-lg font-semibold leading-tight">
            {user.display_name}
          </h1>
          {activePhase && (
            <div className="flex items-center gap-1.5 mt-1">
              <span style={{ color: 'var(--text-muted)' }} className="text-sm">
                {activePhase.name}
              </span>
              <span
                style={{ color: phaseTypeColour, border: `1px solid ${phaseTypeColour}` }}
                className="text-xs font-bold uppercase tracking-widest px-1.5 py-0.5 rounded"
              >
                {activePhase.phase_type}
              </span>
            </div>
          )}
        </div>

        {/* Training / Rest toggle — most prominent interactive element */}
        <button
          onClick={toggleTrainingDay}
          style={
            isTrainingDay
              ? { backgroundColor: 'var(--accent)', color: '#fff' }
              : { backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border)' }
          }
          className="rounded-full px-4 py-2 text-sm font-semibold transition-all shrink-0"
          aria-label={`Day type: ${isTrainingDay ? 'Training' : 'Rest'} — tap to toggle`}
        >
          {isTrainingDay ? 'Training' : 'Rest'}
        </button>
      </header>

      {/* ── DATE NAVIGATION ── */}
      <div
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
        className="rounded-2xl px-4 py-2.5 mb-4 flex items-center justify-between"
      >
        <button
          onClick={() => shiftDate(-1)}
          style={{ color: 'var(--text-primary)', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)' }}
          className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm transition-opacity active:opacity-70"
          aria-label="Previous day"
        >
          &lt;
        </button>

        <div className="flex items-center gap-2">
          <span style={{ color: 'var(--text-primary)' }} className="text-sm font-semibold">
            {formatDisplayDate(selectedDate)}
          </span>
          <span style={{ color: 'var(--text-muted)' }} className="text-xs">
            ({selectedDate})
          </span>
          {!isToday && (
            <button
              onClick={() => setSelectedDate(formatDate(new Date()))}
              style={{ color: 'var(--accent)' }}
              className="text-xs font-semibold ml-1 underline decoration-dotted"
            >
              Today
            </button>
          )}
        </div>

        <button
          onClick={() => shiftDate(1)}
          style={{ color: 'var(--text-primary)', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)' }}
          className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm transition-opacity active:opacity-70"
          aria-label="Next day"
        >
          &gt;
        </button>
      </div>

      {/* ── MACRO CARDS ── */}
      {macroProgress ? (
        <div className="flex flex-col gap-3 mb-4">
          {/* Protein first — primary macro per CLAUDE.md */}
          <MacroCard
            consumed={macroProgress.consumed.protein_g}
            remaining={macroProgress.remaining.protein_g}
            pct={macroProgress.pct_protein}
            unit="g protein"
            prominent
          />
          <MacroCard
            consumed={macroProgress.consumed.calories}
            remaining={macroProgress.remaining.calories}
            pct={macroProgress.pct_calories}
            unit="kcal"
          />
        </div>
      ) : (
        <div
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
          className="rounded-2xl p-5 mb-4 text-sm text-center"
        >
          No active phase — set one up in Settings to see macro targets.
        </div>
      )}

      {/* ── TREND WEIGHT ── */}
      <div
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
        className="rounded-2xl px-5 py-4 mb-4 flex items-center justify-between"
      >
        <div>
          {trendLoading ? (
            <span style={{ color: 'var(--text-muted)' }} className="text-sm animate-pulse">
              Loading trend…
            </span>
          ) : latestTrend ? (
            <>
              <p style={{ color: 'var(--text-primary)' }} className="text-xl font-bold tabular-nums">
                {latestTrend.trend_weight_kg} kg
              </p>
              <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
                Trend weight (yesterday)
                {latestTrend.delta_from_previous !== null && (
                  <span className="ml-2">
                    {latestTrend.delta_from_previous >= 0 ? '▲' : '▼'}{' '}
                    {latestTrend.delta_from_previous >= 0 ? '+' : ''}
                    {latestTrend.delta_from_previous} kg
                  </span>
                )}
              </p>
            </>
          ) : (
            <p style={{ color: 'var(--text-muted)' }} className="text-sm">No weight data yet</p>
          )}
        </div>
        <Link href="/log/weight" style={{ color: 'var(--accent)' }} className="text-sm font-medium shrink-0 ml-4">
          Log today →
        </Link>
      </div>

      {/* ── ACTION BUTTONS ── */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <Link
          href="/log/meal"
          style={{ backgroundColor: 'var(--accent)' }}
          className="rounded-xl py-3.5 text-sm font-semibold text-white text-center transition-opacity active:opacity-80"
        >
          + Log Meal
        </Link>
        <Link
          href="/log/weight"
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--accent)', color: 'var(--accent)' }}
          className="rounded-xl py-3.5 text-sm font-semibold text-center transition-opacity active:opacity-80"
        >
          + Log Weight
        </Link>
      </div>

      {/* ── PARTNER LINK ── */}
      <Link
        href="/partner"
        style={{ color: 'var(--text-muted)' }}
        className="text-sm text-center block mt-2 mb-6"
      >
        👥 Partner Dashboard
      </Link>

      {/* ── MEALS ── */}
      <section>
        <h2
          style={{ color: 'var(--text-muted)' }}
          className="text-xs font-semibold uppercase tracking-widest mb-3"
        >
          {isToday ? "Today's Meals" : `Meals for ${formatDisplayDate(selectedDate)}`}
        </h2>

        {logsLoading ? (
          <p style={{ color: 'var(--text-muted)' }} className="text-sm animate-pulse">
            Loading meals…
          </p>
        ) : Object.keys(logsBySlot).length === 0 ? (
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
            className="rounded-2xl p-5 text-sm text-center"
          >
            {isToday
              ? 'No meals logged yet today — tap + Log Meal to start'
              : `No meals logged for ${formatDisplayDate(selectedDate)}`}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {MEAL_SLOT_ORDER.filter((slot) => logsBySlot[slot]).map((slot) => (
              <div key={slot}>
                <h3
                  style={{ color: 'var(--text-muted)' }}
                  className="text-xs font-semibold uppercase tracking-wider mb-2"
                >
                  {MEAL_SLOT_LABELS[slot]}
                </h3>
                <div
                  style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
                  className="rounded-xl overflow-hidden"
                >
                  {logsBySlot[slot].map((log, idx) => {
                    const isEditing    = editingLog?.id      === log.id
                    const isMenuOpen   = openMenuId          === log.id
                    const isConfirming = confirmDeleteId     === log.id
                    const hasBorder    = idx < logsBySlot[slot].length - 1
                    const dividerStyle = hasBorder ? { borderBottom: '1px solid var(--border)' } : {}

                    // ── EDIT FORM ──
                    if (isEditing) {
                      const amountNum = parseFloat(editingLog!.amountG) || 0
                      const preview: MacroTotals | null =
                        amountNum > 0 ? scaleMacros(logPer100g(log), amountNum) : null

                      return (
                        <div key={log.id} style={dividerStyle} className="px-4 py-3">
                          <p style={{ color: 'var(--text-primary)' }} className="text-sm font-medium mb-3">
                            {getMealDisplayName(log)}
                          </p>
                          <div className="flex gap-2 mb-2">
                            <input
                              type="number"
                              inputMode="decimal"
                              value={editingLog!.amountG}
                              disabled={!log.food_item}
                              onChange={(e) =>
                                setEditingLog((prev) =>
                                  prev ? { ...prev, amountG: e.target.value } : null
                                )
                              }
                              style={{
                                backgroundColor: log.food_item ? 'var(--bg-secondary)' : 'var(--bg-primary)',
                                border: '1px solid var(--border)',
                                color: log.food_item ? 'var(--text-primary)' : 'var(--text-muted)',
                                opacity: log.food_item ? 1 : 0.5,
                              }}
                              className="w-24 rounded-lg px-3 py-1.5 text-sm"
                              placeholder="grams"
                            />
                            <select
                              value={editingLog!.slot}
                              onChange={(e) =>
                                setEditingLog((prev) =>
                                  prev ? { ...prev, slot: e.target.value as MealLog['meal_slot'] } : null
                                )
                              }
                              style={{
                                backgroundColor: 'var(--bg-secondary)',
                                border: '1px solid var(--border)',
                                color: 'var(--text-primary)',
                              }}
                              className="flex-1 rounded-lg px-3 py-1.5 text-sm"
                            >
                              {MEAL_SLOT_ORDER.map((s) => (
                                <option key={s} value={s}>{MEAL_SLOT_LABELS[s]}</option>
                              ))}
                            </select>
                          </div>
                          {!log.food_item && (
                            <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-1 mb-1">
                              Grams cannot be adjusted for quick-add entries.
                              You can change the meal slot below.
                            </p>
                          )}
                          {preview && log.food_item && (
                            <p style={{ color: 'var(--text-muted)' }} className="text-xs mb-2">
                              {Math.round(preview.calories)} kcal · {Math.round(preview.protein_g * 10) / 10}g P
                            </p>
                          )}
                          <div className="flex gap-4 mt-1">
                            <button
                              onClick={handleSaveEdit}
                              style={{ color: 'var(--accent)' }}
                              className="text-sm font-semibold"
                            >
                              Save
                            </button>
                            <button
                              onClick={() => setEditingLog(null)}
                              style={{ color: 'var(--text-muted)' }}
                              className="text-sm"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )
                    }

                    // ── NORMAL ROW ──
                    return (
                      <div key={log.id} style={dividerStyle}>
                        {/* Main row */}
                        <div className="flex items-center px-4 py-3">
                          <div className="min-w-0 flex-1">
                            <p style={{ color: 'var(--text-primary)' }} className="text-sm font-medium truncate">
                              {getMealDisplayName(log)}
                            </p>
                            <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
                              {log.amount_g}g
                            </p>
                          </div>
                          <div className="text-right shrink-0 ml-4">
                            <p style={{ color: 'var(--text-primary)' }} className="text-sm tabular-nums">
                              {log.calories} kcal
                            </p>
                            <p style={{ color: 'var(--accent)' }} className="text-xs font-semibold tabular-nums">
                              {log.protein_g}g P
                            </p>
                          </div>
                          <button
                            onClick={() => {
                              setOpenMenuId(isMenuOpen ? null : log.id)
                              setConfirmDeleteId(null)
                            }}
                            style={{ color: 'var(--text-muted)' }}
                            className="ml-3 text-base shrink-0 leading-none px-1"
                            aria-label="Options"
                          >
                            ···
                          </button>
                        </div>

                        {/* Inline action row */}
                        {isMenuOpen && !isConfirming && (
                          <div
                            style={{ borderTop: '1px solid var(--border)' }}
                            className="flex gap-4 px-4 py-2"
                          >
                            <button
                              onClick={() => {
                                setEditingLog({
                                  id:     log.id,
                                  amountG: String(log.amount_g),
                                  slot:    log.meal_slot,
                                })
                                setOpenMenuId(null)
                              }}
                              style={{ color: 'var(--accent)' }}
                              className="text-sm font-medium"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(log.id)}
                              style={{ color: 'var(--text-primary)' }}
                              className="text-sm font-medium"
                            >
                              Remove
                            </button>
                          </div>
                        )}

                        {/* Delete confirmation row */}
                        {isConfirming && (
                          <div
                            style={{ borderTop: '1px solid var(--border)' }}
                            className="flex items-center gap-3 px-4 py-2"
                          >
                            <p style={{ color: 'var(--text-muted)' }} className="text-xs flex-1">
                              Remove this meal?
                            </p>
                            <button
                              onClick={() => handleDeleteLog(log.id)}
                              style={{ color: 'var(--text-primary)' }}
                              className="text-sm font-medium"
                            >
                              Remove
                            </button>
                            <button
                              onClick={() => { setConfirmDeleteId(null); setOpenMenuId(null) }}
                              style={{ color: 'var(--accent)' }}
                              className="text-sm font-semibold"
                            >
                              Keep
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
