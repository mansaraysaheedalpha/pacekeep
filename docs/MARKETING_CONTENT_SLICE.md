# Stage 1, prompt 2

## Read first

- [Handover](HANDOVER.md) for publishing, approvals, tenancy and testing.
- `prisma/schema.prisma`, `lib/marketing/service.ts`, and `app/_actions/marketing.ts` for the campaign and workspace boundaries.
- `app/marketing/page.tsx` and `app/marketing/campaigns/[id]/page.tsx` for the existing Marketing screens.

## Build

1. Add workspace-scoped content items with immutable versions and an optional campaign link. Contributors draft and submit versions. Workspace admins approve or decline.
2. Add a publication record for each destination account and scheduled time. Approve one exact version, account and schedule. Invalidate the current approval when any of the three changes and retain approval history.
3. Add the manual publishing queue. Staff publish in the platform's app. A user with publishing permission records the public HTTPS post link in Pacekeep. Require current approval, enforce the workspace pause switch, and make retries safe.
4. Show the same publication records on the Marketing calendar. Label the display timezone. Edits to a schedule follow the same approval rules whether they come from the calendar or the queue.

## Verification

Cover separate changes to version, account and schedule, permission and workspace boundaries, publishing while paused, retry safety, and consistent calendar and queue results. Add one migration, generate the SQL against `origin/main`, and verify it with Prisma. Run the type check, test suite and production build.

## Out of scope

Connected publishing, social APIs, scheduled posting, media storage, AI and analytics.
