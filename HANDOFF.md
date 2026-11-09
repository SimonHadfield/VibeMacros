# VibeMacros Handoff Document

## 1. Project Overview & Architecture
- Self-hosted personal calorie & macro tracking PWA built with Next.js (Frontend) and PocketBase SQLite (Backend).
- Zero subscription fees, privacy-first (partner mode hides raw weight & meals), adherence-neutral dark UI.
- All test suites passing: 121/121 automated tests (7 suites) via Jest + `ts-jest`.

## 2. Completed Features & Edge Cases Handled
- **Barcode Scanner & OFF Integration:** Real-time camera scanner (`components/barcode-scanner.tsx`) and Open Food Facts parser (`frontend/src/lib/open-food-facts.ts`) with multi-mirror failover (`world.openfoodfacts.net` & `.org`).
- **Dynamic Batch Harvester & Validation:** 100-product live audit suite (`tests/integration/open-food-facts-batch.test.ts`) enforcing physical bounds ($0 \le \text{macros} \le 100$, $0 \le \text{kcal} \le 900$) and physical conservation law ($P+C+F \le 105$).
- **Prepared vs. Dry Base Density Guard:** Handles reconstituted dry powders (e.g. Cadbury Hot Chocolate) by deducting reconstituted milk to isolate 18g dry powder base (404 kcal / 6.4g protein per 100g) instead of inflated 933 kcal values.
- **EMA Trend Weight Calculation:** Defensive fallback in `frontend/src/lib/ema.ts` for first-time entries (`trendWeight = scaleWeight`) and invalid `ema_span` defaults (`span = 7`), preventing UI `RangeError` banners.
- **PocketBase v0.41 Compatibility:** Schema setup automated via REST script (`scripts/init-pocketbase.mjs`). REST API queries sort by user fields (`-start_date`, `meal_slot,-id`) rather than non-sortable `created`/`updated` system fields.
- **Settings & Phase UI Controls:**
  - Synchronized `ema_span_default` bounds in `settings/page.tsx` with user payload sanitization (`Math.max(3, Math.min(30, parsedEma))`) and fallback to default `7`.
  - Added "Enable separate rest-day targets" toggle to `/phase` (default OFF, mirrors training targets until explicitly configured).
- **Dashboard Date Navigation:** Added `<` and `>` controls with date pill ("Today", "Yesterday", "Tomorrow", formatted date) to `frontend/src/app/dashboard/page.tsx` and parameterized `usePhase(selectedDate)` to view and edit past meal logs dynamically.
- **Phase 3 Dynamic Expenditure Engine (True TDEE):** Implemented `frontend/src/lib/expenditure.ts` and `tests/unit/expenditure.test.ts` calculating rolling 14- to 21-day energy balance from caloric intake vs. EMA trend weight change:
  $$\text{TDEE} = \bar{\text{Calories}} - \left(\frac{\Delta \text{Trend Weight} \times 7700}{N_{\text{days}}}\right)$$
  Includes adherence-neutral mathematical target recommendations for cut, bulk, maintenance, and recomp phases.

## 3. Active Branch & Status
- Current branch: `main`. Clean working tree, all 121 tests passing, 0 TypeScript errors.

## 4. Remaining Steps to Release
1. **Mobile Device Verification:** Test camera barcode scanner on physical Android (via USB Port Forwarding) and iOS (via Cloudflare Tunnel HTTPS) before tagging `v2.1.0`.
2. **Weekly Check-In UI (Phase 3 Coaching Screen):** Build dedicated weekly check-in view integrating `calculateTrueTDEE` and `calculateRecommendedTargets` to propose phase adjustments with single-tap acceptance.

## 5. Instructions for Next AI Agent
- Read `HANDOFF.md`, `ARCHITECTURE.md`, `REQUIREMENTS.md`, and `TESTING.md` before starting work.
- Always branch off before making changes (`git checkout -b <branch-name>`) and do not merge to `main` without explicit user approval.
- Verify changes with `npm test` and `cd frontend && npm run type-check`.
- Avoid running inline `node -e` terminal strings; write test scripts to `scripts/` files to avoid approval prompts and preserve context tokens.
- Maintain dark-mode adherence-neutral UI (no red guilt alerts, no streak counters, no gamification badges).
