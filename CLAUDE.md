# CLAUDE.md — VibeMacros AI Context & Guardrails

> This file is read automatically by Claude Code and any AI assistant working on this project.
> It defines the project context, hard constraints, and coding standards.
> **Always read this file before generating or modifying any code.**

---

## Project Identity

**VibeMacros** is a self-hosted, privacy-first nutrition and body composition command centre for two bodybuilding athletes (one male, one female). It is a PWA built on Next.js + PocketBase + Docker, exposed externally via Cloudflare Tunnel.

This is a **personal health application** — precision, correctness, and privacy are non-negotiable.

---

## Current Version

| Version | Status | Focus | Runnable |
|---------|--------|-------|----------|
| V1 | 🟢 Complete | Core logging, EMA weight trend, phase management, partner dashboard | Yes — see dev-quickstart.md |
| V2 | 🟠 In Progress | Bottom nav, settings, meal edit/delete, real-time refresh (complete). Barcode scan, photo vault, dynamic TDEE (planned) | Yes — see dev-quickstart.md |
| V3 | 🔵 Planned | Claude Vision photo-to-macro, Apple/Samsung Health integration | No |

---

## Build Status & Testability

This section tracks what is actually runnable at each milestone.
Update this section at the end of every Claude Code session.

| Milestone | Tag | What is runnable | Phone-testable? |
|-----------|-----|-----------------|-----------------|
| Foundation | v1.0.0-foundation | Math library + test suite only (`npm test`) | No |
| Dashboard | v1.0.0-dashboard | Full PWA: login, dashboard, training toggle, macro tap-toggle, trend weight | Yes — after Docker + Cloudflare setup |
| Complete | v1.0.0-complete | + Meal logging, weight logging, phase management, partner dashboard, PWA, dev quickstart | Yes — see dev-quickstart.md |
| V2-Navigation | v2.0.0-navigation | + Bottom nav, settings page, meal edit/delete, real-time refresh | Yes — see dev-quickstart.md |

> Run `git tag` to verify all milestone tags exist on your machine.
> If v1.0.0-complete is missing, run:
> `git tag v1.0.0-complete v1.0.0-dashboard~0 --force` or re-tag at HEAD.

**Latest tagged build is v2.0.0-navigation.** See dev-quickstart.md for local preview
(no Docker needed) or getting-started.md for full Docker + Cloudflare production setup.

The Cloudflare tunnel config exists at cloudflare/config.yml but the tunnel
will not connect until:
1. The frontend container is running and healthy (docker compose up)
2. The one-time cloudflared CLI setup has been completed (see getting-started.md Step 6)
3. Your domain's DNS CNAME record points to the tunnel

---

## Hard Constraints — Never Violate These

### Architecture
- **Stack is locked**: Next.js · Tailwind CSS · PocketBase · Docker · Cloudflare Tunnel
- Do not introduce additional databases (no PostgreSQL, Redis, MongoDB)
- Do not introduce an ORM — use PocketBase SDK directly
- Do not add a backend API layer between Next.js and PocketBase; call PocketBase directly from server components or API routes
- PocketBase admin port (8090) must **never** be exposed publicly; only via localhost or restricted Cloudflare subdomain

### Privacy & Data
- Each user's food logs and weight history are **strictly private** — no cross-user data leakage
- Partner dashboard shows **only**: current phase name, phase type, and 7-day macro averages
- Partner dashboard must **never** show: daily weight, individual meal logs, body fat %, photos
- All data is stored **locally** on the host machine — no external cloud services for user data
- Photo Vault (V2) must use **containerised local storage only** — never an S3-compatible external service

### Math & Formulas
- EMA formula: `EMA_today = α × weight_today + (1 − α) × EMA_yesterday` where `α = 2 / (span + 1)`
- Default EMA span: **7 days**
- Female cycle smoothing: span increases to **14** for **5 days** after `is_cycle_day1 = true`
- Protein is always the **primary macro** — all UI must prioritise protein display
- Protein goals must support `g/kg`, `g/lb`, and `fixed_grams` methods
- FFMI formula: `lean_mass_kg / height_m²` normalised to 1.8m reference height
- BMR: Mifflin-St Jeor equation (not Harris-Benedict)
- All math functions **must have a corresponding test** in `tests/unit/`

### Testing
- Every formula in `lib/` must have ≥90% test coverage
- All V1 user journeys must be covered by `tests/integration/v1-smoke.test.ts`
- New versions must add a new smoke test file: `tests/integration/v2-smoke.test.ts`, etc.
- Do not delete or weaken existing tests — only add or improve them

### UI/UX
- Dark mode is **default and required** — do not implement light mode in V1
- The calories and protein display on the dashboard must be **tap-to-toggle** between:
  - "Remaining" view (target − consumed)
  - "Consumed" view (total logged so far)
- The progress bar and percentage must update with the toggle
- **No red alerts, streak counters, or guilt-based UI** — adherence neutrality is a core product value
- Training/Rest day toggle lives on the dashboard header — it must be the most prominent interactive element after the macro display

---

## Code Standards

### TypeScript
- Strict mode enabled (`"strict": true` in tsconfig)
- No `any` types unless absolutely unavoidable — document the reason with a comment
- All library functions must have explicit return types
- Interfaces for all data shapes — no inline object types in function signatures

### File Organisation
```
frontend/src/
  lib/          → Pure functions, no React, fully testable
  hooks/        → React hooks (data fetching, state)
  components/   → UI components (no business logic)
  app/          → Next.js App Router pages
```

### Naming Conventions
- Files: `kebab-case.ts`
- Components: `PascalCase`
- Functions: `camelCase`
- Constants: `SCREAMING_SNAKE_CASE`
- Database collections: `snake_case`

### Styling
- Use Tailwind utility classes only — no custom CSS files except for CSS variables
- Theme accent colours are injected as CSS variables per user profile
- Do not hardcode colour hex values in component files — use CSS variables (`var(--accent)`)

### PocketBase
- All PocketBase schema changes go through migration files in `pocketbase/pb_migrations/`
- Migration files must include a rollback function
- Never modify PocketBase's `_pb_users_auth_` collection fields directly — extend via migration

---

## Theme System

User accent colours are set via CSS variables injected on login. Available themes:

| Theme ID | Hex | Profile |
|----------|-----|---------|
| `electric_blue` | `#3B82F6` | Male default |
| `soft_violet` | `#A78BFA` | Female default |
| `coral` | `#F97316` | Alternate |
| `infrared` | `#EF4444` | Alternate |
| `matrix` | `#22C55E` | Alternate |
| `coral_burn` | `#FB923C` | Alternate |
| `arctic` | `#67E8F9` | Alternate |
| `gunmetal` | `#9CA3AF` | Alternate |

Base palette (all themes):
```css
--bg-primary: #0A0A0A;
--bg-secondary: #111111;
--bg-card: #1C1C1C;
--text-primary: #F5F5F5;
--text-muted: #A3A3A3;
--border: #2A2A2A;
```

---

## V1 Feature Boundary — What's In and What's Not

### ✅ In V1
- Personal dashboard: calories remaining/consumed (tap toggle), protein remaining/consumed (tap toggle), yesterday's trend weight
- Training/Rest day toggle → auto-adjusts macro targets
- Meal logging: search by name, recent foods, quick-add (manual macros)
- Daily weight logging with EMA calculation and storage
- Formal phase management: open, close, archive phases with body composition snapshot
- Partner dashboard: phase name + 7-day macro averages only
- Female cycle Day 1 toggle (affects EMA smoothing silently)
- Body composition logging: BF%, waist circumference, muscle mass (optional fields)
- PWA manifest + service worker (offline shell)
- Cloudflare Tunnel configuration
- Full test suite for math library

### ❌ Not In V1 (do not implement)
- Barcode scanning → V2
- Photo Vault → V2
- Dynamic TDEE (trend weight delta method) → V2
- Wilks / Sinclair score calculations → V2
- Claude Vision / photo-to-macro → V3
- Apple Health / Samsung Health integration → V3
- Push notifications → V2
- Open Food Facts API → V2

---

## Sensitive Areas — Extra Caution Required

1. **Female cycle data** — treat as highly sensitive PHI. Cycle day markers must never appear in partner dashboard data or shared endpoints.
2. **Weight data** — daily weights are private. Only trend weight (EMA result) may appear in partner-visible data, and only if the user explicitly enables it (currently not in V1).
3. **PocketBase admin credentials** — never log, expose in responses, or commit to version control.
4. **Cloudflare credentials** — `cloudflare/credentials.json` is in `.gitignore`. Never commit it.

---

## Common Pitfalls — Read Before Coding

- EMA requires entries sorted **ascending** by date — always sort before calculating
- `calcMacroProgress` returns both `consumed` and `remaining` in one call — the tap-toggle is a UI concern, not a data concern
- PocketBase `date` type stores as ISO strings — always parse with `new Date()` before comparison
- Food items store macros **per 100g** — always use `scaleMacros()` before logging
- The `training_days` collection has a unique index on `(user, date)` — upsert, don't insert blindly
- Docker bind mount for PocketBase data requires the `./data/pocketbase` directory to exist before first run: `mkdir -p data/pocketbase`

---

## Getting Help

- Project docs: `README.md`
- System architecture: `ARCHITECTURE.md`
- Setup guide: `getting-started.md`
- This file: `CLAUDE.md`
- Test suite: `npx jest` from project root
- PocketBase admin (dev only): `http://localhost:8090/_/`
