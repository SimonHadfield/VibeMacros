// =============================================================================
// tests/unit/ema.test.ts — EMA Weight Trending Test Suite
// VibeMacros V1
// Run: npx jest tests/unit/ema.test.ts
// =============================================================================

import {
  calcAlpha,
  effectiveSpan,
  calculateEMASeries,
  getLatestTrendWeight,
  predictNextEMA,
  sevenDayAverage,
  type WeightEntry,
} from "../../frontend/src/lib/ema";

// ---------------------------------------------------------------------------
// calcAlpha
// ---------------------------------------------------------------------------
describe("calcAlpha", () => {
  it("returns correct alpha for span=7 (default)", () => {
    expect(calcAlpha(7)).toBeCloseTo(0.25, 5);
  });

  it("returns correct alpha for span=14 (cycle mode)", () => {
    expect(calcAlpha(14)).toBeCloseTo(0.1333, 4);
  });

  it("returns 1.0 for span=1 (no smoothing)", () => {
    expect(calcAlpha(1)).toBe(1.0);
  });

  it("defensively falls back to default span=7 for span < 1, 0, or negative numbers without throwing", () => {
    expect(calcAlpha(0)).toBeCloseTo(0.25, 5);
    expect(calcAlpha(-1)).toBeCloseTo(0.25, 5);
    expect(calcAlpha(NaN)).toBeCloseTo(0.25, 5);
  });
});

// ---------------------------------------------------------------------------
// calculateEMASeries — basic
// ---------------------------------------------------------------------------
describe("calculateEMASeries — basic", () => {
  it("returns empty array for empty input", () => {
    expect(calculateEMASeries([])).toEqual([]);
  });

  it("handles user first weight entry with zero or invalid span, defaulting trend weight to scale weight", () => {
    const entries: WeightEntry[] = [{ date: "2026-01-01", weight_kg: 85.0 }];
    // Zero span passed
    const resultZero = calculateEMASeries(entries, 0);
    expect(resultZero[0].trend_weight_kg).toBe(85.0);
    expect(resultZero[0].ema_span_used).toBe(7);
    expect(resultZero[0].delta_from_previous).toBeNull();

    // Negative span passed
    const resultNeg = calculateEMASeries(entries, -5);
    expect(resultNeg[0].trend_weight_kg).toBe(85.0);
    expect(resultNeg[0].ema_span_used).toBe(7);

    // Undefined / NaN span passed
    const resultNaN = calculateEMASeries(entries, NaN as any);
    expect(resultNaN[0].trend_weight_kg).toBe(85.0);
    expect(resultNaN[0].ema_span_used).toBe(7);
  });

  it("seeds first EMA with first weight", () => {
    const entries: WeightEntry[] = [{ date: "2026-01-01", weight_kg: 85.0 }];
    const result = calculateEMASeries(entries);
    expect(result[0].trend_weight_kg).toBe(85.0);
    expect(result[0].delta_from_previous).toBeNull();
  });

  it("converges toward actual weight over time", () => {
    // Start at 80, drop to 79 daily — EMA should trend downward
    const entries: WeightEntry[] = Array.from({ length: 14 }, (_, i) => ({
      date: `2026-01-${String(i + 1).padStart(2, "0")}`,
      weight_kg: i === 0 ? 80.0 : 79.0,
    }));
    const result = calculateEMASeries(entries, 7);
    const last = result[result.length - 1];
    expect(last.trend_weight_kg).toBeLessThan(80.0);
    expect(last.trend_weight_kg).toBeGreaterThan(79.0);
  });

  it("calculates delta correctly", () => {
    const entries: WeightEntry[] = [
      { date: "2026-01-01", weight_kg: 80.0 },
      { date: "2026-01-02", weight_kg: 81.0 },
    ];
    const result = calculateEMASeries(entries, 7);
    expect(result[1].delta_from_previous).not.toBeNull();
    expect(result[1].delta_from_previous).toBeGreaterThan(0);
  });

  it("sorts entries regardless of input order", () => {
    const entries: WeightEntry[] = [
      { date: "2026-01-03", weight_kg: 82.0 },
      { date: "2026-01-01", weight_kg: 80.0 },
      { date: "2026-01-02", weight_kg: 81.0 },
    ];
    const result = calculateEMASeries(entries, 7);
    expect(result[0].date).toBe("2026-01-01");
    expect(result[2].date).toBe("2026-01-03");
  });

  it("rounds to 2 decimal places", () => {
    const entries: WeightEntry[] = [
      { date: "2026-01-01", weight_kg: 80.333 },
      { date: "2026-01-02", weight_kg: 80.777 },
    ];
    const result = calculateEMASeries(entries, 7);
    const decimals = result[1].trend_weight_kg.toString().split(".")[1] ?? "";
    expect(decimals.length).toBeLessThanOrEqual(2);
  });
});

// ---------------------------------------------------------------------------
// calculateEMASeries — cycle-aware smoothing (female logic)
// ---------------------------------------------------------------------------
describe("calculateEMASeries — cycle-aware smoothing", () => {
  const baseEntries: WeightEntry[] = Array.from({ length: 10 }, (_, i) => ({
    date: `2026-01-${String(i + 1).padStart(2, "0")}`,
    weight_kg: 65.0 + (i === 2 ? 1.5 : 0), // Spike on day 3 (luteal water retention)
    is_cycle_day1: i === 2,                  // Mark day 3 as cycle Day 1
  }));

  it("uses higher span in cycle window", () => {
    const resultCycleAware = calculateEMASeries(baseEntries, 7, true);
    const resultNormal = calculateEMASeries(baseEntries, 7, false);

    const cycleSpike = resultCycleAware[2];
    const normalSpike = resultNormal[2];

    expect(cycleSpike.trend_weight_kg).toBeLessThanOrEqual(normalSpike.trend_weight_kg);
  });

  it("reverts to default span after 5 days", () => {
    const resultCycleAware = calculateEMASeries(baseEntries, 7, true);

    // Day 8 (index 7) is 5 days after cycle day 3 — should use default span
    expect(resultCycleAware[7].ema_span_used).toBe(7);
  });

  it("correctly identifies cycle window days (0-4 inclusive)", () => {
    const entries: WeightEntry[] = Array.from({ length: 8 }, (_, i) => ({
      date: `2026-02-${String(i + 1).padStart(2, "0")}`,
      weight_kg: 65.0,
      is_cycle_day1: i === 0,
    }));
    const result = calculateEMASeries(entries, 7, true);

    // Days 0-4: high span; days 5+: default span
    for (let i = 0; i < 5; i++) {
      expect(result[i].ema_span_used).toBe(14);
    }
    for (let i = 5; i < 8; i++) {
      expect(result[i].ema_span_used).toBe(7);
    }
  });
});

// ---------------------------------------------------------------------------
// predictNextEMA
// ---------------------------------------------------------------------------
describe("predictNextEMA", () => {
  it("returns current trend if new weight equals trend", () => {
    const result = predictNextEMA(80.0, 80.0, 7);
    expect(result).toBe(80.0);
  });

  it("moves trend toward new weight", () => {
    const result = predictNextEMA(80.0, 81.0, 7);
    expect(result).toBeGreaterThan(80.0);
    expect(result).toBeLessThan(81.0);
  });
});

// ---------------------------------------------------------------------------
// sevenDayAverage
// ---------------------------------------------------------------------------
describe("sevenDayAverage", () => {
  it("returns null for empty entries", () => {
    expect(sevenDayAverage([])).toBeNull();
  });

  it("returns correct average for 7 identical entries", () => {
    const entries: WeightEntry[] = Array.from({ length: 7 }, (_, i) => ({
      date: `2026-01-${String(i + 1).padStart(2, "0")}`,
      weight_kg: 80.0,
    }));
    expect(sevenDayAverage(entries)).toBe(80.0);
  });

  it("uses only most recent 7 when more are provided", () => {
    const entries: WeightEntry[] = [
      { date: "2025-12-25", weight_kg: 90.0 },
      { date: "2025-12-26", weight_kg: 90.0 },
      ...Array.from({ length: 7 }, (_, i) => ({
        date: `2026-01-${String(i + 1).padStart(2, "0")}`,
        weight_kg: 80.0,
      })),
    ];
    expect(sevenDayAverage(entries)).toBe(80.0);
  });
});

// ---------------------------------------------------------------------------
// getLatestTrendWeight
// ---------------------------------------------------------------------------
describe("getLatestTrendWeight", () => {
  it("returns null for empty entries", () => {
    expect(getLatestTrendWeight([])).toBeNull();
  });

  it("returns last entry in the series", () => {
    const entries: WeightEntry[] = Array.from({ length: 5 }, (_, i) => ({
      date: `2026-01-${String(i + 1).padStart(2, "0")}`,
      weight_kg: 80.0,
    }));
    const result = getLatestTrendWeight(entries, 7);
    expect(result?.date).toBe("2026-01-05");
  });
});
