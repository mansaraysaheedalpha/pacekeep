# Pacekeep — Setup notes (Slice 1)

## Local development

1. Copy `.env.example` → `.env.local` and fill in the real values:
   - `DATABASE_URL` — your Neon connection string (the pooled `?sslmode=require` form is fine for the app; use the direct connection for `prisma migrate`).
   - `NEXTAUTH_SECRET` — generate with `openssl rand -base64 32`.
   - `NEXTAUTH_URL` — `http://localhost:3000` in dev.

2. Apply the schema to your Neon DB:
   ```bash
   npm install
   npm run db:migrate:deploy   # applies prisma/migrations/* to your Neon DB
   ```
   The database starts empty — there is no seed step. Real workspaces are created the first time someone signs up via `/signup` → "Start a team".

3. Run the dev server:
   ```bash
   npm run dev
   ```
   Open <http://localhost:3000>. You'll be redirected to `/signin`. Go to `/signup`, pick "Start a team", and the workspace + admin user are created for you on submit.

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
| `RESEND_API_KEY` | API key from <https://resend.com>. Powers password-reset emails. Without it the reset flow still mints tokens but logs the email to the server console instead of sending |
| `RESEND_FROM` | Verified sender, e.g. `Pacekeep <noreply@pacekeep.app>`. Must be a domain you've verified in Resend |
| `NEXT_PUBLIC_SITE_URL` | Public origin used to build the link inside reset emails. On Vercel, `VERCEL_URL` is used automatically if this is unset |
| `ANTHROPIC_API_KEY` | Anthropic API key. Powers the LLM polish layer on the weekly team digest (`/api/cron/team-digest` → `lib/notifications/llm-summary.ts`). Optional: without it, the cron still ships the structured digest; only the AI-summary section in the inbox card is omitted |

### Password reset emails

Password reset is email-link based. The request page at `/reset-password` mints a one-shot token (sha256-hashed in the DB, raw form only in the email URL) with a 1-hour TTL, rate-limited to 3 active tokens per user.

Without `RESEND_API_KEY` / `RESEND_FROM` set, the would-be email is logged to the server console — useful for local dev. In production, set both. The link uses `NEXT_PUBLIC_SITE_URL` (or `VERCEL_URL` as a fallback) as its origin.

### Push notifications + cron

The push fan-out is configured by env. Without VAPID keys set, push silently no-ops and the inbox at `/notifications` still works — push is progressive enhancement.

The cron at `/api/cron/notifications` runs daily at 07:00 UTC (see `vercel.json`). It scans for targets due tomorrow / past due and mints `target_due_soon` / `target_overdue` notifications. Idempotent — partial unique indexes in the `add_notifications` migration prevent duplicates if the cron re-runs the same day.

### Weekly team digest

A second cron at `/api/cron/team-digest` runs Mondays at 08:00 UTC. For every non-archived team it builds a structured weekly digest (completed last week, in-progress, blocked, overdue, stalled owners, per-target progress) and mints a `team_digest` notification for each team admin.

If `ANTHROPIC_API_KEY` is set, the cron also calls Claude (Opus 4.7 by default — see `MODEL_ID` in `lib/notifications/llm-summary.ts` if you want to swap for Haiku 4.5) to produce a 1-2 sentence English summary and 0-3 specific "what to ask the team next" suggestions, stored on the same notification payload. The inbox card renders both — AI summary at the top of the expanded view, structured sections below. Failures (timeout, refusal, no key) degrade silently to the structured-only view.

### Stale-data GC

A third cron at `/api/cron/gc-stale-data` runs daily at 03:00 UTC. It deletes rows that are bounded by application contract but unbounded by schema:

- **`applied_mutations`** — L2 idempotency cache. TTL 30 days. The L2 client queue purges resolved entries after 30 seconds, so any 30-day row is well past useful; the GC just keeps the table bounded. A past-TTL retry misses the lookup and the mutation re-applies — by design.
- **`password_reset_tokens`** — auth tokens. TTL 7 days. Active TTL is 1 hour (`expiresAt`); the 7-day cutoff just bounds the table against high-volume password-reset campaigns. Tokens are stored as sha256 hashes, so old rows have no inherent secrecy concern beyond table size.

The two deletes run independently via `Promise.allSettled` — one failing doesn't block the other. Response payload reports per-table counts (and any error code).

To test the cron locally:
```powershell
$env:CRON_SECRET = "your-secret"
curl -H "Authorization: Bearer $env:CRON_SECRET" http://localhost:3000/api/cron/notifications
```

## Resetting

If you want to wipe and start over locally:
```bash
npm run db:migrate -- --reset   # drops everything, re-applies migrations
```
The database comes back empty — sign up again via `/signup` → "Start a team" to recreate a workspace.
