'use client'

import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { pb } from '@/lib/pocketbase'
import type { Phase, PhaseEditInput, StandaloneTargets } from '@/lib/types'
import { saveStandaloneTargets, updateActivePhase } from '@/lib/targets'

const PHASE_TYPE_OPTIONS: { value: Phase['phase_type']; label: string }[] = [
  { value: 'cut',         label: 'Cut' },
  { value: 'maintenance', label: 'Maintain' },
  { value: 'bulk',        label: 'Bulk' },
  { value: 'recomp',      label: 'Recomp' },
]

interface EditTargetsModalProps {
  mode: 'phase' | 'quick'
  activePhase: Phase | null
  standaloneTargets: StandaloneTargets | null
  userId?: string
  isGuest: boolean
  highlightDay?: 'training' | 'rest'
  onSaved: (updatedPhase: Phase | null, notice?: string) => void
  onClose: () => void
}

export function EditTargetsModal({
  mode,
  activePhase,
  standaloneTargets,
  userId,
  isGuest,
  highlightDay,
  onSaved,
  onClose,
}: EditTargetsModalProps) {
  const [mounted, setMounted] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [name, setName] = useState(activePhase?.name ?? '')
  const [phaseType, setPhaseType] = useState<Phase['phase_type']>(activePhase?.phase_type ?? 'cut')
  const [startDate, setStartDate] = useState(activePhase?.start_date?.slice(0, 10) ?? '')
  const [goalWeight, setGoalWeight] = useState(
    activePhase?.goal_weight_kg != null ? String(activePhase.goal_weight_kg) : ''
  )

  const [trainCal, setTrainCal] = useState(
    activePhase
      ? String(activePhase.train_calories)
      : standaloneTargets
      ? String(standaloneTargets.train_calories)
      : ''
  )
  const [trainProt, setTrainProt] = useState(
    activePhase
      ? String(activePhase.train_protein_g)
      : standaloneTargets
      ? String(standaloneTargets.train_protein_g)
      : ''
  )
  const [restCal, setRestCal] = useState(
    activePhase
      ? String(activePhase.rest_calories)
      : standaloneTargets
      ? String(standaloneTargets.rest_calories)
      : ''
  )
  const [restProt, setRestProt] = useState(
    activePhase
      ? String(activePhase.rest_protein_g)
      : standaloneTargets
      ? String(standaloneTargets.rest_protein_g)
      : ''
  )

  useEffect(() => {
    setMounted(true)
  }, [])

  const isPhaseEdit = Boolean(activePhase)
  const showFullPhaseFields = mode === 'phase' && isPhaseEdit

  async function handleSave() {
    setError(null)

    const tc = parseFloat(trainCal)
    const tp = parseFloat(trainProt)
    const rc = restCal.trim() ? parseFloat(restCal) : tc
    const rp = restProt.trim() ? parseFloat(restProt) : tp

    if (isNaN(tc) || tc <= 0 || isNaN(tp) || tp <= 0) {
      setError('Enter valid Training Day calories and protein.')
      return
    }
    if (isNaN(rc) || rc <= 0 || isNaN(rp) || rp <= 0) {
      setError('Enter valid Rest Day calories and protein.')
      return
    }

    if (isPhaseEdit) {
      if (tc < 500 || tc > 10000 || rc < 500 || rc > 10000) {
        setError('Calories must be between 500 and 10,000 kcal.')
        return
      }
      if (tp < 50 || tp > 500 || rp < 50 || rp > 500) {
        setError('Protein must be between 50 and 500 g.')
        return
      }
    }

    if (showFullPhaseFields && !name.trim()) {
      setError('Phase name cannot be empty.')
      return
    }

    setIsSaving(true)
    try {
      if (activePhase) {
        const edits: PhaseEditInput = {
          train_calories: Math.round(tc),
          train_protein_g: Math.round(tp * 10) / 10,
          rest_calories: Math.round(rc),
          rest_protein_g: Math.round(rp * 10) / 10,
        }

        if (showFullPhaseFields) {
          edits.name = name.trim()
          edits.phase_type = phaseType
          if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
            edits.start_date = startDate
          }
          if (goalWeight.trim() === '') {
            edits.goal_weight_kg = null
          } else {
            const gw = parseFloat(goalWeight)
            if (isNaN(gw) || gw <= 0) {
              setError('Goal weight must be a valid positive number.')
              setIsSaving(false)
              return
            }
            edits.goal_weight_kg = Math.round(gw * 10) / 10
          }
        }

        const result = await updateActivePhase({
          existing: activePhase,
          edits,
          isGuest,
          userId,
          updateRemote: isGuest
            ? undefined
            : async (id, patch) => (await pb.collection('phases').update(id, patch)) as Phase,
        })

        onSaved(
          result.phase,
          result.usedOfflineFallback ? 'Saved offline — will sync when connected' : 'Targets updated'
        )
        onClose()
        return
      }

      saveStandaloneTargets({
        train_calories: Math.round(tc),
        train_protein_g: Math.round(tp * 10) / 10,
        rest_calories: Math.round(rc),
        rest_protein_g: Math.round(rp * 10) / 10,
      })
      onSaved(null, 'Standalone targets updated')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes')
    } finally {
      setIsSaving(false)
    }
  }

  const inputStyle = {
    backgroundColor: 'var(--bg-secondary)',
    border: '1px solid var(--border)',
    color: 'var(--text-primary)',
  }

  const modal = (
    <div
      style={{
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
      }}
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3"
    >
      <div
        className="vm-card w-full max-w-md max-h-[88dvh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label={showFullPhaseFields ? 'Edit Active Phase' : 'Edit Daily Targets'}
      >
        {/* Pinned Header */}
        <div
          style={{ borderBottom: '1px solid var(--border)' }}
          className="flex items-center justify-between px-5 py-3.5 shrink-0"
        >
          <div className="min-w-0">
            <h2 style={{ color: 'var(--text-primary)' }} className="text-base font-bold truncate">
              {showFullPhaseFields ? 'Edit Active Phase' : 'Edit Daily Targets'}
            </h2>
            <p style={{ color: 'var(--accent)' }} className="text-[11px] font-medium truncate mt-0.5">
              {activePhase
                ? `Active phase: ${activePhase.name}`
                : 'Standalone targets (no active phase)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ color: 'var(--text-muted)' }}
            className="text-lg leading-none px-2 py-1 shrink-0"
            aria-label="Close editor"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
          {showFullPhaseFields && (
            <>
              <div>
                <label
                  htmlFor="edit-phase-name"
                  style={{ color: 'var(--text-muted)' }}
                  className="block text-[11px] uppercase tracking-wider font-medium mb-1"
                >
                  Phase Name
                </label>
                <input
                  id="edit-phase-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={inputStyle}
                  className="w-full rounded-lg px-3.5 py-2.5 text-sm outline-none"
                />
              </div>

              <div>
                <p
                  style={{ color: 'var(--text-muted)' }}
                  className="text-[11px] uppercase tracking-wider font-medium mb-1.5"
                >
                  Phase Type
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {PHASE_TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPhaseType(opt.value)}
                      style={
                        phaseType === opt.value
                          ? { backgroundColor: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)' }
                          : {
                              backgroundColor: 'var(--bg-secondary)',
                              border: '1px solid var(--border)',
                              color: 'var(--text-muted)',
                            }
                      }
                      className="rounded-lg py-2 text-xs font-semibold transition-colors"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Training Day Targets */}
          <div
            style={{
              backgroundColor: 'var(--bg-secondary)',
              border: `1px solid ${highlightDay === 'training' ? 'var(--accent)' : 'var(--border)'}`,
            }}
            className="rounded-xl p-3.5"
          >
            <p
              style={{ color: highlightDay === 'training' ? 'var(--accent)' : 'var(--text-muted)' }}
              className="text-[11px] uppercase tracking-wider font-semibold mb-2.5"
            >
              Training Day
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-train-cal"
                  style={{ color: 'var(--text-muted)' }}
                  className="block text-[11px] mb-1"
                >
                  Calories (kcal)
                </label>
                <input
                  id="edit-train-cal"
                  type="number"
                  inputMode="numeric"
                  value={trainCal}
                  onChange={(e) => setTrainCal(e.target.value)}
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full rounded-lg px-3 py-2 text-sm outline-none tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-train-prot"
                  style={{ color: 'var(--text-muted)' }}
                  className="block text-[11px] mb-1"
                >
                  Protein (g)
                </label>
                <input
                  id="edit-train-prot"
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={trainProt}
                  onChange={(e) => setTrainProt(e.target.value)}
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full rounded-lg px-3 py-2 text-sm outline-none tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Rest Day Targets */}
          <div
            style={{
              backgroundColor: 'var(--bg-secondary)',
              border: `1px solid ${highlightDay === 'rest' ? 'var(--accent)' : 'var(--border)'}`,
            }}
            className="rounded-xl p-3.5"
          >
            <p
              style={{ color: highlightDay === 'rest' ? 'var(--accent)' : 'var(--text-muted)' }}
              className="text-[11px] uppercase tracking-wider font-semibold mb-2.5"
            >
              Rest Day
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-rest-cal"
                  style={{ color: 'var(--text-muted)' }}
                  className="block text-[11px] mb-1"
                >
                  Calories (kcal)
                </label>
                <input
                  id="edit-rest-cal"
                  type="number"
                  inputMode="numeric"
                  value={restCal}
                  onChange={(e) => setRestCal(e.target.value)}
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full rounded-lg px-3 py-2 text-sm outline-none tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-rest-prot"
                  style={{ color: 'var(--text-muted)' }}
                  className="block text-[11px] mb-1"
                >
                  Protein (g)
                </label>
                <input
                  id="edit-rest-prot"
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={restProt}
                  onChange={(e) => setRestProt(e.target.value)}
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full rounded-lg px-3 py-2 text-sm outline-none tabular-nums"
                />
              </div>
            </div>
          </div>

          {showFullPhaseFields && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-goal-weight"
                  style={{ color: 'var(--text-muted)' }}
                  className="block text-[11px] uppercase tracking-wider font-medium mb-1"
                >
                  Goal Weight (kg)
                </label>
                <input
                  id="edit-goal-weight"
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={goalWeight}
                  onChange={(e) => setGoalWeight(e.target.value)}
                  placeholder="Optional"
                  style={inputStyle}
                  className="w-full rounded-lg px-3 py-2 text-sm outline-none tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-start-date"
                  style={{ color: 'var(--text-muted)' }}
                  className="block text-[11px] uppercase tracking-wider font-medium mb-1"
                >
                  Start Date
                </label>
                <input
                  id="edit-start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  style={inputStyle}
                  className="w-full rounded-lg px-3 py-2 text-sm outline-none"
                />
              </div>
            </div>
          )}

          {mode === 'quick' && activePhase && (
            <Link
              href="/phase?edit=1"
              onClick={onClose}
              style={{ color: 'var(--accent)' }}
              className="text-xs font-semibold text-center underline decoration-dotted"
            >
              Open full phase editor →
            </Link>
          )}

          <p style={{ color: 'var(--text-muted)' }} className="text-[11px] leading-relaxed">
            Editing targets preserves your phase start date, weight history, cardio target, and logged meals.
          </p>

          {error && (
            <p
              style={{ color: '#ef4444', backgroundColor: 'var(--bg-secondary)', border: '1px solid #ef4444' }}
              className="text-xs rounded-lg px-3 py-2"
            >
              {error}
            </p>
          )}
        </div>

        {/* Pinned Footer */}
        <div
          style={{
            borderTop: '1px solid var(--border)',
            backgroundColor: 'var(--bg-card)',
          }}
          className="grid grid-cols-2 gap-2.5 px-5 py-3.5 shrink-0"
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)',
            }}
            className="vm-btn py-3 text-sm font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            style={{ backgroundColor: 'var(--accent)', opacity: isSaving ? 0.5 : 1 }}
            className="vm-btn py-3 text-sm font-semibold text-white"
          >
            {isSaving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  )

  if (!mounted || typeof document === 'undefined') return null
  return createPortal(modal, document.body)
}
