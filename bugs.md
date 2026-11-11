# Bug Tracking & Resolution Checklist (`bugs.md`)

This document tracks identified bugs, their root causes, implementation fixes, and automated test coverage across the VibeMacros platform.

---

## Issue Checklist

| Bug ID | Summary | Platform | Status | Verification / Tests |
| :--- | :--- | :---: | :---: | :--- |
| **BUG-001** | Camera Permission Missing in Android Settings | Android / Capacitor | 🟢 Resolved | Declared in `AndroidManifest.xml`, synced via `npx cap sync android` |
| **BUG-002** | "Missing collection context" Error on Weight Logging | Frontend / PocketBase | 🟢 Resolved | `formatWeightLogPayload` helper, sanitize relational & optional fields |
| **BUG-003** | Theme Selection Reverting to Blue on Save | Frontend / UI State | 🟢 Resolved | Immediate `pb.authStore.save` & `injectTheme` on successful patch |
| **BUG-004** | "Missing or invalid collection context" across Forms & Partner Dashboard | Frontend / PocketBase | 🟢 Resolved | `formatPhasePayload`, `formatMealLogPayload`, auth ID guards, query param sanitization |
| **BUG-005** | Food Search Returns Constant Static List Regardless of Query | Frontend / PocketBase | 🟢 Resolved | `buildFoodSearchFilter` with parameterized syntax, 2-char OFF fallback |
| **BUG-006** | Theme Selection Fails to Persist Across Sessions & Hydration | Frontend / UI State | 🟢 Resolved | Direct `localStorage` persistence, inline HTML `<head>` script, `useAuth` hydration |
| **BUG-007** | Phase Page Client-Side Crash on Missing `protein_goal_method` | Frontend / Core Logic | 🟢 Resolved | Defensive defaulting in `calcProteinGoal`, added React `ErrorBoundary` wrapper |
| **BUG-008** | Open Food Facts Search Static Results & Malformed Query String | Frontend / Integration | 🟢 Resolved | Switched to `/cgi/search.pl` with explicit CGI params & URL encoding |
| **BUG-009** | Settings Save Toast Flicker on Remote/Offline Record Update | Frontend / UX | 🟢 Resolved | Clean async update handling with non-critical authStore sync rejection suppression |
| **BUG-010** | Guest / Offline Mode Session Guard Blocked Logging | Frontend / LocalStore | 🟢 Resolved | Route guest logging directly to `localStore` bypassing PocketBase auth checks |
| **BUG-011** | Open Food Facts Search Returning Irrelevant International Results | Frontend / Integration | 🟢 Resolved | Domain prefixing (`uk.openfoodfacts.org`, `us.openfoodfacts.org`), `sort_by=unique_scans_n`, empty name filtering |
| **BUG-012** | Settings (Theme, Country, Protein Multiplier) Reverting on Reload | Frontend / UI State | 🟢 Resolved | Dual local storage precedence (`vibemacros_country`, `vibemacros_theme`), defensive `2.2`/`7` fallbacks |

---

---

## Detailed Bug Reports & Resolutions

### BUG-001: Camera Permission Missing in Android Settings
- **Reported Behavior:** The application does not show up in Android App Settings with Camera access, and runtime permission dialogs fail to trigger on physical hardware testing.
- **Root Cause:** Android OS requires permissions to be declared in `AndroidManifest.xml` before displaying them in App Settings or prompting the user at runtime. Capacitor plugins rely on the host Android manifest containing the explicit `<uses-permission>` declaration.
- **Fix:**
  - Added `<uses-permission android:name="android.permission.CAMERA" />` directly inside the `<manifest>` tag (above `<application>`) in `frontend/android/app/src/main/AndroidManifest.xml`.
  - Executed `npx cap sync android` to ensure the Capacitor Android platform cleanly syncs assets and configuration without overwriting permission manifests.
- **Status:** 🟢 **Resolved**

---

### BUG-002: "Missing collection context" Error on Weight Logging
- **Reported Behavior:** Submitting weight logs on the weight logging page (`/log/weight`) or during phase completion resulted in PocketBase API errors (e.g. 400 Bad Request: "Missing collection context").
- **Root Cause:** PocketBase relation fields (such as `user` and `phase`) fail validation or fail collection lookup if relational references are sent as empty strings (`""`), `null`, or if relational user contexts are unauthenticated or unlinked.
- **Fix:**
  - Created domain types and a centralized payload sanitizer: `formatWeightLogPayload` in `frontend/src/lib/types.ts` (re-exported via `frontend/src/lib/pocketbase.ts`).
  - Ensured `user` always defaults to `pb.authStore.model?.id ?? user.id`.
  - Stripped relational `phase` when undefined/empty rather than sending empty strings (`""`).
  - Audited and updated weight log submissions in `frontend/src/app/log/weight/page.tsx` and `frontend/src/app/phase/page.tsx`.
  - Verified PocketBase `weight_logs` collection schema and API rules in `scripts/init-pocketbase.mjs` (`createRule: '@request.auth.id != ""'`).
- **Automated Verification:** Added unit/integration tests in `tests/integration/v2-smoke.test.ts` verifying that empty relational strings and null fields are omitted while preserving valid phase relations and user IDs.
- **Status:** 🟢 **Resolved**

---

### BUG-003: Theme Selection Reverting to Blue on Save
- **Reported Behavior:** In Settings (`/settings`), selecting an accent theme (e.g., Soft Violet, Coral, Matrix) shows the "Saved" toast on click, but the UI immediately reverts state back to default `electric_blue`.
- **Root Cause:** Although `pb.collection('users').update(...)` successfully updated the database record, local `pb.authStore.model` and React Theme context/CSS variables were not synchronized immediately upon update, causing re-renders to read stale un-updated local state or fall back to defaults before re-fetching.
- **Fix:**
  - Ensured PocketBase `users` collection schema defines `accent_theme` with all 8 themes.
  - In `frontend/src/app/settings/page.tsx`, immediately called `pb.authStore.save(pb.authStore.token, updatedUser)` and `injectTheme(accentTheme)` on successful update before awaiting `refreshUser()`.
- **Automated Verification:** Added automated test in `tests/integration/v2-smoke.test.ts` testing that the theme save handler updates PocketBase with the selected theme, immediately persists to `authStore.save`, and prevents regression back to `electric_blue`.
- **Status:** 🟢 **Resolved**

---

### BUG-004: "Missing or invalid collection context" across Forms & Partner Dashboard
- **Reported Behavior:** Submitting weight logs (`/log/weight`), creating/updating phases (`/phase`), submitting meal logs (`/log/meal`), or viewing the partner dashboard (`/partner`) triggered red banners with `"Missing or invalid collection context."` or `"Something went wrong while processing your request."`
- **Root Cause:**
  1. PocketBase relational fields (`phase`, `food_item`) reject requests with HTTP 400 when sent as empty strings (`""`), `null`, or undefined relational lookups.
  2. In `usePhase.ts` and `useWeightTrend.ts`, hooks mounted in WebView before auth hydrated and fired raw queries with unauthenticated `user = "undefined"`, triggering 400 Bad Request collection context errors.
  3. Form submit handlers lacked synchronous auth guards verifying `pb.authStore.isValid && userId`, attempting to write records with undefined user context when sessions expired or during WebView re-mount.
  4. In `partner/page.tsx`, PocketBase's default `users` collection has `listRule: 'id = @request.auth.id'`, which threw HTTP 403 Forbidden when querying `show_in_partner_dashboard = true && id != currentUserId`. Additionally, `phases` and `meal_logs` collections needed the updated partner rule `@request.auth.id = user || (@request.auth.id != "" && user.show_in_partner_dashboard = true)`.
- **Fix:**
  - Implemented centralized domain payload formatting helpers in `frontend/src/lib/types.ts`: `formatWeightLogPayload`, `formatPhasePayload`, and `formatMealLogPayload`.
  - Added strict auth guards with early return and UI session expiration warnings in `log/weight/page.tsx`, `phase/page.tsx`, `log/meal/page.tsx`, `partner/page.tsx`, `usePhase.ts`, and `useWeightTrend.ts`.
  - Updated `usePhase` and `useWeightTrend` to use `pb.filter('user = {:userId}', { userId })` and standardized timestamp ranges.
  - Updated `scripts/init-pocketbase.mjs` to configure `users` `listRule: 'id = @request.auth.id || show_in_partner_dashboard = true'` and relaxed partner rules on `phases` and `meal_logs`. Initialized database rules.
- **Automated Verification:** Added unit/integration tests in `tests/integration/v2-smoke.test.ts` verifying that `formatPhasePayload` and `formatMealLogPayload` omit empty relational references, strip null numeric metrics, and verify hook auth guards prevent executing unauthenticated queries.
- **Status:** 🟢 **Resolved**

---

### BUG-005: Food Search Returns Constant Static List Regardless of Query
- **Reported Behavior:** Searching for foods in `/log/meal` returned the same static list of 100 foods regardless of the typed query (e.g. searching "Lidl" still displayed "Hot Chocolate Powder").
- **Root Cause:**
  1. State machine trap: In `/log/meal/page.tsx`, when recent foods loaded, `mode` automatically transitioned to `'recent'`. The search input was only rendered inside the `mode === 'search'` block, or typing into the input never reset `mode` back to `'search'`. The debounced search effect was gated with `if (mode !== 'search') return`, keeping the search inactive while the JSX continued displaying the static `recentFoods` array.
  2. Filter escaping & query parameterization: PocketBase filter syntax required clean parameter binding via `pb.filter('name ~ {:q} || brand ~ {:q}', { q })` to prevent query syntax errors.
- **Fix:**
  - Placed the search input globally above the active mode views in `/log/meal/page.tsx` for both `'search'` and `'recent'` modes, and added an `onChange` handler that automatically switches `mode` back to `'search'` immediately when the user types (`if (mode !== 'search') setMode('search')`).
  - Added `buildFoodSearchFilter(query)` using `pb.filter('name ~ {:q} || brand ~ {:q}', { q: trimmed })` and safely handled local + Open Food Facts search triggers.
- **Automated Verification:** Added automated tests in `tests/integration/v2-smoke.test.ts` verifying `buildFoodSearchFilter` parameterization and the state machine transition from `'recent'` to `'search'` upon input change.
- **Status:** 🟢 **Resolved**

---

### BUG-006: Theme Selection Fails to Persist Across Sessions & Hydration
- **Reported Behavior:** Selecting an accent theme in Settings (`/settings`) displayed the "Saved" toast, but navigating away, reloading the webview, or reopening the app reset the active theme back to `electric_blue`.
- **Root Cause:**
  1. In `useAuth.tsx`, `injectTheme(profile.accent_theme || storedTheme || 'electric_blue')` gave the cached user profile priority over `localStorage`. If `profile.accent_theme` was missing or stale in the authStore cache, it overwrote the user's saved local theme with the default.
  2. In `settings/page.tsx`, `handleSave` called `await refreshUser()`, which made an asynchronous `getOne` call and triggered `authStore.onChange` with potentially stale data, causing a race condition against local persistence.
- **Fix:**
  - Updated `useAuth.tsx` to give `storedTheme` (from `vibemacros_theme`) first priority upon initial mount: `injectTheme(storedTheme || profile.accent_theme || 'electric_blue')`.
  - In `settings/page.tsx`, called `persistTheme(accentTheme)` and `injectTheme(accentTheme)` immediately on selection and save, synced `pb.authStore.save()`, and removed the trailing `refreshUser()` call that caused the state race condition.
- **Automated Verification:** Added automated tests in `tests/integration/v2-smoke.test.ts` verifying that `injectTheme` and `persistTheme` write to `localStorage`, `getPersistedTheme` prioritizes local storage over default fallbacks, and setting a non-default theme persists cleanly without reversion.
- **Status:** 🟢 **Resolved**

---

### BUG-007: Phase Page Client-Side Crash on Missing `protein_goal_method`
- **Reported Behavior:** Navigating to `/phase` crashed the Next.js client-side render tree on Android hardware with Logcat throwing `Error: Unknown protein goal method: `.
- **Root Cause:** When `user.protein_goal_method` was unpopulated, empty `""`, or undefined, `calcProteinGoal` threw an unhandled error inside the default `switch` branch while rendering the protein target hint.
- **Fix:**
  - Added defensive defaults in `frontend/src/lib/macros.ts` (`calcProteinGoal` / `calculateProteinGoal`): default empty/missing method to `'g_per_kg'` and default empty/missing multiplier value to `2.2`.
  - In `frontend/src/app/phase/page.tsx`, passed `user.protein_goal_method || 'g_per_kg'` and `user.protein_goal_value || 2.2`.
  - Wrapped `/phase` in an `ErrorBoundary` (`frontend/src/components/error-boundary.tsx`) to render a clean, non-crashing fallback UI with "Try Again" and "Reload Page" buttons in the event of unexpected runtime render exceptions.
- **Automated Verification:** Added unit tests in `tests/unit/macros.test.ts` verifying that undefined, null, or empty string `protein_goal_method` and `protein_goal_value` evaluate gracefully without throwing errors.
- **Status:** 🟢 **Resolved**

---

### BUG-008: Open Food Facts Search Static Results & Malformed Query String
- **Reported Behavior:** Searching packaged foods via Open Food Facts returned static global top-indexed items (e.g. "Sidi Ali", "Perly test3") regardless of queries like "Chocolate", "Test", or "Orange".
- **Root Cause:** The `/api/v2/search` endpoint intermittently failed to apply `search_terms` when combined with multiple query fields on certain mirror nodes, defaulting to top-indexed products.
- **Fix:**
  - Switched `searchOpenFoodFacts` in `frontend/src/lib/open-food-facts.ts` to use the CGI search endpoint: `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}&search_simple=1&action=process&json=1&page_size=20`.
  - In `app/log/meal/page.tsx`, structured the search results to cleanly present saved PocketBase library items in a dedicated section above Open Food Facts results.
- **Automated Verification:** Added unit tests in `tests/unit/open-food-facts.test.ts` verifying URL structure, CGI parameterization, and URI encoding for special characters (`&`, `/`, apostrophes).
- **Status:** 🟢 **Resolved**

---

### BUG-009: Settings Save Toast Flicker on Remote/Offline Record Update
- **Reported Behavior:** Tapping "Save Settings" briefly displayed an error ("Failed to update record") before succeeding, or flickered when the remote PocketBase server was slow to respond.
- **Root Cause:** Asynchronous state resolution in `settings/page.tsx` was unawaited, and `pb.authStore.save()` rejections on stale tokens caused non-critical catch branches to trigger.
- **Fix:**
  - Cleanly handled `pb.collection('users').update(...)` inside a guarded block with non-critical authStore sync suppression.
  - Implemented offline-first capability in `frontend/src/lib/local-storage.ts` and `frontend/src/lib/pocketbase.ts` (`withOfflineFallback`), allowing settings and theme preferences to apply immediately regardless of server latency or connectivity.
- **Status:** 🟢 **Resolved**

---

### BUG-010: Guest / Offline Mode Session Guard Blocked Logging
- **Reported Behavior:** In Guest / Offline mode, attempting to log weight (`/log/weight`) or food (`/log/meal`) showed red banners with `"Session expired. Please log in again."`.
- **Root Cause:** Strict checks `if (!userId || !pb.authStore.isValid)` blocked requests before local fallback could execute when no remote PocketBase JWT was present in the auth store.
- **Fix:**
  - Updated handlers in `log/weight/page.tsx` and `log/meal/page.tsx` to detect guest mode via `localStore.isGuestMode()` or `!pb.authStore.isValid`.
  - When in Guest mode, bypass network REST calls and route records directly to `localStore.saveWeightLog`, `localStore.saveMealLog`, and `localStore.saveFoodItem`.
  - Updated `usePhase` and `useWeightTrend` to load guest data synchronously from `localStorage`.
- **Automated Verification:** Added integration tests in `tests/integration/v2-smoke.test.ts` verifying guest profile initialization and offline persistence of weight logs, meal logs, and food items.
- **Status:** 🟢 **Resolved**

---

### BUG-011: Open Food Facts Search Returning Irrelevant International Results
- **Reported Behavior:** Searching packaged foods on `/log/meal` (e.g. typing "milk" or "bread") returned Moroccan or international items (e.g., "Sidi Ali", "Perly test3") regardless of user query or country selection.
- **Root Cause:** Open Food Facts does not enforce country boundaries purely through the query parameter `country=uk` on `world.openfoodfacts.org`. It requires domain prefixing (e.g. `uk.openfoodfacts.org`, `us.openfoodfacts.org`) and popularity sorting (`sort_by=unique_scans_n`).
- **Fix:**
  - Updated `COUNTRY_OFF_MAP` and `searchOpenFoodFacts` in `frontend/src/lib/open-food-facts.ts` to map selected countries to dedicated domains (`https://uk.openfoodfacts.org`, `https://us.openfoodfacts.org`, etc.).
  - Added query parameters: `sort_by=unique_scans_n` to surface local, popular items rather than raw database dumps.
  - Added client-side product filtering to reject products where name is empty or missing.
  - Linked `log/meal/page.tsx` search directly to `getPersistedCountry() || user.country || 'UK'`.
- **Automated Verification:** Added unit tests in `tests/unit/open-food-facts.test.ts` verifying that UK and US searches route to `uk.openfoodfacts.org` and `us.openfoodfacts.org` with proper popularity sort parameters and filter empty product names.
- **Status:** 🟢 **Resolved**

---

### BUG-012: Settings (Theme, Country, Protein Multiplier) Reverting on Reload
- **Reported Behavior:** Navigating away from `/settings` or reloading caused the selected country to revert to UK, theme to revert to Blue, or protein multiplier / EMA span inputs to show 0 or default values.
- **Root Cause:** Settings changes were not synchronously written to dedicated local storage keys, and `useAuth` was overwriting local selections with empty or delayed PocketBase record attributes during auth hydration. Furthermore, missing value checks allowed `0` or empty strings to be rendered in numeric inputs.
- **Fix:**
  - Added `vibemacros_country` and `vibemacros_theme` storage utilities in `frontend/src/lib/theme.ts` (`persistCountry`, `getPersistedCountry`, `persistTheme`, `getPersistedTheme`).
  - Updated `useAuth.tsx` on mount and session refresh to merge `localStorage` settings as primary precedence over backend defaults.
  - Updated `app/settings/page.tsx` to immediately write to `localStorage` upon country or theme selection and save, and enforced defensive numeric defaults: protein multiplier defaults to `2.2` and EMA span defaults to `7` if non-positive.
- **Status:** 🟢 **Resolved**
