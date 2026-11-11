# VibeMacros AI Agent Runbook (`runbook.md`)

This guide is specifically written for AI agents working on the VibeMacros repository to prevent unnecessary command failures, repeated questions, or wasted tokens.

---

## 1. Quick Verification & Build Pipeline

Always verify tests, types, production static export, and Capacitor Android sync in the following order:

```bash
# 1. Run all Jest unit & integration test suites (141 tests across 7 suites)
npm test

# 2. Type-check frontend TypeScript code (must return 0 errors)
cd frontend
npm run type-check

# 3. Compile optimized production static Next.js export (11/11 pages)
npm run build

# 4. Sync web bundle to Android Capacitor assets
npx cap sync android
```

> **Warning:** Do NOT run `npm run type-check` from the root workspace folder. Root `package.json` only contains test runner scripts. Type-checking scripts reside inside the `frontend` directory.

---

## 2. Git Branch & Merge Policy

1. **Sprint Branches:** Always branch off `main` before starting new tasks:
   ```bash
   git checkout main
   git checkout -b <branch-name>
   ```
2. **Merge Safety:** Merge branches into `main` using fast-forward or standard merge once verified:
   ```bash
   git checkout main
   git merge <branch-name>
   ```
3. Never force push to `main`.

---

## 3. Database & PocketBase Setup

- **Local Host IP:** `http://192.168.0.47:8090` (LAN accessible from Android devices).
- **Local Fallback:** `http://localhost:8090`.
- **Superuser Registration:**
  PocketBase v0.23+ replaces legacy admin collections with `_superusers`. Register or update credentials using:
  ```powershell
  .\pocketbase.exe superuser upsert admin@vibemacros.local AdminPass123!
  ```
- **Schema Initialization Script:**
  ```bash
  node scripts/init-pocketbase.mjs
  ```

---

## 4. Local-First & Offline Architecture Rules

1. **Guest Mode Fallback:**
   The application supports fully functional offline use via `frontend/src/lib/local-storage.ts` and `frontend/src/hooks/useAuth.tsx`.
   - Never block user entry behind an unskippable network login modal.
   - Offline actions should store phases, weight logs, food items, and meal logs on-device.
2. **PocketBase Sync:**
   Use `withOfflineFallback` in `frontend/src/lib/pocketbase.ts` to wrap write/read actions so offline or network failures fall back gracefully to local storage.

---

## 5. Mobile & Android Native Requirements

- **Camera Permissions:** Declared in `frontend/android/app/src/main/AndroidManifest.xml` under `<manifest>`:
  ```xml
  <uses-permission android:name="android.permission.CAMERA" />
  ```
- **Cleartext HTTP:** Configured in `frontend/capacitor.config.ts`:
  ```typescript
  server: {
    androidScheme: 'http',
    cleartext: true,
  }
  ```
- Always run `cd frontend && npx cap sync android` after modifying any code in `frontend/src` before testing on hardware.

---

## 6. Adherence-Neutral Design Standards

- **No Guilt Messaging:** Never show red warnings for exceeding or falling short of calorie/macro targets.
- **No Gamification:** Do not add streak counters, badges, or celebratory confetti.
- **Dark Mode:** Preserve dark theme background (`--bg-primary: #0f172a`, `--bg-card: #1e293b`) with the 8 configurable athlete accent themes (`electric_blue`, `soft_violet`, `coral`, `infrared`, `matrix`, `coral_burn`, `arctic`, `gunmetal`).
