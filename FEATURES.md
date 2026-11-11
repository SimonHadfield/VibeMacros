# VibeMacros — Features Status & Development Roadmap

> **Current Branch:** `feat/guest-weightchart-macrocalculator-country`  
> **Base Release:** `v2.1.0`  
> **Status:** Active Sprint  

---

## 1. Feature Status Dashboard

| Category | Feature | Status | Notes |
|:---|:---|:---:|:---|
| **Core Dashboard** | Calories remaining / consumed tap-toggle | 🟢 Complete | Compact card, framer motion animated numbers |
| | Protein remaining / consumed tap-toggle | 🟢 Complete | Compact card, inline progress percentage |
| | Training / Rest day macro switch | 🟢 Complete | Instant toggle on header |
| | Yesterday's EMA trend weight & delta | 🟢 Complete | Color-coded trend indicators |
| | Today's meal log grouped by slot | 🟢 Complete | Breakfast, lunch, dinner, snack, workout slots |
| | Inline meal editing & deletion | 🟢 Complete | Dynamic recalculation on save, offline guest support |
| | Real-time live subscriptions | 🟢 Complete | PocketBase SSE updates across tabs/devices |
| | Date navigation (view past/future days) | 🟢 Complete | `<` / `>` day stepper with date pill |
| **Local-First & Offline** | Standalone Offline / Guest Mode | 🟢 Complete | Complete on-device storage adapter (`lib/local-storage.ts`), offline weight & meal logging |
| | Server sync & offline fallback | 🟢 Complete | `withOfflineFallback` & `isServerReachable` wrappers (`lib/pocketbase.ts`) |
| **Weight & Composition** | Daily fasted weigh-in | 🟢 Complete | Decimal keypad input |
| | Exponential Moving Average (EMA) | 🟢 Complete | Span configurable (3–30 days, default 7); defensive zero-span & first-entry fallbacks |
| | Female cycle-aware smoothing | 🟢 Complete | Span expands to 14 days for 5 days post Day 1 |
| | Body composition (BF%, waist, muscle) | 🟢 Complete | Optional fields alongside weight |
| | FFMI calculation & natural limits | 🟢 Complete | Formula: normalized to 1.8m height |
| | Interactive Weight Tracking Graph | 🟢 Complete | Interactive SVG chart (`components/weight-chart.tsx`) with 7 time ranges, goal line, single-dot edge case |
| **Food & Meal Logging** | Quick-Add manual macro entry | 🟢 Complete | Normalizes to 100g base in DB |
| | Recent foods list (last 10 per user) | 🟢 Complete | Fast one-tap repeat logging |
| | Local food library search | 🟢 Complete | Queries PocketBase `food_items` via `buildFoodSearchFilter` |
| | **Open Food Facts API integration** | 🟢 Complete | Robust `/cgi/search.pl` query parameterization, country localization (`uk`, `us`, `ca`, `au`, `de`, `fr`, etc.) |
| | **Phone Camera Barcode Scanner** | 🟢 Complete | Real-time camera viewfinder, torch toggle, manual barcode fallback |
| | **Auto-caching external foods to local DB** | 🟢 Complete | Auto-stores logged external items |
| | Multi-item / Recipe builder | ⚪ Planned | Save frequent meal combinations |
| **Phases & Coaching** | Formal phase management (bulk/cut/maintain) | 🟢 Complete | Training vs rest day macro targets with ErrorBoundary |
| | Dynamic TDEE rolling energy balance | 🟢 Complete | True expenditure from EMA delta + intake (`lib/expenditure.ts`) |
| | Smart Macro Target Calculator | 🟢 Complete | Demographic baseline BMR/TDEE (Mifflin/Katch-McArdle), rate presets, macro percentage validation (4P+4C+9F) |
| | Weekly adaptive check-in | ⚪ Planned | MacroFactor-style weekly target adjustment |
| **Social & Privacy** | Partner dashboard | 🟢 Complete | Current phase + 7-day average calories/protein |
| | Hard privacy boundaries | 🟢 Complete | Strict field isolation at DB rule level |
| **Settings & UI** | 8 Athlete Accent Themes | 🟢 Complete | Instant CSS variable injection, localStorage & authStore sync |
| | Country Selection for Food Search | 🟢 Complete | Configurable during signup, guest onboarding, and settings |
| | Protein goal method (g/kg, g/lb, fixed) | 🟢 Complete | Real-time gram calculation preview, defensive null/empty handling |
| | Bottom navigation bar with notch padding | 🟢 Complete | Safe-area padding for mobile devices |
| **Platforms & Deploy** | PWA installable on iOS & Android | 🟢 Complete | Add-to-homescreen, service worker shell |
| | Cloudflare Tunnel integration | 🟢 Complete | Free HTTPS external domain routing |
| | Docker Compose multi-container stack | 🟢 Complete | PocketBase, Frontend, Cloudflared, Backup |
| | Native Capacitor wrapper (iOS/Android) | 🟢 Complete | Standalone Android Capacitor project with hardware permissions |

---

## 2. In-Progress Sprint: Open Food Database & Camera Barcode Scanner

### Objectives:
1. **Open Food Facts Client (`lib/open-food-facts.ts`)**:
   - Query product by barcode with automatic fallback mirrors (`world.openfoodfacts.net` & `.org`).
   - Query products by search terms for packaged goods.
   - Robust nutrient extractor (normalizes kcal, protein, carbs, fat, fiber to per-100g basis).
2. **Camera Barcode Scanner Component (`components/barcode-scanner.tsx`)**:
   - Hardware camera access via `html5-qrcode`.
   - Real-time scanning reticle and feedback.
   - Camera device switching (back camera / user camera) and flash/torch toggle where supported.
   - Manual barcode input fallback for damaged labels.
3. **Hybrid Meal Logging Flow (`app/log/meal/page.tsx`)**:
   - Unified search: searches local PocketBase database, then queries Open Food Facts.
   - New "Scan Barcode" mode directly accessible from the logger.
   - Auto-caches scanned or searched Open Food Facts items into PocketBase `food_items`.

---

## 3. Detailed Next Steps Roadmap

### Milestone 1: Food Database & Barcode Scanning (Complete ✅)
- [x] Complete `open-food-facts.ts` parser and client with multi-mirror failover (`.net` & `.org`).
- [x] Prepared powder dry base derivation & sanity safeguards against reconstituted densities (Cadbury Hot Chocolate 404 kcal / 6.4g protein).
- [x] Real-world dynamic batch integration test suite (`tests/integration/open-food-facts-batch.test.ts`).
- [x] Integrate `BarcodeScannerModal` / viewfinder component into `app/log/meal/page.tsx`.
- [x] Defensive EMA weight logging fix for first-time entries and zero/invalid smoothing spans.

### Milestone 2: Dynamic True TDEE & Adaptive Weekly Check-In (MacroFactor Parity)
- Create `lib/expenditure.ts` to compute True TDEE over a 14–21 day rolling window:
  $$\text{TDEE} = \text{Mean Daily Intake} - \left(\frac{\Delta \text{Trend Weight (kg)} \times 7700\,\text{kcal}}{\text{Days}}\right)$$
- Add Weekly Check-In page to review expenditure and adjust daily targets according to phase goals.
- Automated tests covering energy balance equations.

### Milestone 3: Historical Day Navigation & Analytics Charts
- Add `<` and `>` date navigation controls to the Dashboard to review and edit past days' meals.
- Interactive SVG charts for Trend Weight vs Scale Weight and Calorie Adherence.

### Milestone 4: Native Mobile App via Capacitor (iOS & Android)
- Wrap Next.js web application with `@capacitor/core`, `@capacitor/ios`, and `@capacitor/android`.
- Integrate `@capacitor-mlkit/barcode-scanning` for high-performance native ML Kit scanning.
- Setup Apple HealthKit and Android Health Connect bridges.

---

## 4. Release Checklist & Pre-Launch Testing Steps

Before tagging `v2.1.0` release:
1. **Automated Verification:**
   - [x] Unit test suite (`npm run test:unit`) — 34 OFF tests, 21 EMA tests, 30 macro math tests, expenditure tests.
   - [x] Smoke integration tests (`npm run test:integration`) — V1 & V2 user journeys, hook guards, food search state machine.
   - [x] Live Open Food Facts batch test (`npm run test:batch`) — 100 live products verified.
   - [x] Full test pass (`npm test`) — 141 passed across 7 suites.
   - [x] TypeScript compiler validation (`cd frontend && npm run type-check`).
   - [x] Static HTML Next.js export (`cd frontend && npm run build`).
   - [x] Capacitor Android platform sync (`cd frontend && npx cap sync android`).
2. **First-Run User Testing (Edge Case):**
   - [x] Brand new user signup with null/zero `ema_span_default`.
   - [x] First weigh-in submission creates seed trend weight matching raw scale weight without error.
3. **Physical Device Testing:**
   - [ ] Android device camera test via Chrome USB Port Forwarding.
   - [ ] iOS device camera test via HTTPS / Cloudflare Tunnel.
4. **Planned Features to Improve Functionality:**
   - [ ] Offline SQLite / IndexedDB sync for zero-latency airplane-mode meal logging.
   - [ ] AI meal voice/photo description parser via Gemini 1.5 Flash (free tier).
   - [ ] Custom recipe/meal combo bundling for batch cooking.

