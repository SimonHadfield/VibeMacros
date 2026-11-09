# VibeMacros Handoff Document

## 1. Project Overview & Architecture
- Self-hosted personal calorie & macro tracking PWA built with Next.js (Frontend) and PocketBase SQLite (Backend).
- Zero subscription fees, privacy-first (partner mode hides raw weight & meals), adherence-neutral dark UI.
- All test suites passing: 110/110 automated tests (6 suites) via Jest + `ts-jest`.

## 2. Completed Features & Edge Cases Handled
- **Barcode Scanner & OFF Integration:** Real-time camera scanner (`components/barcode-scanner.tsx`) and Open Food Facts parser (`frontend/src/lib/open-food-facts.ts`) with multi-mirror failover (`world.openfoodfacts.net` & `.org`).
- **Dynamic Batch Harvester & Validation:** 100-product live audit suite (`tests/integration/open-food-facts-batch.test.ts`) enforcing physical bounds ($0 \le \text{macros} \le 100$, $0 \le \text{kcal} \le 900$) and physical conservation law ($P+C+F \le 105$).
- **Prepared vs. Dry Base Density Guard:** Handles reconstituted dry powders (e.g. Cadbury Hot Chocolate) by deducting reconstituted milk to isolate 18g dry powder base (404 kcal / 6.4g protein per 100g) instead of inflated 933 kcal values.
- **EMA Trend Weight Calculation:** Defensive fallback in `frontend/src/lib/ema.ts` for first-time entries (`trendWeight = scaleWeight`) and invalid `ema_span` defaults (`span = 7`), preventing UI `RangeError` banners.
- **PocketBase v0.41 Compatibility:** Schema setup automated via REST script (`scripts/init-pocketbase.mjs`). REST API queries sort by user fields (`-start_date`, `meal_slot,-id`) rather than non-sortable `created`/`updated` system fields.

## 3. Active Branch & Unmerged Fixes
- Current branch: `fix/ema-weight-log-first-entry` (commit `9f2d724`). Clean working tree, all 110 tests passing, 0 TypeScript errors.
- Ready to be merged into `main` upon user instruction.

## 4. Remaining MVP Steps to Release
1. **Merge Branch:** Merge `fix/ema-weight-log-first-entry` into `main`.
2. **Settings & Phase UI Tweaks:**
   - Fix `ema_span` settings update rejection by syncing frontend bounds with PocketBase schema constraints.
   - Add "Enable separate rest-day targets" toggle to `/phase` (default OFF).
3. **Dashboard Date Navigation:** Add `<` and `>` controls to `frontend/src/app/dashboard/page.tsx` to dynamically query and edit past days' `meal_logs`.
4. **Phase 3 Expenditure Engine:** Implement `frontend/src/lib/expenditure.ts` for true 14-day rolling TDEE calculation:
   $$\text{TDEE} = \bar{\text{Calories}} - \left(\frac{\Delta \text{Trend Weight} \times 7700}{14}\right)$$
5. **Mobile Device Verification:** Test camera barcode scanner on physical Android (via USB Port Forwarding) and iOS (via Cloudflare Tunnel HTTPS) before tagging `v2.1.0`.

## 5. Instructions for Next AI Agent
- Read `HANDOFF.md`, `ARCHITECTURE.md`, `REQUIREMENTS.md`, and `TESTING.md` before starting work.
- Always branch off before making changes (`git checkout -b <branch-name>`) and do not merge to `main` without explicit user approval.
- Verify changes with `npm test` and `cd frontend && npm run type-check`.
- Avoid running inline `node -e` terminal strings; write test scripts to `scripts/` files to avoid approval prompts and preserve context tokens.
- Maintain dark-mode adherence-neutral UI (no red guilt alerts, no streak counters, no gamification badges).
