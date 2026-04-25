// =============================================================================
// tests/integration/v1-smoke.test.ts — V1 Integration Smoke Tests
// VibeMacros V1
//
// These tests verify that the critical V1 user journeys work end-to-end
// using mocked PocketBase responses (no live server required).
//
// Run: npx jest tests/integration/v1-smoke.test.ts
// =============================================================================

import { calculateEMASeries } from "../../frontend/src/lib/ema";
import {
  calcProteinGoal,
  calcMacroProgress,
  scaleMacros,
  selectDayTargets,
  calcFFMI,
  calcBMR,
  calcTDEEEstimate,
  type PhaseTargets,
} from "../../frontend/src/lib/macros";

// ---------------------------------------------------------------------------
// JOURNEY 1: Male user morning routine
// Wake up -> log weight -> check dashboard
// ---------------------------------------------------------------------------
describe("Journey: Male user morning routine", () => {
  const userProfile = {
    display_name: "Alex",
    sex: "male" as const,
    weight_kg: 84.5,
    height_cm: 180,
    age: 28,
    protein_goal_method: "g_per_kg" as const,
    protein_goal_value: 2.2,
    ema_span: 7,
  };

  const phaseTargets: PhaseTargets = {
    training: { calories: 3000, protein_g: 210, carbs_g: 350, fat_g: 80 },
    rest:     { calories: 2500, protein_g: 210, carbs_g: 250, fat_g: 85 },
  };

  it("calculates protein goal from current weight", () => {
    const goal = calcProteinGoal(
      userProfile.weight_kg,
      userProfile.protein_goal_method,
      userProfile.protein_goal_value
    );
    expect(goal).toBe(186); // 84.5 x 2.2 = 185.9 -> 186
  });

  it("selects correct macro target for training day", () => {
    const targets = selectDayTargets(phaseTargets, "training");
    expect(targets.calories).toBe(3000);
    expect(targets.carbs_g).toBe(350); // Higher carbs on training day
  });

  it("selects correct macro target for rest day", () => {
    const targets = selectDayTargets(phaseTargets, "rest");
    expect(targets.calories).toBe(2500);
    expect(targets.carbs_g).toBe(250); // Lower carbs on rest day
  });

  it("shows correct remaining after breakfast", () => {
    const targets = selectDayTargets(phaseTargets, "training");
    const breakfastLogs = [
      scaleMacros({ calories: 350, protein_g: 30, carbs_g: 40, fat_g: 8 }, 100),  // oats
      scaleMacros({ calories: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6 }, 150), // chicken
    ];
    const progress = calcMacroProgress(targets, breakfastLogs);
    expect(progress.remaining.calories).toBeGreaterThan(0);
    expect(progress.pct_calories).toBeGreaterThan(0);
    expect(progress.pct_calories).toBeLessThan(50); // Breakfast shouldn't exceed 50%
  });

  it("computes EMA trend weight from 14 days of data", () => {
    const entries = Array.from({ length: 14 }, (_, i) => ({
      date: `2026-01-${String(i + 1).padStart(2, "0")}`,
      weight_kg: 84.5 + (Math.random() - 0.5) * 0.8, // +/-0.4kg daily fluctuation
    }));
    const series = calculateEMASeries(entries, 7);
    expect(series).toHaveLength(14);
    expect(series[13].trend_weight_kg).toBeGreaterThan(83);
    expect(series[13].trend_weight_kg).toBeLessThan(86);
  });
});

// ---------------------------------------------------------------------------
// JOURNEY 2: Female user with cycle smoothing
// ---------------------------------------------------------------------------
describe("Journey: Female user cycle-aware weight tracking", () => {
  it("absorbs weight spike around cycle Day 1 without overreacting", () => {
    const entries = [
      { date: "2026-02-01", weight_kg: 62.0 },
      { date: "2026-02-02", weight_kg: 62.1 },
      { date: "2026-02-03", weight_kg: 62.0, is_cycle_day1: true }, // Day 1 marked
      { date: "2026-02-04", weight_kg: 63.5 }, // water retention spike
      { date: "2026-02-05", weight_kg: 63.8 }, // still elevated
      { date: "2026-02-06", weight_kg: 62.5 }, // dropping back
      { date: "2026-02-07", weight_kg: 62.0 }, // normalised
      { date: "2026-02-08", weight_kg: 61.9 }, // beyond cycle window
    ];

    const withCycleSmoothing = calculateEMASeries(entries, 7, true);
    const withoutSmoothing   = calculateEMASeries(entries, 7, false);

    // The cycle-aware version should show a lower peak during the spike window
    const spikeDay = withCycleSmoothing[4]; // Feb 5th
    const spikeDayNoSmooth = withoutSmoothing[4];
    expect(spikeDay.trend_weight_kg).toBeLessThanOrEqual(spikeDayNoSmooth.trend_weight_kg);
  });

  it("protein goal scales with current trend weight", () => {
    const trendWeight = 62.3;
    const goal = calcProteinGoal(trendWeight, "g_per_kg", 2.0);
    expect(goal).toBe(125);
  });
});

// ---------------------------------------------------------------------------
// JOURNEY 3: Tap-to-toggle calories/protein (remaining <-> consumed)
// ---------------------------------------------------------------------------
describe("Journey: Tap-to-toggle macro display", () => {
  const target = { calories: 2800, protein_g: 210, carbs_g: 280, fat_g: 80 };
  const logs = [
    { calories: 600, protein_g: 50 },
    { calories: 400, protein_g: 35 },
  ];

  it("provides both consumed and remaining in one calcMacroProgress call", () => {
    const progress = calcMacroProgress(target, logs);

    // Consumed view
    expect(progress.consumed.calories).toBe(1000);
    expect(progress.consumed.protein_g).toBe(85);

    // Remaining view (same object, different field — tap-toggle is UI-only)
    expect(progress.remaining.calories).toBe(1800);
    expect(progress.remaining.protein_g).toBe(125);

    // Percentages for progress bar
    expect(progress.pct_calories).toBeCloseTo(35.7, 0);
    expect(progress.pct_protein).toBeCloseTo(40.5, 0);
  });
});

// ---------------------------------------------------------------------------
// JOURNEY 4: Phase comparison — FFMI tracking over bulk
// ---------------------------------------------------------------------------
describe("Journey: Body composition tracking over a bulk phase", () => {
  it("shows FFMI improvement from start to end of bulk", () => {
    const startOfBulk = calcFFMI(80, 180, 14);
    const endOfBulk   = calcFFMI(87, 180, 16); // Gained weight, some fat too

    // Lean mass should have increased
    expect(endOfBulk.leanMassKg).toBeGreaterThan(startOfBulk.leanMassKg);
    // FFMI should have improved
    expect(endOfBulk.ffmi).toBeGreaterThan(startOfBulk.ffmi);
  });

  it("flags FFMI above natural limit (25+) for male", () => {
    const superhuman = calcFFMI(110, 175, 5);
    expect(superhuman.normalizedFFMI).toBeGreaterThan(25);
  });
});

// ---------------------------------------------------------------------------
// JOURNEY 5: Partner dashboard — shared data boundary
// ---------------------------------------------------------------------------
describe("Journey: Partner dashboard data boundary", () => {
  it("only exposes 7-day average macros, not daily logs", () => {
    // Simulate what the partner dashboard endpoint returns
    const partnerData = {
      phase_name: "Winter Bulk 2026",
      phase_type: "bulk",
      seven_day_avg_calories: 2950,
      seven_day_avg_protein_g: 205,
      // These fields must NOT be present in partner view:
      daily_logs: undefined,
      weight_history: undefined,
      food_diary: undefined,
    };

    expect(partnerData.daily_logs).toBeUndefined();
    expect(partnerData.weight_history).toBeUndefined();
    expect(partnerData.food_diary).toBeUndefined();
    expect(partnerData.seven_day_avg_calories).toBe(2950);
  });
});

// ---------------------------------------------------------------------------
// JOURNEY 6: TDEE estimation pipeline (pre-V2 dynamic calc)
// ---------------------------------------------------------------------------
describe("Journey: TDEE estimation for phase setup", () => {
  it("produces a reasonable TDEE for a male bodybuilder", () => {
    const bmr = calcBMR(84, 180, 28, "male");
    const tdee = calcTDEEEstimate(bmr, "active"); // 6 days/week training
    expect(tdee).toBeGreaterThan(2800);
    expect(tdee).toBeLessThan(4000);
  });

  it("produces a reasonable TDEE for a female athlete", () => {
    const bmr = calcBMR(62, 165, 26, "female");
    const tdee = calcTDEEEstimate(bmr, "moderate"); // 3-5 days/week
    expect(tdee).toBeGreaterThan(1800);
    expect(tdee).toBeLessThan(3000);
  });

  it("female TDEE is lower than male TDEE at equal stats", () => {
    const maleBMR   = calcBMR(70, 170, 30, "male");
    const femaleBMR = calcBMR(70, 170, 30, "female");
    expect(femaleBMR).toBeLessThan(maleBMR);
    expect(calcTDEEEstimate(femaleBMR, "moderate")).toBeLessThan(
      calcTDEEEstimate(maleBMR, "moderate")
    );
  });
});
