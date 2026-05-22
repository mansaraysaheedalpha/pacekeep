# Pacekeep — Setup notes (Slice 1)

## Local development

1. Copy `.env.example` → `.env.local` and fill in the real values:
   - `DATABASE_URL` — your Neon connection string (the pooled `?sslmode=require` form is fine for the app; use the direct connection for `prisma migrate`).
   - `NEXTAUTH_SECRET` — generate with `openssl rand -base64 32`.
   - `NEXTAUTH_URL` — `http://localhost:3000` in dev.

2. Apply the schema and seed the two workspaces:
   ```bash
   npm install
   npm run db:migrate:deploy   # applies prisma/migrations/* to your Neon DB
   npm run db:seed             # creates AgriConnect + Tabempa with join codes
   ```
   The seed script prints both join codes at the end — copy them, you'll need them to sign up.

3. Run the dev server:
   ```bash
   npm run dev
   ```
   Open <http://localhost:3000>. You'll be redirected to `/signin`. Use `/signup` with one of the seeded join codes to create your first account.

## Vercel deployment

The build script is `prisma migrate deploy && next build`. That means migrations are applied automatically on every Vercel deploy.

Environment variables to set in the Vercel dashboard (Project → Settings → Environment Variables):

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Neon connection string (use the direct, non-pooled URL — Prisma migrate doesn't work over the PgBouncer pooler) |
| `NEXTAUTH_SECRET` | A random base64 secret (`openssl rand -base64 32`) |
| `NEXTAUTH_URL` | The full deployed URL, e.g. `https://pacekeep.vercel.app` |
| `VAPID_PUBLIC_KEY` | Server-side VAPID public key. Generate once: `npx web-push generate-vapid-keys` |
| `VAPID_PRIVATE_KEY` | Server-side VAPID private key (same command — keep secret) |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Same value as `VAPID_PUBLIC_KEY` — exposed to the browser so the service worker can subscribe |
| `VAPID_SUBJECT` | `mailto:` URL the push provider can use to contact you, e.g. `mailto:saheed@pacekeep.app` |
| `CRON_SECRET` | Random base64 used by `/api/cron/notifications` to verify it was invoked by Vercel Cron. Vercel sends it as `Authorization: Bearer <secret>` automatically |

### Push notifications + cron

The push fan-out is configured by env. Without VAPID keys set, push silently no-ops and the inbox at `/notifications` still works — push is progressive enhancement.

The cron at `/api/cron/notifications` runs daily at 07:00 UTC (see `vercel.json`). It scans for targets due tomorrow / past due and mints `target_due_soon` / `target_overdue` notifications. Idempotent — partial unique indexes in the `add_notifications` migration prevent duplicates if the cron re-runs the same day.

To test the cron locally:
```powershell
$env:CRON_SECRET = "your-secret"
curl -H "Authorization: Bearer $env:CRON_SECRET" http://localhost:3000/api/cron/notifications
```

**Seeding production once.** The seed script is *not* part of the build (it would re-run on every deploy). After the first successful deploy, seed the production DB once from your laptop:

```bash
# Pull the production env vars
vercel env pull .env.production.local

# Run the seed against the production DATABASE_URL
DATABASE_URL=$(grep ^DATABASE_URL .env.production.local | cut -d= -f2- | tr -d '"') \
  npm run db:seed
```

Or, simpler if you're on Windows PowerShell:
```powershell
vercel env pull .env.production.local
$env:DATABASE_URL = (Get-Content .env.production.local | Where-Object { $_ -like 'DATABASE_URL=*' }) -replace '^DATABASE_URL=', '' -replace '"', ''
npm run db:seed
```

The seed is idempotent — running it again won't create duplicate workspaces or codes. It will print the existing codes.

## Resetting

If you want to wipe and start over locally:
```bash
npm run db:migrate -- --reset   # drops everything, re-applies migrations, re-runs seed
```
