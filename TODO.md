# VibeMacros Roadmap — Deferred Features

This document tracks intentionally deferred features (Items 6–9) that were scoped out of the current logging velocity & themes sprint to keep daily UX fast, accurate, and offline-reliable.

---

## Summary Table

| Item | Feature | ROI | Risk / Complexity | Status |
|------|---------|-----|-------------------|--------|
| 6 | Macro-Only / Fiber Toggle | Medium | Low | Deferred |
| 7 | Adaptive TDEE / Expenditure Algorithm | High | Medium–High | Deferred |
| 8 | AI Plate Photo Estimation | Medium (convenience) | High (accuracy & API cost) | Deferred |
| 9 | Expanded Micronutrient Database (USDA / NCCDB) | Low–Medium | High (data volume & UI clutter) | Deferred |

---

## Item 6: Macro-Only / Fiber Toggle
- **Scope:**
  - Add optional fiber (`fibre_g`) tracking across meal logging, recipes, and daily totals.
  - Add user preference toggles in `/settings` to show/hide specific secondary macros (carbs, fat, fiber) on `/dashboard` and inside `/log/meal`'s remaining pill.
  - Keep protein and calories pinned as primary metrics per `CLAUDE.md`.
- **ROI:** Medium — useful for athletes managing digestion on deep cuts or high-calorie bulks, and for users who only want to track protein + calories without visual noise.
- **Risk:** Low — `fibre_per_100g` already exists optionally on `FoodItem`. Main risk is inconsistent Open Food Facts fiber completeness, so missing values should never block logging or show false zero alerts.

---

## Item 7: Adaptive TDEE / Expenditure Algorithm
- **Scope:**
  - Weekly target adjustment engine combining EMA trend weight deltas and logged daily calorie intake (`expenditure.ts`).
  - Smooth handling of missed logging days, partial logs, refeeds, and female cycle water-weight shifts (never over-reacting to transient scale spikes).
  - Non-punitive weekly check-in prompt on `/phase` recommending optional kcal adjustments while keeping manual overrides primary.
- **ROI:** High — automates the core coaching feedback loop for cutting, bulking, and contest prep once daily weigh-in and logging consistency is established.
- **Risk:** Medium–High — unlogged snacks, weekend variance, or missed days severely distort naive `(intake - deltaWeight * 7700) / days` calculations. Requires confidence gating (e.g., minimum 5 logged days/week + explicit outlier detection) and clear explanations of why an adjustment is held steady.

---

## Item 8: AI Plate Photo Estimation
- **Scope:**
  - Multimodal meal photo upload for eating out / untrackable dishes, sending images to a configurable vision model endpoint (e.g., Claude / Gemini Vision).
  - Returns an editable draft breakdown of detected items, estimated grams, and confidence ranges—never auto-logging silently.
  - Respects privacy constraints: opt-in only, no permanent external cloud image retention.
- **ROI:** Medium — lowers friction for restaurant meals and travel days where barcode scanning and kitchen scales are unavailable.
- **Risk:** High — plate photos routinely miss hidden oils, butter, dressings, and portion depth (error margins of ±25–40% are common). Also adds external API key management, latency, cost, and privacy considerations compared to the local-first stack.

---

## Item 9: Expanded Micronutrient Database (USDA / NCCDB)
- **Scope:**
  - Bundle or sync an 80+ micronutrient dataset (vitamins, minerals, electrolytes, amino acids, fatty acids) sourced from USDA FoodData Central / NCCDB.
  - Add searchable generic whole-food entries alongside Open Food Facts branded products, plus an optional micronutrient breakdown drawer.
- **ROI:** Low–Medium for physique-focused macro tracking; higher for clinical or deficiency-focused users.
- **Risk:** High — major jump in database size, mobile bundle/offline storage footprint, PocketBase migration complexity, and UI density. Open Food Facts already covers most branded grocery barcodes cleanly for daily macro tracking.
