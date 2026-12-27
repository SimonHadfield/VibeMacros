// =============================================================================
// tests/unit/macros.test.ts — Macro Calculation Test Suite
// VibeMacros V1
// Run: npx jest tests/unit/macros.test.ts
// =============================================================================

import {
  calcProteinGoal,
  calcMacroProgress,
  scaleMacros,
  calcFFMI,
  calcBMR,
  calcTDEEEstimate,
  sevenDayMacroAverage,
  selectDayTargets,
  type PhaseTargets,
  type MacroTotals,
} from "../../frontend/src/lib/macros";

// ---------------------------------------------------------------------------
// calcProteinGoal
// ---------------------------------------------------------------------------
describe("calcProteinGoal", () => {
  it("calculates g/kg correctly (2.2g/kg at 80kg = 176g)", () => {
    expect(calcProteinGoal(80, "g_per_kg", 2.2)).toBe(176);
  });

  it("calculates g/lb correctly (1g/lb at 80kg = 176g)", () => {
    // 80kg = 176.37lb -> 176.37g -> rounds to 176
    expect(calcProteinGoal(80, "g_per_lb", 1.0)).toBe(176);
  });

  it("returns fixed grams unchanged", () => {
    expect(calcProteinGoal(80, "fixed_grams", 200)).toBe(200);
  });

  it("throws for unknown method", () => {
    expect(() => calcProteinGoal(80, "unknown" as any, 2.0)).toThrow();
  });

  it("handles edge case: very light female athlete (55kg at 2.0g/kg)", () => {
    expect(calcProteinGoal(55, "g_per_kg", 2.0)).toBe(110);
  });

  it("handles heavy male (120kg at 2.2g/kg = 264g)", () => {
    expect(calcProteinGoal(120, "g_per_kg", 2.2)).toBe(264);
  });

  it("handles empty or undefined protein_goal_method gracefully by defaulting to g_per_kg (2.2 multiplier)", () => {
    expect(calcProteinGoal(80, undefined as any, undefined as any)).toBe(176);
    expect(calcProteinGoal(80, "" as any, null as any)).toBe(176);
    expect(calcProteinGoal(70, null as any, 2.0)).toBe(140);
  });
});

// ---------------------------------------------------------------------------
// calcMacroProgress
// ---------------------------------------------------------------------------
describe("calcMacroProgress", () => {
  const target = {
    calories: 2800,
    protein_g: 210,
    carbs_g: 280,
    fat_g: 80,
  };

  it("returns 0% consumed for empty logs", () => {
    const result = calcMacroProgress(target, []);
    expect(result.consumed.calories).toBe(0);
    expect(result.pct_calories).toBe(0);
    expect(result.pct_protein).toBe(0);
  });

  it("calculates remaining correctly", () => {
    const logs = [{ calories: 800, protein_g: 60, carbs_g: 80, fat_g: 25 }];
    const result = calcMacroProgress(target, logs);
    expect(result.remaining.calories).toBe(2000);
    expect(result.remaining.protein_g).toBe(150);
  });

  it("calculates percentage correctly", () => {
    const logs = [{ calories: 1400, protein_g: 105 }];
    const result = calcMacroProgress(target, logs);
    expect(result.pct_calories).toBe(50);
    expect(result.pct_protein).toBe(50);
  });

  it("does not allow remaining to go below 0 (overeaten)", () => {
    const logs = [{ calories: 3500, protein_g: 250 }];
    const result = calcMacroProgress(target, logs);
    expect(result.remaining.calories).toBe(0);
    expect(result.remaining.protein_g).toBe(0);
  });

  it("correctly sums multiple log entries", () => {
    const logs = [
      { calories: 500, protein_g: 40 },
      { calories: 700, protein_g: 55 },
      { calories: 600, protein_g: 45 },
    ];
    const result = calcMacroProgress(target, logs);
    expect(result.consumed.calories).toBe(1800);
    expect(result.consumed.protein_g).toBe(140);
  });

  it("handles logs with null/undefined carbs and fat gracefully", () => {
    const logs = [{ calories: 500, protein_g: 40, carbs_g: null, fat_g: undefined }];
    expect(() => calcMacroProgress(target, logs as any)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// selectDayTargets — training/rest macro toggle
// ---------------------------------------------------------------------------
describe("selectDayTargets", () => {
  const phaseTargets: PhaseTargets = {
    training: { calories: 3000, protein_g: 220, carbs_g: 350, fat_g: 80 },
    rest:     { calories: 2400, protein_g: 200, carbs_g: 200, fat_g: 90 },
  };

  it("returns training targets on training day", () => {
    const result = selectDayTargets(phaseTargets, "training");
    expect(result.calories).toBe(3000);
    expect(result.carbs_g).toBe(350);
  });

  it("returns rest targets on rest day", () => {
    const result = selectDayTargets(phaseTargets, "rest");
    expect(result.calories).toBe(2400);
    expect(result.carbs_g).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// scaleMacros
// ---------------------------------------------------------------------------
describe("scaleMacros", () => {
  const chickenPer100g = { calories: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6 };

  it("scales 200g correctly", () => {
    const result = scaleMacros(chickenPer100g, 200);
    expect(result.calories).toBe(330);
    expect(result.protein_g).toBe(62);
    expect(result.fat_g).toBe(7.2);
  });

  it("scales 150g correctly", () => {
    const result = scaleMacros(chickenPer100g, 150);
    expect(result.calories).toBe(247.5);
    expect(result.protein_g).toBe(46.5);
  });

  it("handles 100g (identity case)", () => {
    const result = scaleMacros(chickenPer100g, 100);
    expect(result.calories).toBe(165);
    expect(result.protein_g).toBe(31);
  });

  it("handles zero carbs gracefully", () => {
    const result = scaleMacros({ calories: 100, protein_g: 20, carbs_g: 0 }, 50);
    expect(result.carbs_g).toBe(0);
  });

  it("scales decimal gram amounts accurately (44.2g)", () => {
    const result = scaleMacros({ calories: 200, protein_g: 25, carbs_g: 10, fat_g: 5 }, 44.2);
    expect(result.calories).toBe(88.4);
    expect(result.protein_g).toBe(11.1);
    expect(result.carbs_g).toBe(4.4);
    expect(result.fat_g).toBe(2.2);
  });
});

// ---------------------------------------------------------------------------
// calcFFMI
// ---------------------------------------------------------------------------
describe("calcFFMI", () => {
  it("calculates FFMI for a natural male athlete", () => {
    // 85kg, 180cm, 12% BF -> lean mass = 74.8kg
    const result = calcFFMI(85, 180, 12);
    expect(result.leanMassKg).toBe(74.8);
    // FFMI = 74.8 / (1.8^2) = 74.8 / 3.24 = ~23.1
    expect(result.ffmi).toBeCloseTo(23.1, 0);
    // Natural limit is ~25 — this should be under
    expect(result.normalizedFFMI).toBeLessThan(25);
  });

  it("calculates lean mass correctly", () => {
    const result = calcFFMI(80, 175, 15);
    expect(result.leanMassKg).toBe(68);
  });

  it("identifies FFMI above natural limit (>25)", () => {
    const result = calcFFMI(120, 175, 5);
    expect(result.normalizedFFMI).toBeGreaterThan(25);
  });
});

// ---------------------------------------------------------------------------
// calcBMR — Mifflin-St Jeor
// ---------------------------------------------------------------------------
describe("calcBMR", () => {
  it("calculates male BMR correctly (80kg, 180cm, 28yo)", () => {
    // 10x80 + 6.25x180 - 5x28 + 5 = 800 + 1125 - 140 + 5 = 1790
    expect(calcBMR(80, 180, 28, "male")).toBe(1790);
  });

  it("calculates female BMR correctly (60kg, 165cm, 25yo)", () => {
    // 10x60 + 6.25x165 - 5x25 - 161 = 600 + 1031.25 - 125 - 161 = 1345
    expect(calcBMR(60, 165, 25, "female")).toBe(1345);
  });

  it("female BMR is lower than male BMR for same stats", () => {
    const male = calcBMR(75, 175, 30, "male");
    const female = calcBMR(75, 175, 30, "female");
    expect(female).toBeLessThan(male);
  });
});

// ---------------------------------------------------------------------------
// calcTDEEEstimate
// ---------------------------------------------------------------------------
describe("calcTDEEEstimate", () => {
  it("applies sedentary multiplier", () => {
    expect(calcTDEEEstimate(1800, "sedentary")).toBe(2160);
  });

  it("applies moderate multiplier", () => {
    expect(calcTDEEEstimate(1800, "moderate")).toBe(2790);
  });

  it("applies very_active multiplier", () => {
    expect(calcTDEEEstimate(1800, "very_active")).toBe(3420);
  });
});

// ---------------------------------------------------------------------------
// sevenDayMacroAverage
// ---------------------------------------------------------------------------
describe("sevenDayMacroAverage", () => {
  it("returns zeros for empty input", () => {
    const result = sevenDayMacroAverage([]);
    expect(result.calories).toBe(0);
    expect(result.protein_g).toBe(0);
  });

  it("averages correctly for identical days", () => {
    const days: MacroTotals[] = Array.from({ length: 7 }, () => ({
      calories: 2800,
      protein_g: 200,
      carbs_g: 280,
      fat_g: 80,
    }));
    const result = sevenDayMacroAverage(days);
    expect(result.calories).toBe(2800);
    expect(result.protein_g).toBe(200);
  });

  it("averages mixed days correctly", () => {
    const days: MacroTotals[] = [
      { calories: 3000, protein_g: 220, carbs_g: 350, fat_g: 80 }, // training
      { calories: 2400, protein_g: 200, carbs_g: 200, fat_g: 90 }, // rest
    ];
    const result = sevenDayMacroAverage(days);
    expect(result.calories).toBe(2700);
    expect(result.protein_g).toBe(210);
  });
});
