'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { pb } from '@/lib/pocketbase'
import type { Phase, MealLog, UserProfile } from '@/lib/pocketbase'
import type { AccentTheme } from '@/lib/pocketbase'
import { sevenDayMacroAverage } from '@/lib/macros'
import type { MacroTotals } from '@/lib/macros'

// Static hex lookup for displaying the partner's accent as a badge only.
// We must NOT call injectTheme() here — that would override the current
// user's theme. This map is the justified exception to the no-hex rule.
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

const PHASE_TYPE_LABEL: Record<Phase['phase_type'], string> = {
  bulk:        'Bulk',
  cut:         'Cut',
  maintenance: 'Maintenance',
  recomp:      'Recomp',
}

interface PartnerData {
  partner: UserProfile
  activePhase: Phase | null
  sevenDayAvg: MacroTotals
}

function sevenDaysAgo(): string {
  const d = new Date()
  d.setDate(d.getDate() - 7)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day} 00:00:00`
}

export default function PartnerPage() {
  const { user, isLoading: authLoading } = useAuth()
  const [partnerData, setPartnerData] = useState<PartnerData | null>(null)
  const [noPartner, setNoPartner] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const currentUserId = pb.authStore.model?.id || user?.id
    if (!currentUserId || !pb.authStore.isValid) {
      setIsLoading(false)
      return
    }

    let cancelled = false

    const load = async () => {
      try {
        setIsLoading(true)
        setError(null)

        // Find partner: authenticated user with partner sharing enabled, not the current user
        const usersResult = await pb.collection('users').getList(1, 5, {
          filter: pb.filter('show_in_partner_dashboard = true && id != {:currentUserId}', { currentUserId }),
        })

        if (usersResult.items.length === 0) {
          if (!cancelled) setNoPartner(true)
          return
        }

        const partner = usersResult.items[0] as unknown as UserProfile

        // Fetch partner's active phase (allowed by migration 006)
        const phaseResult = await pb.collection('phases').getList(1, 1, {
          filter: pb.filter('user = {:partnerId} && status = "active"', { partnerId: partner.id }),
          sort: '-start_date',
        })
        const activePhase = (phaseResult.items[0] as Phase) ?? null

        // Fetch partner's meal_logs for the last 7 days (allowed by migration 006)
        // We only aggregate totals — individual records are never rendered in the UI
        const sevenDays = sevenDaysAgo()
        const logsResult = await pb.collection('meal_logs').getList(1, 500, {
          filter: pb.filter('user = {:partnerId} && date >= {:sevenDays}', { partnerId: partner.id, sevenDays }),
          sort: '+date',
        })
        const logs = logsResult.items as MealLog[]

        // Aggregate per calendar day, then compute 7-day average
        const byDay = new Map<string, MacroTotals>()
        for (const log of logs) {
          const day = log.date.slice(0, 10)
          const prev = byDay.get(day) ?? { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
          byDay.set(day, {
            calories:   prev.calories  + (log.calories  ?? 0),
            protein_g:  prev.protein_g + (log.protein_g ?? 0),
            carbs_g:    prev.carbs_g   + (log.carbs_g   ?? 0),
            fat_g:      prev.fat_g     + (log.fat_g     ?? 0),
          })
        }
        const sevenDayAvg = sevenDayMacroAverage([...byDay.values()])

        if (!cancelled) {
          setPartnerData({ partner, activePhase, sevenDayAvg })
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load partner data')
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [user])

  if (authLoading || isLoading) {
    return (
      <div
        style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
        className="flex items-center justify-center"
      >
        <p style={{ color: 'var(--text-muted)' }} className="text-sm animate-pulse">
          Loading…
        </p>
      </div>
    )
  }

  return (
    <main
      style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
      className="max-w-lg mx-auto px-4 py-6 pb-24"
    >
      <div className="mb-6">
        <Link href="/dashboard" style={{ color: 'var(--text-muted)' }} className="text-sm">
          ← Back
        </Link>
      </div>

      <h1 style={{ color: 'var(--text-primary)' }} className="text-xl font-bold mb-6">
        Partner Dashboard
      </h1>

      {error && (
        <p
          style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-card)' }}
          className="text-sm rounded-xl px-4 py-3 mb-4"
        >
          {error}
        </p>
      )}

      {noPartner && !error && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)',
          }}
          className="rounded-2xl p-6 text-sm text-center"
        >
          Your partner hasn&apos;t enabled sharing yet
        </div>
      )}

      {partnerData && (
        <div className="flex flex-col gap-4">
          {/* Partner identity */}
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border)',
            }}
            className="rounded-2xl px-5 py-4 flex items-center gap-3"
          >
            <span
              style={{
                backgroundColor: ACCENT_HEX[partnerData.partner.accent_theme],
                opacity: 0.2,
              }}
              className="w-10 h-10 rounded-full shrink-0"
            />
            <div>
              <p style={{ color: 'var(--text-primary)' }} className="font-semibold">
                {partnerData.partner.display_name}
              </p>
              {partnerData.activePhase ? (
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span style={{ color: 'var(--text-muted)' }} className="text-sm">
                    {partnerData.activePhase.name}
                  </span>
                  <span
                    style={{
                      color: ACCENT_HEX[partnerData.partner.accent_theme],
                      border: `1px solid ${ACCENT_HEX[partnerData.partner.accent_theme]}`,
                    }}
                    className="text-xs font-bold uppercase tracking-widest px-1.5 py-0.5 rounded"
                  >
                    {PHASE_TYPE_LABEL[partnerData.activePhase.phase_type]}
                  </span>
                </div>
              ) : (
                <p style={{ color: 'var(--text-muted)' }} className="text-sm mt-0.5">
                  No active phase
                </p>
              )}
            </div>
          </div>

          {/* 7-day macro averages */}
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border)',
            }}
            className="rounded-2xl px-5 py-5"
          >
            <p style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-semibold mb-4">
              7-Day Averages
            </p>

            {/* Protein — most prominent */}
            <div className="mb-4">
              <p
                style={{ color: ACCENT_HEX[partnerData.partner.accent_theme] }}
                className="text-4xl font-bold tabular-nums"
              >
                {Math.round(partnerData.sevenDayAvg.protein_g)}
                <span className="text-base font-normal ml-1">g protein</span>
              </p>
            </div>

            <div>
              <p style={{ color: 'var(--text-primary)' }} className="text-2xl font-bold tabular-nums">
                {Math.round(partnerData.sevenDayAvg.calories)}
                <span
                  style={{ color: 'var(--text-muted)' }}
                  className="text-base font-normal ml-1"
                >
                  kcal
                </span>
              </p>
            </div>
          </div>

          {/* Privacy note */}
          <p style={{ color: 'var(--text-muted)' }} className="text-xs text-center px-2">
            Showing 7-day averages only — detailed data is private
          </p>
        </div>
      )}
    </main>
  )
}
