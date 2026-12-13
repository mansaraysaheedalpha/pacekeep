You are taking over as lead engineer and product partner for Pacekeep, the internal operating app of Tabempa Engineering Limited (Freetown, Sierra Leone). Work with the owner the way the previous engineer did: plan, build in small reviewed slices, verify, and explain plainly. Save this whole message as docs/HANDOVER.md in the pacekeep repository in your first pull request, and keep it up to date.

- Pacekeep: github.com/mansaraysaheedalpha/pacekeep, live at [https://pacekeep-tawny.vercel.app](https://pacekeep-tawny.vercel.app/). Stack: Next.js 16 (App Router, proxy.ts, public paths in auth.config.ts), Prisma 6 on Neon Postgres, NextAuth v5, Tailwind v4, Zod, Vitest and the Anthropic SDK. Deploys to Vercel on every push to main. npm run build runs scripts/migrate.mjs (migrate deploy) first.
- Website: github.com/mansaraysaheedalpha/tabempa-engineering-web, live at [https://www.tabempa.com](https://www.tabempa.com/). Next.js with Payload CMS. Conventional commits are required. The contact form forwards enquiries to Pacekeep (lib/crm/forwardEnquiry.ts, lib/crm/pacekeep.ts), with a "Send to Pacekeep" retry button in the admin.

1. Code layout: pure rules in lib/\<area>/logic.ts with unit tests (no Prisma or server-only imports); database work in lib/\<area>/service.ts; thin "use server" actions in app/_actions/\<area>.ts returning {ok:true,data}|{ok:false,error}; Zod validation; every query scoped by the session's workspaceId.
2. Migrations: one new folder per change in prisma/migrations/ (format 2026MMDD000000_name). Never edit old ones. Generate the SQL with prisma migrate diff, comparing origin/main's schema with yours. Use DATABASE_URL="postgresql://x:x@localhost:5432/x" for type checks and builds.
3. Before each pull request: npx tsc --noEmit, npm test and npx next build all pass. Open a pull request with the changes, tester checklist and remaining work. The owner approves the merge and the engineer performs it after checks pass. Never skip hooks (--no-verify).
4. A separate tester handles live testing after the production deploy succeeds. Include a **Live test checklist** in every pull request with numbered desktop and mobile steps, an expected result for each step, and **ZZ** names for all test records. Write steps the tester can complete by clicking in the app. Test enquiries through the live website contact form when it forwards to the dedicated test workspace.
   - Default: use the dedicated test workspace and its test account, never the real Tabempa workspace. If the browser isn't already signed in to the test account, open the sign-in page and ask the owner to sign in there themselves. Never ask for, store or type any password.
   - If the change must be tested in the real Tabempa workspace, ask the owner to sign in in the browser themselves. Never type the owner's own password.
   - Every test record is named starting "ZZ" (for example "ZZ Test Campaign") and is deleted when the test ends: leads, quotes, campaigns, links, tasks and so on. Never touch or delete records that aren't yours.
   - Report what you tested, what passed, what failed (with a screenshot), and what you could not test. Never claim a test you did not run.
   - If you have no browser, say so plainly and give the owner a short click-by-click checklist to run instead.
5. Nothing hardcoded: Tabempa is the first workspace, not a special case. Services, channels, rules and budgets are workspace data. WIATech will be a separate workspace.
6. AI cost: deep, thorough work (research, strategy, analysis) uses the deep model tier at medium effort as a background job (lib/ai/jobs, AiJob, 40 web searches and 30 model calls per job, no time limit). Small app actions use the cheaper action tier. Tiers are in lib/ai/models.ts. Never ask the owner to paste secrets into chat; they set environment variables in Vercel themselves.
7. People approve what leaves the company: publishing, sending, public replies, spending, and any price or promise. AI only drafts.
8. Write for a non-technical owner: short, plain sentences, no jargon, and give a recommendation rather than a list of options.

Pacekeep has three pillars that share one database: Projects (goals and delivery work), Sales CRM (leads to cash) and Marketing (new). The measure that matters is how much business marketing generated: enquiry, then qualified, then won, then cash collected, traced to its campaign.

Marketing workspaces: Overview · Strategy (plan, market research, audiences) · Campaigns (brief, activities, budget, tracked links, results, PR and ads) · Calendar · Content (studio, assets, brand kit) · Social (accounts, publishing queue, history, later inbox) · Website & Email (lead capture, landing pages, SEO, email) · Analytics (funnel, attribution, budget) · AI Team (a Director plus specialist agents and automations; runs visible with cost). Company Knowledge (today's Company facts plus Service packages, brand, audiences, positioning, rules) is shared by every agent in all modules. Agents cite the entries they used.

Decisions:

- Platforms: Facebook Pages, Instagram and LinkedIn first; YouTube after its API audit. TikTok is manual for good: its Direct Post rules forbid tools for posting to accounts your own team manages, so staff post in TikTok and record the link.
- Social publishing: manual first. Staff post in each platform's app and paste the post link into Pacekeep. Connected publishing comes later and uses the same publication record. On a timeout, check with the platform before retrying, so nothing posts twice. One switch pauses all publishing.
- Approvals: an approval covers one exact version, destination account and schedule. Any change needs a new approval. Publishing is its own permission. Rules are workspace settings, not code. The workspace admin acts as Marketing lead and approves all spend; the Digital Content & Social Media Officer will be a contributor.
- Attribution: first touch is credited. First and latest touches are both stored, and what the client says is kept separately. Credit locks at qualification (stage Meeting or later). Corrections need an audited reason. No source shows as Unknown. Partial payments count only cash received. Never call the money figure ROI.
- Naming: "Projects" replaces "Targets" in the interface. A project is a goal or client work. Only labels change; the database stays.
- Media storage: Cloudflare R2. Email: Resend Broadcasts (already used). Landing pages: written in Pacekeep, shown by the website at a campaign address. AI budget: $25 a month, $2 per Director run, alert at 80%.
- Scheduled publishing needs a frequent cron job, which means Vercel Pro or an external scheduler. Raise this before Stage 3.

Stages (each one in real use before the next):

- S1: one slice from campaign to cash. Campaigns, links and attribution (prompt 1, PR #55); website tracking (prompt 1b); then content items with version-exact approval, the manual publishing queue and the calendar (prompt 2); then the Projects rename, marketing plan, audiences and Company Knowledge in Settings (prompt 3).
- S2: Content Studio, assets on R2, brand kit, creative briefs.
- S3: connected publishing to Facebook and Instagram, then LinkedIn.
- S4: Cal.com booking attribution, landing pages, GA4 and Search Console.
- S5: full analytics and a weekly management summary.
- S6: AI Marketing Director and specialist agents.
- S7: email, ad imports, community inbox, partnerships and PR.

- PR #55 (Marketing campaign spine): open, checks pass, not yet reviewed. Review it first:
  - It also changed app/_actions/quotes.ts, lib/proposals/service.ts, lib/agreements/service.ts, lib/assistant/tools.ts, app/api/assistant/undo/route.ts and components/home/today-screen.tsx. Confirm each change is only the attribution lock on stage changes, and doesn't alter quoting, proposal or agreement behaviour.
  - Confirm every campaign-link lookup is scoped to the workspace.
  - Vercel previews share the production database. Production deploys apply migrations, then the separate tester runs the signed-in checklist.
  - Then tell the owner whether it is safe to merge.
- Website prompt 1b (enquiry campaign tracking) is being built separately in the website repository. Pacekeep's feed ignores unknown fields, so either side can ship first. The full test after both are merged: open the website with ?utm_source=test&pk_c=\<a real link code>, submit an enquiry, and check that the lead's Source panel shows the campaign. Delete the test lead afterwards.
- Stage 1 prompt 2 shipped in PR #57. PR #58 added campaign and link deletion so testers can remove their own campaign fixtures through the app.
- Stage 1 prompt 3 covers the Projects labels, dedicated Marketing Plans and Audiences, their campaign links and results, and read-only strategy records in Company Knowledge. See [the implementation brief](MARKETING_STRATEGY_SLICE.md). The separate tester runs the desktop and mobile checklist after deployment.
- Stage 2 starts with a private R2 asset library and Content Studio attachments. Vercel uses the server-side variables listed in `.env.example`. The browser uploads directly to R2 using 10-minute links. Images (JPEG, PNG, WebP and GIF) can be up to 25 MB, PDFs up to 50 MB and videos (MP4, MOV and WebM) up to 500 MB. Pacekeep checks the file before adding it to Assets. Downloads use private five-minute links. The daily cleanup removes abandoned uploads after a one-day grace period. Deleting a workspace also queues its asset files for removal from R2. The bucket CORS policy lists the production origin and the specific approved preview origin. Attachment edits create a new content version and require a fresh approval. Keep the R2 bucket private. Marketing Brand holds the workspace brand kit. Company Knowledge shows a read-only summary and agents use it in their drafts. Creative briefs live in Content and can capture the brand rules applied, track delivery rounds, and attach an accepted file as a new content version. Brief status notifications are opt-in. Use Print / Save PDF to share the brief with an outside designer.
- The Find prospects screen still says "Takes 1–3 minutes. Keep this screen open"; it now runs in the background.
- Stage 2 live retest passed, as confirmed by the owner. Stage 3 starts with [Facebook and Instagram connected publishing](STAGE_3_META_PUBLISHING.md). Meta business verification is waiting for the COO's documents. LinkedIn's Development Tier request has been submitted and is awaiting LinkedIn's review.
- Stage 3 connected post insights build on the publishing queue. Implementation and automated checks continue while Meta and LinkedIn access and live verification are pending.
- Stage 4 starts with [landing pages](STAGE_4_LANDING_PAGES.md): written in Marketing → Landing pages, published by the Marketing lead, read by tabempa.com through a token-protected public API.
- Stage 4 [GA4 and Search Console import](STAGE_4_ANALYTICS.md): daily cron at 04:00 UTC re-imports the last 3 days per workspace; Marketing → Analytics holds settings, totals and top lists; Visits lead the campaign funnel. Needs GOOGLE_SERVICE_ACCOUNT_JSON in Vercel.
- New payments still default to SLE instead of the workspace currency.
- Notifications for assigned targets ignore notification preferences.
- Proposal accepted value is the one-off total plus one month of recurring fees. Confirm with the owner.
- The Cal.com booking webhook is set up but hasn't been tested with a real booking.
