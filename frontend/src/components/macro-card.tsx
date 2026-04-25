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
}

export function MacroCard({ consumed, remaining, pct, unit, prominent = false }: MacroCardProps) {
  const [view, setView] = useState<'remaining' | 'consumed'>('remaining')

  const displayValue = view === 'remaining' ? remaining : consumed
  const label = view === 'remaining' ? `${unit} remaining` : `${unit} consumed`
  const barPct = Math.min(pct, 100)
  const pctDisplay = Math.round(pct)

  return (
    <button
      onClick={() => setView((v) => (v === 'remaining' ? 'consumed' : 'remaining'))}
      style={{
        backgroundColor: 'var(--bg-card)',
        border: '1px solid var(--border)',
      }}
      className="w-full rounded-2xl p-5 text-left transition-opacity active:opacity-80 select-none"
      aria-label={`Tap to toggle between remaining and consumed ${unit}`}
    >
      {/* Value + label */}
      <div className="flex items-end gap-2 mb-3">
        <AnimatePresence mode="wait">
          <motion.span
            key={`${view}-${displayValue}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            style={{ color: 'var(--text-primary)' }}
            className={prominent ? 'text-5xl font-bold tabular-nums' : 'text-4xl font-bold tabular-nums'}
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
            transition={{ duration: 0.18 }}
            style={{ color: 'var(--text-muted)' }}
            className="text-sm pb-1.5"
          >
            {label}
          </motion.span>
        </AnimatePresence>
      </div>

      {/* Progress bar */}
      <div
        style={{ backgroundColor: 'var(--bg-secondary)' }}
        className="h-1.5 rounded-full w-full overflow-hidden"
      >
        <div
          style={{
            backgroundColor: 'var(--accent)',
            width: `${barPct}%`,
            transition: 'width 0.3s ease',
          }}
          className="h-full rounded-full"
        />
      </div>

      {/* Percentage */}
      <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-2">
        {pctDisplay}%
      </p>
    </button>
  )
}
