# Restructure Plan — Teams, Targets, Tasks, AI Audit

This doc captures the v2 structural change agreed on. It is the plan; [PROJECT.md](PROJECT.md) still describes the currently-shipped v1 and will be updated only once the migration lands.

---

## Locked decisions

1. **Naming: Target → Task.** A Target is the outcome ("Recruit 5 farmers in Tombo"); a Task is one executable step toward it ("Visit Tombo market Friday"). The old `Plan` table (monthly time-window) is removed — its job is replaced by `cadence + startsOn + endsOn` on the Target.
2. **A user can belong to multiple Teams within a workspace.** A founder may sit on every team; an engineer may help with marketing. The membership table uses a composite key.
3. **A Target has exactly one owning Team. A Task can be assigned to any workspace member.** Clear accountability at the goal level; flexibility at execution. Cross-team initiatives are modelled as two related Targets, one per team.
4. **The AI audit is generated per-Team.** Team admins receive their team's digest automatically. Workspace admins can opt into a roll-up that includes every team in the workspace.

---

## Revised data model

```
Workspace
 ├─ Teams (Engineering, Marketing, Ops, ...)
 │    └─ TeamMember (workspaceMember × team, role: team_admin | team_member)
 │
 └─ Targets — what we want to achieve
      fields: title, notes, ownerTeamId, cadence (week | month | quarter | year),
              startsOn, endsOn, status, createdBy
      │
      └─ Tasks — the executable breakdown
           fields: title, notes, assigneeUserId (exactly one),
                   dueDate, dueTime, status, completedAt, createdBy, activity
```

### Roles

- **workspace_admin** — can see/manage all teams, all targets, all tasks. Receives roll-up digests on opt-in.
- **team_admin** — manages their team's targets and tasks. Receives team digest by default.
- **team_member** — sees their team's targets, edits tasks they're assigned, can comment via notes.

A user can hold different roles in different teams (team_admin of Engineering, team_member of Marketing). Workspace-admin is a workspace-level flag, independent of team membership.

### What changes vs the v1 schema

- `plans` table → **removed**. Date-window data moves onto `targets`.
- `targets` table → **kept**, adds `team_id`, `cadence`, `startsOn`, `endsOn`. Drops `plan_id`.
- `tasks` table → **new**. Holds what used to be the leaf-level execution data, plus `due_time`.
- `teams` table → **new**.
- `team_members` table → **new** (composite key `workspace_id × user_id × team_id` to scope membership per workspace).
- `target_activity` → **renamed** to `task_activity`, now hangs off Task, not Target. Target-level activity is rare and can be derived.
- `notifications` → keep all existing kinds, add `task_assigned`, `task_due_soon`, `task_overdue`, `task_completed_by_other`. Old `target_*` kinds either map onto target-level rollups or are deprecated.

### Tenant isolation

[lib/db/scoped.ts](lib/db/scoped.ts) still filters every query by `workspace_id`. New helper `teamScopedDb(workspaceId, teamId)` adds a `team_id` filter for endpoints that should not leak across teams (e.g., team digests, the team-admin task list).

### Offline / local store impact

The IndexedDB local store currently mirrors workspace data. Under v2 it mirrors **workspace data for teams the user belongs to**. Workspace-admin users mirror everything in their workspace. The mutation queue, snapshot rollback, and idempotency layer ([lib/offline/drain.ts](lib/offline/drain.ts), [lib/local/apply.ts](lib/local/apply.ts)) are unchanged in concept — they just operate on Tasks instead of v1 Targets.

---

## AI audit feature

### Two shapes

**Push (scheduled):**
- Monday 8am workspace-local time.
- One digest per team, delivered to team admins via in-app + web push + WhatsApp deep-link.
- Workspace admins receive a per-team roll-up only if they opt in (default off — avoid notification fatigue).

**Pull (on-demand):**
- Any admin opens a Team page or a Target and taps "Ask AI."
- Same data source, scoped to whatever they're viewing.
- Free-text question optional; default action is "audit this team / target."

### Non-negotiable constraints

- Reads **structured data only** (tasks, statuses, due dates, task_activity, assignees). Never free-text imagination. Every factual claim must trace back to a specific row.
- Output is **structured sections**, not vibes-prose: completed last week, in progress, blocked, owners stalled 7+ days, % toward each target.
- The value-add is **what to ask the team next**, not a recap. "Saheed hasn't moved his task in 9 days — worth a check-in" is the gold; "your team is making steady progress" is filler — banned.
- **Locale-aware.** Workspace setting controls digest language (English / French / Krio / Swahili / Portuguese to start). Don't ship English-only.
- Costs are bounded — digest generation runs once per team per week on a cron. On-demand audit is rate-limited per admin per team.

---

## Migration sequence

Rough 6–8 week plan. Internal dogfooding starts at week 3.

| Week | Work |
|------|------|
| 1–2 | Schema migration: drop `plans`, expand `targets` (team_id, cadence, dates), add `tasks`, `teams`, `team_members`. Update [lib/db/scoped.ts](lib/db/scoped.ts) for team scoping. Update [lib/zod-schemas.ts](lib/zod-schemas.ts). Rename `target_activity` → `task_activity`. No seed work — the DB is intentionally empty between deploys; real data only comes from sign-ups. |
| 3 | Teams CRUD + membership UI. Workspace admin can create teams, assign members, set team_admins. |
| 4 | Task-level assignment + dueDate + dueTime. Push notifications on assign. "My Tasks" home view (the morning check-in pattern). Carry-over UX for unfinished tasks. |
| 5–6 | AI audit — push digest first (cron + structured prompt + WhatsApp delivery). Then on-demand pull. Locale support. |
| 7 | WhatsApp share intents on every share button. Recurring task templates. |
| 8 | Polish, dogfooding feedback, internal launch within AgriConnect + Tabempa. |

---

## Out of scope for this restructure

Deferred unless a user explicitly needs them:

- Sub-tasks (Task → Subtask). Tasks are the leaf. If you need more granularity, write more tasks.
- Cross-team Targets. Use two linked Targets instead.
- Custom roles beyond workspace_admin / team_admin / team_member.
- AI free-form chat with memory. The audit is the only AI feature in v2; chat is v3 territory.
- Per-team join codes. Workspace-level join codes still apply; team assignment happens after join.

---

## Open items to revisit post-migration

- Whether to keep workspace-level Targets (a target with no owning team — used for company-wide goals). Default: yes, with `ownerTeamId` nullable for workspace admins only.
- Whether Tasks need a priority field. Default: no — due date is the priority signal.
- Whether the AI digest should also flag *positive* signals ("Mariama finished 4 tasks this week"). Default: yes, one section called "Wins."

---

## Next concrete step

Schema migration draft. Once that's reviewed and accepted, the rest of the sequence follows. Say the word and I'll write the Prisma migration + the updated [scoped.ts](lib/db/scoped.ts) as the first PR-sized chunk.
