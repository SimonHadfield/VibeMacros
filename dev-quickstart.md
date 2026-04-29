# Dev Quickstart — Local Preview Without Docker

Use this to preview the app on your browser and phone during development.
No Docker, no Cloudflare tunnel needed. Requires Node.js and a running PocketBase.

## Step 1 — Start PocketBase locally

Download the PocketBase binary for Windows from https://pocketbase.io/docs/
and place it in the project root as pocketbase.exe (it is gitignored already — add it).

Run:
  pocketbase.exe serve --dir ./data/pocketbase

PocketBase will start at http://localhost:8090
Open http://localhost:8090/_ in your browser and create your admin account.
Run the migrations by navigating to Settings -> Migrations in the admin UI,
or they will run automatically on first start.

Create your two user accounts in Collections -> users (see getting-started.md Step 5).

## Step 2 — Configure environment

In the frontend/ directory, create a file called .env.local:

  NEXT_PUBLIC_POCKETBASE_URL=http://localhost:8090

This file is gitignored — it is safe to create.

## Step 3 — Start the Next.js dev server

  cd frontend
  npm install   (first time only)
  npm run dev

Open http://localhost:3000 in your browser.
You can now log in with the accounts you created in PocketBase.

## Step 4 — Preview on your phone (same WiFi only)

Find your laptop's local IP address:
  Windows: run `ipconfig` in PowerShell — look for IPv4 Address (e.g. 192.168.1.42)
  macOS:   run `ipconfig getifaddr en0` in Terminal

Start the dev server with LAN mode:
  npm run preview:lan

Open http://192.168.1.42:3000 on your phone browser (use your actual IP).

IMPORTANT: Your phone must also update its PocketBase URL.
In .env.local, temporarily change the URL to your laptop's local IP:
  NEXT_PUBLIC_POCKETBASE_URL=http://192.168.1.42:8090

Restart the dev server after changing .env.local.

> ⚠️ **Important for production builds:** NEXT_PUBLIC_ environment variables
> are embedded at build time when running `npm run build`. If you later run
> `docker compose up --build`, the build inside Docker uses the
> NEXT_PUBLIC_POCKETBASE_URL from your `.env` file (not `.env.local`).
> Ensure your production `.env` has the correct Cloudflare Tunnel URL
> set before running the Docker build. Changing `.env.local` after a
> production build has no effect on the built output.

To install as PWA on your phone in dev mode:
  iPhone: Safari -> Share -> Add to Home Screen
  Android: Chrome three-dot menu -> Add to Home Screen
  Note: The service worker and full PWA features require HTTPS in production.
  In dev mode you get the app shell but offline caching will not activate.

## Step 5 — When you are ready for full production

Follow getting-started.md for Docker + Cloudflare tunnel setup.
That gives you: HTTPS, PWA offline caching, external access, and automated backups.

---

## What works in local dev preview

  ✅ Login with your PocketBase accounts
  ✅ Dashboard — macros, trend weight, training/rest toggle
  ✅ Log meals — search, recent foods, quick-add
  ✅ Log weight — EMA preview, body composition, cycle Day 1 toggle
  ✅ Phase management — create, complete, view history
  ✅ Partner dashboard — 7-day averages
  ✅ All navigation between pages

  ⚠️  Service worker offline caching — requires HTTPS (production only)
  ⚠️  PWA install prompt — works on phone in LAN mode but no offline support
