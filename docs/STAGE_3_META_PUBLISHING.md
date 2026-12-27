# Stage 3 Facebook and Instagram publishing

## Files to read

- `lib/marketing/content-service.ts`, `content-approval.ts`, and `content-version.ts` for the queue and approval rules.
- `app/marketing/content/page.tsx` and `app/_actions/marketing-content.ts` for the existing screens and commands.
- `prisma/schema.prisma` and `lib/marketing/assets` for publication records and private files.

## First pull request

Let a workspace admin connect and disconnect a Facebook Page and its linked Instagram professional account. Show only the accounts the workspace has connected. Save login credentials encrypted on the server. Bind each login attempt to the initiating admin, session and workspace, and verify authority again when Meta returns. Use a stable account record for each platform identity. A connection change can refresh credentials for the same identity. Changing the destination to another account requires a new approval.

Add **Publish** to the existing queue for an authorized publisher after the approved time arrives. Reuse the same publication record and verify the current revision, exact version, account and schedule. Honor the workspace publishing pause. Start with Facebook text posts and Instagram single JPEG posts. Show clear validation when a post needs a different format. Use a short-lived R2 link for Meta to read the approved Instagram image.

Record an attempt before calling Meta and prevent concurrent publish requests or manual completion from replacing an active attempt. Save the platform post ID before fetching its public link. If Meta may have received a request but the outcome is unknown, show that the post needs checking. Do not send the request again until the outcome is resolved. Preserve the existing manual flow for other posts.

## Verification

Cover workspace isolation, admin-only connections, the publishing permission, the pause switch, stale approvals, early publication, concurrent clicks, platform failure, and missing confirmation after a timeout. Run type-checking, all tests and the Next.js build. Add a click-only desktop and 390 px mobile checklist for the separate tester using dedicated Meta test accounts and ZZ content. Include removal of the test posts and Pacekeep records.

## Deployment configuration

Set the server-side values from `.env.example` in Vercel. Register the same HTTPS `META_CALLBACK_URL` under the Meta app's valid redirect URLs. On production use `https://pacekeep-tawny.vercel.app/api/marketing/meta/callback`. In Meta's Facebook Login for Business settings, create a user access token configuration with `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic` and `instagram_content_publish`. Use its ID as `META_LOGIN_CONFIG_ID`. Meta also requires `ads_management` and `ads_read` for Instagram publishing when the Page role was granted through Business Manager. Keep the encryption key stable across deployments. Changing it requires reconnecting existing Meta accounts. Use a dedicated Meta Page and its linked Instagram professional account for QA.

## Live test checklist

1. On desktop in the dedicated test workspace, open **Marketing → Social accounts → Connect Facebook and Instagram**. Complete the Meta sign-in opened by Pacekeep and choose the dedicated test Page. The Facebook Page and its linked Instagram account appear in Social accounts.
2. Open **Marketing → Content → New content item** and create `ZZ Facebook publishing` with text and no attachment. Plan a publication for the connected test Facebook Page with a UTC time a few minutes ahead. Open **Publishing queue → Submit for approval → Approve**. The card names the Page, shows the approved version, and waits for the approved time.
3. In **Publishing settings**, allow publishing for the test publisher and pause publishing for the workspace. Return to the queue once the approved time has arrived. The post remains unpublished and the queue shows the pause. Resume publishing, then click **Publish to Meta**. The card becomes **Published** and **View published post** opens the test Page post with the approved text. Reload the queue and confirm there is no second publish action.
4. In a 390 px mobile viewport, upload `ZZ Instagram publishing.jpg` in **Marketing → Assets**. In **Content**, create `ZZ Instagram publishing` with that JPEG and a short caption, plan it for the connected test Instagram profile, then submit and approve it. After the approved time, click **Publish to Meta**. If the image is still processing, wait one minute and click **Check Instagram image**. Expect at most one post. **View published post** opens the image and approved caption when its link is available. The forms and cards fit without sideways scrolling.
5. From each **View published post** link, use the test account's post menu to delete the ZZ post. Back in Pacekeep, delete the two ZZ content items, then the ZZ image in **Assets**. In **Social accounts**, disconnect the test destinations added in step 1 and restore the test publisher's original permission and workspace pause setting. The two items and their publication history disappear from the app and the test posts are gone from the platforms.

## Later work

Automatic posting needs a frequent scheduler. Confirm Vercel Pro or an external scheduler before enabling it. Additional media formats, account-level analytics and LinkedIn are follow-up work. Live Meta testing depends on credentials and permissions for the dedicated accounts.

## Connected post insights

Add `read_insights` and `instagram_manage_insights` to the Meta login configuration. The person connecting the Facebook Page must have its Analyze permission as well as publishing access. Existing connections need to authorize again after the configuration is updated. Pacekeep uses the Page token for Facebook and the separately encrypted user token for Instagram insights. The admin can reconnect the same account to renew access. Disconnecting clears both tokens. See [Facebook Page insights](https://developers.facebook.com/docs/graph-api/reference/insights/) and [Instagram insights](https://developers.facebook.com/documentation/instagram-platform/insights).

In the publishing queue, published posts sent through Pacekeep offer **View post insights**. Pacekeep reads totals on demand and shows the time they were checked. An unavailable metric is shown separately from a zero, and platform totals are displayed independently. Facebook documents a 100-Page-like minimum for Page Insights. Use a qualifying dedicated test Page for a live numeric check.

## LinkedIn organization publishing

LinkedIn company pages use the same connected-account record, approval checks, publishing attempt and outcome handling as Meta. An admin connects an organization in **Social accounts → Connect LinkedIn**. Only organizations where the admin's role is Administrator, Content admin or Direct sponsored content poster are offered. Posts can have up to 3,000 characters and one file: a JPEG or PNG image up to 8 MB, or an MP4 video from 75 KB to 200 MB. LinkedIn accepts videos from 3 seconds to 30 minutes long. Pacekeep uploads the file and waits up to 30 seconds for LinkedIn to process it. If an image is not ready by then, or the upload fails, nothing is posted and the publisher can try again. If a video is still processing, the queue offers **Check LinkedIn video**, which posts it once it is ready. An admin can also cancel the preparation. Reserved LinkedIn text characters are escaped so the approved copy appears exactly, and hashtags are sent as links. Several images, image descriptions, video captions and thumbnails, and LinkedIn post statistics are follow-up work.

LinkedIn access lasts 60 days and LinkedIn issues refresh tokens only to approved partners. Social accounts shows the reconnect date, and publishing stops with a reconnect message once access expires.

Configuration: request the Community Management API product for the LinkedIn app with the scopes `w_organization_social`, `r_organization_social` and `rw_organization_admin`. Register `https://pacekeep-tawny.vercel.app/api/marketing/linkedin/callback` as an authorized redirect URL and set `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` and `LINKEDIN_CALLBACK_URL` in Vercel. Tokens are encrypted with `META_TOKEN_ENCRYPTION_KEY`. Requests use LinkedIn API version `202611`. See [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api) and [Organization access control](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role).

### LinkedIn live test checklist

1. On desktop in the dedicated test workspace, open **Marketing → Social accounts → Connect LinkedIn**, sign in at LinkedIn and allow access. Choose the dedicated test company page and click **Connect selected organization**. It appears as `LinkedIn · <page name>` with a reconnect date about 60 days ahead.
2. In **Content**, create `ZZ LinkedIn publishing` with text that includes `@`, `#` and brackets. Plan it for the LinkedIn page a few minutes ahead, then submit and approve it.
3. After the approved time, click **Publish to LinkedIn**. The card becomes **Published** and **View published post** opens the post on the test page with the text exactly as approved. Reload and confirm there is no second publish action.
4. Create `ZZ LinkedIn image` with one JPEG or PNG and a hashtag, then plan, approve and publish it. The post shows the image, and the hashtag is a link.
5. Repeat step 4 with a short MP4 named `ZZ LinkedIn video`. If the queue shows **LinkedIn video processing**, wait one minute and click **Check LinkedIn video**. Expect one post, with the video playing.
6. Repeat steps 2 and 3 in a 390 px mobile viewport and check the forms fit without sideways scrolling.
7. Delete the ZZ posts on LinkedIn, delete the ZZ content items in Pacekeep, and disconnect the test LinkedIn page.
