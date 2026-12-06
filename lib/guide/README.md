# Guide (onboarding tutor)

The Guide teaches new people how to use Pacekeep, one small topic at a time.

- `topics.ts`: the curriculum manifest (id, title, tool, summary, prerequisites), in teaching order.
- `knowledge/*.ts`: the teaching text for each topic, one file per area, keyed by topic id. Written from the real screens; use the words on screen and "Sales → Find prospects" style paths.
- `logic.ts`: pure helpers (ordering, next topic, progress %). Tested in `tests/guide.test.ts`.
- `app/api/guide/route.ts`: the tutor. It sees the manifest and loads topic text with the `read_topic` tool; `mark_topic_done` records progress.

## Adding a tool or topic

1. Write the text in a knowledge file (new file for a new tool, then add it to `knowledge/index.ts`).
2. Add a manifest entry in `topics.ts` with its prerequisites.
3. Run `npm test` (a test checks every topic has text and every prerequisite exists).

A topic can be hidden with `placeholder: true` (listed but not taught or counted) until its feature is on main; drop the flag when it ships. Never rename a topic id: progress rows reference it (`invoices-clients` is now the "Invoices and payments" topic).
