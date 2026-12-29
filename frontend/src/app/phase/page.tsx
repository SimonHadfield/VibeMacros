'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { useWeightTrend } from '@/hooks/useWeightTrend'
import { pb, formatWeightLogPayload, formatPhasePayload, localStore, GUEST_USER_ID } from '@/lib/pocketbase'
import type { Phase, WeightLog } from '@/lib/pocketbase'
import { calcProteinGoal } from '@/lib/macros'
import { calculateEMASeries as calcEMA } from '@/lib/ema'
import type { WeightEntry } from '@/lib/ema'
import { ErrorBoundary } from '@/components/error-boundary'
import { WeightChart } from '@/components/weight-chart'
import {
  calculateBaselineTDEE,
  calculateTargetCaloriesFromRate,
  calculateMacrosFromPercentages,
  validateMacroCalories,
  MACRO_PRESETS,
  type BaselineDemographics,
  type GoalRateKgPerWeek,
} from '@/lib/expenditure'
import { calculateTreadmillCalories } from '@/lib/cardio'
import {
  getCachedActivePhase,
  mergePhaseWithLocalExtras,
  notifyTargetsUpdated,
  savePhaseLocalExtras,
  setCachedActivePhase,
} from '@/lib/targets'
import { EditTargetsModal } from '@/components/edit-targets-modal'

const PHASE_TYPE_OPTIONS: { value: Phase['phase_type']; label: string }[] = [
  { value: 'bulk',        label: 'Bulk' },
  { value: 'cut',         label: 'Cut' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'recomp',      label: 'Recomp' },
]

const PHASE_TYPE_CLASSES: Record<Phase['phase_type'], string> = {
  bulk:        'text-blue-400 border-blue-400',
  cut:         'text-amber-400 border-amber-400',
  maintenance: 'text-green-400 border-green-400',
  recomp:      'text-violet-400 border-violet-400',
}

function todayDateString(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function parseLocalDateMs(dateStr: string): number {
  const part = dateStr.slice(0, 10)
  const [y, m, d] = part.split('-').map(Number)
  if (!y || !m || !d) return NaN
  return new Date(y, m - 1, d).getTime()
}

function calcDaysBetween(startStr: string, endStr: string): number {
  const startMs = parseLocalDateMs(startStr)
  const endMs = parseLocalDateMs(endStr)
  if (isNaN(startMs) || isNaN(endMs)) return 0
  return Math.round((endMs - startMs) / 86400000)
}

function parseNum(s: string): number { return parseFloat(s) }
function parseOpt(s: string): number | undefined {
  const t = s.trim()
  return t === '' ? undefined : parseFloat(t)
}

interface PhaseForm {
  name: string
  phase_type: Phase['phase_type']
  start_date: string
  goal_weight_kg: string
  separate_rest_targets: boolean
  train_calories: string
  train_protein_g: string
  train_carbs_g: string
  train_fat_g: string
  rest_calories: string
  rest_protein_g: string
  rest_carbs_g: string
  rest_fat_g: string
  start_weight_kg: string
  start_bf_pct: string
  start_waist_cm: string
  start_muscle_kg: string
  cardio_target_minutes: string
  cardio_default_speed_kph: string
  cardio_default_incline_pct: string
}

interface CompleteForm {
  end_weight_kg: string
  end_bf_pct: string
  end_waist_cm: string
  end_muscle_kg: string
}

type View = 'loading' | 'no-phase' | 'new-form' | 'active' | 'completing' | 'history'

function emptyPhaseForm(): PhaseForm {
  return {
    name: '',
    phase_type: 'bulk',
    start_date: todayDateString(),
    goal_weight_kg: '',
    separate_rest_targets: false,
    train_calories: '', train_protein_g: '', train_carbs_g: '', train_fat_g: '',
    rest_calories:  '', rest_protein_g:  '', rest_carbs_g:  '', rest_fat_g:  '',
    start_weight_kg: '', start_bf_pct: '', start_waist_cm: '', start_muscle_kg: '',
    cardio_target_minutes: '', cardio_default_speed_kph: '', cardio_default_incline_pct: '0',
  }
}

function PhasePageContent() {
  const router = useRouter()
  const { user } = useAuth()
  const { weightLogs, latestTrend } = useWeightTrend()

  const [view, setView] = useState<View>('loading')
  const [activePhase, setActivePhase] = useState<Phase | null>(null)
  const [historyPhases, setHistoryPhases] = useState<Phase[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)

  // Smart Macro Target Calculator States
  const [calculatorOpen, setCalculatorOpen] = useState(false)
  const [calcGender, setCalcGender] = useState<'male' | 'female'>('male')
  const [calcHeightCm, setCalcHeightCm] = useState('178')
  const [calcWeightKg, setCalcWeightKg] = useState('80')
  const [calcBfPct, setCalcBfPct] = useState('')
  const [calcRate, setCalcRate] = useState<GoalRateKgPerWeek>(-0.5)
  const [calcPreset, setCalcPreset] = useState<'high_protein' | 'balanced' | 'low_carb'>('high_protein')

  const [phaseForm, setPhaseForm] = useState<PhaseForm>(emptyPhaseForm())

  const cardioKcal = (() => {
    const weight = latestTrend?.trend_weight_kg ?? parseOpt(phaseForm.start_weight_kg)
    const minutes = parseOpt(phaseForm.cardio_target_minutes)
    const speed = parseOpt(phaseForm.cardio_default_speed_kph)
    const incline = parseOpt(phaseForm.cardio_default_incline_pct)
    if (weight === undefined || minutes === undefined || speed === undefined || incline === undefined) {
      return null
    }
    return calculateTreadmillCalories(weight, speed, incline, minutes)
  })()
  const [completeForm, setCompleteForm] = useState<CompleteForm>({
    end_weight_kg: '', end_bf_pct: '', end_waist_cm: '', end_muscle_kg: '',
  })

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [editNotice, setEditNotice] = useState<string | null>(null)
  const [pendingOpenEdit, setPendingOpenEdit] = useState(false)

  // Check ?edit=1 from Dashboard/Settings deep link (static export safe)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    if (params.get('edit') === '1') {
      setPendingOpenEdit(true)
    }
  }, [])

  // Sync initial calculator values from user profile & latest trend weight
  useEffect(() => {
    if (user?.sex) setCalcGender(user.sex)
    if (user?.height_cm) setCalcHeightCm(String(user.height_cm))
    if (latestTrend?.trend_weight_kg) setCalcWeightKg(String(latestTrend.trend_weight_kg))
  }, [user, latestTrend])

  const loadPhase = useCallback(async () => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const userId = pb.authStore.model?.id || user?.id

    if (!isGuest && !userId) {
      setView('no-phase')
      return
    }
    setView('loading')
    try {
      if (isGuest) {
        const guestPhases = localStore.getPhases()
        const rawActive = guestPhases.find((p) => p.status === 'active') || null
        const active = rawActive ? mergePhaseWithLocalExtras(rawActive) : null
        setActivePhase(active)
        setCachedActivePhase(active, GUEST_USER_ID)
        setView(active ? 'active' : 'no-phase')
        return
      }

      const result = await pb.collection('phases').getList(1, 1, {
        filter: pb.filter('user = {:userId} && status = {:status}', { userId, status: 'active' }),
        sort: '-start_date',
      })
      if (result.items.length > 0) {
        const merged = mergePhaseWithLocalExtras(result.items[0] as Phase)
        setActivePhase(merged)
        setCachedActivePhase(merged, userId)
        setView('active')
      } else {
        setActivePhase(null)
        setCachedActivePhase(null, userId)
        setView('no-phase')
      }
    } catch {
      const cached = getCachedActivePhase(userId)
      if (cached) {
        setActivePhase(cached)
        setView('active')
      } else {
        setView('no-phase')
      }
    }
  }, [user])

  useEffect(() => {
    loadPhase()
  }, [loadPhase])

  useEffect(() => {
    if (pendingOpenEdit && view === 'active' && activePhase) {
      setEditModalOpen(true)
      setPendingOpenEdit(false)
    }
  }, [pendingOpenEdit, view, activePhase])

  const proteinHint =
    user && latestTrend
      ? calcProteinGoal(
          latestTrend.trend_weight_kg,
          user.protein_goal_method || 'g_per_kg',
          user.protein_goal_value || 2.2
        )
      : null

  // ── New Phase submit ──
  const handleCreatePhase = async () => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const userId = pb.authStore.model?.id || user?.id || (isGuest ? GUEST_USER_ID : undefined)
    if (!isGuest && (!userId || !pb.authStore.isValid)) {
      setError('Session expired. Please log in again.')
      return
    }
    const f = phaseForm
    if (!f.name.trim()) { setError('Phase name is required'); return }
    if (!f.train_calories || !f.train_protein_g) {
      setError('Calorie and protein targets are required')
      return
    }
    if (f.separate_rest_targets && (!f.rest_calories || !f.rest_protein_g)) {
      setError('Rest day calorie and protein targets are required when separate rest targets are enabled')
      return
    }
    setIsSubmitting(true)
    setError(null)
    try {
      const restCal = f.separate_rest_targets ? parseNum(f.rest_calories) : parseNum(f.train_calories)
      const restProt = f.separate_rest_targets ? parseNum(f.rest_protein_g) : parseNum(f.train_protein_g)
      const tc = parseOpt(f.train_carbs_g)
      const tf = parseOpt(f.train_fat_g)
      const rc = f.separate_rest_targets ? parseOpt(f.rest_carbs_g) : tc
      const rf = f.separate_rest_targets ? parseOpt(f.rest_fat_g) : tf
      const rawIncline = parseOpt(f.cardio_default_incline_pct)
      const cardioIncline = rawIncline === 0 || rawIncline === 5 || rawIncline === 10 ? rawIncline : undefined

      if (isGuest) {
        const guestPhase: Phase = {
          id: `guest-phase-${Date.now()}`,
          collectionId: 'phases',
          collectionName: 'phases',
          created: new Date().toISOString(),
          updated: new Date().toISOString(),
          user: GUEST_USER_ID,
          name: f.name.trim(),
          phase_type: f.phase_type,
          status: 'active',
          start_date: `${f.start_date} 00:00:00`,
          goal_weight_kg: parseOpt(f.goal_weight_kg),
          train_calories: parseNum(f.train_calories),
          train_protein_g: parseNum(f.train_protein_g),
          train_carbs_g: tc,
          train_fat_g: tf,
          rest_calories: restCal,
          rest_protein_g: restProt,
          rest_carbs_g: rc,
          rest_fat_g: rf,
          start_weight_kg: parseOpt(f.start_weight_kg),
          start_bf_pct: parseOpt(f.start_bf_pct),
          start_waist_cm: parseOpt(f.start_waist_cm),
          start_muscle_kg: parseOpt(f.start_muscle_kg),
          cardio_target_minutes: parseOpt(f.cardio_target_minutes),
          cardio_default_speed_kph: parseOpt(f.cardio_default_speed_kph),
          cardio_default_incline_pct: cardioIncline,
        }
        localStore.savePhase(guestPhase)
        savePhaseLocalExtras(guestPhase.id, {
          goal_weight_kg: guestPhase.goal_weight_kg,
          cardio_target_minutes: guestPhase.cardio_target_minutes,
          cardio_default_speed_kph: guestPhase.cardio_default_speed_kph,
          cardio_default_incline_pct: cardioIncline,
        })
        setCachedActivePhase(guestPhase, GUEST_USER_ID)
        notifyTargetsUpdated()
        router.push('/dashboard')
        return
      }

      const payload = formatPhasePayload({
        user: userId,
        name: f.name,
        phase_type: f.phase_type,
        status: 'active',
        start_date: `${f.start_date} 00:00:00`,
        goal_weight_kg: parseOpt(f.goal_weight_kg),
        train_calories: parseNum(f.train_calories),
        train_protein_g: parseNum(f.train_protein_g),
        train_carbs_g: tc,
        train_fat_g: tf,
        rest_calories: restCal,
        rest_protein_g: restProt,
        rest_carbs_g: rc,
        rest_fat_g: rf,
        start_weight_kg: parseOpt(f.start_weight_kg),
        start_bf_pct: parseOpt(f.start_bf_pct),
        start_waist_cm: parseOpt(f.start_waist_cm),
        start_muscle_kg: parseOpt(f.start_muscle_kg),
        cardio_target_minutes: parseOpt(f.cardio_target_minutes),
        cardio_default_speed_kph: parseOpt(f.cardio_default_speed_kph),
        cardio_default_incline_pct: cardioIncline,
      })

      const createdPhase = (await pb.collection('phases').create(payload)) as Phase
      savePhaseLocalExtras(createdPhase.id, {
        goal_weight_kg: parseOpt(f.goal_weight_kg),
        cardio_target_minutes: parseOpt(f.cardio_target_minutes),
        cardio_default_speed_kph: parseOpt(f.cardio_default_speed_kph),
        cardio_default_incline_pct: cardioIncline,
      })
      setCachedActivePhase(mergePhaseWithLocalExtras(createdPhase), userId)
      notifyTargetsUpdated()
      router.push('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create phase')
    } finally {
      setIsSubmitting(false)
    }
  }

  // ── Complete Phase submit ──
  const handleCompletePhase = async () => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const userId = pb.authStore.model?.id || user?.id || (isGuest ? GUEST_USER_ID : undefined)
    if (!isGuest && (!userId || !pb.authStore.isValid || !activePhase)) {
      setError('Session expired. Please log in again.')
      return
    }
    if (!activePhase) return

    setIsSubmitting(true)
    setError(null)
    try {
      const today = todayDateString()

      if (isGuest) {
        activePhase.status = 'completed'
        activePhase.end_date = `${today} 00:00:00`
        localStore.savePhase(activePhase)
        setCachedActivePhase(null, GUEST_USER_ID)
        notifyTargetsUpdated()
        router.push('/dashboard')
        return
      }

      await pb.collection('phases').update(activePhase.id, {
        status: 'completed',
        end_date: `${today} 00:00:00`,
      })
      setCachedActivePhase(null, userId)
      notifyTargetsUpdated()

      // Optionally log end body composition as a weight entry
      const endWeight = parseOpt(completeForm.end_weight_kg)
      if (endWeight !== undefined) {
        const logsResult = await pb.collection('weight_logs').getList(1, 30, {
          filter: pb.filter('user = {:userId}', { userId }),
          sort: '-date',
        })
        const historical = (logsResult.items as WeightLog[])
          .reverse()
          .filter((l) => !l.date.startsWith(today))
        const entries: WeightEntry[] = historical.map((l) => ({
          date: l.date,
          weight_kg: l.weight_kg,
          is_cycle_day1: l.is_cycle_day1,
        }))
        entries.push({ date: `${today} 00:00:00`, weight_kg: endWeight })
        const series = calcEMA(entries, user?.ema_span_default ?? 7, user?.cycle_tracking_enabled ?? false)
        const trend = series[series.length - 1]

        const weightPayload = formatWeightLogPayload({
          user: userId,
          date: `${today} 00:00:00`,
          weight_kg: endWeight,
          trend_weight_kg: trend.trend_weight_kg,
          ema_span_used: trend.ema_span_used,
          bf_pct: parseOpt(completeForm.end_bf_pct),
          waist_cm: parseOpt(completeForm.end_waist_cm),
          muscle_kg: parseOpt(completeForm.end_muscle_kg),
        })

        try {
          const existing = await pb.collection('weight_logs').getFirstListItem(
            pb.filter('user = {:userId} && date >= {:startDate} && date <= {:endDate}', {
              userId,
              startDate: `${today} 00:00:00`,
              endDate: `${today} 23:59:59`,
            })
          )
          await pb.collection('weight_logs').update(existing.id, weightPayload)
        } catch {
          await pb.collection('weight_logs').create(weightPayload)
        }
      }

      router.push('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete phase')
    } finally {
      setIsSubmitting(false)
    }
  }

  // ── View History ──
  const loadHistory = async () => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const userId = pb.authStore.model?.id || user?.id
    if (!isGuest && (!userId || !pb.authStore.isValid)) {
      setView('history')
      return
    }
    setHistoryLoading(true)
    try {
      if (isGuest) {
        const completed = localStore
          .getPhases()
          .filter((p) => p.status === 'completed' || p.status === 'archived')
        setHistoryPhases(completed)
        return
      }

      const result = await pb.collection('phases').getList(1, 50, {
        filter: pb.filter('user = {:userId} && (status = "completed" || status = "archived")', { userId }),
        sort: '-start_date',
      })
      setHistoryPhases(result.items as Phase[])
    } catch {
      // show empty list
    } finally {
      setHistoryLoading(false)
      setView('history')
    }
  }

  // ── Form field helper ──
  function fieldProps(label: string, value: string, setter: (v: string) => void, required = false, hint?: string, step?: number) {
    return (
      <div key={label} className="flex flex-col gap-1.5">
        <label style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-medium">
          {label}{required && <span style={{ color: 'var(--text-muted)' }}> *</span>}
          {hint && (
            <span style={{ color: 'var(--text-muted)' }} className="ml-2 normal-case tracking-normal">
              {hint}
            </span>
          )}
        </label>
        <input
          type="number"
          inputMode="decimal"
          step={step}
          value={value}
          onChange={(e) => setter(e.target.value)}
          style={{
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          className="rounded-lg px-4 py-3 text-sm outline-none"
        />
      </div>
    )
  }

  const daysActive = activePhase
    ? Math.max(0, calcDaysBetween(activePhase.start_date, todayDateString()))
    : 0

  return (
    <main
      style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
      className="max-w-lg mx-auto px-4 py-6 pb-32"
    >
      <div className="mb-6">
        {view === 'history' || view === 'new-form' || view === 'completing' ? (
          <button
            type="button"
            onClick={() => setView(activePhase ? 'active' : 'no-phase')}
            style={{ color: 'var(--text-muted)' }}
            className="text-sm"
          >
            ← Back
          </button>
        ) : (
          <Link href="/dashboard" style={{ color: 'var(--text-muted)' }} className="text-sm">
            ← Back
          </Link>
        )}
      </div>

      <h1 style={{ color: 'var(--text-primary)' }} className="text-xl font-bold mb-6">
        Phase
      </h1>

      {error && (
        <p
          style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-card)' }}
          className="text-sm rounded-xl px-4 py-3 mb-4"
        >
          {error}
        </p>
      )}

      {/* ── LOADING ── */}
      {view === 'loading' && (
        <p style={{ color: 'var(--text-muted)' }} className="text-sm animate-pulse">
          Loading…
        </p>
      )}

      {/* ── NO ACTIVE PHASE ── */}
      {view === 'no-phase' && (
        <div className="flex flex-col items-center gap-4">
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)',
            }}
            className="w-full rounded-2xl p-6 text-sm text-center"
          >
            No active phase
          </div>
          <button
            onClick={() => { setPhaseForm(emptyPhaseForm()); setView('new-form') }}
            style={{ backgroundColor: 'var(--accent)' }}
            className="w-full rounded-xl py-4 text-sm font-semibold text-white"
          >
            Start New Phase
          </button>
        </div>
      )}

      {/* ── NEW PHASE FORM ── */}
      {view === 'new-form' && (
        <div className="flex flex-col gap-5">
          {/* Name */}
          <div className="flex flex-col gap-1.5">
            <label style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-medium">
              Phase Name *
            </label>
            <input
              type="text"
              value={phaseForm.name}
              onChange={(e) => setPhaseForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Winter Bulk 2026"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="rounded-lg px-4 py-3 text-sm outline-none"
            />
          </div>

          {/* Phase type */}
          <div className="flex flex-col gap-1.5">
            <label style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-medium">
              Phase Type *
            </label>
            <div className="grid grid-cols-2 gap-2">
              {PHASE_TYPE_OPTIONS.map(({ value: v, label }) => (
                <button
                  key={v}
                  onClick={() => setPhaseForm((f) => ({ ...f, phase_type: v }))}
                  style={
                    phaseForm.phase_type === v
                      ? { backgroundColor: 'var(--accent)', color: '#fff' }
                      : { backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-muted)' }
                  }
                  className="rounded-lg py-2.5 text-sm font-medium"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Start date */}
          <div className="flex flex-col gap-1.5">
            <label style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-medium">
              Start Date *
            </label>
            <input
              type="date"
              value={phaseForm.start_date}
              onChange={(e) => setPhaseForm((f) => ({ ...f, start_date: e.target.value }))}
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="rounded-lg px-4 py-3 text-sm outline-none"
            />
          </div>

          {/* Goal Weight (optional target) */}
          <div className="flex flex-col gap-1.5">
            <label style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-medium">
              Target Goal Weight (kg)
            </label>
            <input
              type="number"
              inputMode="decimal"
              value={phaseForm.goal_weight_kg}
              onChange={(e) => setPhaseForm((f) => ({ ...f, goal_weight_kg: e.target.value }))}
              placeholder="e.g. 75.0"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="rounded-lg px-4 py-3 text-sm outline-none"
            />
          </div>

          {/* Smart Macro Target Calculator Accordion */}
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="rounded-2xl p-4 sm:p-5 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <p style={{ color: 'var(--text-primary)' }} className="text-sm font-semibold">
                  🪄 Smart Macro Calculator
                </p>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs">
                  Demographic TDEE baseline & deficit/surplus presets
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCalculatorOpen(!calculatorOpen)}
                style={{ color: 'var(--accent)' }}
                className="text-xs font-semibold py-1 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)]"
              >
                {calculatorOpen ? 'Hide' : 'Calculate'}
              </button>
            </div>

            {calculatorOpen && (
              <div className="flex flex-col gap-4 pt-2 border-t border-[var(--border)] mt-1">
                {/* Gender & Demographics */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="flex flex-col gap-1">
                    <label style={{ color: 'var(--text-muted)' }} className="text-[11px] uppercase tracking-wider">
                      Gender
                    </label>
                    <select
                      value={calcGender}
                      onChange={(e) => setCalcGender(e.target.value as 'male' | 'female')}
                      style={{
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border)',
                      }}
                      className="rounded-lg px-2.5 py-2 text-xs outline-none"
                    >
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label style={{ color: 'var(--text-muted)' }} className="text-[11px] uppercase tracking-wider">
                      Height (cm)
                    </label>
                    <input
                      type="number"
                      value={calcHeightCm}
                      onChange={(e) => setCalcHeightCm(e.target.value)}
                      style={{
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border)',
                      }}
                      className="rounded-lg px-2.5 py-2 text-xs outline-none"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label style={{ color: 'var(--text-muted)' }} className="text-[11px] uppercase tracking-wider">
                      Weight (kg)
                    </label>
                    <input
                      type="number"
                      value={calcWeightKg}
                      onChange={(e) => setCalcWeightKg(e.target.value)}
                      style={{
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border)',
                      }}
                      className="rounded-lg px-2.5 py-2 text-xs outline-none"
                    />
                  </div>
                </div>

                {/* Body Fat % Optional */}
                <div className="flex items-center justify-between">
                  <label style={{ color: 'var(--text-muted)' }} className="text-xs">
                    Estimated Body Fat % (Optional)
                  </label>
                  <input
                    type="number"
                    value={calcBfPct}
                    onChange={(e) => setCalcBfPct(e.target.value)}
                    placeholder="e.g. 15"
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border)',
                    }}
                    className="w-24 rounded-lg px-2.5 py-1.5 text-xs outline-none text-right"
                  />
                </div>

                {/* Rate Selection Presets */}
                <div className="flex flex-col gap-1.5">
                  <label style={{ color: 'var(--text-muted)' }} className="text-xs font-medium uppercase tracking-wider">
                    Rate of Weight Change
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {[
                      { rate: -0.75 as GoalRateKgPerWeek, label: '-0.75kg' },
                      { rate: -0.5 as GoalRateKgPerWeek, label: '-0.5kg' },
                      { rate: -0.25 as GoalRateKgPerWeek, label: '-0.25kg' },
                      { rate: 0 as GoalRateKgPerWeek, label: 'Maintain' },
                      { rate: 0.25 as GoalRateKgPerWeek, label: '+0.25kg' },
                      { rate: 0.5 as GoalRateKgPerWeek, label: '+0.5kg' },
                    ].map(({ rate, label }) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setCalcRate(rate)}
                        style={
                          calcRate === rate
                            ? { backgroundColor: 'var(--accent)', color: '#fff' }
                            : { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-muted)', border: '1px solid var(--border)' }
                        }
                        className="py-1.5 rounded-lg text-xs font-semibold transition-colors"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Macro Distribution Presets */}
                <div className="flex flex-col gap-1.5">
                  <label style={{ color: 'var(--text-muted)' }} className="text-xs font-medium uppercase tracking-wider">
                    Macro Distribution Preset
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'high_protein' as const, label: 'High Protein (40/35/25)' },
                      { id: 'balanced' as const, label: 'Balanced (30/40/30)' },
                      { id: 'low_carb' as const, label: 'Low Carb (40/20/40)' },
                    ].map(({ id, label }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setCalcPreset(id)}
                        style={
                          calcPreset === id
                            ? { backgroundColor: 'var(--accent)', color: '#fff' }
                            : { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-muted)', border: '1px solid var(--border)' }
                        }
                        className="py-2 px-1 rounded-lg text-[11px] font-semibold text-center transition-colors"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Apply Calculated Targets Button */}
                <button
                  type="button"
                  onClick={() => {
                    const h = parseFloat(calcHeightCm) || 178
                    const w = parseFloat(calcWeightKg) || 80
                    const bf = calcBfPct ? parseFloat(calcBfPct) : undefined
                    const bmrTdee = calculateBaselineTDEE({
                      gender: calcGender,
                      heightCm: h,
                      weightKg: w,
                      bodyFatPct: bf,
                    })
                    const targetCalories = calculateTargetCaloriesFromRate(bmrTdee, calcRate)
                    const preset = MACRO_PRESETS[calcPreset]
                    const macros = calculateMacrosFromPercentages(
                      targetCalories,
                      preset.proteinPct,
                      preset.carbsPct,
                      preset.fatPct
                    )

                    setPhaseForm((f) => ({
                      ...f,
                      train_calories: String(macros.calories),
                      train_protein_g: String(macros.protein_g),
                      train_carbs_g: String(macros.carbs_g),
                      train_fat_g: String(macros.fat_g),
                      rest_calories: String(macros.calories),
                      rest_protein_g: String(macros.protein_g),
                      rest_carbs_g: String(macros.carbs_g),
                      rest_fat_g: String(macros.fat_g),
                    }))
                    setCalculatorOpen(false)
                  }}
                  style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
                  className="rounded-xl py-2.5 text-xs font-semibold text-center transition-opacity active:opacity-80"
                >
                  Apply Calculated Targets to Phase
                </button>
              </div>
            )}
          </div>

          {/* Training targets */}
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="rounded-2xl p-5 flex flex-col gap-4"
          >
            <p style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-semibold">
              {phaseForm.separate_rest_targets ? 'Training Day Targets' : 'Daily Macro Targets'}
            </p>
            {fieldProps('Calories', phaseForm.train_calories, (v) => setPhaseForm((f) => ({ ...f, train_calories: v })), true)}
            {fieldProps(
              'Protein g', phaseForm.train_protein_g,
              (v) => setPhaseForm((f) => ({ ...f, train_protein_g: v })),
              true,
              proteinHint ? `≈ ${proteinHint}g based on your goal` : undefined
            )}
            {fieldProps('Carbs g', phaseForm.train_carbs_g, (v) => setPhaseForm((f) => ({ ...f, train_carbs_g: v })))}
            {fieldProps('Fat g', phaseForm.train_fat_g, (v) => setPhaseForm((f) => ({ ...f, train_fat_g: v })))}
          </div>

          {/* Daily Cardio Target */}
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="rounded-2xl p-5 flex flex-col gap-4"
          >
            <p style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-semibold">
              Daily Cardio Target (optional)
            </p>
            {fieldProps('Duration min', phaseForm.cardio_target_minutes, (v) => setPhaseForm((f) => ({ ...f, cardio_target_minutes: v })))}
            {fieldProps('Speed km/h', phaseForm.cardio_default_speed_kph, (v) => setPhaseForm((f) => ({ ...f, cardio_default_speed_kph: v })), false, undefined, 0.1)}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', fontWeight: '500', color: 'var(--text-muted)' }}>
                Incline %
              </label>
              <div className="flex gap-2">
                {[0, 5, 10].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setPhaseForm((f) => ({ ...f, cardio_default_incline_pct: String(v) }))}
                    style={
                      phaseForm.cardio_default_incline_pct === String(v)
                        ? { backgroundColor: 'var(--accent)', color: 'white', border: '1px solid var(--accent)' }
                        : { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-muted)', border: '1px solid var(--border)' }
                    }
                    className="flex-1 rounded-lg py-2 text-sm font-medium"
                  >
                    {v}%
                  </button>
                ))}
              </div>
            </div>
            <p style={{ color: 'var(--text-muted)' }} className="text-xs">
              Est. burn: <span style={{ color: 'var(--text-primary)', fontWeight: '600' }}>{cardioKcal ?? '—'}</span> kcal
            </p>
          </div>

          {/* Optional separate rest-day target toggle */}
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="rounded-2xl p-5 flex items-center justify-between"
          >
            <div>
              <p style={{ color: 'var(--text-primary)' }} className="text-sm font-medium">
                Enable separate rest-day targets
              </p>
              <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
                Set different calorie and macro targets for rest days
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPhaseForm((f) => ({ ...f, separate_rest_targets: !f.separate_rest_targets }))}
              style={
                phaseForm.separate_rest_targets
                  ? { backgroundColor: 'var(--accent)' }
                  : { backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)' }
              }
              className="relative w-11 h-6 rounded-full transition-all shrink-0 ml-4"
              aria-label={phaseForm.separate_rest_targets ? 'Disable separate rest-day targets' : 'Enable separate rest-day targets'}
            >
              <span
                style={{ left: phaseForm.separate_rest_targets ? '1.25rem' : '0.125rem' }}
                className="absolute top-0.5 w-5 h-5 rounded-full transition-all bg-white"
              />
            </button>
          </div>

          {/* Rest targets (only shown when separate rest targets are enabled) */}
          {phaseForm.separate_rest_targets && (
            <div
              style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
              className="rounded-2xl p-5 flex flex-col gap-4"
            >
              <p style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-semibold">
                Rest Day Targets
              </p>
              {fieldProps('Calories', phaseForm.rest_calories, (v) => setPhaseForm((f) => ({ ...f, rest_calories: v })), true)}
              {fieldProps('Protein g', phaseForm.rest_protein_g, (v) => setPhaseForm((f) => ({ ...f, rest_protein_g: v })), true)}
              {fieldProps('Carbs g', phaseForm.rest_carbs_g, (v) => setPhaseForm((f) => ({ ...f, rest_carbs_g: v })))}
              {fieldProps('Fat g', phaseForm.rest_fat_g, (v) => setPhaseForm((f) => ({ ...f, rest_fat_g: v })))}
            </div>
          )}

          {/* Starting body comp */}
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="rounded-2xl p-5 flex flex-col gap-4"
          >
            <p style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-semibold">
              Starting Body Composition (optional)
            </p>
            {fieldProps('Weight kg', phaseForm.start_weight_kg, (v) => setPhaseForm((f) => ({ ...f, start_weight_kg: v })))}
            {fieldProps('Body fat %', phaseForm.start_bf_pct, (v) => setPhaseForm((f) => ({ ...f, start_bf_pct: v })))}
            {fieldProps('Waist cm', phaseForm.start_waist_cm, (v) => setPhaseForm((f) => ({ ...f, start_waist_cm: v })))}
            {fieldProps('Muscle mass kg', phaseForm.start_muscle_kg, (v) => setPhaseForm((f) => ({ ...f, start_muscle_kg: v })))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setView('no-phase')}
              style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
              className="rounded-xl py-4 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              onClick={handleCreatePhase}
              disabled={isSubmitting}
              style={{ backgroundColor: 'var(--accent)', opacity: isSubmitting ? 0.5 : 1 }}
              className="rounded-xl py-4 text-sm font-semibold text-white"
            >
              {isSubmitting ? 'Creating…' : 'Start Phase'}
            </button>
          </div>
        </div>
      )}

      {/* ── ACTIVE PHASE VIEW ── */}
      {view === 'active' && activePhase && (
        <div className="flex flex-col gap-4">
          {editModalOpen && (
            <EditTargetsModal
              mode="phase"
              activePhase={activePhase}
              standaloneTargets={null}
              userId={pb.authStore.model?.id || user?.id}
              isGuest={localStore.isGuestMode() || !pb.authStore.isValid}
              onSaved={(updated, notice) => {
                if (updated) setActivePhase(updated)
                if (notice) {
                  setEditNotice(notice)
                  setTimeout(() => setEditNotice(null), 2600)
                }
              }}
              onClose={() => setEditModalOpen(false)}
            />
          )}

          {editNotice && (
            <p
              style={{
                color: 'var(--accent)',
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border)',
              }}
              className="text-xs font-medium rounded-xl px-4 py-2.5"
            >
              {editNotice}
            </p>
          )}

          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="vm-card px-5 py-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p style={{ color: 'var(--text-primary)' }} className="font-semibold text-lg truncate">
                  {activePhase.name}
                </p>
                <div className="flex items-center flex-wrap gap-2 mt-1">
                  <span
                    className={`text-xs font-bold uppercase tracking-widest px-1.5 py-0.5 rounded border ${PHASE_TYPE_CLASSES[activePhase.phase_type]}`}
                  >
                    {activePhase.phase_type}
                  </span>
                  <span style={{ color: 'var(--text-muted)' }} className="text-xs">
                    {daysActive} day{daysActive !== 1 ? 's' : ''}
                  </span>
                  {activePhase.goal_weight_kg != null && (
                    <span style={{ color: 'var(--text-muted)' }} className="text-xs tabular-nums">
                      · Goal {activePhase.goal_weight_kg} kg
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditModalOpen(true)}
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border)',
                  color: 'var(--accent)',
                }}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold shrink-0 active:opacity-75"
              >
                ✎ Edit Phase
              </button>
            </div>
          </div>

          {/* Interactive Weight Tracking Chart */}
          <WeightChart logs={weightLogs} activePhase={activePhase} />

          {/* Training targets */}
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="vm-card px-5 py-4"
          >
            <div className="flex items-center justify-between mb-3">
              <p style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-semibold">
                Training Day
              </p>
              <button
                type="button"
                onClick={() => setEditModalOpen(true)}
                style={{ color: 'var(--accent)' }}
                className="text-xs font-semibold"
              >
                ✎ Edit
              </button>
            </div>
            <div className="flex gap-6">
              <div>
                <p style={{ color: 'var(--macro-protein)' }} className="text-2xl font-bold tabular-nums">
                  {activePhase.train_protein_g}
                  <span className="text-sm font-normal ml-1">g P</span>
                </p>
              </div>
              <div>
                <p style={{ color: 'var(--text-primary)' }} className="text-2xl font-bold tabular-nums">
                  {activePhase.train_calories}
                  <span style={{ color: 'var(--text-muted)' }} className="text-sm font-normal ml-1">kcal</span>
                </p>
              </div>
            </div>
          </div>

          {/* Rest targets */}
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="vm-card px-5 py-4"
          >
            <div className="flex items-center justify-between mb-3">
              <p style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-semibold">
                Rest Day
              </p>
              <button
                type="button"
                onClick={() => setEditModalOpen(true)}
                style={{ color: 'var(--accent)' }}
                className="text-xs font-semibold"
              >
                ✎ Edit
              </button>
            </div>
            <div className="flex gap-6">
              <div>
                <p style={{ color: 'var(--macro-protein)' }} className="text-2xl font-bold tabular-nums">
                  {activePhase.rest_protein_g}
                  <span className="text-sm font-normal ml-1">g P</span>
                </p>
              </div>
              <div>
                <p style={{ color: 'var(--text-primary)' }} className="text-2xl font-bold tabular-nums">
                  {activePhase.rest_calories}
                  <span style={{ color: 'var(--text-muted)' }} className="text-sm font-normal ml-1">kcal</span>
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setView('completing')}
              style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
              className="rounded-xl py-4 text-sm font-semibold"
            >
              Complete Phase
            </button>
            <button
              onClick={loadHistory}
              style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
              className="rounded-xl py-4 text-sm font-semibold"
            >
              View History
            </button>
          </div>
        </div>
      )}

      {/* ── COMPLETE PHASE FORM ── */}
      {view === 'completing' && activePhase && (
        <div className="flex flex-col gap-5">
          <p style={{ color: 'var(--text-muted)' }} className="text-sm">
            Completing <span style={{ color: 'var(--text-primary)' }}>{activePhase.name}</span>. Add an optional end snapshot below.
          </p>
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="rounded-2xl p-5 flex flex-col gap-4"
          >
            <p style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-semibold">
              End Body Composition (optional)
            </p>
            {[
              { label: 'Weight kg',       value: completeForm.end_weight_kg, key: 'end_weight_kg' as const },
              { label: 'Body fat %',      value: completeForm.end_bf_pct,    key: 'end_bf_pct'    as const },
              { label: 'Waist cm',        value: completeForm.end_waist_cm,  key: 'end_waist_cm'  as const },
              { label: 'Muscle mass kg',  value: completeForm.end_muscle_kg, key: 'end_muscle_kg' as const },
            ].map(({ label, value, key }) => (
              <div key={key} className="flex flex-col gap-1.5">
                <label style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-medium">
                  {label}
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => setCompleteForm((f) => ({ ...f, [key]: e.target.value }))}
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
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setView('active')}
              style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
              className="rounded-xl py-4 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              onClick={handleCompletePhase}
              disabled={isSubmitting}
              style={{ backgroundColor: 'var(--accent)', opacity: isSubmitting ? 0.5 : 1 }}
              className="rounded-xl py-4 text-sm font-semibold text-white"
            >
              {isSubmitting ? 'Saving…' : 'Confirm'}
            </button>
          </div>
        </div>
      )}

      {/* ── HISTORY ── */}
      {view === 'history' && (
        <div className="flex flex-col gap-4">
          <h2 style={{ color: 'var(--text-primary)' }} className="font-semibold">
            Phase History
          </h2>
          {historyLoading && (
            <p style={{ color: 'var(--text-muted)' }} className="text-sm animate-pulse">
              Loading…
            </p>
          )}
          {!historyLoading && historyPhases.length === 0 && (
            <p style={{ color: 'var(--text-muted)' }} className="text-sm">
              No completed phases yet
            </p>
          )}
          {historyPhases.map((phase) => {
            const startStr = phase.start_date.slice(0, 10)
            const endStr = phase.end_date ? phase.end_date.slice(0, 10) : null
            const isActiveOrOngoing = phase.status === 'active' || !endStr
            const dateLabel = isActiveOrOngoing
              ? (() => {
                  const elapsed = Math.max(0, calcDaysBetween(startStr, todayDateString()))
                  return `${startStr} → Ongoing · ${elapsed} day${elapsed !== 1 ? 's' : ''}`
                })()
              : endStr === startStr
              ? `${startStr} · Completed same day`
              : (() => {
                  const days = Math.max(1, calcDaysBetween(startStr, endStr))
                  return `${startStr} → ${endStr} · ${days} day${days !== 1 ? 's' : ''}`
                })()

            return (
              <div
                key={phase.id}
                style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
                className="rounded-2xl px-5 py-4"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <p style={{ color: 'var(--text-primary)' }} className="font-medium">
                      {phase.name}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      <span
                        className={`text-xs font-bold uppercase tracking-widest px-1.5 py-0.5 rounded border ${PHASE_TYPE_CLASSES[phase.phase_type]}`}
                      >
                        {phase.phase_type}
                      </span>
                      {isActiveOrOngoing && (
                        <span
                          style={{ color: 'var(--accent)', borderColor: 'var(--accent)' }}
                          className="text-xs font-bold uppercase tracking-widest px-1.5 py-0.5 rounded border"
                        >
                          Active
                        </span>
                      )}
                    </div>
                  </div>
                  {phase.start_weight_kg && (
                    <p style={{ color: 'var(--text-muted)' }} className="text-sm tabular-nums">
                      {phase.start_weight_kg} kg
                    </p>
                  )}
                </div>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-2">
                  {dateLabel}
                </p>
              </div>
            )
          })}
        </div>
      )}
    </main>
  )
}

export default function PhasePage() {
  return (
    <ErrorBoundary fallbackTitle="Phase Management Unavailable">
      <PhasePageContent />
    </ErrorBoundary>
  )
}

