import {
  calculateTrueTDEE,
  calculateRecommendedTargets,
  normalizeDate,
  KCAL_PER_KG_FAT,
  DailyCalorieLog,
  TrendWeightLog,
} from "../../frontend/src/lib/expenditure";

describe("expenditure.ts — True TDEE Rolling Engine", () => {
  describe("normalizeDate", () => {
    it("handles ISO strings with time and date-only strings", () => {
      expect(normalizeDate("2026-03-15 00:00:00")).toBe("2026-03-15");
      expect(normalizeDate("2026-03-15T12:00:00.000Z")).toBe("2026-03-15");
      expect(normalizeDate("2026-03-15")).toBe("2026-03-15");
    });
  });

  describe("calculateTrueTDEE", () => {
    it("returns null when inputs are empty or have fewer than 2 weight points", () => {
      expect(calculateTrueTDEE([], [])).toBeNull();
      expect(calculateTrueTDEE([{ date: "2026-03-01", calories: 2500 }], [])).toBeNull();
      expect(
        calculateTrueTDEE(
          [{ date: "2026-03-01", calories: 2500 }],
          [{ date: "2026-03-01", trend_weight_kg: 80.0 }]
        )
      ).toBeNull();
    });

    it("calculates exact expenditure for stable weight (zero delta)", () => {
      // 14 days of 2500 kcal with trend weight remaining perfectly at 80.0 kg
      const calories: DailyCalorieLog[] = [];
      const weights: TrendWeightLog[] = [];

      for (let i = 1; i <= 15; i++) {
        const d = `2026-03-${String(i).padStart(2, "0")}`;
        calories.push({ date: d, calories: 2500 });
        weights.push({ date: d, trend_weight_kg: 80.0 });
      }

      const result = calculateTrueTDEE(calories, weights, 14);
      expect(result).not.toBeNull();
      expect(result!.tdee).toBe(2500);
      expect(result!.avgCalories).toBe(2500);
      expect(result!.deltaTrendWeightKg).toBe(0);
      expect(result!.weightChangeKcalPerDay).toBe(0);
      expect(result!.daysCounted).toBe(14);
      expect(result!.confidence).toBe("high");
    });

    it("calculates higher expenditure during fat loss (caloric deficit)", () => {
      // 14 days: ate 2000 kcal/day, lost 1.0 kg of trend weight
      // Weight change = -1.0 * 7700 / 14 = -550 kcal/day
      // TDEE = 2000 - (-550) = 2550 kcal/day
      const calories: DailyCalorieLog[] = [];
      const weights: TrendWeightLog[] = [];

      for (let i = 1; i <= 15; i++) {
        const d = `2026-03-${String(i).padStart(2, "0")}`;
        calories.push({ date: d, calories: 2000 });
        // Trend weight drops from 81.0 to 80.0 over 14 days
        const weight = 81.0 - (i - 1) * (1.0 / 14);
        weights.push({ date: d, trend_weight_kg: Math.round(weight * 100) / 100 });
      }

      const result = calculateTrueTDEE(calories, weights, 14);
      expect(result).not.toBeNull();
      expect(result!.avgCalories).toBe(2000);
      expect(result!.deltaTrendWeightKg).toBe(-1);
      expect(result!.weightChangeKcalPerDay).toBe(-550);
      expect(result!.tdee).toBe(2550);
      expect(result!.confidence).toBe("high");
    });

    it("calculates lower expenditure during weight gain (caloric surplus)", () => {
      // 14 days: ate 3000 kcal/day, gained 1.0 kg of trend weight
      // Weight change = +1.0 * 7700 / 14 = +550 kcal/day
      // TDEE = 3000 - (+550) = 2450 kcal/day
      const calories: DailyCalorieLog[] = [];
      const weights: TrendWeightLog[] = [];

      for (let i = 1; i <= 15; i++) {
        const d = `2026-03-${String(i).padStart(2, "0")}`;
        calories.push({ date: d, calories: 3000 });
        const weight = 80.0 + (i - 1) * (1.0 / 14);
        weights.push({ date: d, trend_weight_kg: Math.round(weight * 100) / 100 });
      }

      const result = calculateTrueTDEE(calories, weights, 14);
      expect(result).not.toBeNull();
      expect(result!.avgCalories).toBe(3000);
      expect(result!.deltaTrendWeightKg).toBe(1);
      expect(result!.weightChangeKcalPerDay).toBe(550);
      expect(result!.tdee).toBe(2450);
      expect(result!.confidence).toBe("high");
    });

    it("aggregates multiple meal calorie entries per day", () => {
      const calories: DailyCalorieLog[] = [
        { date: "2026-03-01", calories: 500 },
        { date: "2026-03-01", calories: 1500 }, // Total day 1 = 2000
        { date: "2026-03-15", calories: 1000 },
        { date: "2026-03-15", calories: 1000 }, // Total day 15 = 2000
      ];
      // Fill intermediate days
      for (let i = 2; i <= 14; i++) {
        calories.push({ date: `2026-03-${String(i).padStart(2, "0")}`, calories: 2000 });
      }

      const weights: TrendWeightLog[] = [
        { date: "2026-03-01", trend_weight_kg: 80.0 },
        { date: "2026-03-15", trend_weight_kg: 80.0 },
      ];

      const result = calculateTrueTDEE(calories, weights, 14);
      expect(result).not.toBeNull();
      expect(result!.avgCalories).toBe(2000);
      expect(result!.tdee).toBe(2000);
    });

    it("assigns appropriate confidence based on window and data density", () => {
      // 8 days elapsed: moderate/low confidence
      const calories: DailyCalorieLog[] = [];
      const weights: TrendWeightLog[] = [
        { date: "2026-03-01", trend_weight_kg: 80.0 },
        { date: "2026-03-08", trend_weight_kg: 80.0 },
      ];
      for (let i = 1; i <= 8; i++) {
        calories.push({ date: `2026-03-${String(i).padStart(2, "0")}`, calories: 2200 });
      }

      const result = calculateTrueTDEE(calories, weights, 7);
      expect(result).not.toBeNull();
      expect(result!.confidence).toBe("low");
    });
  });

  describe("calculateRecommendedTargets", () => {
    const tdee = 2500;

    it("recommends -20% deficit for cut phase", () => {
      const rec = calculateRecommendedTargets(tdee, "cut");
      expect(rec.currentTDEE).toBe(2500);
      expect(rec.deltaCalories).toBe(-500);
      expect(rec.recommendedCalories).toBe(2000);
      expect(rec.rationale).toContain("deficit");
    });

    it("recommends +10% surplus for bulk phase", () => {
      const rec = calculateRecommendedTargets(tdee, "bulk");
      expect(rec.currentTDEE).toBe(2500);
      expect(rec.deltaCalories).toBe(250);
      expect(rec.recommendedCalories).toBe(2750);
      expect(rec.rationale).toContain("surplus");
    });

    it("matches TDEE for maintenance phase", () => {
      const rec = calculateRecommendedTargets(tdee, "maintenance");
      expect(rec.deltaCalories).toBe(0);
      expect(rec.recommendedCalories).toBe(2500);
    });

    it("recommends slight -5% deficit for recomp phase", () => {
      const rec = calculateRecommendedTargets(tdee, "recomp");
      expect(rec.deltaCalories).toBe(-125);
      expect(rec.recommendedCalories).toBe(2375);
    });
  });
});
