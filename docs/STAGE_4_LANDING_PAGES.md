# Stage 4 landing pages

Landing pages are written in Pacekeep under **Marketing → Landing pages** and shown by tabempa.com at `https://www.tabempa.com/lp/{slug}`. The website reads them from Pacekeep's public API. The website and Pacekeep share one contract, summarised under **Public API** below.

## How it works

- Any member can create a draft and edit their own drafts. The workspace admin (Marketing lead) can edit every draft.
- A page has a browser title (70 characters), search description (160), headline (120), introduction (600), up to 8 sections (heading 120, text 2000), a button label (40) and a button link (a site path such as `/contact`, 200 characters).
- Only the Marketing lead can **Publish** or **Unpublish**. Publishing copies the draft into a separate published copy. The website only ever sees that copy, so draft edits reach the site only after the page is published again. The page shows "Draft has unpublished changes" until then.
- When a page has a campaign, publishing stores the code of the campaign's first tracked link (`pk_c`). The website uses it for first-touch attribution. A campaign page can't be published until its campaign has a tracked link.
- Members can delete their own unpublished drafts. Only the Marketing lead can delete a published page, which also removes it from the website.

Files: `lib/marketing/landing/logic.ts` (rules), `lib/marketing/landing/service.ts` (database), `app/_actions/marketing-landing-pages.ts`, `app/marketing/landing-pages/page.tsx`, `app/api/public/landing-pages/[slug]/route.ts`. The API path is public in `auth.config.ts`; the route checks the token itself.

## Public API

`GET /api/public/landing-pages/{slug}` with `Authorization: Bearer <LANDING_PAGES_API_TOKEN>`. A missing or wrong token returns 401 `{"error":"unauthorized"}`. A bad slug, a draft-only page, a page in another workspace, or a missing env var returns 404 `{"error":"not_found"}`. A published page returns slug, title, description, headline, intro, sections, cta, campaignCode and publishedAt with `Cache-Control: no-store`.

## Vercel configuration

1. Generate a long random token once: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
2. In the **Pacekeep** Vercel project, Settings → Environment Variables, add for Production (and Preview if wanted):
   - `LANDING_PAGES_API_TOKEN` = the token.
   - `LANDING_PAGES_WORKSPACE_ID` = the id of the workspace whose pages the website shows. For the live test, use the dedicated test workspace id first; switch it to the Tabempa workspace id after the test passes.
3. In the **website** Vercel project, add the same `LANDING_PAGES_API_TOKEN` and, if needed, `PACEKEEP_API_URL` (default `https://pacekeep-tawny.vercel.app`).
4. Redeploy both projects so the new values apply. If either Pacekeep value is missing, every page answers "not found".

## Live test checklist

Use the dedicated test workspace, signed in as its admin. Every test record starts with **ZZ**.

1. Desktop: open **Marketing**. A **Landing pages** link sits next to Assets. Click it. The Landing pages screen opens.
2. In **Marketing → Campaigns**, create `ZZ LP Campaign` and add a tracked link `ZZ LP link` to it. Return to **Landing pages**.
3. Open **New landing page**. Enter slug `zz-lp-test`, title `ZZ LP title`, description `ZZ LP description`, headline `ZZ LP headline`, intro `ZZ intro`, and choose `ZZ LP Campaign`. Click **Add section** three times and fill in `ZZ One`, `ZZ Two`, `ZZ Three` with short text. Click **Create draft**. Expected: "Saved." and the page appears as "Draft · not published".
4. Try the button link `//evil.com` in **Edit draft** and save. Expected: an error asking for a site path. Put back `/contact`.
5. In **Edit draft**, click **Move up** on `ZZ Three` twice, then **Remove section** on `ZZ Two`. Save. Expected: reopening the editor shows `ZZ Three`, then `ZZ One`.
6. Click **Publish**. Expected: "Published … by <you>", and the public address `https://www.tabempa.com/lp/zz-lp-test`. No "unpublished changes" note.
7. Open the public address in a new tab (once the website PR is live and the test workspace id is configured). Expected: the ZZ headline, intro, two sections in the new order and the button to /contact.
8. Back in Pacekeep, change the headline to `ZZ LP headline edited` and save. Expected: "Draft has unpublished changes". Reload the website page. Expected: it still shows `ZZ LP headline`.
9. Click **Publish changes**. Expected: the note disappears; after up to 5 minutes the website shows the edited headline.
10. Click **Unpublish**. Expected: status returns to "Draft · not published"; after up to 5 minutes the website address shows its not-found page.
11. Ask a non-admin test member to sign in (owner signs in, never type passwords). As the member, open **Landing pages**. Expected: no Publish or Unpublish buttons; they can create `ZZ LP member` and edit only their own draft.
12. Mobile (390 px wide): repeat steps 3, 5 and 6 with slug `zz-lp-mobile`. Expected: all fields, section buttons and the public address fit with no sideways scrolling.
13. Cleanup: for each ZZ page, open **Delete landing page**, tick the confirmation and click **Delete page**. Expected: the page disappears. Delete `ZZ LP Campaign` and its link in **Campaigns**. If you changed `LANDING_PAGES_WORKSPACE_ID` for the test, set it back to the Tabempa workspace id and redeploy.

## Later work

- A preview of the draft as the website will show it.
- Choosing a specific tracked link when a campaign has several (today the first link is used).

## Cal.com bookings carry the campaign

The website's "Book a call" link adds the visitor's stored first touch as `metadata[pkCode]`, `metadata[utmSource]`, `metadata[utmMedium]`, `metadata[utmCampaign]`, `metadata[utmContent]`, `metadata[utmTerm]` and `metadata[landingUrl]`. Cal.com saves these on the booking and sends them to `/api/inbound/cal-booking` as `payload.metadata` (see https://cal.com/help/embedding/prefill-booking-form-embed).

- Each value is checked on its own, with the same limits as website enquiries. A bad value is dropped; the booking is still saved.
- A new booking records a "Booking" touch through the same code website enquiries use. A new lead gets it as its first touch and campaign. An existing lead keeps its first touch; only its latest touch moves.
- Reschedules and cancellations add no touch. The same webhook sent twice still makes one lead and one touch.
- The lead shows its campaign in the CRM in the same place as website leads.
- Campaign results and the Analytics funnel show a separate "Bookings" figure next to "Enquiries". Tracked links count both as responses.

### Live test checklist (click only)

1. Open a tracked campaign link to the website (one with a `pk_c` code), then click "Book a call".
2. Check the Cal.com page address contains `metadata[pkCode]=...`.
3. Book a slot as "ZZ Booking Test" with a ZZ test email you control.
4. In Pacekeep, open Sales, find the lead "ZZ Booking Test" and check its source shows "Booking" and the campaign.
5. Clean up: cancel the booking from the Cal.com confirmation email or Cal.com Bookings, then delete the ZZ Booking Test lead in Pacekeep.
