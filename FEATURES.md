# VibeMacros — Features Status & Development Roadmap

> **Current Branch:** `feat/open-food-facts-and-barcode-scanner`  
> **Base Release:** `v2.0.1-bugfix`  
> **Status:** Active Sprint  

---

## 1. Feature Status Dashboard

| Category | Feature | Status | Notes |
|:---|:---|:---:|:---|
| **Core Dashboard** | Calories remaining / consumed tap-toggle | 🟢 Complete | Framer motion animated numbers |
| | Protein remaining / consumed tap-toggle | 🟢 Complete | Protein-first priority |
| | Training / Rest day macro switch | 🟢 Complete | Instant toggle on header |
| | Yesterday's EMA trend weight & delta | 🟢 Complete | Color-coded trend indicators |
| | Today's meal log grouped by slot | 🟢 Complete | Breakfast, lunch, dinner, snack, workout slots |
| | Inline meal editing & deletion | 🟢 Complete | Dynamic recalculation on save |
| | Real-time live subscriptions | 🟢 Complete | PocketBase SSE updates across tabs/devices |
| | Date navigation (view past/future days) | ⚪ Planned | Next milestone |
| **Weight & Composition** | Daily fasted weigh-in | 🟢 Complete | Decimal keypad input |
| | Exponential Moving Average (EMA) | 🟢 Complete | Span configurable (3–30 days, default 7) |
| | Female cycle-aware smoothing | 🟢 Complete | Span expands to 14 days for 5 days post Day 1 |
| | Body composition (BF%, waist, muscle) | 🟢 Complete | Optional fields alongside weight |
| | FFMI calculation & natural limits | 🟢 Complete | Formula: normalized to 1.8m height |
| | Interactive 30/90-day weight charts | ⚪ Planned | Visual SVG/canvas trend charts |
| **Food & Meal Logging** | Quick-Add manual macro entry | 🟢 Complete | Normalizes to 100g base in DB |
| | Recent foods list (last 10 per user) | 🟢 Complete | Fast one-tap repeat logging |
| | Local food library search | 🟢 Complete | Queries PocketBase `food_items` |
| | **Open Food Facts API integration** | 🟡 In Progress | Millions of packaged items & barcodes |
| | **Phone Camera Barcode Scanner** | 🟡 In Progress | Real-time camera viewfinder & barcode decoding |
| | **Auto-caching external foods to local DB** | 🟡 In Progress | Auto-stores logged external items |
| | Multi-item / Recipe builder | ⚪ Planned | Save frequent meal combinations |
| **Phases & Coaching** | Formal phase management (bulk/cut/maintain) | 🟢 Complete | Training vs rest day macro targets |
| | Dynamic TDEE rolling energy balance | ⚪ Planned | True expenditure from EMA delta + intake |
| | Weekly adaptive check-in | ⚪ Planned | MacroFactor-style weekly target adjustment |
| **Social & Privacy** | Partner dashboard | 🟢 Complete | Current phase + 7-day average calories/protein |
| | Hard privacy boundaries | 🟢 Complete | Strict field isolation at DB rule level |
| **Settings & UI** | 8 Athlete Accent Themes | 🟢 Complete | Instant CSS variable injection |
| | Protein goal method (g/kg, g/lb, fixed) | 🟢 Complete | Real-time gram calculation preview |
| | Bottom navigation bar with notch padding | 🟢 Complete | Safe-area padding for mobile devices |
| **Platforms & Deploy** | PWA installable on iOS & Android | 🟢 Complete | Add-to-homescreen, service worker shell |
| | Cloudflare Tunnel integration | 🟢 Complete | Free HTTPS external domain routing |
| | Docker Compose multi-container stack | 🟢 Complete | PocketBase, Frontend, Cloudflared, Backup |
| | Native Capacitor wrapper (iOS/Android) | ⚪ Planned | Standalone .apk & .ipa builds |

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

### Milestone 1: Food Database & Barcode Scanning (Current)
- Complete `open-food-facts.ts` parser and client.
- Integrate `BarcodeScannerModal` / viewfinder component into `app/log/meal/page.tsx`.
- Add automated unit tests for OFF API response parsing, nutrient normalizer, and barcode validator.
- Provide step-by-step manual testing guide for mobile phone testing.

### Milestone 2: Dynamic True TDEE & Adaptive Weekly Check-In (MacroFactor Parity)
- Create `lib/expenditure.ts` to compute True TDEE over a 14–21 day rolling window.
- Add Weekly Check-In page to review expenditure and adjust daily targets according to phase goals.
- Automated tests covering energy balance equations.

### Milestone 3: Historical Day Navigation & Analytics Charts
- Add `<` and `>` date navigation controls to the Dashboard to review and edit past days' meals.
- Interactive SVG charts for Trend Weight vs Scale Weight and Calorie Adherence.

### Milestone 4: Native Mobile App via Capacitor (iOS & Android)
- Wrap Next.js web application with `@capacitor/core`, `@capacitor/ios`, and `@capacitor/android`.
- Integrate `@capacitor-mlkit/barcode-scanning` for high-performance native ML Kit scanning.
- Setup Apple HealthKit and Android Health Connect bridges.

