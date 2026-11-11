// =============================================================================
// lib/macros.ts — Protein-First Macro Calculations
// VibeMacros V1
//
// Protein is the primary macro. All goals derived from bodyweight.
// Supports g/kg, g/lb, and fixed-gram goal methods.
// =============================================================================

export type ProteinGoalMethod = "g_per_kg" | "g_per_lb" | "fixed_grams";
export type DayType = "training" | "rest";

export interface PhaseTargets {
  training: MacroTargets;
  rest: MacroTargets;
}

export interface MacroTargets {
  calories: number;
  protein_g: number;
  carbs_g: number | null;
  fat_g: number | null;
}

export interface MacroProgress {
  target: MacroTargets;
  consumed: MacroTotals;
  remaining: MacroTotals;
  pct_calories: number;    // 0-100+
  pct_protein: number;
}

export interface MacroTotals {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

// ---------------------------------------------------------------------------
// Calculate protein goal in grams from bodyweight
// ---------------------------------------------------------------------------
export function calcProteinGoal(
  weightKg: number,
  method?: ProteinGoalMethod | string | null,
  value?: number | null
): number {
  // If method is undefined, null, or empty string, default gracefully
  const resolvedMethod = !method ? 'g_per_kg' : method
  const safeValue = typeof value === 'number' && !isNaN(value) && value > 0 ? value : 2.2

  switch (resolvedMethod) {
    case "g_per_kg":
      return Math.round(weightKg * safeValue);
    case "g_per_lb":
      return Math.round(weightKg * 2.20462 * safeValue);
    case "fixed_grams":
      return Math.round(safeValue);
    default:
      throw new Error(`Unknown protein goal method: ${method}`);
  }
}

/** Alias for backward compatibility with testing suites and external callers */
export const calculateProteinGoal = calcProteinGoal

// ---------------------------------------------------------------------------
// Calculate macro progress for the dashboard
// Supports both "remaining" and "consumed" views (tap-to-toggle)
// ---------------------------------------------------------------------------
export function calcMacroProgress(
  target: MacroTargets,
  logs: Array<{ calories: number; protein_g: number; carbs_g?: number | null; fat_g?: number | null }>
): MacroProgress {
  const consumed: MacroTotals = logs.reduce<MacroTotals>(
    (acc, log) => ({
      calories: acc.calories + (log.calories ?? 0),
      protein_g: acc.protein_g + (log.protein_g ?? 0),
      carbs_g: acc.carbs_g + (log.carbs_g ?? 0),
      fat_g: acc.fat_g + (log.fat_g ?? 0),
    }),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
  );

  const remaining: MacroTotals = {
    calories: Math.max(0, target.calories - consumed.calories),
    protein_g: Math.max(0, target.protein_g - consumed.protein_g),
    carbs_g: target.carbs_g !== null
      ? Math.max(0, target.carbs_g - consumed.carbs_g)
      : 0,
    fat_g: target.fat_g !== null
      ? Math.max(0, target.fat_g - consumed.fat_g)
      : 0,
  };

  return {
    target,
    consumed,
    remaining,
    pct_calories: target.calories > 0
      ? (consumed.calories / target.calories) * 100
      : 0,
    pct_protein: target.protein_g > 0
      ? (consumed.protein_g / target.protein_g) * 100
      : 0,
  };
}

// ---------------------------------------------------------------------------
// Select the correct macro target for today
// Based on training/rest day toggle
// ---------------------------------------------------------------------------
export function selectDayTargets(
  phaseTargets: PhaseTargets,
  dayType: DayType
): MacroTargets {
  return dayType === "training" ? phaseTargets.training : phaseTargets.rest;
}

// ---------------------------------------------------------------------------
// Scale food item macros by serving amount
// Food items stored per 100g; log entries use actual grams consumed
// ---------------------------------------------------------------------------
export function scaleMacros(
  per100g: { calories: number; protein_g: number; carbs_g?: number; fat_g?: number },
  amountG: number
): MacroTotals {
  const factor = amountG / 100;
  return {
    calories: Math.round(per100g.calories * factor * 10) / 10,
    protein_g: Math.round(per100g.protein_g * factor * 10) / 10,
    carbs_g: Math.round((per100g.carbs_g ?? 0) * factor * 10) / 10,
    fat_g: Math.round((per100g.fat_g ?? 0) * factor * 10) / 10,
  };
}

// ---------------------------------------------------------------------------
// FFMI — Fat-Free Mass Index
// Formula: FFMI = (lean_mass_kg / height_m^2) + 6.1 x (1.8 - height_m)
// Natural upper limit: ~25 (males), ~22 (females)
// ---------------------------------------------------------------------------
export function calcFFMI(
  weightKg: number,
  heightCm: number,
  bfPct: number
): { ffmi: number; normalizedFFMI: number; leanMassKg: number } {
  const heightM = heightCm / 100;
  const leanMassKg = weightKg * (1 - bfPct / 100);
  const ffmi = leanMassKg / (heightM * heightM);
  // Normalized to 1.8m reference height
  const normalizedFFMI = ffmi + 6.1 * (1.8 - heightM);
  return {
    ffmi: Math.round(ffmi * 10) / 10,
    normalizedFFMI: Math.round(normalizedFFMI * 10) / 10,
    leanMassKg: Math.round(leanMassKg * 10) / 10,
  };
}

// ---------------------------------------------------------------------------
// BMR — Mifflin-St Jeor equation
// More accurate than Harris-Benedict for athletes
// ---------------------------------------------------------------------------
export function calcBMR(
  weightKg: number,
  heightCm: number,
  ageYears: number,
  sex: "male" | "female"
): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * ageYears;
  return Math.round(sex === "male" ? base + 5 : base - 161);
}

// ---------------------------------------------------------------------------
// TDEE estimate — BMR x activity multiplier
// True TDEE is calculated dynamically in V2 via trend weight delta
// ---------------------------------------------------------------------------
export type ActivityLevel =
  | "sedentary"       // 1.2   — desk job, no exercise
  | "light"           // 1.375 — 1-3 days/week
  | "moderate"        // 1.55  — 3-5 days/week
  | "active"          // 1.725 — 6-7 days/week
  | "very_active";    // 1.9   — physical job + training

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary:   1.2,
  light:       1.375,
  moderate:    1.55,
  active:      1.725,
  very_active: 1.9,
};

export function calcTDEEEstimate(bmr: number, activityLevel: ActivityLevel): number {
  return Math.round(bmr * ACTIVITY_MULTIPLIERS[activityLevel]);
}

// ---------------------------------------------------------------------------
// 7-day macro averages (for partner dashboard)
// ---------------------------------------------------------------------------
export function sevenDayMacroAverage(
  dailyTotals: MacroTotals[]
): MacroTotals {
  if (dailyTotals.length === 0) {
    return { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
  }
  const n = dailyTotals.length;
  const sum = dailyTotals.reduce(
    (acc, day) => ({
      calories: acc.calories + day.calories,
      protein_g: acc.protein_g + day.protein_g,
      carbs_g: acc.carbs_g + day.carbs_g,
      fat_g: acc.fat_g + day.fat_g,
    }),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
  );
  return {
    calories: Math.round(sum.calories / n),
    protein_g: Math.round(sum.protein_g / n * 10) / 10,
    carbs_g: Math.round(sum.carbs_g / n * 10) / 10,
    fat_g: Math.round(sum.fat_g / n * 10) / 10,
  };
}
