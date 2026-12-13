# Stage 4: Google Analytics 4 and Search Console import

Pacekeep imports website visits (GA4) and Google search results (Search Console) every morning. You see them in **Marketing → Analytics**, and campaign visits appear as **Visits** at the top of the campaign funnel.

## How it works

- Every day at 04:00 UTC, Pacekeep re-imports the last 3 complete days for each workspace that has IDs saved. Both Google products settle late (Search Console runs 2–3 days behind), so recent days are replaced as they firm up.
- Re-importing a day replaces that day's rows, so nothing is counted twice.
- Pacekeep keeps the busiest 2,000 rows per day for each source (GA4 by sessions, Search Console by clicks). Very small traffic beyond that is dropped.
- Visits are credited to a campaign when GA4's campaign, source and medium match one of the campaign's tracked links (`utm_campaign`, `utm_source`, `utm_medium`, ignoring capitals). If only the campaign name matches and it belongs to one campaign, that campaign is credited. Everything else is **Unattributed**, listed by source.
- Google access uses one Google "service account" for all workspaces. Each workspace saves its own GA4 property and Search Console property.
- Search Console imports only finished ("final") data.

## One-time setup in Google (about 15 minutes)

1. Open https://console.cloud.google.com and sign in with the company Google account.
2. At the top, click the project picker → **New project**. Name it `Pacekeep` and click **Create**. Make sure it is selected.
3. Go to **APIs & Services → Library**. Search for **Google Analytics Data API**, open it and click **Enable**. Go back, search for **Google Search Console API**, open it and click **Enable**.
4. Go to **IAM & Admin → Service accounts → Create service account**. Name it `pacekeep-analytics`, click **Create and continue**, skip the optional role and user steps, and click **Done**.
5. Click the new service account. Copy its email (it ends in `.iam.gserviceaccount.com`).
6. Open the **Keys** tab → **Add key → Create new key → JSON → Create**. A file downloads. Treat it like a password: don't email it, don't paste it into chat, don't commit it.
7. GA4: open https://analytics.google.com → **Admin** (gear) → **Property access management** → **+** → **Add users**. Paste the service account email, choose role **Viewer**, untick "Notify new users", click **Add**.
8. Still in GA4 Admin, open **Property details** and copy the **Property ID** (digits only, for example `123456789`). This is not the `G-…` measurement ID.
9. Search Console: open https://search.google.com/search-console, pick the website property → **Settings → Users and permissions → Add user**. Paste the service account email, permission **Restricted** (read-only is enough), click **Add**.
10. Note the property name exactly as Search Console shows it: a Domain property is written `sc-domain:tabempa.com`; a URL-prefix property is the full address with a final slash, for example `https://www.tabempa.com/`.

## Add the key to Vercel

1. Open the Pacekeep project in Vercel → **Settings → Environment Variables**.
2. Key: `GOOGLE_SERVICE_ACCOUNT_JSON`. Value: open the downloaded JSON file in Notepad, select all, copy, paste. Environment: **Production**. Mark it **Sensitive**. Save.
3. Make sure `CRON_SECRET` is also set (the daily jobs already use it).
4. Redeploy (Vercel only reads new variables on a new deploy). Then delete the downloaded JSON file from your computer.

## Enter the IDs in Pacekeep

1. Sign in as the workspace admin and open **Marketing → Analytics**.
2. In **Google Analytics and Search Console**, check that the service account email is shown. If it says Google access is not set up, the Vercel variable is missing or the deploy hasn't finished.
3. Enter the **GA4 property ID** and the **Search Console property**, then click **Save**.
4. Click **Test connection**. Both lines should say "connected". A 403 means the service account was not added in step 7 or 9 above.
5. Click **Backfill last 30 days** once. After that the daily import keeps things up to date.

## Live test checklist (click-only)

Use the dedicated test workspace where possible. Name any test campaign starting **ZZ** and delete it afterwards.

Desktop:

1. Open Marketing → Analytics as a member (not admin). Expected: the settings card is read-only and says only the admin can change it.
2. As admin, enter `G-ABC` as the GA4 property ID and click Save. Expected: an error explaining the property ID is a number.
3. Enter `https://www.tabempa.com` (no final slash) as the Search Console property and click Save. Expected: an error asking for an address ending in `/`.
4. Enter the real GA4 property ID and Search Console property and click Save. Expected: "Saved."
5. Click Test connection. Expected: "GA4: connected." and "Search Console: connected."
6. Click Backfill last 30 days. Expected: "Imported 30 days." and "Last import" shows today's time.
7. Expected: Totals, Top sources, Unattributed by source, Top landing pages, Top search queries and Top search pages show numbers.
8. Click Last 7 days, Last 28 days, Last 90 days. Expected: totals change and the chosen button is highlighted.
9. Open Marketing. Expected: the funnel table starts with a Visits column; Unknown shows the visits not matched to a campaign.
10. Create campaign "ZZ Analytics Test" with a tracked link whose utm values match a campaign already in GA4 (or open an existing campaign with tracked links). Open its Results tab. Expected: Visits appears before Enquiries. Delete the ZZ campaign afterwards.
11. Next morning after 04:00 UTC, reopen Analytics. Expected: "Last import" shows that morning and no error.

Mobile (390 px wide):

12. Open Marketing → Analytics. Expected: no sideways page scroll; tables scroll inside their cards; the three range buttons wrap neatly.
13. Open the settings card. Expected: the service account email wraps and the buttons are easy to tap.

## Official references

- GA4 Data API `runReport`: https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport
- GA4 response and date formats: https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/RunReportResponse and https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/DateRange
- GA4 dimensions and metrics: https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema
- Search Console `searchAnalytics.query`: https://developers.google.com/webmaster-tools/v1/searchanalytics/query
- Service account JWT flow: https://developers.google.com/identity/protocols/oauth2/service-account
