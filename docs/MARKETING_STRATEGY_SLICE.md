# Stage 1, prompt 3

## Read first

- [Engineering handover](HANDOVER.md)
- `lib/company-facts.ts`, `app/_actions/company-facts.ts`, and `components/settings/company-facts-screen.tsx`
- `lib/assistant/facts.ts` and the existing Projects, Progress, and team screens

## Scope

- Use Projects in the interface for team goals and delivery work. Preserve routes, IDs, and existing data.
- Add workspace-scoped Marketing Plans and Audiences with dedicated forms. Plans link to projects and campaigns, and campaigns can link to multiple audiences.
- Use the existing campaign funnel for plan results and keep cash grouped by currency. Archiving preserves campaign links. Deleting a plan or audience unlinks it from campaigns.
- Present Company Knowledge in Settings with service packages, brand, positioning, rules, and read-only views of plans and audiences. Keep existing customer facts in the Company Knowledge editor. Admins manage strategy records in Marketing.
- Share workspace entries and their references with the existing AI tools. Cite internal references when used in internal answers.

## Verification

Cover permissions, tenant isolation, linking, archiving, deletion, and currency totals. Generate the additive migration against `origin/main` and run the TypeScript check, tests and production build. The click-only tester checklist covers desktop and mobile and cleans up ZZ test records.

## Out of scope

Research workflows, connected publishing, media assets, and marketing automations.
