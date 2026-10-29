# VibeMacros — Product Requirements Document (PRD)

> **Document Version:** 1.0.0  
> **Target Release:** V2.1.0 (Open Food Database & Camera Barcode Scanner)  
> **Status:** Active / In Development  
> **Target Audience:** Bodybuilders, physique athletes, strength athletes, and everyday lifters  

---

## 1. Executive Summary & Product Vision

### 1.1 The Problem
Top-tier commercial nutrition tracking applications (such as **MacroFactor**, **MyFitnessPal Premium**, and **Carbon Diet Coach**) lock their most critical, high-utility features behind aggressive paywalls (\$80–\$120/year subscriptions) and ad-supported models. Furthermore:
- **MyFitnessPal** put its barcode scanner behind a premium subscription and has an ad-heavy, bloated user interface with a messy, user-submitted food database filled with duplicates and inaccuracies.
- **MacroFactor** possesses an industry-leading smart expenditure algorithm and adherence-neutral coaching, but requires a continuous paid subscription and relies on proprietary cloud infrastructure.
- **Data Privacy:** Commercial apps monetize, track, and store intimate personal health metrics (daily weight, body composition, menstrual cycle markers, and dietary habits) on remote third-party cloud servers.

### 1.2 The VibeMacros Mission
**VibeMacros** is a free, self-hosted, privacy-first nutrition and body composition command centre designed to provide all premium capabilities of top calorie tracking applications without subscriptions, advertisements, or data harvesting.

---

## 2. Target Platforms & Deployment

VibeMacros is architected for cross-platform availability across **iOS (iPhone)**, **Android**, and desktop browsers.

### 2.1 Web / Progressive Web App (PWA)
- Fully installable via Safari on iOS ("Add to Home Screen") and Chrome on Android.
- Fullscreen standalone display mode with zero browser chrome/address bar.
- Offline app shell cached via custom Service Worker (`sw.js`).
- Dynamic user theming via CSS variables (8 bodybuilding themes).
- Hardware camera access via HTML5 `MediaDevices.getUserMedia` and `BarcodeDetector` / ZXing decoding engine.

### 2.2 Native Mobile (Capacitor Bridge — Phase 4)
- Native iOS (`.ipa`) and Android (`.apk`) packaging using **Capacitor**.
- Native Google ML Kit Barcode Scanning via `@capacitor-mlkit/barcode-scanning` for instant zero-latency camera scanning and hardware torch control.
- Native Apple HealthKit and Google Health Connect integrations for automatic active expenditure and training day detection.

---

## 3. Core Functional Requirements

### 3.1 Open-Source Food Database Integration
- **Requirement 3.1.1 (Open Food Facts):** The application must interface with the open-source **Open Food Facts** REST API (millions of packaged and branded products worldwide).
- **Requirement 3.1.2 (USDA FoodData Central):** Support querying whole and raw foundation foods (chicken breast, rice, eggs, fruits, oats) via USDA FoodData Central.
- **Requirement 3.1.3 (Hybrid Caching):** Every item fetched from an external open-source food database and logged must be automatically cached into the local PocketBase `food_items` collection. Subsequent searches or scans for that product must resolve locally without network latency.
- **Requirement 3.1.4 (Offline Resilience):** If an external database is unreachable or the user is offline, the app must gracefully fall back to local cached food items and Quick-Add entry.

### 3.2 Hardware Camera Barcode Scanning
- **Requirement 3.2.1 (Camera Viewfinder):** The user can trigger a camera scanner directly from the meal logging screen. The viewfinder must display a targeted scanning reticle/aiming box.
- **Requirement 3.2.2 (Barcode Detection):** The engine must detect standard 1D and 2D product codes: **EAN-13, EAN-8, UPC-A, UPC-E, Code 128, and Code 39**.
- **Requirement 3.2.3 (Scan-to-Log Pipeline):**
  1. User aims camera at barcode.
  2. Engine decodes barcode string and emits haptic/audio confirmation.
  3. App queries local PocketBase cache by barcode; if not found, queries Open Food Facts.
  4. Product title, brand, and normalized per-100g macros (calories, protein, carbs, fat, fiber) populate immediately in the serving calculator.
  5. User inputs consumed grams/servings and selects meal slot.
  6. Tap **Log It** logs the meal and saves the food to local cache.
- **Requirement 3.2.4 (Manual Barcode Entry):** Provide a manual numeric barcode input fallback if the camera cannot read a damaged or curved barcode.

### 3.3 Bodybuilding & Athlete Core Math
- **Requirement 3.3.1 (Exponential Moving Average Trend Weight):**
  $$\alpha = \frac{2}{\text{span} + 1}$$
  $$\text{EMA}_{\text{today}} = \alpha \times \text{Weight}_{\text{today}} + (1 - \alpha) \times \text{EMA}_{\text{yesterday}}$$
  Default span = 7 days.
- **Requirement 3.3.2 (Female Cycle-Aware Smoothing):**
  For female profiles with cycle tracking enabled, marking **Cycle Day 1** expands the smoothing span to 14 days for a 5-day window to prevent luteal-phase water retention spikes from corrupting the trend signal.
- **Requirement 3.3.3 (Protein-First Macro Engine):**
  Protein is the primary macro and must support bodyweight scaling:
  - `g_per_kg`: $\text{weight}_{\text{kg}} \times \text{target}$
  - `g_per_lb`: $\text{weight}_{\text{kg}} \times 2.20462 \times \text{target}$
  - `fixed_grams`: static gram goal
- **Requirement 3.3.4 (Macro Cycling — Training vs Rest Days):**
  Support distinct calorie, carb, protein, and fat targets for training days vs. rest days. A single tap on the dashboard toggles between targets.
- **Requirement 3.3.5 (Fat-Free Mass Index - FFMI):**
  $$\text{FFMI} = \frac{\text{lean\_mass}_{\text{kg}}}{\text{height}_{\text{m}}^2} + 6.1 \times (1.8 - \text{height}_{\text{m}})$$
  Identifies lean mass relative to natural ceiling (~25 for men, ~22 for women).

### 3.4 Dynamic Expenditure & Smart Coaching (MacroFactor Equivalent)
- **Requirement 3.4.1 (True TDEE Rolling Energy Balance):**
  Compute true energy expenditure by analyzing caloric intake against rate of change in trend weight over a rolling 14- to 21-day window:
  $$\text{TDEE}_{\text{dynamic}} = \text{Intake}_{\text{avg}} - \left(\frac{\Delta \text{TrendWeight}_{\text{kg}} \times 7700}{N_{\text{days}}}\right)$$
- **Requirement 3.4.2 (Adherence-Neutral Weekly Adjustments):**
  Evaluate weekly progress against the phase goal (e.g., cut at -0.5% bodyweight/week) and suggest updated macro targets based on actual dynamic TDEE rather than arbitrary multipliers. Zero guilt, zero red alerts, purely mathematical adjustments.

### 3.5 Privacy & Hard Data Boundaries
- **Requirement 3.5.1 (Local-First Data Ownership):** User data is stored in the user's private PocketBase SQLite database instance. No data is sent to advertising networks or external analytics.
- **Requirement 3.5.2 (Partner Dashboard Boundary):**
  When two athlete partners share access:
  - Allowed: Partner's current phase name, phase type, and 7-day average calories/protein.
  - Strictly Forbidden: Daily weigh-ins, individual food diary entries, body fat %, cycle Day 1 status, check-in photos.

---

## 4. Non-Functional Requirements

| Metric | Target | Verification Method |
|---|---|---|
| **Barcode Scan Latency** | < 150ms from camera frame acquisition | Automated benchmark & manual camera test |
| **Search Response Time** | < 250ms (local cache), < 800ms (external API) | Network trace / debounce timer |
| **Test Coverage** | $\ge 90\%$ on mathematical & parsing libraries | Jest unit & integration test suites |
| **Mobile Responsiveness** | Flawless rendering from 360px width (iPhone SE / Android) to desktop | Responsive design testing |
| **Theme Switching** | Zero reload; instant CSS variable repaint | Settings theme selector |

---

## 5. Success Criteria & Verification

1. User can open the meal logger on an iPhone or Android phone, tap "Scan Barcode", point at an everyday packaged food (e.g., protein bar, yogurt, oats), and immediately see the accurate nutrition info.
2. User can search for any raw or packaged item in the search bar and receive instant real-world results from Open Food Facts or USDA without manual entry.
3. Logging an external item automatically caches it into the local database for offline reuse.
4. All existing 72 unit/integration tests continue to pass alongside newly created tests for barcode decoding and food parsing.

