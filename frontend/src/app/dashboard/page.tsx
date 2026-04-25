'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { usePhase } from '@/hooks/usePhase'
import { useWeightTrend } from '@/hooks/useWeightTrend'
import { MacroCard } from '@/components/macro-card'
import { pb } from '@/lib/pocketbase'
import type { MealLog, Phase } from '@/lib/pocketbase'
import { calcMacroProgress, selectDayTargets } from '@/lib/macros'
import type { MacroTargets, PhaseTargets } from '@/lib/macros'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function phaseToTargets(phase: Phase): PhaseTargets {
  return {
    training: {
      calories: phase.train_calories,
      protein_g: phase.train_protein_g,
      carbs_g: phase.train_carbs_g ?? null,
      fat_g: phase.train_fat_g ?? null,
    },
    rest: {
      calories: phase.rest_calories,
      protein_g: phase.rest_protein_g,
      carbs_g: phase.rest_carbs_g ?? null,
      fat_g: phase.rest_fat_g ?? null,
    },
  }
}

function todayRange(): { start: string; end: string } {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return {
    start: `${y}-${m}-${day} 00:00:00`,
    end: `${y}-${m}-${day} 23:59:59`,
  }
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
  'breakfast',
  'lunch',
  'dinner',
  'snack',
  'pre_workout',
  'post_workout',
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

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DashboardPage() {
  const router = useRouter()
  const { user, isLoading: authLoading } = useAuth()
  const { activePhase, isTrainingDay, toggleTrainingDay, isLoading: phaseLoading } = usePhase()
  const { latestTrend, isLoading: trendLoading } = useWeightTrend()

  const [mealLogs, setMealLogs] = useState<MealLog[]>([])
  const [logsLoading, setLogsLoading] = useState(true)

  // Redirect unauthenticated users
  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login')
    }
  }, [authLoading, user, router])

  // Fetch today's meal logs
  useEffect(() => {
    if (!user) return

    let cancelled = false
    const { start, end } = todayRange()

    pb.collection('meal_logs')
      .getList(1, 200, {
        filter: `user = "${user.id}" && date >= "${start}" && date <= "${end}"`,
        sort: '+meal_slot,+created',
        expand: 'food_item',
      })
      .then((result) => {
        if (!cancelled) setMealLogs(result.items as MealLog[])
      })
      .finally(() => {
        if (!cancelled) setLogsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [user])

  // Compute macro progress
  const macroProgress = (() => {
    if (!activePhase) return null
    const targets = phaseToTargets(activePhase)
    const dayTarget: MacroTargets = selectDayTargets(targets, isTrainingDay ? 'training' : 'rest')
    return calcMacroProgress(dayTarget, mealLogs)
  })()

  const isPageLoading = authLoading || phaseLoading

  if (isPageLoading) {
    return (
      <div
        style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
        className="flex items-center justify-center"
      >
        <div
          style={{ color: 'var(--text-muted)' }}
          className="text-sm animate-pulse"
        >
          Loading…
        </div>
      </div>
    )
  }

  if (!user) return null

  // Group meal logs by slot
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
      className="max-w-lg mx-auto px-4 py-6 pb-10"
    >
      {/* ── HEADER ROW ── */}
      <header className="flex items-start justify-between mb-6">
        <div>
          <h1
            style={{ color: 'var(--text-primary)' }}
            className="text-lg font-semibold leading-tight"
          >
            {user.display_name}
          </h1>
          {activePhase && (
            <div className="flex items-center gap-1.5 mt-1">
              <span style={{ color: 'var(--text-muted)' }} className="text-sm">
                {activePhase.name}
              </span>
              <span
                style={{
                  color: phaseTypeColour,
                  border: `1px solid ${phaseTypeColour}`,
                }}
                className="text-xs font-bold uppercase tracking-widest px-1.5 py-0.5 rounded"
              >
                {activePhase.phase_type}
              </span>
            </div>
          )}
        </div>

        {/* Training / Rest toggle */}
        <button
          onClick={toggleTrainingDay}
          style={
            isTrainingDay
              ? { backgroundColor: 'var(--accent)', color: '#fff' }
              : {
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-muted)',
                  border: '1px solid var(--border)',
                }
          }
          className="rounded-full px-4 py-2 text-sm font-semibold transition-all shrink-0"
          aria-label={`Day type: ${isTrainingDay ? 'Training' : 'Rest'} — tap to toggle`}
        >
          {isTrainingDay ? 'Training' : 'Rest'}
        </button>
      </header>

      {/* ── MACRO CARDS ── */}
      {macroProgress ? (
        <div className="flex flex-col gap-3 mb-4">
          {/* Protein — prominent, shown first per CLAUDE.md */}
          <MacroCard
            consumed={macroProgress.consumed.protein_g}
            remaining={macroProgress.remaining.protein_g}
            pct={macroProgress.pct_protein}
            unit="g protein"
            prominent
          />
          {/* Calories */}
          <MacroCard
            consumed={macroProgress.consumed.calories}
            remaining={macroProgress.remaining.calories}
            pct={macroProgress.pct_calories}
            unit="kcal"
          />
        </div>
      ) : (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)',
          }}
          className="rounded-2xl p-5 mb-4 text-sm text-center"
        >
          No active phase — set one up in settings to see macro targets.
        </div>
      )}

      {/* ── TREND WEIGHT ROW ── */}
      <div
        style={{
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border)',
        }}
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
            <p style={{ color: 'var(--text-muted)' }} className="text-sm">
              No weight data yet
            </p>
          )}
        </div>
        <Link
          href="/log/weight"
          style={{ color: 'var(--accent)' }}
          className="text-sm font-medium shrink-0 ml-4"
        >
          Log today →
        </Link>
      </div>

      {/* ── ACTION BUTTONS ── */}
      <div className="grid grid-cols-2 gap-3 mb-6">
        <Link
          href="/log/meal"
          style={{ backgroundColor: 'var(--accent)' }}
          className="rounded-xl py-3.5 text-sm font-semibold text-white text-center transition-opacity active:opacity-80"
        >
          + Log Meal
        </Link>
        <Link
          href="/log/weight"
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--accent)',
            color: 'var(--accent)',
          }}
          className="rounded-xl py-3.5 text-sm font-semibold text-center transition-opacity active:opacity-80"
        >
          + Log Weight
        </Link>
      </div>

      {/* ── PARTNER LINK ── */}
      <div className="text-center mb-6">
        <Link
          href="/partner"
          style={{ color: 'var(--text-muted)' }}
          className="text-sm"
        >
          👥 Partner Dashboard
        </Link>
      </div>

      {/* ── TODAY'S LOGS ── */}
      <section>
        <h2
          style={{ color: 'var(--text-muted)' }}
          className="text-xs font-semibold uppercase tracking-widest mb-3"
        >
          Today's Meals
        </h2>

        {logsLoading ? (
          <p style={{ color: 'var(--text-muted)' }} className="text-sm animate-pulse">
            Loading meals…
          </p>
        ) : Object.keys(logsBySlot).length === 0 ? (
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)',
            }}
            className="rounded-2xl p-5 text-sm text-center"
          >
            No meals logged yet today — tap + Log Meal to start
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
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                  }}
                  className="rounded-xl overflow-hidden"
                >
                  {logsBySlot[slot].map((log, idx) => (
                    <div
                      key={log.id}
                      style={
                        idx < logsBySlot[slot].length - 1
                          ? { borderBottom: '1px solid var(--border)' }
                          : {}
                      }
                      className="flex items-center justify-between px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          style={{ color: 'var(--text-primary)' }}
                          className="text-sm font-medium truncate"
                        >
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
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
