# Stage 1, prompt 3

## Read first

- [Engineering handover](HANDOVER.md)
- `lib/company-facts.ts`, `app/_actions/company-facts.ts`, and `components/settings/company-facts-screen.tsx`
- `lib/assistant/facts.ts` and the existing Projects, Progress, and team screens

## Scope

- Use Projects in the interface for team goals and delivery work. Preserve routes, IDs, and existing data.
- Add Marketing Strategy with plan and audience entries. Use the existing workspace knowledge records and reuse customer entries as audiences.
- Present Company Knowledge in Settings with the active service packages, brand, audiences, positioning, and rules. Keep the existing editor and workspace admin permissions.
- Share workspace entries and their references with the existing AI tools. Cite internal references when used in internal answers.

## Verification

Cover the strategy categories, shared references, and existing company entry compatibility. Run the TypeScript check, tests and production build. The click-only tester checklist covers desktop and mobile, uses the dedicated test workspace, and cleans up its own ZZ entries.

## Out of scope

Research workflows, connected publishing, media assets, and marketing automations.
