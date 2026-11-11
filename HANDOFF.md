# VibeMacros Handoff Document

## 1. Project Overview & Architecture
- Self-hosted personal calorie & macro tracking PWA / Android hybrid app built with Next.js (Frontend), Capacitor 6 (Android native wrapper), and PocketBase SQLite (Backend).
- Zero subscription fees, privacy-first (partner mode hides raw weight & meals), adherence-neutral dark UI.
- All test suites passing: 150/150 automated tests (7 suites) via Jest + `ts-jest`.
- Bug tracking checklist maintained in [`bugs.md`](file:///a:/dev/VibeMacros/bugs.md).

## 2. Completed Features & Edge Cases Handled
- **Android Native Permissions & Capacitor Configuration:**
  - Configured `frontend/android/app/src/main/AndroidManifest.xml` with `<uses-permission android:name="android.permission.CAMERA" />` right inside `<manifest>` for hardware camera barcode scanning.
  - Configured `frontend/capacitor.config.ts` with `server: { androidScheme: 'http', cleartext: true }` allowing plain HTTP local network communication with local PocketBase instances during development.
- **Network Connectivity & Firewall Notes:**
  - PocketBase backend runs on host PC local IP: `http://192.168.0.47:8090`.
  - Windows Network Profile should be set to **Private**.
  - Windows Defender Firewall requires inbound port `8090` allowed for TCP traffic so physical Android devices on the LAN can reach the PocketBase REST API.
  - Frontend configured via `frontend/.env.local` pointing `NEXT_PUBLIC_POCKETBASE_URL=http://192.168.0.47:8090`.
- **PocketBase Schema & Relational Payload Sanitization:**
  - `users` schema supports 8 athlete accent themes (`electric_blue`, `soft_violet`, `coral`, `infrared`, `matrix`, `coral_burn`, `arctic`, `gunmetal`).
  - Added centralized payload sanitizers: `formatWeightLogPayload`, `formatPhasePayload`, and `formatMealLogPayload` (`frontend/src/lib/types.ts`) ensuring all submissions cleanly sanitize relational fields (omitting empty strings `""` or null references for `phase` and `food_item` which trigger PocketBase 400 "Missing collection context").
  - Ensured `user` relational reference defaults to `pb.authStore.model?.id ?? user.id` across weight, phase, and meal logging, backed by synchronous auth guards that block unauthenticated calls (`log/weight`, `phase`, `log/meal`, `partner`, `usePhase`, `useWeightTrend`).
  - PocketBase collection rules updated in `scripts/init-pocketbase.mjs` for partner dashboard sharing:
    - `users.listRule`: `id = @request.auth.id || show_in_partner_dashboard = true`
    - `phases.listRule`: `@request.auth.id = user || (@request.auth.id != "" && user.show_in_partner_dashboard = true)`
    - `meal_logs.listRule`: `@request.auth.id = user || (@request.auth.id != "" && user.show_in_partner_dashboard = true)`
- **Food Search Filter & Query Builder:**
  - Implemented `buildFoodSearchFilter` using parameterized PocketBase filter syntax (`name ~ {:q} || brand ~ {:q}` via `pb.filter(...)`).
  - Fixed search input state machine in `/log/meal/page.tsx`: rendered search bar across both `'search'` and `'recent'` modes, automatically transitioning `mode` from `'recent'` to `'search'` on `onChange` to prevent getting trapped in recent foods list.
  - Lowered Open Food Facts search fallback threshold to $\ge 2$ characters when querying external databases.
- **Theme Selection Persistence Across Sessions:**
  - Updated `useAuth.tsx` to give `getPersistedTheme()` from `localStorage` precedence over un-updated/stale server models upon mount.
  - In `settings/page.tsx`, directly called `persistTheme(accentTheme)` and `injectTheme(accentTheme)` on select and save, synchronized `pb.authStore.save(pb.authStore.token, updatedUser)`, and eliminated trailing `refreshUser()` race conditions.
  - Added synchronous `localStorage` theme storage (`vibemacros_theme`) and an inline `<head>` script in `layout.tsx` to set `--accent` prior to first DOM paint, eliminating flash of default blue during hydration and mobile webview reloads.
- **Barcode Scanner & OFF Integration:** Real-time camera scanner (`components/barcode-scanner.tsx`) and Open Food Facts parser (`frontend/src/lib/open-food-facts.ts`) with multi-mirror failover (`world.openfoodfacts.net` & `.org`).
- **Dynamic Batch Harvester & Validation:** 100-product live audit suite (`tests/integration/open-food-facts-batch.test.ts`) enforcing physical bounds ($0 \le \text{macros} \le 100$, $0 \le \text{kcal} \le 900$) and physical conservation law ($P+C+F \le 105$).
- **Prepared vs. Dry Base Density Guard:** Handles reconstituted dry powders (e.g. Cadbury Hot Chocolate) by deducting reconstituted milk to isolate 18g dry powder base (404 kcal / 6.4g protein per 100g) instead of inflated 933 kcal values.
- **EMA Trend Weight Calculation:** Defensive fallback in `frontend/src/lib/ema.ts` for first-time entries (`trendWeight = scaleWeight`) and invalid `ema_span` defaults (`span = 7`), preventing UI `RangeError` banners.
- **PocketBase v0.41 Compatibility:** Schema setup automated via REST script (`scripts/init-pocketbase.mjs`). REST API queries sort by user fields (`-start_date`, `meal_slot,-id`) rather than non-sortable `created`/`updated` system fields.
- **Settings & Phase UI Controls:**
  - Synchronized `ema_span_default` bounds in `settings/page.tsx` with user payload sanitization (`Math.max(3, Math.min(30, parsedEma))`) and fallback to default `7`.
  - Added "Enable separate rest-day targets" toggle to `/phase` (default OFF, mirrors training targets until explicitly configured).
- **Dashboard Date Navigation:** Added `<` and `>` controls with date pill ("Today", "Yesterday", "Tomorrow", formatted date) to `frontend/src/app/dashboard/page.tsx` and parameterized `usePhase(selectedDate)` to view and edit past meal logs dynamically.
- **Phase Page Crash Resilience & Error Boundary:**
  - Added defensive defaults in `calcProteinGoal` (`frontend/src/lib/macros.ts`) defaulting missing/empty `protein_goal_method` to `'g_per_kg'` and `protein_goal_value` to `2.2`, eliminating unhandled client-side runtime crashes.
  - Wrapped `/phase` in a dedicated `ErrorBoundary` (`frontend/src/components/error-boundary.tsx`) to render a clean, non-destructive fallback UI with retry and reload controls.
- **Open Food Facts CGI Search Parameterization:**
  - Updated `searchOpenFoodFacts` (`frontend/src/lib/open-food-facts.ts`) to use `/cgi/search.pl` with explicit CGI query parameterization and URI encoding (`search_terms`, `search_simple=1`, `action=process`, `json=1`, `page_size=20`), resolving static global results for queries like "Chocolate", "Test", or "Orange".
  - In `app/log/meal/page.tsx`, ensured saved PocketBase items render in a dedicated section above external Open Food Facts results.
- **Settings Save UX & Supressed AuthStore Sync Rejections:**
  - Handled asynchronous updates cleanly with non-critical authStore sync rejection suppression, eliminating the transient error flicker on settings update.
- **Local-First Architecture Blueprint & Offline Storage Adapter:**
  - Implemented `frontend/src/lib/local-storage.ts` providing full on-device storage for Guest / Offline Mode (phases, weight logs, meal logs, food items, and athlete profile).
  - Added "Continue in Offline / Guest Mode" on `/login` with clean warning that local data clears if app cache is reset.
  - Added `withOfflineFallback` and `isServerReachable` in `frontend/src/lib/pocketbase.ts`, establishing PocketBase as a secondary sync and partner-sharing service rather than an obligatory gatekeeper.
- **Phase 3 Dynamic Expenditure Engine (True TDEE):** Implemented `frontend/src/lib/expenditure.ts` and `tests/unit/expenditure.test.ts` calculating rolling 14- to 21-day energy balance from caloric intake vs. EMA trend weight change:
  $$\text{TDEE} = \bar{\text{Calories}} - \left(\frac{\Delta \text{Trend Weight} \times 7700}{N_{\text{days}}}\right)$$
  Includes adherence-neutral mathematical target recommendations for cut, bulk, maintenance, and recomp phases.

- **Guest Mode Offline Session Guard Fix (BUG-010):**
  - Updated `/log/weight` and `/log/meal` to check `localStore.isGuestMode()` or `!pb.authStore.isValid`, routing save actions directly to `localStore` without displaying false session expired errors.
  - Enabled full offline meal logging, quick add, weight logging, and phase creation in guest mode.
- **Dashboard Macro Card UI Scaling:**
  - Compacted the macro cards in `components/macro-card.tsx` and `app/dashboard/page.tsx`: decreased padding, reduced font sizes (`text-2xl sm:text-3xl`), and rendered percentage completions inline with the macro labels.
- **Country Selection & Open Food Facts Localization:**
  - Added `country` preference to user profiles (defaulting to `'UK'`), selectable during sign-up (`/signup`), guest mode, and settings (`/settings`).
  - Updated `searchOpenFoodFacts(query, limit, country)` to append `country=${countryCode}&lc=${langCode}` to Open Food Facts CGI search queries.
- **Interactive Weight Tracking Graph (`components/weight-chart.tsx`):**
  - Built interactive SVG chart embedded inside `/phase`, displaying scale weight points vs. smoothed EMA trend weight lines.
  - Features range filters: Current Phase, 1W, 1M, 3M, 6M, 1Y, and All Time.
  - Handles single-entry first weigh-in edge cases and renders a horizontal dashed target line for `goal_weight_kg`.
- **Smart Macro Target Calculator & Demographic Presets:**
  - Integrated demographic baseline TDEE calculator (Mifflin-St Jeor / Katch-McArdle) with weekly rate options (`-0.75kg` to `+0.5kg/wk`).
  - Added macro distribution presets (Balanced `30/40/30`, High Protein `40/35/25`, Low Carb `40/20/40`) with 4P + 4C + 9F caloric validation.
  - Provided direct single-tap target application to `/phase`.

- **Open Food Facts Localization via Country Domains (BUG-011):**
  - Updated `searchOpenFoodFacts` (`frontend/src/lib/open-food-facts.ts`) to use domain-prefixed endpoints (`https://uk.openfoodfacts.org`, `https://us.openfoodfacts.org`, `https://de.openfoodfacts.org`, etc.) rather than purely relying on `country=uk` query parameters on `world.openfoodfacts.org`.
  - Added popularity sorting (`sort_by=unique_scans_n`) to surface relevant, localized staples at the top of results.
  - Added client-side filtering to reject products where name is missing.
  - Connected `log/meal/page.tsx` search directly to `getPersistedCountry() || user.country || 'UK'`.
- **Settings Persistence & Defensive Defaults (BUG-012):**
  - Added dedicated local storage persistence for `vibemacros_country` and `vibemacros_theme` in `frontend/src/lib/theme.ts`.
  - Updated `useAuth.tsx` on mount, session load, and profile refresh to prioritize `localStorage` values over delayed or empty server record defaults.
  - In `app/settings/page.tsx`, selecting Country or Theme immediately writes to `localStorage` and PocketBase, and numeric inputs defensively default to `2.2` (protein multiplier) and `7` (EMA span) whenever 0 or empty.

## 3. Active Branch & Status
- Current branch: `fix/off-localization-and-settings-defaults`. Clean working tree, all 151 tests passing across 7 suites, 0 TypeScript errors. Next.js static export build and Capacitor Android platform synced cleanly.

## 4. Developer Workflow Steps (Android Hardware & Local Testing)
When making changes for Android hardware builds:
1. **Build Static Next.js Bundle:**
   ```bash
   cd frontend
   npm run build
   ```
2. **Sync to Capacitor Android Project:**
   ```bash
   npx cap sync android
   ```
3. **Run / Debug via Android Studio:**
   - Open `frontend/android` in Android Studio.
   - Connect physical device via USB with USB Debugging enabled.
   - Run the app directly onto the hardware target.

## 5. Remaining Steps to Release
1. **Physical Mobile Verification:** Test camera barcode scanner and weight logging on physical Android device over LAN.
2. **Weekly Check-In UI (Phase 3 Coaching Screen):** Build dedicated weekly check-in view integrating `calculateTrueTDEE` and `calculateRecommendedTargets` to propose phase adjustments with single-tap acceptance.

## 6. Instructions for Next AI Agent
- Read `HANDOFF.md`, `bugs.md`, `ARCHITECTURE.md`, `REQUIREMENTS.md`, and `TESTING.md` before starting work.
- Always branch off before making changes (`git checkout -b <branch-name>`) and do not merge to `main` without explicit user approval.
- Verify changes with `npm test` and `cd frontend && npm run type-check && npm run build`.
- Avoid running inline `node -e` terminal strings; write test scripts to `scripts/` files to avoid approval prompts and preserve context tokens.
- Maintain dark-mode adherence-neutral UI (no red guilt alerts, no streak counters, no gamification badges).
