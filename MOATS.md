# Engineering Investments & Positioning

Two engineering investments in the Pacekeep build that should become **product positioning**, not just internal infrastructure. This doc captures what they are, why they're rare, and how to lean into them.

---

## 1. Offline-first sync with snapshot rollback chains

### What it is

- IndexedDB local store mirrors workspace data. Reads come from the local store, not the server — the UI re-renders from local writes before the network ever responds.
- Mutations enqueue locally and apply optimistically ("predicted apply" — the user sees their change instantly, including a predicted activity-log entry).
- Each mutation captures a **pre-mutation snapshot** of the rows it touches.
- On conflict, the snapshot rolls back the affected row **and** any later queued mutations that referenced it are replayed on top of the restored state — instead of being silently lost or requiring a full-page refresh.
- Idempotency via `clientOpId` (UUID minted client-side, persisted server-side in `AppliedMutation`). A retried mutation returns the cached result — never double-applied.
- Drain runs at most one at a time. Network errors retry; structured `{ok:false}` errors park the mutation as a conflict.

### Code references

- [lib/local/store.ts](lib/local/store.ts), [lib/local/apply.ts](lib/local/apply.ts) — local store, snapshot capture, restore, predicted activity
- [lib/offline/drain.ts](lib/offline/drain.ts) — queue drain, retry caps, conflict handling
- [lib/offline/dispatcher.ts](lib/offline/dispatcher.ts) — server-action execution with `clientOpId`
- [lib/offline/queue.ts](lib/offline/queue.ts) — IndexedDB-backed mutation queue
- [prisma/schema.prisma:246-259](prisma/schema.prisma#L246-L259) — `AppliedMutation` idempotency table
- Recent commit `7e4e634` — "workspace-switch local wipe + snapshot rollback chains"

### Why it's rare

Most "offline-capable" apps cache reads only. A smaller set queue writes. Almost none **roll back optimistic writes on conflict and replay dependent mutations.** This is Linear / Figma / Notion-class infrastructure. Almost no small-team SaaS has it — they either go all-online or accept dropped work on conflict.

### Claude's recommendations

- **Landing-page headline material.** "Works on 2G. Works in a tunnel. Never loses your work." Record a 20-second demo: airplane mode → create three targets → mark one done → reassign an owner → turn airplane mode back on → watch it sync. That clip is more persuasive than any feature checklist.
- **Make the offline state visible in-product.** Today the offline-indicator is one banner. Surface a per-mutation `queued / syncing / synced` chip on the target card so users *see* the magic. Trust is built by visibility, not silence.
- **Use it as the wedge in sales conversations.** For West African / emerging-market teams, "we tested this on a Tecno Pop on 2G in Bo" beats any feature comparison table. Make this a public case study.
- **Ship the missing GC before you grow.** `AppliedMutation` has no TTL cron (acknowledged in [PROJECT.md](PROJECT.md) but not built). At ~50 mutations/user/day × 5 users × 100 workspaces, that's ~750k rows/month, unbounded. Add a 30-day GC cron *before* any real launch.
- **Protect the notification dedupe migration.** The partial unique indexes that prevent duplicate due-soon notifications live in raw SQL (Prisma can't model them in `schema.prisma`). A future `prisma migrate reset` will silently lose them. Add a boot-time assertion that the indexes exist.
- **Don't dilute the contract.** Resist any feature that needs strong consistency mid-mutation (e.g., real-time presence cursors, server-authoritative ordering). Those would compromise the offline-first guarantee that is the moat.

### Your recommendations

_Your notes go here._

---

## 2. Phone-first design at 390px target viewport

### What it is

- Designed for a 390px viewport (iPhone 13 / Pixel-class width) as the **primary** target, not a fallback.
- 44px minimum tap targets across all interactive elements.
- Vertical scroll only. No horizontal layouts, no responsive breakpoint flips for core flows.
- Sheets / drawers instead of modal dialogs (e.g. `components/ui/sheet.tsx` is used everywhere a desktop app would use a modal).
- Brand green `#2E7D45` reserved for primary actions only — not decoration.
- Sticky header with backdrop blur, generous spacing, no information density tricks.
- 14 deliberately-designed screen states including every empty state — no blank screens.

### Code references

- [components/current-plan/current-plan-screen.tsx](components/current-plan/current-plan-screen.tsx) — canonical screen layout
- [components/ui/sheet.tsx](components/ui/sheet.tsx) — mobile-first sheet primitive used throughout
- [components/current-plan/plan-empty-state.tsx](components/current-plan/plan-empty-state.tsx) — designed empty state pattern
- [PROJECT.md:146](PROJECT.md#L146) — "Phone-first throughout. 390px target viewport. Generous tap targets (44px min). Vertical scroll only."
- PWA install primitives: [components/install-prompt.tsx](components/install-prompt.tsx), [components/install-hint-banner.tsx](components/install-hint-banner.tsx)

### Why it's rare

Asana, Monday, ClickUp, Notion, Trello, Linear are all desktop-first with mobile bolted on. Their mobile experiences are uniformly bad — wasted scroll, hidden menus behind kebabs-of-kebabs, layouts that assume a trackpad. Pacekeep is the inverse: it would feel awkward on a 27" monitor, and that is correct, because the target user is on a phone, full stop.

### Claude's recommendations

- **Side-by-side screenshot comparisons** vs Asana / Monday / Trello on a real 6.1" phone. Lead the landing page with these. The contrast sells itself.
- **Resist the "make it work on desktop too" pressure.** When (not if) someone asks for a laptop layout — either say no, or ship a minimal centered single-column view that does not change the design philosophy. Do not add a sidebar, a multi-pane view, or a Kanban board. Those moves would dilute the wedge.
- **Make the PWA install the primary north-star metric.** Mobile-web → installed-PWA conversion is the funnel step that matters. Surface install rate per workspace in admin analytics. Optimize the install hint banner relentlessly — copy, timing, dismissibility.
- **Device-aware install copy.** Detect Android (Chrome) vs iOS (Safari) and show the right "Add to Home Screen" instructions with native-looking screenshots. Don't make users figure out the OS-specific flow themselves — most won't.
- **WhatsApp-native share intents everywhere.** Every share button (join code, target, plan summary) should resolve to a `https://wa.me/?text=...` deep-link by default on mobile. This is the single biggest growth lever in the target market and aligns with the phone-first stance.
- **Voice-note target capture is the next logical step.** A phone-first app for emerging markets where typing is the friction point should have voice input as a first-class create flow. ([PROJECT.md:154](PROJECT.md#L154) defers this — friction will warrant lifting the deferral sooner than v2.)
- **Don't add desktop-only features even if they're easy.** Bulk-select, keyboard shortcuts, drag-and-drop — these are desktop affordances. If you ship them, ship them in a way that still works one-thumb on a 390px screen.

### Your recommendations

_Your notes go here._

---

## How to use this doc

- Drop your own recommendations under each section's `Your recommendations` block.
- Treat this as positioning canon — when in doubt about whether a feature dilutes the wedge, check it against the two moats here.
- Revisit quarterly. If a moat stops being a moat (e.g. a competitor ships offline-first), the positioning needs to move.
