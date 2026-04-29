# VibeMacros — Test Suite

> Last run: 2026-04-27 | Tag: v2.0.0-navigation | Runner: `npx jest` from project root
> Result: **64 / 64 passed** — 0 failed, 0 skipped

Run the suite: `npx jest` (from `a:\dev\VibeMacros`)
Run a single file: `npx jest tests/unit/ema.test.ts`

---

## Coverage summary

| File | Tests | Pass | Fail | Coverage area |
|------|------:|-----:|-----:|---------------|
| `tests/unit/ema.test.ts` | 20 | 20 | 0 | EMA math library |
| `tests/unit/macros.test.ts` | 30 | 30 | 0 | Macro math library |
| `tests/integration/v1-smoke.test.ts` | 14 | 14 | 0 | V1 user journeys |
| **Total** | **64** | **64** | **0** | |

---

## Unit tests — `tests/unit/ema.test.ts`

### `calcAlpha` — EMA smoothing coefficient

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 1 | returns correct alpha for span=7 (default) | ✅ PASS | α = 2/(7+1) = 0.25 |
| 2 | returns correct alpha for span=14 (cycle mode) | ✅ PASS | α = 2/(14+1) ≈ 0.1333 |
| 3 | returns 1.0 for span=1 (no smoothing) | ✅ PASS | Edge case — immediate tracking |
| 4 | throws RangeError for span < 1 | ✅ PASS | Guard against invalid span |

### `calculateEMASeries` — basic series

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 5 | returns empty array for empty input | ✅ PASS | No crash on empty log |
| 6 | seeds first EMA with first weight | ✅ PASS | First entry is unsmoothed; delta is null |
| 7 | converges toward actual weight over time | ✅ PASS | Trend drifts toward true weight over 14 days |
| 8 | calculates delta correctly | ✅ PASS | delta_from_previous is positive when weight rises |
| 9 | sorts entries regardless of input order | ✅ PASS | Unsorted input produces sorted output |
| 10 | rounds to 2 decimal places | ✅ PASS | No floating-point runaway in stored values |

### `calculateEMASeries` — cycle-aware smoothing (female logic)

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 11 | uses higher span in cycle window | ✅ PASS | Cycle-aware trend reacts more slowly to spike |
| 12 | reverts to default span after 5 days | ✅ PASS | High-span window is exactly 5 days |
| 13 | correctly identifies cycle window days (0–4 inclusive) | ✅ PASS | Days 0–4 use span=14; days 5+ use default span=7 |

### `predictNextEMA` — live preview

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 14 | returns current trend if new weight equals trend | ✅ PASS | Stable weight = stable trend |
| 15 | moves trend toward new weight | ✅ PASS | Preview on weight log page is directionally correct |

### `sevenDayAverage` — weight average

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 16 | returns null for empty entries | ✅ PASS | Partner dashboard safe with no data |
| 17 | returns correct average for 7 identical entries | ✅ PASS | Clean average calculation |
| 18 | uses only most recent 7 when more are provided | ✅ PASS | Older data is excluded from rolling window |

### `getLatestTrendWeight` — convenience accessor

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 19 | returns null for empty entries | ✅ PASS | No crash when no weight history |
| 20 | returns last entry in the series | ✅ PASS | Picks the most recent EMA result |

---

## Unit tests — `tests/unit/macros.test.ts`

### `calcProteinGoal` — protein target methods

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 21 | calculates g/kg correctly (2.2g/kg at 80kg = 176g) | ✅ PASS | Primary bodybuilder method |
| 22 | calculates g/lb correctly (1g/lb at 80kg = 176g) | ✅ PASS | Imperial conversion accuracy |
| 23 | returns fixed grams unchanged | ✅ PASS | Override mode — no calculation |
| 24 | throws for unknown method | ✅ PASS | Guard against bad data from PocketBase |
| 25 | handles edge case: very light female athlete (55kg at 2.0g/kg) | ✅ PASS | Low bodyweight doesn't break math |
| 26 | handles heavy male (120kg at 2.2g/kg = 264g) | ✅ PASS | High bodyweight doesn't break math |

### `calcMacroProgress` — tap-to-toggle data

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 27 | returns 0% consumed for empty logs | ✅ PASS | Clean slate dashboard state |
| 28 | calculates remaining correctly | ✅ PASS | Remaining = target − consumed |
| 29 | calculates percentage correctly | ✅ PASS | Progress bar fills correctly at 50% |
| 30 | does not allow remaining to go below 0 (overeaten) | ✅ PASS | No negative remaining shown |
| 31 | correctly sums multiple log entries | ✅ PASS | All meal slots accumulate |
| 32 | handles logs with null/undefined carbs and fat gracefully | ✅ PASS | Quick-add entries have no carbs/fat |

### `selectDayTargets` — training/rest macro toggle

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 33 | returns training targets on training day | ✅ PASS | Higher carbs/calories on training day |
| 34 | returns rest targets on rest day | ✅ PASS | Lower carbs/calories on rest day |

### `scaleMacros` — per-100g → actual serving

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 35 | scales 200g correctly | ✅ PASS | Double serving doubles macros |
| 36 | scales 150g correctly | ✅ PASS | 1.5x serving fractional precision |
| 37 | handles 100g (identity case) | ✅ PASS | 100g returns stored per-100g values unchanged |
| 38 | handles zero carbs gracefully | ✅ PASS | Zero-carb foods (meat) don't NaN |

### `calcFFMI` — fat-free mass index

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 39 | calculates FFMI for a natural male athlete | ✅ PASS | 85kg/180cm/12%BF → FFMI ~23.1, under natural limit |
| 40 | calculates lean mass correctly | ✅ PASS | Lean mass = weight × (1 − BF%) |
| 41 | identifies FFMI above natural limit (>25) | ✅ PASS | 120kg/175cm/5%BF exceeds natural ceiling |

### `calcBMR` — Mifflin-St Jeor basal metabolic rate

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 42 | calculates male BMR correctly (80kg, 180cm, 28yo) | ✅ PASS | Formula: 10W + 6.25H − 5A + 5 |
| 43 | calculates female BMR correctly (60kg, 165cm, 25yo) | ✅ PASS | Formula: 10W + 6.25H − 5A − 161 |
| 44 | female BMR is lower than male BMR for same stats | ✅ PASS | Sex coefficient correctly applied |

### `calcTDEEEstimate` — static TDEE (V1)

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 45 | applies sedentary multiplier | ✅ PASS | 1800 × 1.2 = 2160 |
| 46 | applies moderate multiplier | ✅ PASS | 1800 × 1.55 = 2790 |
| 47 | applies very_active multiplier | ✅ PASS | 1800 × 1.9 = 3420 |

### `sevenDayMacroAverage` — partner dashboard aggregation

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 48 | returns zeros for empty input | ✅ PASS | Partner page renders safely with no meal data |
| 49 | averages correctly for identical days | ✅ PASS | Average of identical values = that value |
| 50 | averages mixed days correctly | ✅ PASS | (3000 + 2400) / 2 = 2700 kcal avg |

---

## Integration tests — `tests/integration/v1-smoke.test.ts`

### Journey 1: Male user morning routine

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 51 | calculates protein goal from current weight | ✅ PASS | 84.5kg × 2.2 = 186g protein target |
| 52 | selects correct macro target for training day | ✅ PASS | Training day picks higher calorie/carb targets |
| 53 | selects correct macro target for rest day | ✅ PASS | Rest day picks lower calorie/carb targets |
| 54 | shows correct remaining after breakfast | ✅ PASS | Breakfast portion <50% of daily target |
| 55 | computes EMA trend weight from 14 days of data | ✅ PASS | Trend stays within realistic range of actual weight |

### Journey 2: Female user cycle-aware weight tracking

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 56 | absorbs weight spike around cycle Day 1 without overreacting | ✅ PASS | Cycle smoothing blunts luteal-phase water retention |
| 57 | protein goal scales with current trend weight | ✅ PASS | 62.3kg × 2.0 = 125g |

### Journey 3: Tap-to-toggle macro display

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 58 | provides both consumed and remaining in one calcMacroProgress call | ✅ PASS | Single API call drives both toggle views; UI toggle is state-only |

### Journey 4: Body composition tracking over a bulk phase

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 59 | shows FFMI improvement from start to end of bulk | ✅ PASS | Lean mass increases across a productive bulk |
| 60 | flags FFMI above natural limit (25+) for male | ✅ PASS | Extreme composition values are identifiable |

### Journey 5: Partner dashboard data boundary

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 61 | only exposes 7-day average macros, not daily logs | ✅ PASS | Privacy boundary — daily_logs, weight_history, food_diary absent |

### Journey 6: TDEE estimation for phase setup

| # | Test | Status | What it verifies |
|---|------|--------|-----------------|
| 62 | produces a reasonable TDEE for a male bodybuilder | ✅ PASS | Active male TDEE in 2800–4000 kcal range |
| 63 | produces a reasonable TDEE for a female athlete | ✅ PASS | Moderate female TDEE in 1800–3000 kcal range |
| 64 | female TDEE is lower than male TDEE at equal stats | ✅ PASS | Sex coefficient propagates through to final TDEE |

---

## Build verification

| Check | Command | Status | Tag |
|-------|---------|--------|-----|
| Unit + integration tests | `npx jest` | ✅ 64 / 64 | v2.0.0-navigation |
| TypeScript strict check | `cd frontend && npm run type-check` | ✅ Clean | v2.0.0-navigation |
| Next.js production build | `cd frontend && npm run build` | ✅ 11 pages | v2.0.0-navigation |
| Dev server | `cd frontend && npm run dev` | Not automated | v2.0.0-navigation |
| Phone preview (LAN) | `cd frontend && npm run preview:lan` | Not automated | v2.0.0-navigation |

---

## What is not covered by automated tests

| Area | Reason | How to test manually |
|------|--------|---------------------|
| PocketBase auth flow | Requires live PocketBase instance | Follow dev-quickstart.md |
| Meal log CRUD in-app | Requires live PocketBase + browser | Log a meal, edit it, delete it |
| Real-time dashboard refresh | Requires two browser tabs + PocketBase | Log a meal in tab 2, see tab 1 update |
| Weight EMA write path | Requires live PocketBase | Log weight, check dashboard trend |
| Partner dashboard privacy | Requires two user accounts | Log in as partner, confirm no individual logs shown |
| Bottom nav routing | Requires browser | Tap each nav tab, confirm active highlight |
| Settings — theme picker | Requires browser | Tap accent colour, confirm live CSS variable change |
| Settings — save/restore | Requires PocketBase | Save changed protein goal, reload, confirm persisted |
| PWA install | Requires HTTPS (production only) | Deploy and install from phone browser |
| Service worker offline cache | Requires HTTPS (production only) | Production only |
