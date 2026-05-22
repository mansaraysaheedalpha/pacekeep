# Pacekeep — Project Context

This file is the single source of truth for the project. Every Claude Code session reads this first.

---

## What this is

Pacekeep is a phone-first PWA for small startup teams (3–5 people) to track monthly target plans. Users sign up with a workspace join code, create plans (time windows like "Month 1: May 19 – Jun 18"), and track targets inside each plan. Multi-tenant: each workspace is one company.

Two initial workspaces seeded at first deploy: **AgriConnect** (an agricultural logistics company in Sierra Leone) and **Tabempa Engineering Limited** (a software development company).

---

## Tech stack — decisions are locked in, do not change without asking

- **Framework:** Next.js 16 (App Router, server components, server actions)
- **Language:** TypeScript everywhere, strict mode
- **Database:** Neon (managed Postgres). Connection via `DATABASE_URL` env var.
- **ORM:** Prisma 6 (locked — do not bump to Prisma 7 without a discussion). All schema in `prisma/schema.prisma`. All queries go through a tenant-scoped helper (see Multi-Tenant Safety below). DB columns use `snake_case` via `@map`; Prisma fields use `camelCase`. Seed runner is `tsx`. The seed runs manually (via `vercel env pull` + local seed), not in the build. The build script applies migrations automatically (`prisma migrate deploy && next build`).
- **Auth:** NextAuth (Auth.js v5 beta — intentional; do not downgrade to v4). Credentials provider only (email + password + workspace join code on sign-up). No OAuth providers in v1. The edge-safe config (`auth.config.ts`) is separate from the node-runtime config (`auth.ts`) because the password hasher cannot run in Edge. The proxy (`proxy.ts`, renamed from `middleware.ts` per Next 16) uses only the edge-safe config.
- **Password hashing:** `bcryptjs` (pure JS). Not `bcrypt` (native bindings — avoids node-gyp issues on Windows).
- **Styling:** Tailwind CSS + shadcn/ui components. No custom CSS files. Brand color: green `#2E7D45` for primary actions and emphasis.
- **State / data fetching:** TanStack Query for client-side; server components and server actions for server-side.
- **PWA:** manifest.json + service worker. Use the Web Badging API (`navigator.setAppBadge`) where supported.
- **Deployment:** Vercel.
- **Package manager:** npm (default — no pnpm or bun unless asked).

---

## Project conventions

- **File structure:** Standard Next.js App Router layout. Server actions live in `app/_actions/`. Tenant-scoped database helpers in `lib/db/`. Auth utilities in `lib/auth/`. UI components in `components/` (shadcn primitives in `components/ui/`, project components elsewhere).
- **Naming:** kebab-case for files and folders. PascalCase for React components. camelCase for variables, functions, and database columns (Prisma can map to snake_case in the DB if preferred — discuss before deciding).
- **TypeScript:** No `any`. If a type is genuinely unknown, use `unknown` and narrow. Inferred types preferred over explicit ones where it doesn't hurt readability.
- **Forms:** Use server actions for mutations. Client-side validation with Zod schemas. The Zod schema is also used on the server for validation. One schema, two places.
- **Error handling:** Server actions return discriminated union types `{ ok: true, data } | { ok: false, error }`. Never throw across the server/client boundary.
- **Loading states:** Use Suspense with loading.tsx where natural, or React Query's loading state on the client.
- **Empty states:** Every list view has a designed empty state. Don't show a blank screen.

---

## Lessons learned (do not relearn these)

- **Postgres `INTEGER` is 32-bit (max ~2.1 billion).** Never use `Number.MAX_SAFE_INTEGER` as a sentinel value bound to an integer column — the driver will reject it (`Unable to fit integer value '9007199254740991' into an INT4`). Handle nulls explicitly in the query (omit the predicate when the value is null) instead of using sentinels.
- **Zod input vs output types with `.transform()`.** A schema with `.transform()` has different input and output types. Action parameter types use `z.input<typeof schema>`; the result of `.parse()` inside the action is `z.output<typeof schema>` (a.k.a. `parsed.data`). For form-validation schemas used with react-hook-form's `zodResolver`, omit the `.transform()` and convert at the action boundary instead — RHF's resolver requires input and output to match.
- **lucide-react version line.** lucide-react jumped from `0.x` to `1.x` in late 2025. The current `latest` is `1.x` and is legitimate (verified maintainer, repo, homepage). Do not downgrade to `0.x` based on stale advice.
- **Multi-line git commit messages from PowerShell.** Use `git commit -F <file>` instead of `git commit -m "..."` — PowerShell's quoting rules mangle embedded double-quotes in heredocs and split the message on the inner quotes.
- **Server/client component split.** When a component is imported by both server and client paths, split into `*-server.tsx` (async server fetcher) and `*.tsx` (presentation). Importing the latter from a client component must not transitively pull `server-only` code — Next 16's bundler will fail the build with a "It should only be used from a Server Component" trace. See `components/notifications/notification-bell*.tsx` for the canonical example.

---

## Tenant onboarding

`/signup` has two modes:

- **Join a team** — user enters an existing workspace's join code. They land
  as a `member` (or `admin` if they're the first member of that workspace —
  see `lib/db/queries/workspaces.ts`).
- **Start a team** — user enters a desired workspace name. The app creates
  the workspace, the user, the admin membership, and a first join code in a
  single transaction. The founder lands as admin and can immediately share
  the auto-generated code from Workspace Settings → Join codes.

The "Start a team" path is **public** — anyone on the internet can create a
workspace. There's no creator gate. Trade-off: maximum self-serve, minimum
abuse risk (workspaces consume tiny amounts of storage; no email is sent on
sign-up so spam isn't amplified). If this becomes a problem, the v1.1 path
is to add an invite-code-to-create gate (call it a "creator code") that the
operator hands out.

---

## Known gaps for v1.1

- **Ex-member owned targets are orphaned.** When a workspace member is removed or leaves, their owned targets are not reassigned or surfaced to admins. The cron's `skippedExMember` counter is the only signal that anyone notices. v1.1 should add either auto-unassignment, an admin alert on the Workspace Settings screen, or a "pending reassignment" list.

---

## Multi-tenant safety — the most important rule

Every database table except `users` has a `workspace_id` column. Every database query that touches workspace data must filter by the current user's workspace.

The way this is enforced:

1. `lib/auth/session.ts` exports a `getCurrentSession()` helper that returns `{ userId, workspaceId, role }`. This is the single source of truth for the current session.
2. `lib/db/scoped.ts` exports a `scopedDb(workspaceId)` helper that returns a Prisma client where every query is automatically filtered by workspace_id. Use this. Never use the raw Prisma client directly in route handlers, server actions, or pages.
3. Code review rule: any `prisma.targets.findMany(...)` or similar that bypasses `scopedDb` is a bug, even if it happens to work in testing.

If you find yourself wanting to bypass `scopedDb`, stop and explain why before writing the code. Almost always there's a better way.

---

## Schema (Prisma model overview)

The full schema lives in `prisma/schema.prisma`. Conceptual summary:

```
User (id, email, passwordHash, name, timestamps)
  ├─ many WorkspaceMember entries (one per workspace they belong to)
  └─ many JoinCodes they created

Workspace (id, name, slug, timestamps)
  ├─ many WorkspaceMember entries
  ├─ many JoinCode entries
  ├─ many Plan entries
  ├─ many Target entries (denormalized FK)
  └─ many TargetActivity entries (denormalized FK)

WorkspaceMember (workspaceId, userId, role: 'admin' | 'member', joinedAt)
  -- UNIQUE on (workspaceId, userId)

JoinCode (id, workspaceId, code, createdBy, expiresAt?, maxUses?, uses, revokedAt?, timestamps)
  -- code stops working when ANY of: expiresAt < now, uses >= maxUses, revokedAt is set

Plan (id, workspaceId, name, startsOn, endsOn, archivedAt?, timestamps)

Target (id, planId, workspaceId, title, notes?, ownerUserId?, status, dueDate?, completedAt?, carriedOverFrom?, createdBy, timestamps)
  status: 'todo' | 'in_progress' | 'done' | 'blocked'

TargetActivity (id, targetId, workspaceId, userId, action, payload, createdAt)
  action: 'created' | 'updated' | 'status_changed' | 'assigned' | 'note_added'
```

---

## Screens (the v1 surface)

14 screen states total. Detailed designs live in the design tool; the conceptual structure:

1. Sign In / Sign Up (two-tab toggle)
2. Workspace Picker (only when user is in multiple workspaces)
3. Current Plan — home screen (most-used)
4. Current Plan — first-time empty state
5. Target Detail
6. All Plans
7. All Plans — empty state
8. Workspace Settings (admin view)
9. Generate Join Code (bottom sheet from #8)
10. Profile
11. Notification Preferences
12. Notification Inbox
13. Notification Inbox — empty state
14. Workspace Settings — Members empty state (just yourself)

Phone-first throughout. 390px target viewport. Generous tap targets (44px min). Vertical scroll only.

---

## What's deliberately NOT in v1

Listed explicitly because the temptation to add these will be real:

- AI / voice input (deferred — may add in v2 if friction warrants it)
- White-label theming controls (deferred until Tabempa needs it)
- Native iOS / Android apps (PWA install is sufficient)
- Email-invite flow (join codes replace it)
- OAuth providers like Google sign-in (credentials only)
- Mobile-money or any payments (no billing — internal tool)
- Public API or webhooks (no external integrations)
- Comments on targets (the single `notes` field is sufficient)
- Tags or labels on targets
- File attachments
- Recurring targets
- Bulk actions (select multiple targets and mark done at once)
- Search across targets
- Dark mode (light only in v1)
- "Forgot password" flow (3 users — admin resets manually if needed)
- Roles beyond admin/member (no viewer, no owner, no granular permissions)

---

## How development is structured

Sequential vertical slices. Each slice is end-to-end (schema → API → UI → tested) for one chunk of features. The human reviews each slice before the next prompt is written.

- **Slice 1:** Skeleton + auth (sign in, sign up with join code, sign out)
- **Slice 2:** Plans and targets (the core tracking surface)
- **Slice 3:** Workspace settings (members, join code generation/revocation)
- **Slice 4:** Notifications (inbox, preferences, push)
- **Slice 5:** Polish (empty states, PWA manifest, service worker, badge API)

Each slice's prompt is written *after* the previous slice is reviewed.

---

## Environment variables

Required at runtime. Set in `.env.local` for development and on Vercel for production.

```
DATABASE_URL=postgresql://...        # Neon connection string
NEXTAUTH_SECRET=...                  # Generate with: openssl rand -base64 32
NEXTAUTH_URL=http://localhost:3000   # In production, set to deployed URL
```

`.env.local` is in `.gitignore`. Never commit it.

---

## Seeding

A seed script at `prisma/seed.ts` runs after `prisma migrate dev` and creates:

- Two workspaces: AgriConnect and Tabempa Engineering Limited
- One admin user per workspace as a placeholder (will be overridden when real users sign up)
- One initial join code per workspace (visible in console output for the developer to use during testing)

The seed script is idempotent — running it multiple times produces the same end state.