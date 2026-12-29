'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { usePhase } from '@/hooks/usePhase'
import { useWeightTrend } from '@/hooks/useWeightTrend'
import { MacroCard } from '@/components/macro-card'
import { EditTargetsModal } from '@/components/edit-targets-modal'
import {
  pb,
  localStore,
  fetchMealsWithCache,
  createRecordAllowingZeroMacros,
  updateRecordAllowingZeroMacros,
} from '@/lib/pocketbase'
import type { CardioLog, CardioTargetSettings, MealLog, Phase } from '@/lib/pocketbase'
import { getCardioProgress, resolveCardioTarget } from '@/lib/cardio'
import { calcMacroProgress, scaleMacros, selectDayTargets } from '@/lib/macros'
import type { MacroTargets, MacroTotals, PhaseTargets } from '@/lib/macros'
import { copyMealsBetweenDates, getPreviousDateString } from '@/lib/meal-copy'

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

function formatTrendWeightSubtitle(dateStr?: string): string {
  const datePart = (dateStr ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return 'Trend weight'
  }
  const now = new Date()
  if (datePart === formatDate(now)) return 'Trend weight (today)'

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (datePart === formatDate(yesterday)) return 'Trend weight (yesterday)'

  const [y, m, d] = datePart.split('-').map(Number)
  const localDate = new Date(y, m - 1, d)
  if (isNaN(localDate.getTime())) return `Trend weight (${datePart})`

  const label = localDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `Trend weight (last logged ${label})`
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

const CORE_MEAL_SLOTS: MealLog['meal_slot'][] = [
  'breakfast', 'lunch', 'dinner', 'snack',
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
  const {
    activePhase,
    standaloneTargets,
    resolvedTargets,
    isTrainingDay,
    isTogglingTrainingDay,
    trainingDayError,
    toggleTrainingDay,
    isLoading: phaseLoading,
    refreshPhase,
  } = usePhase(selectedDate)
  const { latestTrend, isLoading: trendLoading }                                  = useWeightTrend()

  const [mealLogs,        setMealLogs]        = useState<MealLog[]>([])
  const [usingCachedMeals, setUsingCachedMeals] = useState(false)
  const [cardioLogs,      setCardioLogs]      = useState<CardioLog[]>([])
  const [cardioSettings,  setCardioSettings]  = useState<CardioTargetSettings | null>(null)
  const [cardioListOpen,  setCardioListOpen]  = useState(false)
  const [editingCardioTarget, setEditingCardioTarget] = useState(false)
  const [cardioTargetInput, setCardioTargetInput] = useState('')
  const [logsLoading,     setLogsLoading]     = useState(true)
  const [openMenuId,      setOpenMenuId]      = useState<string | null>(null)
  const [editingLog,      setEditingLog]      = useState<{
    id: string; amountG: string; slot: MealLog['meal_slot']
  } | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [copyStatusMsg,   setCopyStatusMsg]   = useState<string | null>(null)
  const [isCopying,       setIsCopying]       = useState(false)
  const [copyMenuSlot,    setCopyMenuSlot]    = useState<MealLog['meal_slot'] | null>(null)
  const [copyTargetDate,  setCopyTargetDate]  = useState<string>(() => formatDate(new Date()))
  const [targetsModalOpen, setTargetsModalOpen] = useState(false)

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
      setUsingCachedMeals(false)
      setLogsLoading(false)
      return
    }

    const { start, end } = dateRange(selectedDate)
    fetchMealsWithCache(selectedDate, user.id, async () => {
      const result = await pb.collection('meal_logs').getList(1, 200, {
        filter: pb.filter('user = {:userId} && date >= {:start} && date <= {:end}', {
          userId: user.id,
          start,
          end,
        }),
        sort:   'meal_slot,-id',
        expand: 'food_item',
      })
      return result.items as MealLog[]
    })
      .then(({ meals, fromCache }) => {
        setMealLogs(meals)
        setUsingCachedMeals(fromCache)
      })
      .finally(() => setLogsLoading(false))
  }, [user, selectedDate])

  useEffect(() => {
    if (!user) return
    setLogsLoading(true)
    refetchLogs()
  }, [user, refetchLogs])

  // Load cardio logs & standalone cardio settings for selected date and refresh on tab focus
  useEffect(() => {
    const loadCardio = () => {
      setCardioLogs(localStore.getCardioLogsByDate(selectedDate))
      setCardioSettings(localStore.getCardioSettings())
    }
    loadCardio()
    window.addEventListener('focus', loadCardio)
    return () => window.removeEventListener('focus', loadCardio)
  }, [selectedDate, user])

  // Real-time subscription — re-fetch whenever any meal_log record changes
  useEffect(() => {
    if (!user || localStore.isGuestMode() || !pb.authStore.isValid) return
    const unsub = pb.collection('meal_logs').subscribe('*', () => refetchLogs()).catch(() => undefined)
    return () => {
      unsub.then((fn) => { if (fn) fn() }).catch(() => undefined)
    }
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
      localStore.deleteCachedMeal(id, selectedDate, user?.id)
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
      const updated = await pb.collection('meal_logs').update(editingLog.id, {
        meal_slot: editingLog.slot,
      })
      localStore.upsertCachedMeal(
        { ...log, ...(updated as MealLog), meal_slot: editingLog.slot, expand: log.expand },
        user?.id
      )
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

    const updatedFields = {
      amount_g:  amountG,
      meal_slot: editingLog.slot,
      calories:  Math.round(scaled.calories),
      protein_g: Math.round(scaled.protein_g * 10) / 10,
      carbs_g:   Math.round(scaled.carbs_g   * 10) / 10,
      fat_g:     Math.round(scaled.fat_g     * 10) / 10,
    }
    const updated = await updateRecordAllowingZeroMacros<MealLog>('meal_logs', editingLog.id, updatedFields)
    localStore.upsertCachedMeal(
      { ...log, ...updated, ...updatedFields, expand: log.expand },
      user?.id
    )
    setEditingLog(null)
    setOpenMenuId(null)
    refetchLogs()
  }

  // ---------------------------------------------------------------------------
  // Copy Yesterday / Copy Meal Slot handlers
  // ---------------------------------------------------------------------------

  async function handleCopyYesterdayDay() {
    if (!user || isCopying) return
    const prevDate = getPreviousDateString(selectedDate)
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    setIsCopying(true)
    setCopyStatusMsg(null)
    try {
      const { start, end } = dateRange(prevDate)
      const res = await copyMealsBetweenDates({
        sourceDate: prevDate,
        targetDate: selectedDate,
        userId: user.id,
        isGuest,
        activePhaseId: activePhase?.id,
        isTrainingDay,
        fetchSourceMeals: isGuest
          ? undefined
          : async () => {
              const r = await pb.collection('meal_logs').getList(1, 200, {
                filter: pb.filter('user = {:userId} && date >= {:start} && date <= {:end}', {
                  userId: user.id,
                  start,
                  end,
                }),
                sort: 'meal_slot,-id',
                expand: 'food_item',
              })
              return r.items as MealLog[]
            },
        createRemoteMeal: isGuest
          ? undefined
          : async (payload) => createRecordAllowingZeroMacros<MealLog>('meal_logs', payload),
      })

      if (res.copiedCount === 0) {
        setCopyStatusMsg('No meals logged yesterday')
      } else {
        setCopyStatusMsg(
          `Copied ${res.copiedCount} ${res.copiedCount === 1 ? 'item' : 'items'} from yesterday${
            res.usedOfflineFallback ? ' (offline cache)' : ''
          }`
        )
        refetchLogs()
      }
      setTimeout(() => setCopyStatusMsg(null), 3200)
    } catch {
      setCopyStatusMsg('Could not copy meals')
      setTimeout(() => setCopyStatusMsg(null), 3200)
    } finally {
      setIsCopying(false)
    }
  }

  async function handleCopySlotFromYesterday(slot: MealLog['meal_slot']) {
    if (!user || isCopying) return
    const prevDate = getPreviousDateString(selectedDate)
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    setIsCopying(true)
    setCopyStatusMsg(null)
    try {
      const { start, end } = dateRange(prevDate)
      const res = await copyMealsBetweenDates({
        sourceDate: prevDate,
        targetDate: selectedDate,
        userId: user.id,
        isGuest,
        slotFilter: slot,
        targetSlot: slot,
        activePhaseId: activePhase?.id,
        isTrainingDay,
        fetchSourceMeals: isGuest
          ? undefined
          : async () => {
              const r = await pb.collection('meal_logs').getList(1, 200, {
                filter: pb.filter('user = {:userId} && date >= {:start} && date <= {:end}', {
                  userId: user.id,
                  start,
                  end,
                }),
                sort: 'meal_slot,-id',
                expand: 'food_item',
              })
              return r.items as MealLog[]
            },
        createRemoteMeal: isGuest
          ? undefined
          : async (payload) => createRecordAllowingZeroMacros<MealLog>('meal_logs', payload),
      })

      setCopyMenuSlot(null)
      if (res.copiedCount === 0) {
        setCopyStatusMsg(`No ${MEAL_SLOT_LABELS[slot]} logged yesterday`)
      } else {
        setCopyStatusMsg(
          `Copied ${res.copiedCount} ${MEAL_SLOT_LABELS[slot]} ${
            res.copiedCount === 1 ? 'item' : 'items'
          } from yesterday`
        )
        refetchLogs()
      }
      setTimeout(() => setCopyStatusMsg(null), 3200)
    } catch {
      setCopyStatusMsg(`Could not copy ${MEAL_SLOT_LABELS[slot]}`)
      setTimeout(() => setCopyStatusMsg(null), 3200)
    } finally {
      setIsCopying(false)
    }
  }

  async function handleCopySlotToDate(slot: MealLog['meal_slot'], destDate: string) {
    if (!user || isCopying || !/^\d{4}-\d{2}-\d{2}$/.test(destDate)) return
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    setIsCopying(true)
    setCopyStatusMsg(null)
    try {
      const slotEntries = mealLogs.filter((l) => l.meal_slot === slot)
      const res = await copyMealsBetweenDates({
        sourceDate: selectedDate,
        targetDate: destDate,
        userId: user.id,
        isGuest,
        slotFilter: slot,
        targetSlot: slot,
        activePhaseId: activePhase?.id,
        isTrainingDay,
        fetchSourceMeals: isGuest ? undefined : async () => slotEntries,
        createRemoteMeal: isGuest
          ? undefined
          : async (payload) => createRecordAllowingZeroMacros<MealLog>('meal_logs', payload),
      })

      setCopyMenuSlot(null)
      setCopyStatusMsg(
        res.copiedCount === 0
          ? `Nothing in ${MEAL_SLOT_LABELS[slot]} to copy`
          : `Copied ${MEAL_SLOT_LABELS[slot]} (${res.copiedCount}) to ${destDate}`
      )
      if (destDate === selectedDate) refetchLogs()
      setTimeout(() => setCopyStatusMsg(null), 3200)
    } catch {
      setCopyStatusMsg(`Could not copy ${MEAL_SLOT_LABELS[slot]} to ${destDate}`)
      setTimeout(() => setCopyStatusMsg(null), 3200)
    } finally {
      setIsCopying(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Derived
  // ---------------------------------------------------------------------------

  const resolvedCardio = resolveCardioTarget(activePhase, cardioSettings)
  const cardioTarget = resolvedCardio.cardio_target_minutes
  const cardioProgress = getCardioProgress(cardioLogs, cardioTarget)

  function handleSaveQuickCardioTarget() {
    const parsed = parseInt(cardioTargetInput, 10)
    const minutes = isNaN(parsed) || parsed < 0 ? 0 : parsed
    const saved = localStore.saveCardioSettings({ cardio_target_minutes: minutes })
    setCardioSettings(saved)
    setEditingCardioTarget(false)
  }

  function handleDeleteCardioLog(id: string) {
    localStore.deleteCardioLog(id)
    setCardioLogs(localStore.getCardioLogsByDate(selectedDate))
  }

  const macroProgress = (() => {
    if (!resolvedTargets) return null
    const dayTarget: MacroTargets = selectDayTargets(
      resolvedTargets.targets,
      isTrainingDay ? 'training' : 'rest'
    )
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
      className="max-w-lg mx-auto px-4 py-6 pb-32"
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
          type="button"
          onClick={() => { void toggleTrainingDay() }}
          disabled={isTogglingTrainingDay}
          style={
            isTrainingDay
              ? { backgroundColor: 'var(--accent)', color: '#fff' }
              : { backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border)' }
          }
          className="rounded-full px-4 py-2 text-sm font-semibold transition-all shrink-0 disabled:opacity-60"
          aria-pressed={isTrainingDay}
          aria-label={`Day type: ${isTrainingDay ? 'Training' : 'Rest'} — tap to toggle`}
        >
          {isTrainingDay ? 'Training' : 'Rest'}
        </button>
      </header>

      {trainingDayError && (
        <div
          role="alert"
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#EF4444',
          }}
          className="rounded-xl px-3.5 py-2 mb-4 text-xs"
        >
          Could not update day type: {trainingDayError}
        </div>
      )}

      {/* ── DATE NAVIGATION ── */}
      <div className="vm-card px-4 py-2.5 mb-4 flex items-center justify-between">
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
      {targetsModalOpen && (
        <EditTargetsModal
          mode="quick"
          activePhase={activePhase}
          standaloneTargets={standaloneTargets}
          userId={pb.authStore.model?.id || user?.id}
          isGuest={localStore.isGuestMode() || !pb.authStore.isValid}
          highlightDay={isTrainingDay ? 'training' : 'rest'}
          onSaved={(_updated, notice) => {
            void refreshPhase()
            if (notice) {
              setCopyStatusMsg(notice)
              setTimeout(() => setCopyStatusMsg(null), 2600)
            }
          }}
          onClose={() => setTargetsModalOpen(false)}
        />
      )}

      {macroProgress ? (
        <div className="flex flex-col gap-2.5 mb-4">
          <div className="flex items-center justify-between px-0.5">
            <span style={{ color: 'var(--text-muted)' }} className="text-[11px] font-medium uppercase tracking-wider">
              {isTrainingDay ? 'Training day' : 'Rest day'}
              {resolvedTargets?.source === 'standalone' ? ' · Standalone' : ''}
            </span>
            <button
              type="button"
              onClick={() => setTargetsModalOpen(true)}
              style={{ color: 'var(--accent)' }}
              className="text-[11px] font-semibold"
            >
              Edit targets ✎
            </button>
          </div>
          {/* Protein first — primary macro per CLAUDE.md */}
          <MacroCard
            consumed={macroProgress.consumed.protein_g}
            remaining={macroProgress.remaining.protein_g}
            pct={macroProgress.pct_protein}
            unit="g protein"
            prominent
            macroKind="protein"
          />
          <MacroCard
            consumed={macroProgress.consumed.calories}
            remaining={macroProgress.remaining.calories}
            pct={macroProgress.pct_calories}
            unit="kcal"
            macroKind="calories"
          />
        </div>
      ) : (
        <div
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
          className="vm-card p-5 mb-4 text-sm text-center flex flex-col items-center gap-2.5"
        >
          <p>
            No active phase — you can still log meals, weight, and cardio. Set up a{' '}
            <Link href="/phase" style={{ color: 'var(--accent)' }} className="underline decoration-dotted">
              Phase
            </Link>{' '}
            or set quick standalone targets below.
          </p>
          <button
            type="button"
            onClick={() => setTargetsModalOpen(true)}
            style={{
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--accent)',
              color: 'var(--accent)',
            }}
            className="rounded-lg px-3.5 py-1.5 text-xs font-semibold"
          >
            Set Daily Targets
          </button>
        </div>
      )}

      {/* ── TREND WEIGHT ── */}
      <div className="vm-card px-5 py-4 mb-4 flex items-center justify-between">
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
                {formatTrendWeightSubtitle(latestTrend.date)}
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

      {/* ── CARDIO PROGRESS ── */}
      <div className="vm-card px-4 py-3.5 mb-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p style={{ color: 'var(--text-muted)' }} className="text-xs font-medium">
              Cardio
            </p>
            {cardioTarget > 0 ? (
              <div className="flex items-baseline gap-2 mt-0.5 flex-wrap">
                <p style={{ color: 'var(--text-primary)' }} className="text-base font-bold tabular-nums">
                  {cardioProgress.achieved_minutes} / {cardioTarget} min
                </p>
                <span style={{ color: 'var(--accent)' }} className="text-xs font-semibold tabular-nums">
                  {cardioProgress.pct}%
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCardioTargetInput(String(cardioTarget))
                    setEditingCardioTarget((open) => !open)
                  }}
                  style={{ color: 'var(--text-muted)' }}
                  className="text-[11px] underline decoration-dotted"
                >
                  Edit target
                </button>
              </div>
            ) : (
              <div className="mt-0.5">
                <p style={{ color: 'var(--text-primary)' }} className="text-base font-bold tabular-nums">
                  {cardioProgress.achieved_minutes} min
                </p>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
                  Set a target in{' '}
                  <Link href="/settings" style={{ color: 'var(--accent)' }} className="underline decoration-dotted">
                    Settings
                  </Link>
                  {' · '}
                  <button
                    type="button"
                    onClick={() => {
                      setCardioTargetInput('')
                      setEditingCardioTarget((open) => !open)
                    }}
                    style={{ color: 'var(--accent)' }}
                    className="underline decoration-dotted"
                  >
                    Quick set
                  </button>
                </p>
              </div>
            )}
          </div>
          <Link
            href={`/log/cardio?date=${selectedDate}`}
            style={{ color: 'var(--accent)' }}
            className="text-sm font-medium shrink-0"
          >
            + Log cardio →
          </Link>
        </div>

        {editingCardioTarget && (
          <div
            style={{ borderTop: '1px solid var(--border)' }}
            className="flex items-center gap-2 mt-3 pt-3"
          >
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={cardioTargetInput}
              onChange={(e) => setCardioTargetInput(e.target.value)}
              placeholder="Minutes / day"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="flex-1 min-w-0 rounded-lg px-3 py-1.5 text-sm outline-none tabular-nums"
            />
            <button
              type="button"
              onClick={handleSaveQuickCardioTarget}
              style={{ backgroundColor: 'var(--accent)' }}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white shrink-0"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditingCardioTarget(false)}
              style={{ color: 'var(--text-muted)' }}
              className="rounded-lg px-2 py-1.5 text-xs shrink-0"
            >
              Cancel
            </button>
          </div>
        )}

        {cardioTarget > 0 && (
          <div
            style={{ backgroundColor: 'var(--bg-secondary)' }}
            className="h-1.5 rounded-full w-full overflow-hidden mt-2.5"
          >
            <div
              style={{
                backgroundColor: 'var(--accent)',
                width: `${Math.min(cardioProgress.pct, 100)}%`,
                transition: 'width 0.3s ease',
              }}
              className="h-full rounded-full"
            />
          </div>
        )}

        {cardioLogs.length > 0 && (
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => setCardioListOpen((open) => !open)}
              style={{ color: 'var(--text-muted)' }}
              className="text-xs font-medium"
            >
              {cardioListOpen ? '▾' : '▸'} Sessions ({cardioLogs.length})
            </button>

            {cardioListOpen && (
              <div
                style={{ borderTop: '1px solid var(--border)' }}
                className="mt-2 pt-2 flex flex-col gap-2"
              >
                {cardioLogs.map((log) => (
                  <div key={log.id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <p style={{ color: 'var(--text-primary)' }} className="font-medium tabular-nums">
                        {log.duration_minutes} min · {log.speed_kph} km/h · {log.incline_pct}%
                        {log.calories != null ? ` · ${log.calories} kcal` : ''}
                      </p>
                      {log.notes && (
                        <p style={{ color: 'var(--text-muted)' }} className="truncate">
                          {log.notes}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Link
                        href={`/log/cardio?date=${selectedDate}&edit=${log.id}`}
                        style={{ color: 'var(--accent)' }}
                        className="font-medium"
                      >
                        Edit
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleDeleteCardioLog(log.id)}
                        style={{ color: 'var(--text-muted)' }}
                        className="font-medium"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── ACTION BUTTONS ── */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <Link
          href={`/log/meal?date=${selectedDate}`}
          style={{ backgroundColor: 'var(--accent)' }}
          className="vm-btn py-3.5 text-sm font-semibold text-white text-center transition-opacity active:opacity-80"
        >
          + Log Meal
        </Link>
        <Link
          href="/log/weight"
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--accent)', color: 'var(--accent)' }}
          className="vm-btn py-3.5 text-sm font-semibold text-center transition-opacity active:opacity-80"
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
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2
            style={{ color: 'var(--text-muted)' }}
            className="text-xs font-semibold uppercase tracking-widest"
          >
            {isToday ? "Today's Meals" : `Meals for ${formatDisplayDate(selectedDate)}`}
          </h2>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyYesterdayDay}
              disabled={isCopying}
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border)',
                color: 'var(--accent)',
              }}
              className="text-[11px] font-semibold rounded-full px-2.5 py-1 transition-opacity active:opacity-75 disabled:opacity-50"
            >
              {isCopying ? 'Copying…' : 'Copy Yesterday'}
            </button>
          </div>
        </div>

        {(usingCachedMeals || copyStatusMsg) && (
          <div className="flex flex-wrap gap-2 mb-3">
            {usingCachedMeals && (
              <span
                style={{
                  color: 'var(--text-muted)',
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                }}
                className="text-[11px] rounded-full px-2.5 py-0.5"
              >
                Offline · showing cached meals
              </span>
            )}
            {copyStatusMsg && (
              <span
                style={{
                  color: 'var(--accent)',
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                }}
                className="text-[11px] font-medium rounded-full px-2.5 py-0.5"
              >
                {copyStatusMsg}
              </span>
            )}
          </div>
        )}

        {logsLoading ? (
          <p style={{ color: 'var(--text-muted)' }} className="text-sm animate-pulse">
            Loading meals…
          </p>
        ) : (
          <div className="flex flex-col gap-3.5">
            {MEAL_SLOT_ORDER.filter(
              (slot) => CORE_MEAL_SLOTS.includes(slot) || Boolean(logsBySlot[slot])
            ).map((slot) => {
              const slotLogs = logsBySlot[slot] ?? []
              const slotCal = Math.round(slotLogs.reduce((s, l) => s + (l.calories ?? 0), 0))
              const slotProt = Math.round(slotLogs.reduce((s, l) => s + (l.protein_g ?? 0), 0) * 10) / 10
              const isCopyMenuOpen = copyMenuSlot === slot

              return (
                <div key={slot}>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <h3
                        style={{ color: 'var(--text-muted)' }}
                        className="text-xs font-semibold uppercase tracking-wider"
                      >
                        {MEAL_SLOT_LABELS[slot]}
                      </h3>
                      {slotLogs.length > 0 && (
                        <span
                          style={{ color: 'var(--text-muted)' }}
                          className="text-[11px] tabular-nums"
                        >
                          {slotCal} kcal · {slotProt}g P
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setCopyMenuSlot(isCopyMenuOpen ? null : slot)
                          setCopyTargetDate(selectedDate)
                        }}
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-muted)',
                        }}
                        className="rounded-lg px-2 py-1 text-[11px] font-medium"
                        aria-label={`Copy ${MEAL_SLOT_LABELS[slot]}`}
                      >
                        Copy
                      </button>
                      <Link
                        href={`/log/meal?slot=${slot}&date=${selectedDate}`}
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          border: '1px solid var(--border)',
                          color: 'var(--accent)',
                        }}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-base font-bold leading-none active:opacity-75"
                        aria-label={`Add food to ${MEAL_SLOT_LABELS[slot]}`}
                      >
                        +
                      </Link>
                    </div>
                  </div>

                  {/* Per-slot Copy popover */}
                  {isCopyMenuOpen && (
                    <div
                      style={{
                        backgroundColor: 'var(--bg-secondary)',
                        border: '1px solid var(--border)',
                      }}
                      className="rounded-xl p-3 mb-2 flex flex-col gap-2"
                    >
                      <button
                        type="button"
                        disabled={isCopying}
                        onClick={() => handleCopySlotFromYesterday(slot)}
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          border: '1px solid var(--border)',
                          color: 'var(--accent)',
                        }}
                        className="w-full rounded-lg py-2 text-xs font-semibold"
                      >
                        Copy yesterday&apos;s {MEAL_SLOT_LABELS[slot]} here
                      </button>
                      {slotLogs.length > 0 && (
                        <div className="flex items-center gap-2">
                          <input
                            type="date"
                            value={copyTargetDate}
                            onChange={(e) => setCopyTargetDate(e.target.value)}
                            style={{
                              backgroundColor: 'var(--bg-card)',
                              border: '1px solid var(--border)',
                              color: 'var(--text-primary)',
                            }}
                            className="flex-1 rounded-lg px-2.5 py-1.5 text-xs outline-none"
                          />
                          <button
                            type="button"
                            disabled={isCopying}
                            onClick={() => handleCopySlotToDate(slot, copyTargetDate)}
                            style={{ backgroundColor: 'var(--accent)' }}
                            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white shrink-0"
                          >
                            Copy to Date
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {slotLogs.length === 0 ? (
                    <Link
                      href={`/log/meal?slot=${slot}&date=${selectedDate}`}
                      style={{
                        borderColor: 'var(--border)',
                        color: 'var(--text-muted)',
                      }}
                      className="block rounded-xl border border-dashed px-3.5 py-2 text-xs transition-opacity active:opacity-70"
                    >
                      + Add {MEAL_SLOT_LABELS[slot].toLowerCase()}
                    </Link>
                  ) : (
                    <div className="vm-card overflow-hidden">
                      {slotLogs.map((log, idx) => {
                        const isEditing    = editingLog?.id      === log.id
                        const isMenuOpen   = openMenuId          === log.id
                        const isConfirming = confirmDeleteId     === log.id
                        const hasBorder    = idx < slotLogs.length - 1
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
                                  step="0.1"
                                  min="0"
                                  autoFocus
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
                                  className="w-24 rounded-lg px-3 py-1.5 text-sm tabular-nums"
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
                                <p style={{ color: 'var(--text-muted)' }} className="text-xs mb-2 tabular-nums">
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

                        // ── NORMAL ROW (with 1-tap gram quick-edit) ──
                        return (
                          <div key={log.id} style={dividerStyle}>
                            <div className="flex items-center px-4 py-3">
                              <div className="min-w-0 flex-1">
                                <p style={{ color: 'var(--text-primary)' }} className="text-sm font-medium truncate">
                                  {getMealDisplayName(log)}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingLog({
                                      id: log.id,
                                      amountG: String(log.amount_g),
                                      slot: log.meal_slot,
                                    })
                                    setOpenMenuId(null)
                                    setConfirmDeleteId(null)
                                  }}
                                  style={{ color: 'var(--text-muted)' }}
                                  className="text-xs mt-0.5 tabular-nums underline decoration-dotted hover:opacity-80"
                                  aria-label={`Quick edit grams for ${getMealDisplayName(log)}`}
                                >
                                  {log.amount_g}g ✎
                                </button>
                              </div>
                              <div className="text-right shrink-0 ml-4">
                                <p style={{ color: 'var(--text-primary)' }} className="text-sm tabular-nums">
                                  {log.calories} kcal
                                </p>
                                <p style={{ color: 'var(--macro-protein)' }} className="text-xs font-semibold tabular-nums">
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
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </main>
  )
}
