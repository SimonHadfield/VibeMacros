# VibeMacros — Comprehensive Testing Guide

> **Current Test Count:** 121 automated tests (7 suites)  
> **Test Runner:** Jest + `ts-jest`  
> **Status:** All Passing ✅  

---

## 0. Infrastructure Notes (PocketBase v0.41 Compatibility)

> [!IMPORTANT]
> **PocketBase v0.41 Breaking Changes** — The bundled `pocketbase.exe` is v0.41.1. This version introduced two important incompatibilities:
>
> ### Migration JS API Removed
> The legacy `pocketbase/pb_migrations/*.js` files use PocketBase v0.22 API (`Dao`, `Collection`, `SchemaField` constructors). These are completely incompatible with v0.41. **Do not rely on the migrations folder for DB setup.**
>
> **Solution:** Use `scripts/init-pocketbase.mjs` to initialize the database via the REST SDK:
> ```bash
> node scripts/init-pocketbase.mjs
> ```
> This script creates all 5 collections + custom user fields, and is idempotent (safe to re-run).
>
> ### System Fields (`created`, `updated`) Not Sortable via API
> PocketBase v0.41 removed `created` and `updated` from the sortable fields list when querying via the REST API. Sorting by these fields returns HTTP 400.
>
> **Working sort alternatives:**
> - Instead of `sort: '-created'` on `phases` → use `sort: '-start_date'`
> - Instead of `sort: '+meal_slot,+created'` on `meal_logs` → use `sort: 'meal_slot,-id'`
> - System field `id` can still be sorted (ascending/descending).
> - All user-defined fields (e.g. `meal_slot`, `start_date`, `date`, `name`) sort correctly.
>
> This fix has been applied in:
> - [`frontend/src/hooks/usePhase.ts`](frontend/src/hooks/usePhase.ts) — phase fetch
> - [`frontend/src/app/dashboard/page.tsx`](frontend/src/app/dashboard/page.tsx) — meal logs fetch

---

## 1. Automated Test Suite

### 1.1 Running Automated Tests

Run all unit and integration tests from the project root (`a:\dev\VibeMacros`):

```bash
# Run all test suites
npm test

# Run real-world batch integration test against live Open Food Facts API (100 products)
npm run test:batch

# Run batch test with custom batch size
BATCH_SIZE=500 npm run test:batch

# Run a specific test suite
npx jest tests/unit/open-food-facts.test.ts
npx jest tests/unit/ema.test.ts
npx jest tests/unit/macros.test.ts
npx jest tests/integration/v1-smoke.test.ts
npx jest tests/integration/v2-smoke.test.ts
```

### 1.2 Test Suite Architecture

| Test File | Tests | Focus Area | What It Verifies |
|:---|:---:|:---|:---|
| `tests/unit/open-food-facts.test.ts` | 34 | External Food API & Parser | Barcode lookup, text search, nutrient normalizer, prepared powder fallback hierarchy (Cadbury 5034660021582), per-serving scaling, macro clamping safeguards, kJ-to-kcal conversion, 4-4-9 macro fallback, serving size parser, and invalid barcode rejection. |
| `tests/unit/ema.test.ts` | 21 | Trend Weight Smoothing | EMA alpha formula ($\alpha = 2 / (\text{span} + 1)$), 7-day default span, 14-day cycle smoothing expansion, delta calculations, 7-day rolling weight averages, first-entry trend seed fallback, and zero/negative span defensive guard. |
| `tests/unit/macros.test.ts` | 30 | Protein & Energy Math | Protein goal calculations (`g/kg`, `g/lb`, `fixed_grams`), remaining vs consumed progress, training/rest macro selector, FFMI calculation & natural limits, Mifflin-St Jeor BMR, static TDEE. |
| `tests/integration/open-food-facts-batch.test.ts` | 3 | Real-World Batch Ingestion & Macro Validation | Dynamic harvester querying 100+ live Open Food Facts payloads across beverages, snacks, breakfast, dairy, ready-meals. Validates basic identity, macro bounds ($0 \le \text{macro} \le 100$), physical conservation law ($P+C+F \le 105$), zero-macro safety, Atwater calorie consistency, and prints an audit report. |
| `tests/integration/v1-smoke.test.ts` | 14 | V1 Athlete Journeys | End-to-end simulated flows: male morning routine, female cycle water absorption, tap-to-toggle view switching, bulk phase body composition, partner dashboard privacy boundaries. |
| `tests/integration/v2-smoke.test.ts` | 8 | V2 Enhancements | 8 unique theme hex checks, training day null safety, quick-add edit guards (preventing corrupted scaling), auth refresh after settings save, ISO date safety. |
| `tests/unit/expenditure.test.ts` | 11 | Phase 3 Dynamic TDEE Engine | True 14- to 21-day rolling energy balance expenditure calculation, weight surplus/deficit rate derivations, logging density confidence scoring, adherence-neutral target recommendations across phase types. |
| **Total** | **121** | **Zero Failures** | Fully passing. |

---

## 2. Manual Testing Guide — Camera Barcode Scanner & Food Search

Hardware camera access and external API lookups require real devices or interactive browser testing. Follow this protocol to verify phone and desktop functionality.

---

### 2.1 Testing Environments & Camera Security Requirements

> [!IMPORTANT]  
> **Browser Camera Security Policy:**  
> Modern mobile browsers (iOS Safari and Android Chrome) **strictly prohibit** camera access (`getUserMedia`) on unencrypted HTTP connections (`http://192.168.x.x`). Camera access is only permitted on:
> 1. `https://` origins (e.g. your Cloudflare Tunnel domain: `https://vibemacros.yourdomain.com`).
> 2. `http://localhost` (laptop/desktop browser or Android USB Port Forwarding).

Choose one of the 3 testing methods below:

#### Method A: Desktop Testing with Webcam (Easiest & Fastest)
1. Start the Next.js dev server:
   ```bash
   cd frontend
   npm run dev
   ```
2. Open `http://localhost:3000/log/meal` in Google Chrome, Edge, or Brave.
3. Tap **📷 Scan Barcode** or the camera icon inside the search bar.
4. When prompted by your browser, click **Allow** for camera access.
5. Hold a real barcode or phone screen displaying a barcode in front of your laptop webcam.
6. The scanner will emit a detection, close the viewfinder, and immediately load the product into the serving calculator.

#### Method B: Android Phone Testing via USB (Localhost Port Forwarding)
1. Connect your Android phone to your laptop via USB cable.
2. Enable **USB Debugging** on your phone (Developer Options).
3. On your laptop's Google Chrome, navigate to: `chrome://inspect/#devices`.
4. Click **Port forwarding...** and configure:
   - Port `3000` $\to$ `localhost:3000`
   - Port `8090` $\to$ `localhost:8090`
5. On your Android phone, open Chrome and navigate to `http://localhost:3000`. Because it uses `localhost`, **Chrome treats it as a secure origin and allows full hardware camera access!**

#### Method C: iPhone / Android via Cloudflare Tunnel (Full Production Setup)
1. Run the Docker stack with Cloudflare Tunnel configured (see `getting-started.md`).
2. Open `https://vibemacros.yourdomain.com` in Safari on iPhone or Chrome on Android.
3. Safari/Chrome will prompt: *"Allow vibemacros to access your camera?"* $\to$ tap **Allow**.

---

### 2.2 Curated Test Barcodes

You can test scanning by displaying these real-world barcodes on a second screen or using the manual barcode input at the bottom of the scanner:

| Product | Barcode | Expected Macros per 100g |
|:---|:---:|:---|
| **Nutella (Ferrero)** | `3017620422003` | ~539 kcal, 6.3g Protein, 57.5g Carbs, 30.9g Fat |
| **Coca-Cola Classic (Can)** | `5449000000996` | ~42 kcal, 0g Protein, 10.6g Carbs, 0g Fat |
| **Quest Protein Bar (Choc Chip)** | `888849000019` | ~333 kcal, 35g Protein, 36g Carbs, 15g Fat |
| **Chobani Greek Yogurt** | `0894700010045` | ~97 kcal, 11g Protein, 3.8g Carbs, 0.2g Fat |
| **Organic Rolled Oats** | `030000010402` | ~375 kcal, 13g Protein, 62g Carbs, 7g Fat |

---

### 2.3 Step-by-Step Manual Test Scenarios

#### Scenario 1: Live Camera Scan to Log
1. Navigate to `/log/meal`.
2. Tap the **📷 Scan Barcode** button at the top right.
3. Align the camera with any test barcode above.
4. **Expected Result:**
   - Soft haptic pulse vibrates on supported phones.
   - Scanner closes and displays "Found in Open Food Facts: [Product Name]".
   - Serving panel opens with product name, brand, per-100g macros, and serving size.
5. Change grams (e.g. enter `150` grams) $\to$ verify macros scale dynamically.
6. Select meal slot (e.g. `Lunch`) and tap **Log It**.
7. **Expected Result:** Redirects to `/dashboard`. The newly logged meal appears under Lunch with accurate calories and protein.

#### Scenario 2: Manual Barcode Fallback Entry
1. Navigate to `/log/meal`.
2. Tap **📷 Scan Barcode**.
3. In the bottom input field (*"Having trouble scanning? Enter numbers below barcode"*), type: `3017620422003`.
4. Tap **Search**.
5. **Expected Result:** Scanner closes, and Nutella appears in the serving panel ready to log.

#### Scenario 3: Real-Time Open Food Facts Text Search
1. Navigate to `/log/meal` in **Search** mode.
2. In the search box, type `rolled oats`.
3. **Expected Result:**
   - "Searching local foods & Open Food Facts…" appears briefly.
   - Results display under **Open Food Facts Results** with an `OFF` badge.
4. Tap any Open Food Facts result.
5. **Expected Result:** Serving panel expands. Tapping **Log It** saves the meal to today's diary AND automatically caches the item into your local `food_items` database.

#### Scenario 4: Auto-Caching Verification
1. After completing Scenario 3 (logging an Open Food Facts item), navigate back to `/log/meal`.
2. Type the same search term in the search box.
3. **Expected Result:** The previously logged food item now appears under **Your Saved Foods** at the top of the search list, loading instantly without external network requests.

#### Scenario 5: Unrecognized Barcode Graceful Handling
1. Tap **📷 Scan Barcode**.
2. Type a non-existent barcode into manual entry: `999999999999`.
3. Tap **Search**.
4. **Expected Result:**
   - App switches to **Quick Add** mode.
   - Notice banner appears: *"Barcode 999999999999 not found in database. You can quick-add it below."*
   - Barcode is linked to the quick-add entry so it is permanently saved in your local database for next time.

