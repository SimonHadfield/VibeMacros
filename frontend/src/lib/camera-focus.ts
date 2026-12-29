export interface CameraFocusCapabilities {
  focusMode?: string[]
  focusDistance?: {
    min?: number
    max?: number
    step?: number
  }
  pointsOfInterest?: unknown
}

export interface CameraFocusSettings {
  focusMode?: string
  focusDistance?: number
}

export interface FocusTrackLike {
  readyState?: string
  getCapabilities?: () => CameraFocusCapabilities
  getSettings?: () => CameraFocusSettings
  applyConstraints: (constraints: MediaTrackConstraints) => Promise<void>
}

export interface TapFocusResult {
  focused: boolean
  strategy: 'single-shot-poi' | 'single-shot' | 'manual-toggle' | 'continuous' | 'unsupported'
}

const SINGLE_SHOT_RETURN_MS = 650
const MANUAL_TOGGLE_RETURN_MS = 180

function getTrackCapabilities(track: FocusTrackLike): CameraFocusCapabilities | null {
  if (typeof track.getCapabilities !== 'function') return null
  try {
    return track.getCapabilities() ?? null
  } catch {
    return null
  }
}

function getFocusModes(caps: CameraFocusCapabilities | null): string[] {
  return caps && Array.isArray(caps.focusMode) ? caps.focusMode : []
}

async function applyAdvancedConstraint(
  track: FocusTrackLike,
  constraint: Record<string, unknown>
): Promise<boolean> {
  try {
    await track.applyConstraints({
      advanced: [constraint as MediaTrackConstraintSet],
    })
    return true
  } catch {
    return false
  }
}

function computeManualFocusDistanceNudge(track: FocusTrackLike, caps: CameraFocusCapabilities | null): number | null {
  const distCap = caps?.focusDistance
  if (!distCap || typeof distCap.min !== 'number' || typeof distCap.max !== 'number') {
    return null
  }
  const { min, max } = distCap
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return null
  }

  let current: number | undefined
  if (typeof track.getSettings === 'function') {
    try {
      current = track.getSettings()?.focusDistance
    } catch {
      current = undefined
    }
  }

  const span = max - min
  const nearTarget = min + span * 0.15
  const midTarget = min + span * 0.4
  const candidate =
    typeof current === 'number' && Number.isFinite(current) && Math.abs(current - nearTarget) < span * 0.15
      ? midTarget
      : nearTarget

  return Math.max(min, Math.min(max, candidate))
}

/**
 * Returns true if the video track advertises any controllable focus mode.
 */
export function hasFocusCapability(track: FocusTrackLike | null): boolean {
  if (!track || track.readyState === 'ended') return false
  const modes = getFocusModes(getTrackCapabilities(track))
  return modes.includes('single-shot') || modes.includes('manual') || modes.includes('continuous')
}

/**
 * Enables continuous autofocus when advertised by the track capabilities.
 */
export async function applyContinuousFocus(track: FocusTrackLike | null): Promise<boolean> {
  if (!track || track.readyState === 'ended') return false
  const modes = getFocusModes(getTrackCapabilities(track))
  if (!modes.includes('continuous')) return false
  return applyAdvancedConstraint(track, { focusMode: 'continuous' })
}

/**
 * Triggers a hardware refocus sequence on Android Chromium WebView and other mobile browsers.
 * Prefers `single-shot` (with `pointsOfInterest` only when advertised), falls back to a
 * `manual` -> `continuous` toggle (with optional `focusDistance` nudge) to break stale AF locks,
 * and avoids silently reporting success when focus constraints are unsupported.
 */
export async function triggerTapRefocus(
  track: FocusTrackLike | null,
  point: { x: number; y: number },
  scheduleFollowUp: (fn: () => void, delayMs: number) => void
): Promise<TapFocusResult> {
  if (!track || track.readyState === 'ended') {
    return { focused: false, strategy: 'unsupported' }
  }

  const caps = getTrackCapabilities(track)
  const modes = getFocusModes(caps)
  const hasSingleShot = modes.includes('single-shot')
  const hasManual = modes.includes('manual')
  const hasContinuous = modes.includes('continuous')
  const hasPoi = Boolean(caps && 'pointsOfInterest' in caps)

  const clampedX = Math.max(0, Math.min(1, point.x))
  const clampedY = Math.max(0, Math.min(1, point.y))

  // 1. Single-shot AF path
  if (hasSingleShot) {
    if (hasPoi) {
      const poiOk = await applyAdvancedConstraint(track, {
        focusMode: 'single-shot',
        pointsOfInterest: [{ x: clampedX, y: clampedY }],
      })
      if (poiOk) {
        if (hasContinuous) {
          scheduleFollowUp(() => {
            void applyAdvancedConstraint(track, { focusMode: 'continuous' })
          }, SINGLE_SHOT_RETURN_MS)
        }
        return { focused: true, strategy: 'single-shot-poi' }
      }
    }

    const singleShotOk = await applyAdvancedConstraint(track, { focusMode: 'single-shot' })
    if (singleShotOk) {
      if (hasContinuous) {
        scheduleFollowUp(() => {
          void applyAdvancedConstraint(track, { focusMode: 'continuous' })
        }, SINGLE_SHOT_RETURN_MS)
      }
      return { focused: true, strategy: 'single-shot' }
    }
  }

  // 2. Manual -> continuous toggle to force Camera2 AF re-hunt
  if (hasManual && hasContinuous) {
    const nudge = computeManualFocusDistanceNudge(track, caps)
    let manualOk = false
    if (nudge !== null) {
      manualOk = await applyAdvancedConstraint(track, {
        focusMode: 'manual',
        focusDistance: nudge,
      })
    }
    if (!manualOk) {
      manualOk = await applyAdvancedConstraint(track, { focusMode: 'manual' })
    }
    if (manualOk) {
      scheduleFollowUp(() => {
        void applyAdvancedConstraint(track, { focusMode: 'continuous' })
      }, MANUAL_TOGGLE_RETURN_MS)
      return { focused: true, strategy: 'manual-toggle' }
    }
  }

  // 3. Continuous-only fallback
  if (hasContinuous) {
    const contOk = await applyAdvancedConstraint(track, { focusMode: 'continuous' })
    if (contOk) {
      return { focused: true, strategy: 'continuous' }
    }
  }

  return { focused: false, strategy: 'unsupported' }
}
