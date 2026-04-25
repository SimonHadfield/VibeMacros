# Getting Started — VibeMacros

> Complete setup guide from zero to a running app on your laptop, accessible from your phones.
> Estimated time: 30-45 minutes.

---

## Before You Begin — Is The App Ready To Run?

**Check this before attempting any setup.**

The app can only be run once the Next.js frontend has been scaffolded and built.
The infrastructure files (Docker Compose, Cloudflare config, migrations) are in place,
but the frontend pages and components must be generated first via Claude Code.

Check your current state:

```bash
# Does the frontend have a package.json and runnable pages?
ls frontend/package.json
ls frontend/src/app/dashboard/page.tsx
```

If either file is missing, the frontend is not ready.
Complete the Claude Code dashboard session first, then return here.

**Milestone required before this guide applies: v1.0.0-dashboard**
Check with: `git tag` — you should see v1.0.0-dashboard in the list.

---

## Prerequisites

Install these on your laptop before starting:

| Tool | Min Version | Install |
|------|-------------|---------|
| Docker Desktop | 4.x | https://www.docker.com/get-started/ |
| Docker Compose | V2 (bundled with Docker Desktop) | Included above |
| Node.js | 20 LTS | https://nodejs.org/ |
| Git | Any | `brew install git` / apt / winget |
| cloudflared | Latest | See Step 6 |

---

## Step 1 — Clone and Configure

```bash
# Clone the repo
git clone <your-repo-url> vibemacros
cd vibemacros

# Copy environment template
cp .env.example .env
```

Open `.env` and fill in the two required values now:

```bash
# Generate a secure 32-character key:
openssl rand -base64 32
# Paste the output as PB_ENCRYPTION_KEY in .env
```

Leave `NEXT_PUBLIC_POCKETBASE_URL` for now — you'll fill it in after Step 6.

---

## Step 2 — Create Data Directories

Docker needs these directories to exist before first run:

```bash
# Windows (PowerShell)
mkdir data\pocketbase
mkdir backups

# macOS / Linux
mkdir -p data/pocketbase backups
```

---

## Step 3 — First Launch (Local, No Tunnel)

> ⚠️ PREREQUISITE: Before running docker compose, confirm the frontend is
> built by running `cd frontend && npm run build` successfully. If this
> fails or the directory has no package.json, stop and complete the
> Claude Code dashboard session first.

Start the stack without the Cloudflare tunnel to verify everything works locally:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Wait for the health checks to pass (about 30 seconds). You'll see:

```
vibemacros_pocketbase  | Server started at http://0.0.0.0:8090
vibemacros_frontend    | Ready in 2.1s
```

**Verify locally:**
- App: http://localhost:3000
- PocketBase admin: http://localhost:8090/_/

---

## Step 4 — PocketBase Initial Setup

1. Open http://localhost:8090/_/
2. Create your **admin account** (superuser — use a strong password, store in your password manager)
3. The migrations in `pocketbase/pb_migrations/` run automatically on startup
4. Verify the collections were created: `phases`, `weight_logs`, `meal_logs`, `food_items`, `training_days`

---

## Step 5 — Create User Accounts

In PocketBase admin -> Collections -> users, create **two accounts** (one per person):

| Field | Person 1 (Male) | Person 2 (Female) |
|-------|-----------------|-------------------|
| email | your@email.com | partner@email.com |
| password | (strong password) | (strong password) |
| display_name | Your name | Partner's name |
| sex | male | female |
| accent_theme | electric_blue | soft_violet |
| protein_goal_method | g_per_kg | g_per_kg |
| protein_goal_value | 2.2 | 2.0 |
| ema_span_default | 7 | 7 |
| cycle_tracking_enabled | false | true |
| show_in_partner_dashboard | true | true |

---

## Step 6 — Cloudflare Tunnel Setup (External Access)

This gives you a stable HTTPS URL to use on your phones, even away from home WiFi.

### 6a. Install cloudflared

```bash
# macOS
brew install cloudflare/cloudflare/cloudflared

# Ubuntu/Debian
sudo apt install cloudflared

# Windows (PowerShell)
winget install Cloudflare.cloudflared
```

### 6b. Login to Cloudflare

```bash
cloudflared tunnel login
# Opens your browser — sign in and authorise
```

### 6c. Create the tunnel

```bash
cloudflared tunnel create vibemacros
```

Note the **Tunnel ID** printed (e.g. `abc12345-def6-7890-...`). Copy it.

### 6d. Copy credentials into project

```bash
# macOS / Linux
cp ~/.cloudflared/<YOUR_TUNNEL_ID>.json ./cloudflare/credentials.json

# Windows (PowerShell)
Copy-Item "$env:USERPROFILE\.cloudflared\<YOUR_TUNNEL_ID>.json" ".\cloudflare\credentials.json"
```

### 6e. Configure your domain

You need a domain pointed to Cloudflare's nameservers. Options:

**Option A — You have a domain** (recommended):
1. Add it to Cloudflare (free plan) and update nameservers at your registrar
2. Run: `cloudflared tunnel route dns vibemacros vibemacros.yourdomain.com`

**Option B — No domain (temporary URL)**:
```bash
# One-time test only — URL changes on restart
cloudflared tunnel --url http://localhost:3000
```

### 6f. Update config files

In `cloudflare/config.yml`, replace:
- `REPLACE_WITH_YOUR_TUNNEL_ID` with your actual Tunnel ID
- `vibemacros.yourdomain.com` with your actual domain

In `.env`, set:
```
NEXT_PUBLIC_POCKETBASE_URL=https://vibemacros.yourdomain.com/api
```

---

## Step 7 — Production Launch

Stop the dev stack and start production:

```bash
# Stop dev stack
docker compose -f docker-compose.yml -f docker-compose.dev.yml down

# Start production stack (includes Cloudflare tunnel)
docker compose up --build -d
```

Verify the tunnel is connected:

```bash
docker logs vibemacros_tunnel
# Should show: "Registered tunnel connection"
```

Test on your phone by visiting `https://vibemacros.yourdomain.com`

---

## Step 8 — Install as PWA

> ⚠️ The PWA can only be installed once the Cloudflare tunnel is connected
> and returning a valid response. Visit your tunnel URL in the phone browser
> first — if it shows a connection error or 404, the tunnel is not yet active.
> Check `docker logs vibemacros_tunnel` on your laptop before attempting install.

**iPhone (Safari):**
1. Open `https://vibemacros.yourdomain.com` in Safari
2. Tap the Share button -> "Add to Home Screen"
3. Name it "VibeMacros" -> Add

**Android (Chrome):**
1. Open the URL in Chrome
2. Tap the three-dot menu -> "Add to Home screen"
3. Or wait for the install banner to appear

The app will open full-screen with no address bar.

---

## Step 9 — Run Test Suite

```bash
# Install test dependencies (from project root)
npm install

# Run all tests
npm test

# Run with coverage report
npm run test:coverage

# Watch mode during development
npm run test:watch
```

All tests should pass before you push any code changes.

---

## Daily Operations

### Start the app (after laptop restart)
```bash
cd vibemacros
docker compose up -d
```

### Stop the app
```bash
docker compose down
```

### View logs
```bash
docker compose logs -f              # All services
docker compose logs -f frontend     # Frontend only
docker compose logs -f pocketbase   # Database only
docker compose logs -f cloudflared  # Tunnel only
```

### Check backup status
```bash
docker logs vibemacros_backup
```

### Update the app (after pulling new code)
```bash
git pull
docker compose up --build -d
```

---

## Troubleshooting

**App not loading externally:**
- Check tunnel is running: `docker logs vibemacros_tunnel`
- Verify your laptop is on and Docker is running
- Check Cloudflare dashboard -> Tunnels -> vibemacros -> Status

**PocketBase not starting:**
- Check the data directory exists
- Check `PB_ENCRYPTION_KEY` is set in `.env` (must be exactly the same on every restart)
- View logs: `docker logs vibemacros_pocketbase`

**Frontend build failing:**
- Check `NEXT_PUBLIC_POCKETBASE_URL` is set correctly in `.env`
- Rebuild cleanly: `docker compose build --no-cache frontend`

**Lost PocketBase admin password:**
- Stop the stack: `docker compose down`
- Access PocketBase directly and use the reset flow
- Or restore from a backup in `./backups/`

---

## Security Reminders

- `.env` and `cloudflare/credentials.json` are in `.gitignore` — never commit them
- Change the default PocketBase admin password immediately after setup
- Consider disabling the `pb-admin.yourdomain.com` route in `cloudflare/config.yml` once setup is complete
- Backups are stored unencrypted in `./backups/` — keep your laptop disk-encrypted (BitLocker on Windows)
