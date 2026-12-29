'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { usePhase } from '@/hooks/usePhase'
import { useWeightTrend } from '@/hooks/useWeightTrend'
import { pb, localStore } from '@/lib/pocketbase'
import type { AccentTheme, Phase } from '@/lib/pocketbase'
import { saveStandaloneTargets, updateActivePhase } from '@/lib/targets'
import {
  injectTheme,
  persistTheme,
  persistCountry,
  getPersistedTheme,
  getPersistedCountry,
  APP_THEMES,
  APP_THEME_META,
  getPersistedAppTheme,
  applyAppTheme,
  type AppTheme,
} from '@/lib/theme'
import { SMART_PARSER_ENDPOINT_KEY, SMART_PARSER_API_KEY } from '@/lib/smart-text-parser'
import { calcProteinGoal } from '@/lib/macros'
import type { ProteinGoalMethod } from '@/lib/macros'

// Static hex for theme swatches — must display all 8 colours simultaneously
// without overriding the current user's --accent CSS variable.
// Same justified exception as partner/page.tsx.
const ACCENT_HEX: Record<AccentTheme, string> = {
  electric_blue: '#3B82F6',
  soft_violet:   '#A78BFA',
  coral:         '#F97316',
  infrared:      '#EF4444',
  matrix:        '#22C55E',
  coral_burn:    '#FB923C',
  arctic:        '#67E8F9',
  gunmetal:      '#9CA3AF',
}

const ACCENT_LABELS: Record<AccentTheme, string> = {
  electric_blue: 'Blue',
  soft_violet:   'Violet',
  coral:         'Coral',
  infrared:      'Red',
  matrix:        'Green',
  coral_burn:    'Burn',
  arctic:        'Arctic',
  gunmetal:      'Steel',
}

const ACCENT_THEMES = Object.keys(ACCENT_HEX) as AccentTheme[]

const PROTEIN_METHOD_LABELS: Record<ProteinGoalMethod, string> = {
  g_per_kg:    'g / kg',
  g_per_lb:    'g / lb',
  fixed_grams: 'Fixed g',
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function SettingsPage() {
  const router = useRouter()
  const { user, isLoading: authLoading, logout, refreshUser } = useAuth()
  const { activePhase, standaloneTargets, refreshPhase } = usePhase()
  const { latestTrend } = useWeightTrend()

  const [displayName,   setDisplayName]   = useState('')
  const [trainCalInput, setTrainCalInput] = useState('')
  const [trainProtInput, setTrainProtInput] = useState('')
  const [restCalInput,  setRestCalInput]  = useState('')
  const [restProtInput, setRestProtInput] = useState('')
  const [appTheme,      setAppTheme]      = useState<AppTheme>('default')
  const [accentTheme,   setAccentTheme]   = useState<AccentTheme>('electric_blue')
  const [smartEndpoint, setSmartEndpoint] = useState('')
  const [smartApiKey,   setSmartApiKey]   = useState('')
  const [smartOpen,     setSmartOpen]     = useState(false)
  const [country,       setCountry]       = useState('UK')
  const [proteinMethod, setProteinMethod] = useState<ProteinGoalMethod>('g_per_kg')
  const [proteinValue,  setProteinValue]  = useState('2.2')
  const [emaSpan,       setEmaSpan]       = useState('7')
  const [cycleTracking, setCycleTracking] = useState(false)
  const [cardioTargetMin, setCardioTargetMin] = useState('')
  const [cardioDefaultSpeed, setCardioDefaultSpeed] = useState('4.0')
  const [cardioDefaultIncline, setCardioDefaultIncline] = useState<0 | 5 | 10>(5)
  const [isSaving,      setIsSaving]      = useState(false)
  const [savedMsg,      setSavedMsg]      = useState('')

  useEffect(() => {
    if (!authLoading && !user) router.push('/login')
  }, [authLoading, user, router])

  useEffect(() => {
    if (!user) return
    const storedTheme = getPersistedTheme()
    const storedCountry = getPersistedCountry()

    setDisplayName(user.display_name ?? '')
    setAppTheme(getPersistedAppTheme())
    setAccentTheme(storedTheme || user.accent_theme || 'electric_blue')
    if (typeof window !== 'undefined') {
      try {
        setSmartEndpoint(window.localStorage.getItem(SMART_PARSER_ENDPOINT_KEY) ?? '')
        setSmartApiKey(window.localStorage.getItem(SMART_PARSER_API_KEY) ?? '')
      } catch {
        // Ignore storage errors
      }
    }
    setCountry(storedCountry || user.country || 'UK')
    setProteinMethod(user.protein_goal_method ?? 'g_per_kg')
    const prot = user.protein_goal_value
    setProteinValue(prot && prot > 0 ? String(prot) : '2.2')
    const ema = user.ema_span_default
    setEmaSpan(ema && ema > 0 ? String(ema) : '7')
    setCycleTracking(user.cycle_tracking_enabled ?? false)

    const savedCardio = localStore.getCardioSettings()
    const targetMin = savedCardio?.cardio_target_minutes ?? user.cardio_target_minutes ?? 0
    setCardioTargetMin(targetMin > 0 ? String(targetMin) : '')
    const defaultSpeed = savedCardio?.cardio_default_speed_kph ?? user.cardio_default_speed_kph ?? 4.0
    setCardioDefaultSpeed(defaultSpeed > 0 ? String(defaultSpeed) : '4.0')
    const defaultIncline = savedCardio?.cardio_default_incline_pct ?? user.cardio_default_incline_pct ?? 5
    setCardioDefaultIncline(defaultIncline === 0 || defaultIncline === 5 || defaultIncline === 10 ? defaultIncline : 5)
  }, [user])

  // Keep daily targets inputs synchronized with single source of truth (active Phase -> standalone)
  useEffect(() => {
    if (activePhase) {
      setTrainCalInput(String(activePhase.train_calories))
      setTrainProtInput(String(activePhase.train_protein_g))
      setRestCalInput(String(activePhase.rest_calories))
      setRestProtInput(String(activePhase.rest_protein_g))
    } else if (standaloneTargets) {
      setTrainCalInput(String(standaloneTargets.train_calories))
      setTrainProtInput(String(standaloneTargets.train_protein_g))
      setRestCalInput(String(standaloneTargets.rest_calories))
      setRestProtInput(String(standaloneTargets.rest_protein_g))
    }
  }, [activePhase, standaloneTargets])

  if (authLoading || !user) {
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

  // Live protein goal preview using trend weight if available, else 80 kg fallback
  const previewWeightKg = latestTrend?.trend_weight_kg ?? 80
  const parsedValue = parseFloat(proteinValue)
  const proteinPreview =
    !isNaN(parsedValue) && parsedValue > 0
      ? calcProteinGoal(previewWeightKg, proteinMethod, parsedValue)
      : null

  async function handleSave() {
    if (!user) return
    setIsSaving(true)
    setSavedMsg('')
    try {
      // 1. Immediately persist app style, theme and country locally and apply CSS variables
      applyAppTheme(appTheme)
      persistTheme(accentTheme)
      persistCountry(country)
      injectTheme(accentTheme)
      if (typeof window !== 'undefined') {
        try {
          if (smartEndpoint.trim()) {
            window.localStorage.setItem(SMART_PARSER_ENDPOINT_KEY, smartEndpoint.trim())
          } else {
            window.localStorage.removeItem(SMART_PARSER_ENDPOINT_KEY)
          }
          if (smartApiKey.trim()) {
            window.localStorage.setItem(SMART_PARSER_API_KEY, smartApiKey.trim())
          } else {
            window.localStorage.removeItem(SMART_PARSER_API_KEY)
          }
        } catch {
          // Ignore storage errors
        }
      }

      const parsedEma  = parseInt(emaSpan, 10)
      const parsedProt = parseFloat(proteinValue)
      const finalEma = isNaN(parsedEma) || parsedEma <= 0 ? 7 : Math.max(3, Math.min(30, parsedEma))
      const finalProt = isNaN(parsedProt) || parsedProt <= 0 ? 2.2 : parsedProt

      const parsedCardioTarget = parseInt(cardioTargetMin, 10)
      const parsedCardioSpeed = parseFloat(cardioDefaultSpeed)
      const finalCardioTarget = isNaN(parsedCardioTarget) || parsedCardioTarget < 0 ? 0 : parsedCardioTarget
      const finalCardioSpeed = isNaN(parsedCardioSpeed) || parsedCardioSpeed <= 0 ? 4.0 : parsedCardioSpeed

      // Always persist standalone cardio settings locally so Dashboard/Cardio work without a Phase
      localStore.saveCardioSettings({
        cardio_target_minutes: finalCardioTarget,
        cardio_default_speed_kph: finalCardioSpeed,
        cardio_default_incline_pct: cardioDefaultIncline,
      })

      const isGuest = localStore.isGuestMode() || !pb.authStore.isValid

      // Sync Daily Targets through the single source of truth (partial patch on active Phase, else standalone)
      const parsedTC = parseFloat(trainCalInput)
      const parsedTP = parseFloat(trainProtInput)
      const parsedRC = restCalInput.trim() ? parseFloat(restCalInput) : parsedTC
      const parsedRP = restProtInput.trim() ? parseFloat(restProtInput) : parsedTP
      if (
        !isNaN(parsedTC) && parsedTC > 0 &&
        !isNaN(parsedTP) && parsedTP > 0 &&
        !isNaN(parsedRC) && parsedRC > 0 &&
        !isNaN(parsedRP) && parsedRP > 0
      ) {
        if (activePhase) {
          if (parsedTC >= 500 && parsedTC <= 10000 && parsedRC >= 500 && parsedRC <= 10000 &&
              parsedTP >= 50 && parsedTP <= 500 && parsedRP >= 50 && parsedRP <= 500) {
            await updateActivePhase({
              existing: activePhase,
              edits: {
                train_calories: Math.round(parsedTC),
                train_protein_g: Math.round(parsedTP * 10) / 10,
                rest_calories: Math.round(parsedRC),
                rest_protein_g: Math.round(parsedRP * 10) / 10,
              },
              isGuest,
              userId: user.id,
              updateRemote: isGuest
                ? undefined
                : async (id, patch) => (await pb.collection('phases').update(id, patch)) as Phase,
            })
            await refreshPhase()
          }
        } else {
          saveStandaloneTargets({
            train_calories: Math.round(parsedTC),
            train_protein_g: Math.round(parsedTP * 10) / 10,
            rest_calories: Math.round(parsedRC),
            rest_protein_g: Math.round(parsedRP * 10) / 10,
          })
          await refreshPhase()
        }
      }

      if (isGuest) {
        localStore.saveGuestProfile({
          display_name: displayName.trim() || user.display_name,
          accent_theme: accentTheme,
          country,
          protein_goal_method: proteinMethod,
          protein_goal_value: finalProt,
          ema_span_default: finalEma,
          cycle_tracking_enabled: cycleTracking,
          cardio_target_minutes: finalCardioTarget,
          cardio_default_speed_kph: finalCardioSpeed,
          cardio_default_incline_pct: cardioDefaultIncline,
        })
        await refreshUser()
      } else if (user.id) {
        try {
          const updatedUser = await pb.collection('users').update(user.id, {
            display_name:           displayName.trim() || user.display_name,
            accent_theme:           accentTheme,
            country,
            sex:                    user.sex || 'male',
            protein_goal_method:    proteinMethod,
            protein_goal_value:     finalProt,
            ema_span_default:       finalEma,
            cycle_tracking_enabled: cycleTracking,
            cardio_target_minutes: finalCardioTarget,
            cardio_default_speed_kph: finalCardioSpeed,
            cardio_default_incline_pct: cardioDefaultIncline,
          })
          try {
            pb.authStore.save(pb.authStore.token, updatedUser)
          } catch {
            // Suppress non-critical authStore sync rejections
          }
        } catch (updateErr) {
          console.warn('Backend update failed (running offline or network error):', updateErr)
        }
      }

      setEmaSpan(String(finalEma))
      setProteinValue(String(finalProt))
      setCardioTargetMin(finalCardioTarget > 0 ? String(finalCardioTarget) : '')
      setCardioDefaultSpeed(String(finalCardioSpeed))
      setSavedMsg('Saved')
      setTimeout(() => setSavedMsg(''), 2000)
    } catch (err) {
      setSavedMsg(err instanceof Error ? err.message : 'Save failed')
      setTimeout(() => setSavedMsg(''), 3000)
    } finally {
      setIsSaving(false)
    }
  }

  function handleThemeSelect(theme: AccentTheme) {
    setAccentTheme(theme)
    persistTheme(theme)
    injectTheme(theme)
  }

  function handleAppThemeSelect(theme: AppTheme) {
    setAppTheme(theme)
    applyAppTheme(theme)
  }

  function handleCountrySelect(selectedCountry: string) {
    setCountry(selectedCountry)
    persistCountry(selectedCountry)
  }

  return (
    <main
      style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
      className="max-w-lg mx-auto px-4 py-6 pb-24"
    >
      <header className="mb-6">
        <h1 style={{ color: 'var(--text-primary)' }} className="text-lg font-semibold">
          Settings
        </h1>
      </header>

      {/* ── DISPLAY ── */}
      <section className="mb-6">
        <h2
          style={{ color: 'var(--text-muted)' }}
          className="text-xs font-semibold uppercase tracking-widest mb-3"
        >
          Display
        </h2>
        <div
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
          className="rounded-xl overflow-hidden"
        >
          <div
            style={{ borderBottom: '1px solid var(--border)' }}
            className="flex items-center px-4 py-3 gap-3"
          >
            <label style={{ color: 'var(--text-muted)' }} className="text-sm w-16 shrink-0">
              Name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              style={{ backgroundColor: 'transparent', color: 'var(--text-primary)' }}
              className="flex-1 text-sm outline-none"
              placeholder="Display name"
            />
          </div>

          {/* Country Selection for Open Food Facts */}
          <div
            style={{ borderBottom: '1px solid var(--border)' }}
            className="flex items-center px-4 py-3 gap-3"
          >
            <label style={{ color: 'var(--text-muted)' }} className="text-sm w-16 shrink-0">
              Country
            </label>
            <select
              value={country}
              onChange={(e) => handleCountrySelect(e.target.value)}
              style={{
                backgroundColor: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border)',
              }}
              className="rounded-lg px-3 py-1.5 text-sm outline-none cursor-pointer"
            >
              <option value="UK">United Kingdom (UK)</option>
              <option value="US">United States (US)</option>
              <option value="CA">Canada (CA)</option>
              <option value="AU">Australia (AU)</option>
              <option value="DE">Germany (DE)</option>
              <option value="FR">France (FR)</option>
              <option value="ES">Spain (ES)</option>
              <option value="IT">Italy (IT)</option>
            </select>
          </div>

          <div
            style={{ borderBottom: '1px solid var(--border)' }}
            className="px-4 py-3"
          >
            <p style={{ color: 'var(--text-muted)' }} className="text-sm mb-3">
              App style
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {APP_THEMES.map((themeId) => {
                const meta = APP_THEME_META[themeId]
                const selected = appTheme === themeId
                return (
                  <button
                    key={themeId}
                    type="button"
                    onClick={() => handleAppThemeSelect(themeId)}
                    style={{
                      backgroundColor: meta.bg,
                      border: `2px solid ${selected ? meta.proteinBar : meta.border}`,
                      borderRadius: meta.radius,
                    }}
                    className="p-2.5 text-left transition-all active:opacity-85"
                    aria-pressed={selected}
                  >
                    {/* Live mini card swatch */}
                    <div
                      style={{
                        backgroundColor: meta.card,
                        border: `1px solid ${meta.border}`,
                        borderRadius: `calc(${meta.radius} * 0.6)`,
                      }}
                      className="p-2 mb-2"
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span
                          style={{ color: meta.text }}
                          className="text-[11px] font-bold leading-none"
                        >
                          {meta.name}
                        </span>
                        {selected && (
                          <span
                            style={{ color: meta.proteinBar }}
                            className="text-[10px] font-bold leading-none"
                          >
                            ✓
                          </span>
                        )}
                      </div>
                      <div
                        style={{ backgroundColor: meta.bg }}
                        className="h-1.5 rounded-full overflow-hidden mb-1"
                      >
                        <div
                          style={{ backgroundColor: meta.proteinBar, width: '72%' }}
                          className="h-full rounded-full"
                        />
                      </div>
                      <div
                        style={{ backgroundColor: meta.bg }}
                        className="h-1.5 rounded-full overflow-hidden"
                      >
                        <div
                          style={{ backgroundColor: meta.calorieBar, width: '54%' }}
                          className="h-full rounded-full"
                        />
                      </div>
                    </div>
                    <p
                      style={{ color: meta.muted }}
                      className="text-[10px] leading-tight px-0.5"
                    >
                      {meta.subtitle}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="px-4 py-3">
            <p style={{ color: 'var(--text-muted)' }} className="text-sm mb-3">
              Accent colour
            </p>
            <div className="grid grid-cols-4 gap-2">
              {ACCENT_THEMES.map((theme) => (
                <button
                  key={theme}
                  onClick={() => handleThemeSelect(theme)}
                  style={{
                    backgroundColor: ACCENT_HEX[theme],
                    outline: accentTheme === theme ? `2px solid ${ACCENT_HEX[theme]}` : 'none',
                    outlineOffset: '3px',
                  }}
                  className="rounded-lg py-2 text-xs font-semibold text-white transition-opacity active:opacity-80"
                >
                  {ACCENT_LABELS[theme]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── DAILY TARGETS (SINGLE SOURCE OF TRUTH) ── */}
      <section className="mb-6">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2
            style={{ color: 'var(--text-muted)' }}
            className="text-xs font-semibold uppercase tracking-widest"
          >
            Daily Targets
          </h2>
          <span
            style={{
              color: 'var(--accent)',
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border)',
            }}
            className="text-[10px] font-semibold rounded-full px-2.5 py-0.5 truncate max-w-[65%]"
          >
            {activePhase
              ? `Editing active phase: ${activePhase.name}`
              : 'Standalone targets'}
          </span>
        </div>

        <div className="vm-card overflow-hidden">
          <div
            style={{ borderBottom: '1px solid var(--border)' }}
            className="px-4 py-3"
          >
            <p style={{ color: 'var(--text-muted)' }} className="text-[11px] uppercase tracking-wider font-semibold mb-2">
              Training Day
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="numeric"
                  value={trainCalInput}
                  onChange={(e) => setTrainCalInput(e.target.value)}
                  placeholder="kcal"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full min-w-0 rounded-lg px-3 py-1.5 text-sm outline-none tabular-nums"
                  aria-label="Training day calories"
                />
                <span style={{ color: 'var(--text-muted)' }} className="text-xs shrink-0">kcal</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={trainProtInput}
                  onChange={(e) => setTrainProtInput(e.target.value)}
                  placeholder="g P"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full min-w-0 rounded-lg px-3 py-1.5 text-sm outline-none tabular-nums"
                  aria-label="Training day protein"
                />
                <span style={{ color: 'var(--text-muted)' }} className="text-xs shrink-0">g P</span>
              </div>
            </div>
          </div>

          <div className="px-4 py-3">
            <p style={{ color: 'var(--text-muted)' }} className="text-[11px] uppercase tracking-wider font-semibold mb-2">
              Rest Day
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="numeric"
                  value={restCalInput}
                  onChange={(e) => setRestCalInput(e.target.value)}
                  placeholder="kcal"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full min-w-0 rounded-lg px-3 py-1.5 text-sm outline-none tabular-nums"
                  aria-label="Rest day calories"
                />
                <span style={{ color: 'var(--text-muted)' }} className="text-xs shrink-0">kcal</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={restProtInput}
                  onChange={(e) => setRestProtInput(e.target.value)}
                  placeholder="g P"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full min-w-0 rounded-lg px-3 py-1.5 text-sm outline-none tabular-nums"
                  aria-label="Rest day protein"
                />
                <span style={{ color: 'var(--text-muted)' }} className="text-xs shrink-0">g P</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── PROTEIN GOAL ── */}
      <section className="mb-6">
        <h2
          style={{ color: 'var(--text-muted)' }}
          className="text-xs font-semibold uppercase tracking-widest mb-3"
        >
          Protein Goal
        </h2>
        <div
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
          className="rounded-xl overflow-hidden"
        >
          {/* Method segmented control */}
          <div
            style={{ borderBottom: '1px solid var(--border)' }}
            className="flex px-4 py-3 gap-2"
          >
            {(Object.keys(PROTEIN_METHOD_LABELS) as ProteinGoalMethod[]).map((method) => (
              <button
                key={method}
                onClick={() => setProteinMethod(method)}
                style={
                  proteinMethod === method
                    ? { backgroundColor: 'var(--accent)', color: '#fff' }
                    : {
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--text-muted)',
                        border: '1px solid var(--border)',
                      }
                }
                className="flex-1 rounded-lg py-1.5 text-xs font-semibold transition-all"
              >
                {PROTEIN_METHOD_LABELS[method]}
              </button>
            ))}
          </div>

          {/* Value + live preview */}
          <div className="flex items-center px-4 py-3 gap-3">
            <label style={{ color: 'var(--text-muted)' }} className="text-sm shrink-0">
              {proteinMethod === 'fixed_grams' ? 'Grams' : 'Multiplier'}
            </label>
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              value={proteinValue}
              onChange={(e) => setProteinValue(e.target.value)}
              style={{ backgroundColor: 'transparent', color: 'var(--text-primary)' }}
              className="flex-1 text-sm outline-none text-right"
            />
            {proteinPreview !== null && (
              <span style={{ color: 'var(--accent)' }} className="text-sm font-semibold shrink-0">
                = {proteinPreview}g P
              </span>
            )}
          </div>
        </div>
      </section>

      {/* ── WEIGHT TRACKING ── */}
      <section className="mb-6">
        <h2
          style={{ color: 'var(--text-muted)' }}
          className="text-xs font-semibold uppercase tracking-widest mb-3"
        >
          Weight Tracking
        </h2>
        <div
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
          className="rounded-xl overflow-hidden"
        >
          <div
            style={user.sex === 'female' ? { borderBottom: '1px solid var(--border)' } : {}}
            className="flex items-center px-4 py-3 gap-3"
          >
            <div className="flex-1">
              <p style={{ color: 'var(--text-primary)' }} className="text-sm">
                EMA smoothing span
              </p>
              <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
                Days used in weight trend calculation (3–30)
              </p>
            </div>
            <input
              type="number"
              inputMode="numeric"
              min={3}
              max={30}
              value={emaSpan}
              onChange={(e) => setEmaSpan(e.target.value)}
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="w-16 text-center rounded-lg py-1.5 text-sm"
            />
          </div>

          {/* Cycle-aware smoothing — female only */}
          {user.sex === 'female' && (
            <div className="flex items-center justify-between px-4 py-3">
              <div>
                <p style={{ color: 'var(--text-primary)' }} className="text-sm">
                  Cycle-aware smoothing
                </p>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
                  Increases EMA span for 5 days after Day 1
                </p>
              </div>
              <button
                onClick={() => setCycleTracking((v) => !v)}
                style={
                  cycleTracking
                    ? { backgroundColor: 'var(--accent)' }
                    : { backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)' }
                }
                className="relative w-11 h-6 rounded-full transition-all shrink-0 ml-4"
                aria-label={cycleTracking ? 'Disable cycle tracking' : 'Enable cycle tracking'}
              >
                <span
                  style={{ left: cycleTracking ? '1.25rem' : '0.125rem' }}
                  className="absolute top-0.5 w-5 h-5 rounded-full transition-all bg-white"
                />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* ── CARDIO TARGET ── */}
      <section className="mb-6">
        <h2
          style={{ color: 'var(--text-muted)' }}
          className="text-xs font-semibold uppercase tracking-widest mb-3"
        >
          Cardio Target
        </h2>
        <div
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
          className="rounded-xl overflow-hidden"
        >
          <div
            style={{ borderBottom: '1px solid var(--border)' }}
            className="flex items-center px-4 py-3 gap-3"
          >
            <div className="flex-1">
              <p style={{ color: 'var(--text-primary)' }} className="text-sm">
                Daily target
              </p>
              <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
                Used when no active phase overrides it
              </p>
            </div>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={cardioTargetMin}
              onChange={(e) => setCardioTargetMin(e.target.value)}
              placeholder="0"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="w-20 text-center rounded-lg py-1.5 text-sm tabular-nums"
            />
            <span style={{ color: 'var(--text-muted)' }} className="text-xs shrink-0">
              min
            </span>
          </div>

          <div
            style={{ borderBottom: '1px solid var(--border)' }}
            className="flex items-center px-4 py-3 gap-3"
          >
            <p style={{ color: 'var(--text-primary)' }} className="text-sm flex-1">
              Default speed
            </p>
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              value={cardioDefaultSpeed}
              onChange={(e) => setCardioDefaultSpeed(e.target.value)}
              placeholder="4.0"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="w-20 text-center rounded-lg py-1.5 text-sm tabular-nums"
            />
            <span style={{ color: 'var(--text-muted)' }} className="text-xs shrink-0">
              km/h
            </span>
          </div>

          <div className="px-4 py-3">
            <p style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-wider font-medium mb-2">
              Default incline
            </p>
            <div className="grid grid-cols-3 gap-2">
              {([0, 5, 10] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCardioDefaultIncline(preset)}
                  style={
                    cardioDefaultIncline === preset
                      ? { backgroundColor: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)' }
                      : {
                          backgroundColor: 'var(--bg-secondary)',
                          color: 'var(--text-muted)',
                          border: '1px solid var(--border)',
                        }
                  }
                  className="rounded-lg py-1.5 text-xs font-semibold transition-all"
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── SMART TEXT AI ENDPOINT (OPTIONAL) ── */}
      <section className="mb-6">
        <div className="vm-card overflow-hidden">
          <button
            type="button"
            onClick={() => setSmartOpen((o) => !o)}
            className="w-full flex items-center justify-between px-4 py-3 text-left"
          >
            <div>
              <p style={{ color: 'var(--text-primary)' }} className="text-sm font-medium">
                Smart Text AI Endpoint
              </p>
              <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
                Optional — works offline with local matcher by default
              </p>
            </div>
            <span style={{ color: 'var(--text-muted)' }} className="text-lg leading-none ml-3">
              {smartOpen ? '−' : '+'}
            </span>
          </button>

          {smartOpen && (
            <div
              style={{ borderTop: '1px solid var(--border)' }}
              className="px-4 py-3 flex flex-col gap-3"
            >
              <div>
                <label
                  htmlFor="smart-endpoint"
                  style={{ color: 'var(--text-muted)' }}
                  className="block text-xs uppercase tracking-wider font-medium mb-1"
                >
                  Endpoint URL
                </label>
                <input
                  id="smart-endpoint"
                  type="url"
                  value={smartEndpoint}
                  onChange={(e) => setSmartEndpoint(e.target.value)}
                  placeholder="https://your-endpoint.example/parse-meal"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full rounded-lg px-3 py-2 text-xs outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="smart-api-key"
                  style={{ color: 'var(--text-muted)' }}
                  className="block text-xs uppercase tracking-wider font-medium mb-1"
                >
                  API Key (optional)
                </label>
                <input
                  id="smart-api-key"
                  type="password"
                  value={smartApiKey}
                  onChange={(e) => setSmartApiKey(e.target.value)}
                  placeholder="Bearer token stored locally"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full rounded-lg px-3 py-2 text-xs outline-none"
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ── SAVE ── */}
      <button
        onClick={handleSave}
        disabled={isSaving}
        style={{ backgroundColor: 'var(--accent)' }}
        className="w-full rounded-xl py-3.5 text-sm font-semibold text-white transition-opacity disabled:opacity-50 mb-4"
      >
        <span
          style={
            savedMsg && /failed|error/i.test(savedMsg)
              ? { color: 'var(--text-muted)' }
              : undefined
          }
        >
          {isSaving ? 'Saving…' : savedMsg || 'Save Changes'}
        </span>
      </button>

      {/* ── SIGN OUT ── */}
      <button
        onClick={logout}
        style={{ color: 'var(--text-muted)', border: '1px solid var(--border)' }}
        className="w-full rounded-xl py-3.5 text-sm font-medium transition-opacity active:opacity-80"
      >
        Sign out
      </button>
    </main>
  )
}
