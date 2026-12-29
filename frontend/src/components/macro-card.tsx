'use client'

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

interface MacroCardProps {
  /** Grams or calories consumed so far */
  consumed: number
  /** Grams or calories remaining to target */
  remaining: number
  /** Progress percentage 0-100+ */
  pct: number
  /** Unit label, e.g. "kcal" or "g protein" */
  unit: string
  /** Whether to display this card more prominently (protein card) */
  prominent?: boolean
  /** Visual macro category for overhaul theme color tokens */
  macroKind?: 'protein' | 'calories'
}

export function MacroCard({
  consumed,
  remaining,
  pct,
  unit,
  prominent = false,
  macroKind,
}: MacroCardProps) {
  const [view, setView] = useState<'remaining' | 'consumed'>('remaining')

  const displayValue = view === 'remaining' ? remaining : consumed
  const label = view === 'remaining' ? `${unit} remaining` : `${unit} consumed`
  const barPct = Math.min(pct, 100)
  const pctDisplay = Math.round(pct)
  const kind = macroKind ?? (prominent ? 'protein' : 'calories')
  const colorVar = kind === 'protein' ? 'var(--macro-protein)' : 'var(--macro-calories)'
  const fillClass = kind === 'protein' ? 'vm-progress-fill-protein' : 'vm-progress-fill-calories'

  return (
    <button
      onClick={() => setView((v) => (v === 'remaining' ? 'consumed' : 'remaining'))}
      className="vm-card vm-card-compact w-full p-3.5 sm:p-4 text-left transition-opacity active:opacity-80 select-none"
      aria-label={`Tap to toggle between remaining and consumed ${unit}`}
    >
      {/* Value + label + inline percentage */}
      <div className="flex items-baseline justify-between mb-2">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <AnimatePresence mode="wait">
            <motion.span
              key={`${view}-${displayValue}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
              style={{ color: 'var(--text-primary)' }}
              className={prominent ? 'text-2xl sm:text-3xl font-bold tabular-nums' : 'text-xl sm:text-2xl font-bold tabular-nums'}
            >
              {Math.round(displayValue)}
            </motion.span>
          </AnimatePresence>
          <AnimatePresence mode="wait">
            <motion.span
              key={`${view}-label`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              style={{ color: 'var(--text-muted)' }}
              className="text-xs sm:text-sm truncate"
            >
              {label}
            </motion.span>
          </AnimatePresence>
        </div>

        {/* Inline percentage pill */}
        <span
          style={{ color: colorVar }}
          className="text-xs font-semibold tabular-nums ml-2 shrink-0"
        >
          {pctDisplay}%
        </span>
      </div>

      {/* Progress bar */}
      <div className="vm-progress-track">
        <div
          style={{ width: `${barPct}%` }}
          className={fillClass}
        />
      </div>
    </button>
  )
}
