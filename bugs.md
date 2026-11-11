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
