// =============================================================================
// lib/cardio.ts — Cardio / Treadmill calculations
// VibeMacros V2
//
// Pure helpers for treadmill cardio tracking based on the ACSM walking equation:
//   VO2 (ml/min/kg) = 3.5 + 0.1 * v + 1.8 * v * g
// where v = speed in m/min and g = incline as a fraction (e.g. 1% = 0.01).
// Energy expenditure: kcal = VO2 * weight_kg * duration_min / 200
// =============================================================================

import type { CardioLog, CardioTargetSettings, Phase } from './types'

/**
 * Calculate calories burned on a treadmill using the ACSM walking equation.
 *
 * @param weight_kg      Body weight in kilograms
 * @param speed_kph      Treadmill speed in km/h
 * @param incline_pct    Treadmill incline as a percentage (e.g. 1 = 1%)
 * @param duration_min   Duration in minutes
 * @returns Calories burned, rounded to the nearest whole kcal
 */
export function calculateTreadmillCalories(
  weight_kg: number,
  speed_kph: number,
  incline_pct: number,
  duration_min: number,
): number {
  const v_m_min = (speed_kph * 1000) / 60
  const g = incline_pct / 100
  const vo2 = 3.5 + 0.1 * v_m_min + 1.8 * v_m_min * g
  const kcal = (vo2 * weight_kg * duration_min) / 200
  return Math.round(kcal)
}

export interface CardioProgress {
  target_minutes: number
  achieved_minutes: number
  pct: number
}

/**
 * Calculate cardio progress toward a daily target in minutes.
 *
 * @param logs           Cardio logs to count (usually the ones for the target day)
 * @param target_minutes Daily cardio target in minutes
 * @returns Minutes achieved and percentage of the target reached (capped at 100)
 */
export function getCardioProgress(logs: CardioLog[], target_minutes: number): CardioProgress {
  const achieved_minutes = logs.reduce((sum, l) => sum + (l.duration_minutes || 0), 0)
  if (!target_minutes || target_minutes <= 0) {
    return { target_minutes, achieved_minutes, pct: 0 }
  }
  const pct = Math.min(Math.round((achieved_minutes / target_minutes) * 100), 100)
  return { target_minutes, achieved_minutes, pct }
}

/**
 * Resolve effective cardio target & defaults.
 * An active Phase with cardio values set takes precedence; otherwise falls back
 * to standalone user/local cardio settings, then sensible defaults.
 */
export function resolveCardioTarget(
  activePhase?: Pick<
    Phase,
    'cardio_target_minutes' | 'cardio_default_speed_kph' | 'cardio_default_incline_pct'
  > | null,
  standaloneSettings?: Partial<CardioTargetSettings> | null,
): CardioTargetSettings {
  const phaseTarget = activePhase?.cardio_target_minutes
  const standaloneTarget = standaloneSettings?.cardio_target_minutes
  const cardio_target_minutes =
    typeof phaseTarget === 'number' && !isNaN(phaseTarget) && phaseTarget > 0
      ? phaseTarget
      : typeof standaloneTarget === 'number' && !isNaN(standaloneTarget) && standaloneTarget > 0
      ? standaloneTarget
      : 0

  const phaseSpeed = activePhase?.cardio_default_speed_kph
  const standaloneSpeed = standaloneSettings?.cardio_default_speed_kph
  const cardio_default_speed_kph =
    typeof phaseSpeed === 'number' && !isNaN(phaseSpeed) && phaseSpeed > 0
      ? phaseSpeed
      : typeof standaloneSpeed === 'number' && !isNaN(standaloneSpeed) && standaloneSpeed > 0
      ? standaloneSpeed
      : 4.0

  const phaseIncline = activePhase?.cardio_default_incline_pct
  const standaloneIncline = standaloneSettings?.cardio_default_incline_pct
  const cardio_default_incline_pct: 0 | 5 | 10 =
    phaseIncline === 0 || phaseIncline === 5 || phaseIncline === 10
      ? phaseIncline
      : standaloneIncline === 0 || standaloneIncline === 5 || standaloneIncline === 10
      ? standaloneIncline
      : 5

  return {
    cardio_target_minutes,
    cardio_default_speed_kph,
    cardio_default_incline_pct,
  }
}