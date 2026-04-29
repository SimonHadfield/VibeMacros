# VibeMacros

> Self-hosted, privacy-first nutrition and body composition command centre.
> Built for two bodybuilding athletes. No cloud. No ads. No compromises.

---

## What Is This?

VibeMacros is a Progressive Web App (PWA) that runs entirely on your own laptop. It replaces generic calorie trackers with bodybuilding-specific logic: protein-first macro targets, exponential moving average weight trending, formal phase management (bulk / cut / maintenance), and a female cycle-aware smoothing algorithm.

Your data never leaves your machine. External access is handled via a free Cloudflare Tunnel — no subscription, no monthly fee.

---

## Feature Overview

### V1 (Complete — `v1.0.0-complete`)

**Dashboard**
- Calories remaining / consumed — tap to toggle between views
- Protein remaining / consumed — tap to toggle between views
- Yesterday's EMA trend weight with delta indicator
- Training / Rest day toggle — instantly switches macro targets
- Today's meal log (scrollable, grouped by meal slot)
- Edit or remove any logged meal inline — grams, slot, and macros all recalculated on save
- Real-time updates — dashboard refreshes automatically via PocketBase live subscriptions when a meal is logged in another tab or device

**Weight Tracking**
- Daily fasted weigh-in logging
- Exponential Moving Average (EMA) smoothing (7-day default)
- Female cycle-aware smoothing: marks Day 1 to silently absorb luteal water retention without triggering false trend signals
- Body composition fields: BF%, waist circumference, muscle mass

**Meal Logging**
- Search food items by name
- Recent foods (last 10 logged, per user)
- Quick-add: enter macros manually without a food item record
- Denormalised macro storage at log time for fast queries

**Phase Management**
- Formally open a new phase with a name and type (Bulk / Cut / Maintenance / Recomp)
- Set separate macro targets for Training Days and Rest Days (macro cycling)
- Protein goals set in g/kg or g/lb of bodyweight — recalculated automatically as weight changes
- Close a phase with a body composition snapshot for later comparison
- Archive view: compare past phases side by side

**Partner Dashboard**
- See your partner's current phase name and type
- See their 7-day average calories and protein
- Hard privacy boundary: no access to daily weights, individual food logs, or body composition data

**Body Composition Tracking**
- Log BF%, waist circumference, and muscle mass alongside or independently of weight
- FFMI (Fat-Free Mass Index) calculated and displayed — natural upper limit reference (~25 male / ~22 female)

**Navigation**
- Fixed bottom navigation bar: Home / Log / Phase / Partner / Settings
- Active tab highlighted in user accent colour with safe-area padding for iPhone notch

**Settings**
- Edit display name
- Live accent colour picker — 8 themes, CSS variable updates instantly on tap
- Protein goal method (g/kg · g/lb · fixed grams) with live gram calculation preview
- EMA smoothing span (3–30 days)
- Cycle-aware smoothing toggle (female profiles only)
- Save to PocketBase profile / Sign out

**PWA**
- Installs to home screen on iPhone and Android
- Full-screen, no address bar
- Offline shell (cached dashboard renders without network)
- Per-user accent colour themes (8 options)

---

### V2 — Remaining planned features

- Barcode scanner via Open Food Facts API
- Photo Vault (weekly check-in photos, stored locally)
- Dynamic TDEE: calculate True Expenditure from trend weight delta vs caloric intake over a 14–21 day rolling window
- Wilks score and Sinclair score calculations (powerlifting strength benchmarks)
- FFMI and TDEE full test suites
- Push notifications for missed weigh-ins

---

### V3 (Planned)

- Claude Vision API: photograph a meal -> estimated macros
- Apple Health / Samsung Health integration for automatic training day classification
- Menstrual cycle data import from HealthKit (replaces manual Day 1 toggle)

---

## Architecture

```
+---------------------------------------------------------+
|                    Your Laptop                          |
|                                                         |
|  +-------------+    +--------------+                   |
|  |  Next.js    |    |  PocketBase  |                   |
|  |  PWA        |<-->|  (auth +     |                   |
|  |  :3000      |    |   database)  |                   |
|  +------+------+    |  :8090       |                   |
|         |           +--------------+                   |
|  +------v------+                                       |
|  | Cloudflared |                                       |
|  | Tunnel      |                                       |
|  +------+------+                                       |
+---------+-----------------------------------------------+
          | HTTPS (free, Cloudflare edge)
          v
   vibemacros.yourdomain.com
          |
    +-----+-----+
    |  iPhone   |  (PWA, installed to home screen)
    |  Samsung  |  (PWA, installed to home screen)
    +-----------+
```

**Stack:**
- **Frontend**: Next.js 14 (App Router), TypeScript, Tailwind CSS
- **Backend**: PocketBase (Go — single binary, SQLite under the hood)
- **Infrastructure**: Docker Compose, Cloudflare Tunnel (free tier)
- **Testing**: Jest + ts-jest

---

## Data Schema

### Collections

| Collection | Purpose | Privacy |
|---|---|---|
| `users` | Auth + profile + theme + protein goal settings | Private |
| `phases` | Named training phases with macro targets | Private |
| `weight_logs` | Daily weigh-ins + EMA trend storage | Private |
| `meal_logs` | Food entries per day/slot | Private |
| `food_items` | Searchable food library (user-created) | Shared read, private write |
| `training_days` | Daily training/rest classification | Private |

### Partner Visibility Boundary

The partner dashboard endpoint returns **only** these fields:

```typescript
{
  phase_name: string;
  phase_type: "bulk" | "cut" | "maintenance" | "recomp";
  seven_day_avg_calories: number;
  seven_day_avg_protein_g: number;
}
```

Nothing else. Enforced at the PocketBase rule level.

---

## Math Reference

### EMA (Exponential Moving Average)

```
alpha = 2 / (span + 1)
EMA_today = alpha x weight_today + (1 - alpha) x EMA_yesterday
```

- Default span: 7 (daily weigh-ins)
- Female cycle mode span: 14 (for 5 days after Day 1 marker)
- First entry seeds EMA with raw weight

### Protein Goal

| Method | Formula |
|---|---|
| g/kg | `protein_g = weight_kg x value` |
| g/lb | `protein_g = weight_kg x 2.20462 x value` |
| fixed | `protein_g = value` |

### FFMI (Fat-Free Mass Index)

```
lean_mass_kg = weight_kg x (1 - bf_pct / 100)
FFMI = lean_mass_kg / height_m^2
Normalized FFMI = FFMI + 6.1 x (1.8 - height_m)
```

Natural upper limits: ~25 (male), ~22 (female)

### BMR (Mifflin-St Jeor)

```
Male:   BMR = 10 x weight_kg + 6.25 x height_cm - 5 x age + 5
Female: BMR = 10 x weight_kg + 6.25 x height_cm - 5 x age - 161
```

### TDEE Estimate (V1 static multipliers)

| Activity Level | Multiplier |
|---|---|
| Sedentary | 1.20 |
| Light (1-3 days/wk) | 1.375 |
| Moderate (3-5 days/wk) | 1.55 |
| Active (6-7 days/wk) | 1.725 |
| Very Active (physical job + training) | 1.90 |

Dynamic True TDEE (rolling 14-21 day window) arrives in V2.

---

## Theme System

Per-user accent colour, applied as a CSS variable on login.

| Theme | Hex | Default For |
|---|---|---|
| Electric Blue | `#3B82F6` | Male profile |
| Soft Violet | `#A78BFA` | Female profile |
| Coral | `#F97316` | Alternate |
| Infrared | `#EF4444` | Alternate |
| Matrix Green | `#22C55E` | Alternate |
| Coral Burn | `#F97316` | Alternate |
| Arctic | `#67E8F9` | Alternate |
| Gunmetal | `#9CA3AF` | Alternate |

Base palette (all themes):

```css
--bg-primary:    #0A0A0A;
--bg-secondary:  #111111;
--bg-card:       #1C1C1C;
--text-primary:  #F5F5F5;
--text-muted:    #A3A3A3;
--border:        #2A2A2A;
```

---

## Testing

```bash
npm test                    # All tests
npm run test:unit           # Unit tests only (lib/ functions)
npm run test:integration    # Integration / journey tests
npm run test:coverage       # Full coverage report
npm run test:watch          # Watch mode
```

Current result: **64 / 64 tests pass**. See [testsuite.md](testsuite.md) for a full per-test breakdown with pass/fail status, what each test verifies, and manual test checklist for browser features.

### Coverage Requirements

| Category | Minimum |
|---|---|
| Functions | 90% |
| Lines | 90% |
| Branches | 80% |
| Statements | 90% |

### Test Files

| File | Tests | What It Tests |
|---|------:|---|
| `tests/unit/ema.test.ts` | 20 | EMA alpha, series calculation, cycle-aware smoothing, prediction, 7-day average |
| `tests/unit/macros.test.ts` | 30 | Protein goal, macro progress, scaling, FFMI, BMR, TDEE, training day selection |
| `tests/integration/v1-smoke.test.ts` | 14 | Full user journeys: morning routine, cycle smoothing, tap-toggle, phase comparison, partner boundary, TDEE pipeline |

---

## File Structure

```
vibemacros/
├── CLAUDE.md                        <- AI assistant context & guardrails
├── README.md                        <- This file
├── getting-started.md               <- Step-by-step setup guide
├── docker-compose.yml               <- Production stack
├── docker-compose.dev.yml           <- Development overrides
├── package.json                     <- Test runner config
├── .env.example                     <- Environment variable template
├── .gitignore
│
├── cloudflare/
│   ├── config.yml                   <- Cloudflare Tunnel routing
│   └── credentials.json             <- NOT in git (gitignored)
│
├── pocketbase/
│   └── pb_migrations/
│       ├── 001_users_profile.js            <- User profile extension
│       ├── 002_phases.js                   <- Phase management schema
│       ├── 003_weight_logs.js              <- Weight + EMA storage
│       ├── 004_meal_logs.js                <- Food items + meal entries
│       ├── 005_training_days.js            <- Training/rest classification
│       └── 006_partner_dashboard_access.js <- Partner sharing access rules
│
├── frontend/
│   ├── Dockerfile
│   ├── next.config.js
│   ├── tailwind.config.js
│   ├── public/
│   │   ├── manifest.json            <- PWA manifest
│   │   └── sw.js                    <- Service worker (cache-first shell)
│   └── src/
│       ├── app/
│       │   ├── (auth)/login/page.tsx  <- Login page
│       │   ├── dashboard/page.tsx     <- Main dashboard
│       │   ├── log/meal/page.tsx      <- Meal logging (search / recent / quick-add)
│       │   ├── log/weight/page.tsx    <- Weight logging + EMA preview
│       │   ├── phase/page.tsx         <- Phase management
│       │   ├── partner/page.tsx       <- Partner dashboard
│       │   ├── settings/page.tsx      <- Profile, theme, protein goal, EMA span
│       │   ├── layout.tsx             <- Root layout — AuthProvider + BottomNav + SW
│       │   ├── globals.css            <- CSS variables + Tailwind directives
│       │   └── page.tsx               <- Root redirect (/ → /dashboard or /login)
│       ├── components/
│       │   ├── bottom-nav.tsx         <- Fixed 5-tab navigation bar
│       │   └── macro-card.tsx         <- Tap-to-toggle calorie/protein card
│       ├── lib/
│       │   ├── ema.ts                 <- Weight trend math (fully tested)
│       │   ├── macros.ts              <- Protein-first macro math (fully tested)
│       │   ├── pocketbase.ts          <- PocketBase client singleton + all interfaces
│       │   └── theme.ts               <- Per-user CSS variable injection
│       └── hooks/
│           ├── useAuth.tsx            <- Auth context — login, logout, session restore
│           ├── usePhase.ts            <- Active phase + training/rest toggle
│           └── useWeightTrend.ts      <- EMA series fetching + calculation
│
├── scripts/
│   └── backup.sh                    <- Daily automated backup
│
├── data/
│   └── pocketbase/                  <- PocketBase SQLite data (NOT in git)
│
├── backups/                         <- Automated backups (NOT in git)
│
└── tests/
    ├── unit/
    │   ├── ema.test.ts
    │   └── macros.test.ts
    └── integration/
        └── v1-smoke.test.ts
```

---

## Release History

### V1.0.0 — Foundation
**Released**: April 2026 | Tag: `v1.0.0-complete`

**Included:**
- Docker Compose stack: Next.js + PocketBase + Cloudflare Tunnel + automated backup
- PocketBase schema: users, phases, weight_logs, meal_logs, food_items, training_days
- Core math library: EMA with cycle-aware smoothing, protein-first macros, FFMI, BMR, TDEE estimate
- Full test suite: unit tests (EMA + macros), integration tests (6 user journeys)
- Dashboard: calorie/protein tap-toggle (remaining <-> consumed), trend weight, training/rest toggle
- Meal logging: search + recent foods + quick-add
- Weight logging: daily fasted, EMA stored per entry
- Phase management: open, close, archive
- Partner dashboard: phase + 7-day macro average only
- Female cycle Day 1 toggle (EMA smoothing only)
- PWA manifest + service worker
- CLAUDE.md, README.md, getting-started.md

**Not included (deferred to V2):**
- Navigation bar, settings page, edit/delete meal logs, real-time dashboard refresh
- Barcode scanning, Photo Vault, dynamic TDEE, Claude Vision, HealthKit integration

---

### V2.0.0-navigation — Navigation & Settings (Current)
**Released**: April 2026 | Tag: `v2.0.0-navigation`

**Included:**
- Bottom navigation bar: 5-tab fixed bar (Home / Log / Phase / Partner / Settings) with active accent highlight and iPhone safe-area padding
- Settings page: display name, accent colour picker (8 themes, live preview), protein goal method + value with live gram calculation, EMA smoothing span, cycle-aware smoothing toggle (female only), save to PocketBase, sign out
- Dashboard inline edit/delete: tap `···` on any meal log row to edit grams + slot or remove; confirm step before delete; macros recalculated from stored per-100g values
- Real-time dashboard refresh: PocketBase live subscription on `meal_logs` — dashboard updates automatically when a meal is logged in another tab or device

---

### V2.0.0 — Intelligence (Planned)

**Target features:**
- Barcode scanning via Open Food Facts API
- Photo Vault (local containerised storage)
- Dynamic True TDEE: rolling 14-21 day window calculation
- Wilks score, Sinclair score, full FFMI test suite
- Push notifications for missed weigh-ins

---

### V3.0.0 — Coach (Planned)

**Target features:**
- Claude Vision API: photo-to-macro estimation
- Apple Health / Samsung Health integration
- Automated training day classification from workout data
- HealthKit menstrual cycle data import
- AI-generated phase recommendations based on trend data

---

## Guardrails & Best Practices

### Before Every Coding Session
1. Read `CLAUDE.md` — it defines all hard constraints
2. Run `npm test` — confirm baseline passes before making changes
3. Check which V1 features are in scope — do not implement V2/V3 features

### Before Every Commit
1. Run `npm test` — all tests must pass
2. Run `npm run test:coverage` — coverage must not drop below thresholds
3. Verify `.env` and `cloudflare/credentials.json` are not staged (`git status`)
4. If you added a new math formula, add a corresponding test case

### Data Safety
- PocketBase data is in `./data/pocketbase/` — this directory is bind-mounted, not in a named volume that can be accidentally pruned
- `docker compose down` does NOT delete data — safe to run anytime
- `docker compose down -v` WOULD delete named volumes — avoid this command
- Backups run at 3am daily — check `./backups/` periodically

### Privacy Principles
- Never add a server-side endpoint that joins user data with another user's private records
- The partner dashboard aggregation must happen at the query level, not by fetching private records and filtering in code
- Female cycle data (`is_cycle_day1`, `cycle_day1_date`) must be excluded from all shared/partner endpoints
- If in doubt about a privacy boundary, refer to `CLAUDE.md` — Partner Visibility Boundary section

---

## Cloudflare Free Tier — What You Get and What to Watch

| Item | Detail |
|---|---|
| Cost | £0 forever |
| Bandwidth | Unlimited for tunnels |
| Concurrent connections | Up to 100 (more than enough) |
| SLA | None (best-effort; practically extremely reliable) |
| Requires | Laptop powered on + Docker running |
| Domain | Requires Cloudflare nameservers (~£7/yr for custom domain, or free trycloudflare.com with changing URL) |
| What can go wrong | Cloudflare could theoretically deprecate free tunnels (historically never done this); laptop going to sleep cuts external access |

**Laptop sleep recommendation**: Set your laptop to "never sleep" when plugged in, or configure Docker to start on login.

---

## Contributing / Extending

This is a private project, but when extending for V2/V3:

1. Add new PocketBase collections via a new migration file (`007_*.js`)
2. Add new lib functions to `frontend/src/lib/`
3. Write tests before or alongside the implementation
4. Update `CLAUDE.md` feature boundary section
5. Add a new section to this README under Release History
6. Add a new smoke test file: `tests/integration/v2-smoke.test.ts`

---

## Acknowledgements

- [PocketBase](https://pocketbase.io/) — remarkable single-binary backend
- [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) — free, zero-trust access
- [Open Food Facts](https://world.openfoodfacts.org/) — open food database (V2)
- EMA smoothing approach adapted from Libra (iOS weight app) methodology
