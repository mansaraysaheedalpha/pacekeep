# Stage 4: Google Analytics 4 and Search Console import

Pacekeep imports website visits (GA4) and Google search results (Search Console) every morning. You see them in **Marketing → Analytics**, and campaign visits appear as **Visits** at the top of the campaign funnel.

## How it works

- Every day at 04:00 UTC, Pacekeep re-imports the last 3 complete days for each workspace that has IDs saved. Both Google products settle late (Search Console runs 2–3 days behind), so recent days are replaced as they firm up.
- Re-importing a day replaces that day's rows, so nothing is counted twice.
- Pacekeep keeps the busiest 2,000 rows per day for each source (GA4 by sessions, Search Console by clicks). Very small traffic beyond that is dropped.
- Visits are credited to a campaign when GA4's campaign, source and medium match one of the campaign's tracked links (`utm_campaign`, `utm_source`, `utm_medium`, ignoring capitals). If only the campaign name matches and it belongs to one campaign, that campaign is credited. Everything else is **Unattributed**, listed by source.
- Google access: the admin clicks **Connect Google** once and signs in with the Google account that owns the GA4 property and Search Console site, approving read-only access. Pacekeep stores only the refresh token, encrypted. Each workspace saves its own GA4 property and Search Console property.
- Search Console imports only finished ("final") data.

## One-time setup in Google Cloud (about 10 minutes)

1. Open https://console.cloud.google.com with the company Google account and pick the project to use (for Tabempa: **My First Project** under info-org).
2. **APIs & Services → Library**: enable **Google Analytics Data API** and **Google Search Console API**.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform): app name `Pacekeep`, support email the company address, audience **External**. Under **Audience → Test users**, add the company Google account.
4. **Data access**: add the scopes `.../auth/analytics.readonly` and `.../auth/webmasters.readonly`.
5. **Clients → Create client**: type **Web application**, name `Pacekeep`. Under **Authorized redirect URIs** add `https://<pacekeep-domain>/api/marketing/google/callback`. Click **Create** and keep the client ID and secret private.

While the app is in **Testing**, Google expires the sign-in after 7 days, and Pacekeep shows "Google access has expired… Connect Google again". To stop that, click **Publish app** on the Audience page. Google may ask for a verification review because Analytics is a sensitive scope; until it is done the consent screen shows an "unverified app" warning, which the company account can accept.

## Add the client to Vercel

1. Pacekeep project in Vercel → **Settings → Environment Variables**, Production, marked **Sensitive**:
   - `GOOGLE_OAUTH_CLIENT_ID`
   - `GOOGLE_OAUTH_CLIENT_SECRET`
   - `GOOGLE_OAUTH_CALLBACK_URL` = the exact redirect URI from step 5.
2. `META_TOKEN_ENCRYPTION_KEY` (already used by Meta and LinkedIn) and `CRON_SECRET` must also be set.
3. Redeploy.

## Connect and enter the IDs in Pacekeep

1. Sign in as the workspace admin and open **Marketing → Analytics**.
2. Click **Connect Google**, sign in with the account that owns GA4 and Search Console, tick both permissions and click **Continue**. Expected: "Google connected."
3. Enter the **GA4 property ID** (digits, from GA4 Admin → Property details; not the `G-…` ID) and the **Search Console property** (`sc-domain:example.com` or a full address ending in `/`), then click **Save**.
4. Click **Test connection**. Both lines should say "connected".
5. Click **Backfill last 30 days** once.

**Disconnect** removes the stored sign-in. To revoke it on Google's side as well, open https://myaccount.google.com/connections.

### Fallback: service account

If a workspace has not connected Google and `GOOGLE_SERVICE_ACCOUNT_JSON` holds a service account key, Pacekeep uses that instead. The service account email must be added as a Viewer in GA4 and as a user in Search Console. (Some Google accounts refuse service account emails with "This email doesn't match a Google Account"; use Connect Google then.)

## Live test checklist (click-only)

Use the dedicated test workspace where possible. Name any test campaign starting **ZZ** and delete it afterwards.

Desktop:

1. Open Marketing → Analytics as a member (not admin). Expected: the settings card is read-only and says only the admin can change it.
2. As admin, enter `G-ABC` as the GA4 property ID and click Save. Expected: an error explaining the property ID is a number.
3. Enter `https://www.tabempa.com` (no final slash) as the Search Console property and click Save. Expected: an error asking for an address ending in `/`.
4. Enter the real GA4 property ID and Search Console property and click Save. Expected: "Saved."
5. Click Test connection. Expected (after Connect Google): "GA4: connected." and "Search Console: connected."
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
