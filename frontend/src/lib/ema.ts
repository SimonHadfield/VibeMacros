// =============================================================================
// lib/ema.ts — Exponential Moving Average for Weight Trending
// VibeMacros V1
//
// Formula: EMA_today = alpha x weight_today + (1 - alpha) x EMA_yesterday
//          alpha = 2 / (span + 1)
//
// Female cycle-aware smoothing:
//   When is_cycle_day1 = true, span increases to 14 for 5 days,
//   then reverts to default. This silently absorbs luteal-phase
//   water retention without triggering any UI alerts.
// =============================================================================

export interface WeightEntry {
  date: string;          // ISO date string: "2026-01-15"
  weight_kg: number;
  is_cycle_day1?: boolean;
}

export interface EMAResult {
  date: string;
  weight_kg: number;
  trend_weight_kg: number;
  ema_span_used: number;
  delta_from_previous: number | null;  // kg change in trend weight vs prior day
}

// ---------------------------------------------------------------------------
// Core EMA alpha calculation
// ---------------------------------------------------------------------------
export function calcAlpha(span: number): number {
  const safeSpan = typeof span === 'number' && !isNaN(span) && span >= 1 ? span : 7;
  return 2 / (safeSpan + 1);
}

// ---------------------------------------------------------------------------
// Determine effective EMA span for a given entry
// Accounts for female cycle-aware high-smoothing window
// ---------------------------------------------------------------------------
export function effectiveSpan(
  entry: WeightEntry,
  allEntries: WeightEntry[],
  defaultSpan: number = 7,
  cycleHighSpan: number = 14,
  cycleWindowDays: number = 5
): number {
  const safeDefault = typeof defaultSpan === 'number' && !isNaN(defaultSpan) && defaultSpan >= 1 ? defaultSpan : 7;
  // Find the most recent cycle_day1 marker before or on this entry's date
  const entryDate = new Date(entry.date);

  const recentCycleDay1 = allEntries
    .filter(e => e.is_cycle_day1 && new Date(e.date) <= entryDate)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];

  if (!recentCycleDay1) return safeDefault;

  const cycleDate = new Date(recentCycleDay1.date);
  const daysSinceCycle = Math.floor(
    (entryDate.getTime() - cycleDate.getTime()) / (1000 * 60 * 60 * 24)
  );

  // Apply high smoothing for the first `cycleWindowDays` after Day 1
  if (daysSinceCycle >= 0 && daysSinceCycle < cycleWindowDays) {
    return cycleHighSpan >= 1 ? cycleHighSpan : 14;
  }

  return safeDefault;
}

// ---------------------------------------------------------------------------
// Calculate EMA for a full series of weight entries
// Entries MUST be sorted ascending by date before calling
// ---------------------------------------------------------------------------
export function calculateEMASeries(
  entries: WeightEntry[],
  defaultSpan: number = 7,
  cycleAware: boolean = false
): EMAResult[] {
  if (entries.length === 0) return [];

  const safeSpan = typeof defaultSpan === 'number' && !isNaN(defaultSpan) && defaultSpan >= 1 ? defaultSpan : 7;

  const sorted = [...entries].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const results: EMAResult[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const span = cycleAware
      ? effectiveSpan(entry, sorted, safeSpan)
      : safeSpan;

    // First entry handling: trend weight simply equals the raw scale weight,
    // skipping the multi-day exponential formula entirely
    if (i === 0) {
      results.push({
        date: entry.date,
        weight_kg: entry.weight_kg,
        trend_weight_kg: Math.round(entry.weight_kg * 100) / 100,
        ema_span_used: span,
        delta_from_previous: null,
      });
      continue;
    }

    const alpha = calcAlpha(span);

    const prevTrend = results[i - 1].trend_weight_kg;
    let trendWeight = alpha * entry.weight_kg + (1 - alpha) * prevTrend;

    // Round to 2 decimal places (avoids floating point drift)
    trendWeight = Math.round(trendWeight * 100) / 100;

    const delta = Math.round((trendWeight - prevTrend) * 100) / 100;

    results.push({
      date: entry.date,
      weight_kg: entry.weight_kg,
      trend_weight_kg: trendWeight,
      ema_span_used: span,
      delta_from_previous: delta
    });
  }

  return results;
}

// ---------------------------------------------------------------------------
// Get the latest trend weight (most recent EMA result)
// Returns null if no entries exist
// ---------------------------------------------------------------------------
export function getLatestTrendWeight(
  entries: WeightEntry[],
  defaultSpan: number = 7,
  cycleAware: boolean = false
): EMAResult | null {
  const series = calculateEMASeries(entries, defaultSpan, cycleAware);
  return series.length > 0 ? series[series.length - 1] : null;
}

// ---------------------------------------------------------------------------
// Predict next EMA given current trend and a new raw weight
// Useful for "what-if" UI previews
// ---------------------------------------------------------------------------
export function predictNextEMA(
  currentTrend: number,
  newWeight: number,
  span: number = 7
): number {
  const safeSpan = typeof span === 'number' && !isNaN(span) && span >= 1 ? span : 7;
  const alpha = calcAlpha(safeSpan);
  const next = alpha * newWeight + (1 - alpha) * currentTrend;
  return Math.round(next * 100) / 100;
}

// ---------------------------------------------------------------------------
// Calculate 7-day average weight (for partner dashboard display)
// ---------------------------------------------------------------------------
export function sevenDayAverage(entries: WeightEntry[]): number | null {
  if (entries.length === 0) return null;
  const recent = entries
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 7);
  const avg = recent.reduce((sum, e) => sum + e.weight_kg, 0) / recent.length;
  return Math.round(avg * 100) / 100;
}
