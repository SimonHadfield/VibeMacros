# VibeMacros — System Architecture

> Reference document. Update when any architectural decision changes.
> Version: V2.0.0-navigation | Last updated: April 2026

---

## 1. High-Level Overview

VibeMacros is a two-user, self-hosted PWA. Everything runs on a single laptop.
External access is provided by a free Cloudflare Tunnel — no cloud infrastructure,
no subscription, no data leaving the machine.

```
  Phones (iPhone + Samsung)
       │  HTTPS
       ▼
  Cloudflare Edge (free tunnel)
       │  HTTP (internal)
       ▼
  ┌────────────────────────────────────────────┐
  │              Your Laptop                   │
  │                                            │
  │  ┌──────────────┐   ┌──────────────────┐  │
  │  │  Next.js 14  │   │   PocketBase     │  │
  │  │  PWA :3000   │──▶│   :8090          │  │
  │  │  (standalone)│   │   SQLite + Auth  │  │
  │  └──────────────┘   └──────────────────┘  │
  │                                            │
  │  ┌──────────────┐   ┌──────────────────┐  │
  │  │  cloudflared │   │  Backup Service  │  │
  │  │  (tunnel)    │   │  (daily 3am)     │  │
  │  └──────────────┘   └──────────────────┘  │
  └────────────────────────────────────────────┘
       │  bind-mount
       ▼
  ./data/pocketbase/    (SQLite files, stays on disk)
  ./backups/            (daily .tar.gz archives)
```

All four services run as Docker containers managed by Docker Compose.
In development, PocketBase runs as a native binary and Next.js runs via `npm run dev`.

---

## 2. Stack Decisions

| Layer | Technology | Why |
|---|---|---|
| Frontend framework | Next.js 14 App Router | PWA support, standalone Docker output, TypeScript first-class |
| Styling | Tailwind CSS + CSS variables | Utility-first, per-user theme injection at runtime |
| Animation | Framer Motion | Tap-to-toggle number transitions on macro cards |
| Backend / DB / Auth | PocketBase | Single binary, SQLite, built-in auth, real-time subscriptions (in use), zero config |
| ORM | None — PocketBase SDK direct | No abstraction layer needed; SDK types match our interfaces |
| External access | Cloudflare Tunnel (free) | Zero cost, zero port-forwarding, HTTPS automatic |
| Containerisation | Docker Compose | Reproducible, easy to start/stop, bind-mounted data |
| Math library | Custom TypeScript (lib/) | EMA, macros, FFMI, BMR — fully tested, no runtime deps |
| Testing | Jest + ts-jest | Unit + integration, run from project root |

**Stack is locked for V1 and V2. Do not introduce additional services.**

---

## 3. Data Architecture

### 3.1 Database

PocketBase uses SQLite under the hood. The database file lives at:
```
./data/pocketbase/data.db
```

This file is bind-mounted into the PocketBase container. It persists across
container restarts. It is backed up daily to `./backups/`.

### 3.2 Collections (Schema)

```
users  (built-in PocketBase auth collection, extended via migration 001)
  ├── email, password (PocketBase auth)
  ├── display_name, accent_theme
  ├── sex, height_cm, dob
  ├── protein_goal_method, protein_goal_value
  ├── ema_span_default
  ├── cycle_tracking_enabled, cycle_day1_date   ← SENSITIVE — never exposed to partner
  └── show_in_partner_dashboard

phases  (migration 002)
  ├── user → users
  ├── name, phase_type, status, start_date, end_date
  ├── train_calories, train_protein_g, train_carbs_g, train_fat_g
  ├── rest_calories, rest_protein_g, rest_carbs_g, rest_fat_g
  └── start_weight_kg, start_bf_pct, start_waist_cm, start_muscle_kg

weight_logs  (migration 003)
  ├── user → users
  ├── phase → phases
  ├── date, weight_kg
  ├── trend_weight_kg, ema_span_used   ← EMA result stored at write time
  ├── bf_pct, waist_cm, muscle_kg
  └── is_cycle_day1                     ← SENSITIVE — never exposed to partner

meal_logs  (migration 004)
  ├── user → users
  ├── phase → phases
  ├── food_item → food_items (nullable — quick-add entries have no relation)
  ├── date, meal_slot, amount_g
  ├── calories, protein_g, carbs_g, fat_g   ← denormalised at write time
  ├── quick_add_name
  └── is_training_day

food_items  (migration 004)
  ├── created_by → users
  ├── name, brand
  ├── calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g
  ├── default_serving_g, serving_label
  └── source (manual | quick_add | open_food_facts)

training_days  (migration 005)
  ├── user → users
  ├── phase → phases
  ├── date, is_training
  └── session_label
```

### 3.3 Privacy Enforcement — Two Layers

**Layer 1 — PocketBase rules (migration 006):**
```
phases.listRule    = user is owner OR (authenticated AND owner has sharing enabled)
meal_logs.listRule = same as above
weight_logs.listRule = user is owner ONLY (strict — never relaxed)
users.listRule     = authenticated users can list (needed for partner lookup)
```

**Layer 2 — Application layer (partner/page.tsx):**
- Never renders individual meal log records — only aggregated 7-day averages
- Never fetches or displays weight_logs for the partner user
- Never renders cycle data, BF%, waist, or muscle mass for the partner

Both layers must hold independently. Neither is sufficient alone.

---

## 4. Frontend Architecture

### 4.1 Directory Structure

```
frontend/src/
├── app/                          Next.js App Router pages
│   ├── (auth)/login/page.tsx     Login — no auth guard needed
│   ├── dashboard/page.tsx        Main view — requires auth; real-time meal_logs subscription
│   ├── log/meal/page.tsx         Meal logging — requires auth
│   ├── log/weight/page.tsx       Weight logging — requires auth
│   ├── phase/page.tsx            Phase management — requires auth
│   ├── partner/page.tsx          Partner dashboard — requires auth
│   ├── settings/page.tsx         Profile, theme, protein goal, EMA span — requires auth
│   ├── layout.tsx                Root layout — AuthProvider + BottomNav + SW registration
│   ├── globals.css               CSS variables + Tailwind directives
│   └── page.tsx                  Root redirect (/ → /dashboard or /login)
│
├── components/
│   ├── bottom-nav.tsx            Fixed 5-tab navigation bar with safe-area padding
│   └── macro-card.tsx            Tap-to-toggle calorie/protein card (Framer Motion)
│
├── hooks/
│   ├── useAuth.tsx               Auth context — login, logout, session restore
│   ├── usePhase.ts               Active phase + training/rest toggle
│   └── useWeightTrend.ts         Fetches weight logs → runs EMA series
│
└── lib/
    ├── ema.ts                    EMA math — pure functions, no React (TESTED)
    ├── macros.ts                 Macro math — pure functions, no React (TESTED)
    ├── pocketbase.ts             PocketBase singleton + all TypeScript interfaces
    └── theme.ts                  Per-user accent CSS variable injection
```

### 4.2 Data Flow — Dashboard

```
useAuth() ──────────────────────────────────────────────────────┐
  └── pb.authStore (persisted in localStorage)                  │
                                                                 ▼
usePhase() ──── pb.collection('phases').getList() ──── activePhase
  └── pb.collection('training_days').getFirstListItem() ── isTrainingDay

useWeightTrend() ── pb.collection('weight_logs').getList() ── weightLogs
  └── calculateEMASeries(weightLogs, span, cycleAware) ────── latestTrend

DashboardPage:
  phaseToTargets(activePhase) ─┐
  selectDayTargets(_, dayType) ─┤── MacroTargets
  calcMacroProgress(targets, mealLogs) ──┬── consumed (tap view A)
                                         └── remaining (tap view B)
  MacroCard renders consumed OR remaining based on local toggle state
```

### 4.3 EMA Write Path — Weight Logging

```
User enters weight on /log/weight
  ↓
Fetch last 30 weight_logs from PocketBase (sorted ascending)
  ↓
Append today's entry to the series
  ↓
calculateEMASeries(entries, span, cycleAware)  ← lib/ema.ts
  ↓
Extract trend_weight_kg + ema_span_used from last result
  ↓
Upsert weight_log record with all fields including EMA result
  ↓
Navigate to /dashboard (EMA result now visible immediately)
```

Storing the EMA result at write time means chart queries never need to
recalculate — they just read trend_weight_kg directly.

### 4.4 Theme System

On login, `useAuth` calls `injectTheme(user.accent_theme)` which sets:
```css
document.documentElement.style.setProperty('--accent', '#3B82F6')
```

All components reference `var(--accent)` — never hardcoded hex (except
the partner page which must show the partner's colour as a static badge
without overriding the current user's theme).

---

## 5. PWA Configuration

| Feature | Config | Notes |
|---|---|---|
| Manifest | `/public/manifest.json` | `display: standalone`, dark background |
| Service worker | `/public/sw.js` | Cache-first for shell, network-first for /api/ |
| Viewport | `viewportFit: cover` in layout.tsx | Handles iPhone notch |
| Theme colour | `#0A0A0A` | Matches app background |
| Install | iOS: Safari share → Add to Home Screen | Full-screen, no address bar |
| Install | Android: Chrome menu → Add to Home Screen | Same |
| Offline | App shell loads from cache | Data requests fail gracefully |

**PWA offline caching only activates over HTTPS.** In local dev (HTTP), the
service worker registers but cache-first strategy does not activate.
Full PWA behaviour requires the production Docker + Cloudflare stack.

---

## 6. Docker Architecture

```yaml
Services:
  pocketbase   → ghcr.io/muchobien/pocketbase:latest
                 Port 8090 bound to 127.0.0.1 only
                 Data: bind-mount ./data/pocketbase

  frontend     → ./frontend (custom Dockerfile, multi-stage)
                 Port 3000 bound to 127.0.0.1 only
                 Build arg: NEXT_PUBLIC_POCKETBASE_URL
                 Depends on: pocketbase (healthy)

  cloudflared  → cloudflare/cloudflared:latest
                 Routes vibemacros.yourdomain.com → frontend:3000
                 Routes pb-admin.yourdomain.com   → pocketbase:8090 (disable post-setup)
                 Credentials: ./cloudflare/credentials.json (gitignored)
                 Depends on: frontend (healthy)

  backup       → alpine:latest
                 Runs cron at 3am daily
                 Reads: pocketbase_data volume (read-only)
                 Writes: ./backups/pocketbase_YYYYMMDD_HHMMSS.tar.gz
                 Retains: 14 days (configurable via BACKUP_RETAIN_DAYS)

Volumes:
  pocketbase_data → bind-mount ./data/pocketbase (not a named volume — safe from docker prune)

Network:
  vibemacros_net → bridge, subnet 172.20.0.0/16
  All services communicate by container name (e.g. http://pocketbase:8090)
  No service exposes ports to 0.0.0.0 — only 127.0.0.1
```

**Important:** `docker compose down` does NOT delete data. `docker compose down -v`
would delete named volumes — never run this.

---

## 7. Math Library Reference

All functions live in `frontend/src/lib/` and are pure TypeScript with no
React dependencies. All are covered by the test suite in `tests/unit/`.

### EMA (ema.ts)

```typescript
calcAlpha(span: number): number
// α = 2 / (span + 1)

calculateEMASeries(entries, defaultSpan, cycleAware): EMAResult[]
// Full series from array of WeightEntry. Sorts ascending internally.
// cycleAware=true: span increases to 14 for 5 days after is_cycle_day1

getLatestTrendWeight(entries, defaultSpan, cycleAware): EMAResult | null
// Convenience — returns last item of calculateEMASeries

predictNextEMA(currentTrend, newWeight, span): number
// Used for live preview on weight logging page

sevenDayAverage(entries): number | null
// Used for partner dashboard weight average (not currently displayed)
```

### Macros (macros.ts)

```typescript
calcProteinGoal(weightKg, method, value): number
// method: 'g_per_kg' | 'g_per_lb' | 'fixed_grams'

calcMacroProgress(target, logs): MacroProgress
// Returns BOTH consumed and remaining in one call
// Tap-toggle is UI state only — no second API call needed

selectDayTargets(phaseTargets, dayType): MacroTargets
// dayType: 'training' | 'rest' — driven by training_days collection

scaleMacros(per100g, amountG): MacroTotals
// All food items stored per 100g — scale at log time

calcFFMI(weightKg, heightCm, bfPct): { ffmi, normalizedFFMI, leanMassKg }
// Natural upper limit: ~25 (male), ~22 (female)

calcBMR(weightKg, heightCm, ageYears, sex): number
// Mifflin-St Jeor — more accurate than Harris-Benedict for athletes

calcTDEEEstimate(bmr, activityLevel): number
// Static multiplier (V1). Dynamic True TDEE via trend weight delta arrives in V2.

sevenDayMacroAverage(dailyTotals): MacroTotals
// Used for partner dashboard
```

---

## 8. Authentication Flow

```
App loads → page.tsx → checks pb.authStore.isValid
  ├── Valid  → redirect /dashboard
  └── Invalid → redirect /login

/login page → login(email, password)
  └── pb.collection('users').authWithPassword()
        ├── Success → injectTheme(user.accent_theme) → router.push('/dashboard')
        └── Failure → inline error message (no alert())

Session persistence:
  PocketBase SDK stores JWT in localStorage automatically.
  On app reload, useAuth restores session from pb.authStore.
  Token refresh is handled by PocketBase SDK automatically.

Logout:
  pb.authStore.clear() → setUser(null) → router.push('/login')
```

---

## 9. Release Roadmap

### V1 — Foundation (COMPLETE)
Tag: `v1.0.0-complete`

- ✅ Docker Compose stack (PocketBase + Next.js + Cloudflare + backup)
- ✅ PocketBase migrations (001–006)
- ✅ Core math library: EMA, macros, FFMI, BMR, TDEE (fully tested)
- ✅ Authentication (email/password, session persistence, per-user theme)
- ✅ Dashboard (macro tap-toggle, trend weight, training/rest toggle)
- ✅ Meal logging (search, recent foods, quick-add)
- ✅ Weight logging (EMA preview, body composition, cycle Day 1 toggle)
- ✅ Phase management (create, complete, history)
- ✅ Partner dashboard (phase + 7-day avg — privacy enforced at two layers)
- ✅ PWA (manifest, service worker, install on iOS and Android)
- ✅ Dev quickstart (local preview without Docker)

### V2-Navigation — Navigation & Settings (COMPLETE)
Tag: `v2.0.0-navigation`

- ✅ Bottom navigation bar (5 tabs, accent highlight, iPhone safe-area padding)
- ✅ Settings page (display name, theme picker, protein goal, EMA span, cycle toggle, sign out)
- ✅ Edit/delete meal log entries inline on dashboard (recalculates macros from per-100g values)
- ✅ Real-time meal log updates (PocketBase `subscribe('*')` with async cleanup)

### V2 — Intelligence (PLANNED)

- Trend weight chart (Recharts: caloric intake overlaid on EMA weight)
- Barcode scanning via Open Food Facts API
- Photo Vault (weekly check-in photos, local storage)
- Dynamic True TDEE calculation (rolling 14–21 day window)
- Wilks score, Sinclair score, expanded FFMI test suite
- Push notifications for missed weigh-ins
- Weight history page with full EMA series chart

### V3 — Coach (PLANNED)

- Claude Vision API: photograph a meal → estimated macros
- Apple Health / Samsung Health integration (workout data → training day auto-classification)
- HealthKit menstrual cycle import (replaces manual Day 1 toggle)
- AI-generated phase recommendations based on trend data
- Trend weight chart (Recharts: caloric intake overlaid on EMA weight)

---

## 10. Known Limitations & Constraints

| Limitation | Impact | Resolution |
|---|---|---|
| Laptop must be on for external access | App offline if laptop sleeps | Set laptop to never sleep when plugged in |
| Cloudflare Tunnel free tier — no SLA | Rare downtime possible | Acceptable for personal use |
| SQLite single-writer | No concurrent write conflicts for 2 users in practice | Non-issue at this scale |
| EMA stored at write time | Recalculating old entries requires a migration | Acceptable trade-off for query speed |
| Meal log date uses server timestamp | Not validated against user's timezone | Acceptable for single-location use |
| Service worker inactive on HTTP | No offline support in local dev | Expected — production only |
| Windows path separators in scripts | backup.sh is Linux-only | Only runs inside Alpine container — correct |
| No chart/graph views | No visual of weight trend over time | V2 — Recharts overlay chart |
| No weight history page | Weight logs only visible on dashboard as latest trend | V2 |
