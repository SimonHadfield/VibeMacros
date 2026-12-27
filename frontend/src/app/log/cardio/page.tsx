'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { usePhase } from '@/hooks/usePhase'
import { useWeightTrend } from '@/hooks/useWeightTrend'
import { pb, localStore, GUEST_USER_ID } from '@/lib/pocketbase'
import type { CardioLog } from '@/lib/pocketbase'
import { calculateTreadmillCalories, resolveCardioTarget } from '@/lib/cardio'

const DURATION_PRESETS = [15, 30, 45, 60] as const
const INCLINE_PRESETS = [0, 5, 10] as const
type InclinePreset = (typeof INCLINE_PRESETS)[number]

function todayDateString(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function isInclinePreset(v: unknown): v is InclinePreset {
  return v === 0 || v === 5 || v === 10
}

export default function CardioLogPage() {
  const { user } = useAuth()
  const { activePhase } = usePhase()
  const { latestTrend } = useWeightTrend()

  const [selectedDate, setSelectedDate] = useState<string>(() => todayDateString())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [durationInput, setDurationInput] = useState('')
  const [speedInput, setSpeedInput] = useState('4.0')
  const [inclinePct, setInclinePct] = useState<InclinePreset>(5)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [dateLogs, setDateLogs] = useState<CardioLog[]>([])

  const userEditedSpeedRef = useRef(false)
  const userEditedInclineRef = useRef(false)

  // Read optional ?date=YYYY-MM-DD and ?edit=<id> params on mount (no Suspense needed)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const editParam = params.get('edit')
    const dateParam = params.get('date')

    if (editParam) {
      const target = localStore.getCardioLogs().find((l) => l.id === editParam)
      if (target) {
        userEditedSpeedRef.current = true
        userEditedInclineRef.current = true
        setEditingId(target.id)
        setSelectedDate(target.date.slice(0, 10))
        setDurationInput(String(target.duration_minutes))
        setSpeedInput(String(target.speed_kph))
        setInclinePct(isInclinePreset(target.incline_pct) ? target.incline_pct : 5)
        setNotes(target.notes ?? '')
        return
      }
    }

    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      setSelectedDate(dateParam)
    }
  }, [])

  // Load cardio logs for selectedDate
  useEffect(() => {
    setDateLogs(localStore.getCardioLogsByDate(selectedDate))
  }, [selectedDate])

  // Pre-fill default speed & incline from active phase, falling back to standalone settings
  useEffect(() => {
    if (editingId) return
    const resolved = resolveCardioTarget(activePhase, localStore.getCardioSettings())
    if (!userEditedSpeedRef.current) {
      setSpeedInput(String(resolved.cardio_default_speed_kph))
    }
    if (!userEditedInclineRef.current) {
      setInclinePct(resolved.cardio_default_incline_pct)
    }
  }, [activePhase, editingId])

  const parsedDuration = parseFloat(durationInput)
  const parsedSpeed = parseFloat(speedInput)
  const durationValid = !isNaN(parsedDuration) && parsedDuration > 0
  const speedValid = !isNaN(parsedSpeed) && parsedSpeed > 0

  const weightKg = latestTrend?.trend_weight_kg
  const hasWeight = typeof weightKg === 'number' && weightKg > 0
  const estimatedKcal =
    hasWeight && durationValid && speedValid
      ? calculateTreadmillCalories(weightKg, parsedSpeed, inclinePct, parsedDuration)
      : null

  const totalDateMinutes = dateLogs.reduce((sum, l) => sum + (l.duration_minutes || 0), 0)
  const isToday = selectedDate === todayDateString()

  const handleSave = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      setError('Please select a valid date')
      return
    }
    if (!durationValid) {
      setError('Please enter a valid duration in minutes')
      return
    }
    if (!speedValid) {
      setError('Please enter a valid speed in km/h')
      return
    }

    setError(null)
    setSavedNotice(null)

    const userId = pb.authStore.model?.id || user?.id || GUEST_USER_ID
    const nowIso = new Date().toISOString()

    if (editingId) {
      const existing = localStore.getCardioLogs().find((l) => l.id === editingId)
      const updatedLog: CardioLog = {
        id: editingId,
        collectionId: existing?.collectionId || 'cardio_logs',
        collectionName: existing?.collectionName || 'cardio_logs',
        created: existing?.created || nowIso,
        updated: nowIso,
        user: existing?.user || userId,
        phase: existing?.phase ?? activePhase?.id,
        date: `${selectedDate} 00:00:00`,
        speed_kph: parsedSpeed,
        incline_pct: inclinePct,
        duration_minutes: parsedDuration,
        calories: estimatedKcal ?? undefined,
        notes: notes.trim() || undefined,
      }
      localStore.updateCardioLog(updatedLog)
      setEditingId(null)
      setDateLogs(localStore.getCardioLogsByDate(selectedDate))
      setDurationInput('')
      setNotes('')
      setSavedNotice('Updated cardio session')
      return
    }

    const log: CardioLog = {
      id: `cardio-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      collectionId: 'cardio_logs',
      collectionName: 'cardio_logs',
      created: nowIso,
      updated: nowIso,
      user: userId,
      phase: activePhase?.id,
      date: `${selectedDate} 00:00:00`,
      speed_kph: parsedSpeed,
      incline_pct: inclinePct,
      duration_minutes: parsedDuration,
      calories: estimatedKcal ?? undefined,
      notes: notes.trim() || undefined,
    }

    localStore.saveCardioLog(log)
    setDateLogs(localStore.getCardioLogsByDate(selectedDate))
    setDurationInput('')
    setNotes('')
    setSavedNotice(`Saved ${parsedDuration} min treadmill session`)
  }

  const handleEdit = (log: CardioLog) => {
    userEditedSpeedRef.current = true
    userEditedInclineRef.current = true
    setEditingId(log.id)
    setSelectedDate(log.date.slice(0, 10))
    setDurationInput(String(log.duration_minutes))
    setSpeedInput(String(log.speed_kph))
    setInclinePct(isInclinePreset(log.incline_pct) ? log.incline_pct : 5)
    setNotes(log.notes ?? '')
    setError(null)
    setSavedNotice(null)
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const handleCancelEdit = () => {
    setEditingId(null)
    setDurationInput('')
    setNotes('')
    setError(null)
    userEditedSpeedRef.current = false
    userEditedInclineRef.current = false
    const resolved = resolveCardioTarget(activePhase, localStore.getCardioSettings())
    setSpeedInput(String(resolved.cardio_default_speed_kph))
    setInclinePct(resolved.cardio_default_incline_pct)
  }

  const handleDelete = (id: string) => {
    localStore.deleteCardioLog(id)
    if (editingId === id) {
      handleCancelEdit()
    }
    setDateLogs(localStore.getCardioLogsByDate(selectedDate))
  }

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
        {editingId ? 'Edit Cardio' : 'Log Cardio'}
      </h1>

      {/* Date Picker */}
      <div
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
        className="rounded-2xl px-5 py-4 mb-4 flex items-center justify-between gap-3"
      >
        <label
          htmlFor="cardio-date"
          style={{ color: 'var(--text-muted)' }}
          className="text-xs uppercase tracking-widest font-medium shrink-0"
        >
          Date
        </label>
        <input
          id="cardio-date"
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

      {/* Duration */}
      <div
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
        className="rounded-2xl p-5 mb-4"
      >
        <label
          htmlFor="cardio-duration"
          style={{ color: 'var(--text-muted)' }}
          className="block text-xs uppercase tracking-widest font-medium mb-3"
        >
          Duration (minutes)
        </label>
        <div className="flex items-center gap-3 mb-3">
          <input
            id="cardio-duration"
            type="number"
            inputMode="decimal"
            value={durationInput}
            onChange={(e) => {
              setDurationInput(e.target.value)
              setSavedNotice(null)
            }}
            placeholder="0"
            style={{
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
            }}
            className="w-32 text-3xl font-bold text-center rounded-xl px-3 py-2.5 outline-none tabular-nums"
          />
          <span style={{ color: 'var(--text-muted)' }} className="text-base font-medium">
            min
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {DURATION_PRESETS.map((preset) => {
            const isSelected = durationInput === String(preset)
            return (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setDurationInput(String(preset))
                  setSavedNotice(null)
                }}
                style={
                  isSelected
                    ? { backgroundColor: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)' }
                    : { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-muted)', border: '1px solid var(--border)' }
                }
                className="rounded-lg py-2 text-sm font-semibold tabular-nums transition-colors"
              >
                {preset}
              </button>
            )
          })}
        </div>
      </div>

      {/* Speed & Incline */}
      <div
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
        className="rounded-2xl p-5 mb-4 flex flex-col gap-4"
      >
        <div>
          <label
            htmlFor="cardio-speed"
            style={{ color: 'var(--text-muted)' }}
            className="block text-xs uppercase tracking-widest font-medium mb-2"
          >
            Speed (km/h)
          </label>
          <div className="flex items-center gap-3">
            <input
              id="cardio-speed"
              type="number"
              inputMode="decimal"
              step={0.1}
              value={speedInput}
              onChange={(e) => {
                userEditedSpeedRef.current = true
                setSpeedInput(e.target.value)
                setSavedNotice(null)
              }}
              placeholder="4.0"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="w-28 rounded-lg px-4 py-2.5 text-sm font-semibold outline-none tabular-nums"
            />
            <span style={{ color: 'var(--text-muted)' }} className="text-sm">
              km/h
            </span>
          </div>
        </div>

        <div>
          <p
            style={{ color: 'var(--text-muted)' }}
            className="text-xs uppercase tracking-widest font-medium mb-2"
          >
            Incline (%)
          </p>
          <div className="grid grid-cols-3 gap-2">
            {INCLINE_PRESETS.map((preset) => {
              const isSelected = inclinePct === preset
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    userEditedInclineRef.current = true
                    setInclinePct(preset)
                    setSavedNotice(null)
                  }}
                  style={
                    isSelected
                      ? { backgroundColor: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)' }
                      : { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-muted)', border: '1px solid var(--border)' }
                  }
                  className="rounded-lg py-2.5 text-sm font-semibold transition-colors"
                >
                  {preset}%
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Live estimated burn */}
      <div
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
        className="rounded-2xl px-5 py-4 mb-4 flex items-center justify-between"
      >
        <div>
          <p style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-medium">
            Estimated Burn
          </p>
          {!hasWeight && (
            <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
              Log weight to estimate burn
            </p>
          )}
        </div>
        <p style={{ color: 'var(--text-primary)' }} className="text-2xl font-bold tabular-nums">
          {estimatedKcal !== null ? (
            <>
              {estimatedKcal}
              <span style={{ color: 'var(--text-muted)' }} className="text-sm font-normal ml-1">
                kcal
              </span>
            </>
          ) : (
            '—'
          )}
        </p>
      </div>

      {/* Notes */}
      <div className="mb-4">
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

      {/* Save / Update buttons */}
      <div className={editingId ? 'grid grid-cols-2 gap-3 mb-8' : 'mb-8'}>
        {editingId && (
          <button
            type="button"
            onClick={handleCancelEdit}
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
            className="w-full rounded-xl py-4 text-sm font-semibold"
          >
            Cancel Edit
          </button>
        )}
        <button
          type="button"
          onClick={handleSave}
          disabled={!durationValid || !speedValid}
          style={{
            backgroundColor: 'var(--accent)',
            opacity: !durationValid || !speedValid ? 0.5 : 1,
          }}
          className="w-full rounded-xl py-4 text-sm font-semibold text-white transition-opacity"
        >
          {editingId ? 'Update Cardio Log' : 'Save Cardio Log'}
        </button>
      </div>

      {/* Cardio Logs for Selected Date */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2
            style={{ color: 'var(--text-muted)' }}
            className="text-xs font-semibold uppercase tracking-widest"
          >
            {isToday ? "Today's Cardio" : `Cardio (${selectedDate})`}
          </h2>
          {totalDateMinutes > 0 && (
            <span style={{ color: 'var(--accent)' }} className="text-xs font-semibold tabular-nums">
              {totalDateMinutes} min total
            </span>
          )}
        </div>

        {dateLogs.length === 0 ? (
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
            className="rounded-2xl p-5 text-sm text-center"
          >
            {isToday ? 'No cardio logged yet today' : `No cardio logged for ${selectedDate}`}
          </div>
        ) : (
          <div
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
            className="rounded-xl overflow-hidden"
          >
            {dateLogs.map((log, idx) => (
              <div
                key={log.id}
                style={idx < dateLogs.length - 1 ? { borderBottom: '1px solid var(--border)' } : undefined}
                className="flex items-center justify-between px-4 py-3 gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p style={{ color: 'var(--text-primary)' }} className="text-sm font-semibold tabular-nums">
                    {log.duration_minutes} min
                  </p>
                  <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5 tabular-nums">
                    {log.speed_kph} km/h · {log.incline_pct}% incline
                    {log.calories != null ? ` · ${log.calories} kcal` : ' · —'}
                  </p>
                  {log.notes && (
                    <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-1 truncate">
                      {log.notes}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleEdit(log)}
                    style={{ color: 'var(--accent)', border: '1px solid var(--border)' }}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium active:opacity-70"
                    aria-label={`Edit ${log.duration_minutes} minute cardio log`}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(log.id)}
                    style={{ color: 'var(--text-muted)', border: '1px solid var(--border)' }}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium active:opacity-70"
                    aria-label={`Delete ${log.duration_minutes} minute cardio log`}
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
