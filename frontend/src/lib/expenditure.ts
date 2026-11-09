// =============================================================================
// lib/expenditure.ts — Phase 3 Dynamic Energy Expenditure (True TDEE Engine)
// VibeMacros V2.1.0 / Phase 3
//
// Calculates dynamic energy expenditure (TDEE) by analyzing daily caloric intake
// against the rate of change in exponential moving average (EMA) trend weight
// over a rolling 14- to 21-day window:
//
//   Energy Balance = Intake_avg - (Delta_Trend_Weight_kg * 7700 / Days)
//
// Adherence-neutral coaching recommendations calculate mathematical adjustments
// according to phase type (cut, bulk, maintenance, recomp) with zero guilt/red alerts.
// =============================================================================

export const KCAL_PER_KG_FAT = 7700;
export const DEFAULT_TDEE_WINDOW_DAYS = 14;

export interface DailyCalorieLog {
  date: string; // YYYY-MM-DD
  calories: number;
}

export interface TrendWeightLog {
  date: string; // YYYY-MM-DD
  trend_weight_kg: number;
}

export interface ExpenditureResult {
  tdee: number;                    // Calculated True TDEE in kcal/day (rounded integer)
  avgCalories: number;             // Average daily caloric intake over the window
  deltaTrendWeightKg: number;      // Net change in trend weight across the window (end - start)
  daysCounted: number;             // Number of days in the calculation window
  weightChangeKcalPerDay: number;  // Caloric surplus/deficit represented by the weight delta
  confidence: "high" | "moderate" | "low" | "insufficient";
}

export interface TargetAdjustmentRecommendation {
  currentTDEE: number;
  recommendedCalories: number;
  deltaCalories: number;
  rationale: string;
}

/**
 * Normalizes an ISO date string (e.g. "2026-03-15 00:00:00" or "2026-03-15T12:00:00")
 * to standard "YYYY-MM-DD".
 */
export function normalizeDate(dateStr: string): string {
  return dateStr.slice(0, 10);
}

/**
 * Calculates True TDEE from daily caloric intake and trend weight over a rolling window.
 *
 * Formula:
 *   TDEE = avgCalories - ((endTrendWeight - startTrendWeight) * 7700 / windowDays)
 *
 * @param calorieLogs Daily logged calories (can be multiple per day, will be aggregated)
 * @param weightLogs Daily trend weight records (from EMA series)
 * @param windowDays Window size in days (defaults to 14, supports 7 to 28)
 */
export function calculateTrueTDEE(
  calorieLogs: DailyCalorieLog[],
  weightLogs: TrendWeightLog[],
  windowDays: number = DEFAULT_TDEE_WINDOW_DAYS
): ExpenditureResult | null {
  const effectiveWindow = Math.max(7, Math.min(28, windowDays));

  if (!calorieLogs.length || !weightLogs.length) {
    return null;
  }

  // Aggregate calorie logs by date (YYYY-MM-DD)
  const caloriesByDate = new Map<string, number>();
  for (const log of calorieLogs) {
    if (typeof log.calories !== "number" || isNaN(log.calories) || log.calories < 0) continue;
    const d = normalizeDate(log.date);
    caloriesByDate.set(d, (caloriesByDate.get(d) ?? 0) + log.calories);
  }

  // Deduplicate trend weight by date, keeping latest entry for that date
  const weightByDate = new Map<string, number>();
  for (const log of weightLogs) {
    if (typeof log.trend_weight_kg !== "number" || isNaN(log.trend_weight_kg) || log.trend_weight_kg <= 0) continue;
    const d = normalizeDate(log.date);
    weightByDate.set(d, log.trend_weight_kg);
  }

  // Sorted unique dates for weight entries
  const sortedWeightDates = Array.from(weightByDate.keys()).sort();
  if (sortedWeightDates.length < 2) {
    return null;
  }

  const endDateStr = sortedWeightDates[sortedWeightDates.length - 1];
  const endWeight = weightByDate.get(endDateStr)!;

  // Find the anchor date approximately `effectiveWindow` days prior
  const endDate = new Date(`${endDateStr}T12:00:00`);
  const targetStartDate = new Date(endDate);
  targetStartDate.setDate(targetStartDate.getDate() - effectiveWindow);
  const targetStartDateStr = targetStartDate.toISOString().slice(0, 10);

  // Look for the closest available weight entry on or before/around targetStartDate
  // Filter weights within the window up to endDate
  const windowWeightDates = sortedWeightDates.filter((d) => d <= endDateStr && d >= targetStartDateStr);

  let startDateStr: string;
  let startWeight: number;

  if (windowWeightDates.length > 0 && windowWeightDates[0] !== endDateStr) {
    startDateStr = windowWeightDates[0];
    startWeight = weightByDate.get(startDateStr)!;
  } else {
    // If not enough days within target window, take the oldest available
    startDateStr = sortedWeightDates[0];
    startWeight = weightByDate.get(startDateStr)!;
  }

  // Calculate actual elapsed days between start and end weight
  const startD = new Date(`${startDateStr}T12:00:00`);
  const endD = new Date(`${endDateStr}T12:00:00`);
  const elapsedMs = endD.getTime() - startD.getTime();
  const elapsedDays = Math.max(1, Math.round(elapsedMs / (1000 * 60 * 60 * 24)));

  if (elapsedDays < 3) {
    return null; // Not enough time elapsed to compute meaningful expenditure
  }

  // Collect calories between startDateStr and endDateStr (inclusive)
  const windowCalories: number[] = [];
  const curDate = new Date(startD);
  let loggedDaysCount = 0;

  while (curDate <= endD) {
    const curStr = curDate.toISOString().slice(0, 10);
    const c = caloriesByDate.get(curStr);
    if (c !== undefined && c > 0) {
      windowCalories.push(c);
      loggedDaysCount++;
    }
    curDate.setDate(curDate.getDate() + 1);
  }

  // Need at least 50% calorie logging density to compute trustworthy expenditure
  const minRequiredLoggedDays = Math.max(3, Math.floor(elapsedDays * 0.5));
  if (loggedDaysCount < minRequiredLoggedDays || windowCalories.length === 0) {
    return null;
  }

  const avgCalories = windowCalories.reduce((sum, c) => sum + c, 0) / windowCalories.length;
  const deltaTrendWeightKg = Math.round((endWeight - startWeight) * 100) / 100;
  const weightChangeKcalPerDay = (deltaTrendWeightKg * KCAL_PER_KG_FAT) / elapsedDays;
  const rawTDEE = avgCalories - weightChangeKcalPerDay;

  // Determine calculation confidence based on elapsed window and logging density
  let confidence: ExpenditureResult["confidence"] = "high";
  if (elapsedDays < 8 || loggedDaysCount < 7) {
    confidence = "low";
  } else if (elapsedDays < 13 || loggedDaysCount < 10) {
    confidence = "moderate";
  }

  return {
    tdee: Math.max(800, Math.round(rawTDEE)),
    avgCalories: Math.round(avgCalories),
    deltaTrendWeightKg,
    daysCounted: elapsedDays,
    weightChangeKcalPerDay: Math.round(weightChangeKcalPerDay),
    confidence,
  };
}

/**
 * Computes adherence-neutral coaching macro/calorie recommendations based on
 * Dynamic TDEE and phase goal (cut, bulk, maintenance, recomp).
 *
 * Rules:
 * - Cut: -15% to -25% deficit below TDEE (targeting ~0.5% to 1.0% BW loss/week)
 * - Bulk: +5% to +15% surplus above TDEE (targeting ~0.25% to 0.5% BW gain/week)
 * - Maintenance: = TDEE
 * - Recomp: = TDEE (or slight -5% deficit)
 */
export function calculateRecommendedTargets(
  tdee: number,
  phaseType: "cut" | "bulk" | "maintenance" | "recomp",
  customWeeklyRatePct?: number // e.g. -0.5 for -0.5% BW loss/week
): TargetAdjustmentRecommendation {
  let deltaPct = 0;
  let rationale = "";

  switch (phaseType) {
    case "cut":
      // Standard recommended cut is -20% deficit (~500 kcal for 2500 TDEE)
      deltaPct = customWeeklyRatePct ? Math.max(-0.3, Math.min(-0.1, customWeeklyRatePct * 0.4)) : -0.20;
      rationale = `Calculated -${Math.round(Math.abs(deltaPct) * 100)}% caloric deficit from true expenditure for sustainable fat loss.`;
      break;

    case "bulk":
      // Clean lean bulk is +10% surplus
      deltaPct = customWeeklyRatePct ? Math.max(0.05, Math.min(0.2, customWeeklyRatePct * 0.3)) : 0.10;
      rationale = `Calculated +${Math.round(deltaPct * 100)}% caloric surplus above true expenditure for lean muscle gain with minimal fat accumulation.`;
      break;

    case "maintenance":
      deltaPct = 0;
      rationale = `Energy balance target set to match dynamic true expenditure exactly.`;
      break;

    case "recomp":
      deltaPct = -0.05;
      rationale = `Slight -5% deficit near true expenditure to prioritize simultaneous muscle hypertrophy and fat loss.`;
      break;
  }

  const deltaCalories = Math.round(tdee * deltaPct);
  const recommendedCalories = Math.max(1000, tdee + deltaCalories);

  return {
    currentTDEE: tdee,
    recommendedCalories,
    deltaCalories,
    rationale,
  };
}
