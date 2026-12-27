import { ContentDraftAssistant } from "@/components/marketing/content-draft-assistant";
import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { matchesApprovedTarget } from "@/lib/marketing/content-approval";
import { contentWorkspaceView } from "@/lib/marketing/content-service";
import { metaDestination, metaDestinationPrefix } from "@/lib/marketing/meta/accounts";
import { ContentForm } from "@/components/marketing/content-form";
import { MetaPostInsights } from "@/components/marketing/meta-post-insights";
import { card, field, primary, textLink } from "@/components/marketing/styles";

export const maxDuration = 300; // Publishing uploads the image or video to LinkedIn and waits for it to be processed.

type View = Awaited<ReturnType<typeof contentWorkspaceView>>;
type Publication = View["publications"][number];
const tabs = { content: "Content", queue: "Publishing queue", calendar: "Calendar", settings: "Publishing settings" } as const;
const dateField = (value: Date) => value.toISOString().slice(0, 16);
const dateLabel = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function Hidden({ values }: { values: Record<string, string | number> }) {
  return Object.entries(values).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
}

function ContentFields({ item, campaigns, assets }: {
  item?: View["content"][number]; campaigns: View["campaigns"]; assets: View["assets"];
}) {
  const latest = item?.versions[0];
  return (
    <ContentForm>
      <Hidden values={{ kind: "save", contentId: item?.id ?? "" }} />
      <label className="block">Title<input className={field} name="title" required maxLength={160} defaultValue={latest?.title} /></label>
      <label className="block">Content<textarea className={field} name="body" rows={5} required maxLength={10000} defaultValue={latest?.body} /></label>
      <label className="block">Campaign
        <select className={field} name="campaignId" defaultValue={item?.campaignId ?? ""}>
          <option value="">No campaign</option>
          {campaigns.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <fieldset className="min-w-0">
        <legend>Assets on this version</legend>
        {assets.length === 0 && <p className="text-sm text-gray-600">No assets available. <Link className={textLink} href="/marketing/assets">Open Assets</Link></p>}
        {assets.map((asset) => (
          <label className="mt-1 flex items-center gap-2 wrap-anywhere" key={asset.id}>
            <input type="checkbox" name="assetIds" value={asset.id} defaultChecked={latest?.assets.some((link) => link.asset.id === asset.id)} />
            {asset.name}
          </label>
        ))}
      </fieldset>
      <button className={primary}>{item ? "Save version" : "Create draft"}</button>
    </ContentForm>
  );
}

function VersionAssets({ assets }: { assets: { asset: { id: string; name: string } }[] }) {
  if (assets.length === 0) return null;
  return (
    <ul className="space-y-1 text-sm">
      {assets.map(({ asset }) => <li key={asset.id}><a className={textLink} href={`/api/marketing/assets/${asset.id}`}>{asset.name}</a></li>)}
    </ul>
  );
}

function destinationLabel(value: string, accounts: View["metaAccounts"]) {
  const account = accounts.find(({ id }) => metaDestination(id) === value);
  if (account) return `${{ facebook: "Facebook", instagram: "Instagram", linkedin: "LinkedIn" }[account.platform]} · ${account.label}`;
  return value.startsWith(metaDestinationPrefix) ? "Connected account unavailable" : value;
}

function PlanFields({ contentId, publication, accounts }: {
  contentId: string; publication?: Publication; accounts: View["metaAccounts"];
}) {
  const destination = publication?.destinationAccountId ?? "";
  const connectedId = destination.startsWith(metaDestinationPrefix) ? destination.slice(metaDestinationPrefix.length) : "";
  return (
    <ContentForm>
      <Hidden values={{ kind: "plan", contentId, publicationId: publication?.id ?? "" }} />
      <label className="block">Connected account
        <select className={field} name="connectedAccountId" defaultValue={connectedId}>
          <option value="">Manual publication</option>
          {accounts.filter(({ connected, id }) => connected || id === connectedId).map(({ id }) => (
            <option key={id} value={id}>{destinationLabel(metaDestination(id), accounts)}</option>
          ))}
        </select>
      </label>
      <label className="block">Manual destination
        <input className={field} name="destinationAccountId" placeholder="Platform and account name" maxLength={160} defaultValue={connectedId ? "" : destination} />
      </label>
      <label className="block">Scheduled date and time (UTC)
        <input className={field} name="scheduledAt" type="datetime-local" required defaultValue={publication && dateField(publication.scheduledAt)} />
      </label>
      <button className={primary}>{publication ? "Save schedule" : "Add publication"}</button>
    </ContentForm>
  );
}

function PublicationCard({ publication: p, versionNumbers, canEdit, admin, canPublish, paused, accounts }: {
  publication: Publication; versionNumbers: Map<string, number>;
  canEdit: boolean; admin: boolean; canPublish: boolean; paused: boolean;
  accounts: View["metaAccounts"];
}) {
  const decision = p.decisions.find((item) => item.revision === p.revision);
  const approved = !!decision?.approved && matchesApprovedTarget(decision, p);
  const awaitingReview = p.submitted && !decision;
  const connected = p.destinationAccountId.startsWith(metaDestinationPrefix);
  const account = accounts.find(({ id }) => metaDestination(id) === p.destinationAccountId);
  const preparing = account?.platform === "linkedin" ? "LinkedIn video" : "Instagram image";
  const status = p.metaAttempt?.remotePostId && !p.publishedUrl ? "Published · Link pending" : p.publishedAt ? "Published"
    : p.metaAttempt?.canResumePreparation ? `${preparing} processing`
    : p.metaAttempt ? "Check destination" : approved ? "Approved" : awaitingReview ? "Awaiting approval" : decision ? "Declined" : "Needs submission";
  return (
    <article className={`${card} min-w-0 space-y-3 wrap-anywhere`}>
      <header>
        <h2 className="font-semibold">{p.version.title}</h2>
        <p className="text-sm text-gray-600">{destinationLabel(p.destinationAccountId, accounts)} · {dateLabel.format(p.scheduledAt)} UTC</p>
        <p className="text-sm font-medium">{status} · Version {p.version.number}</p>
      </header>
      <div className="whitespace-pre-wrap text-sm">{p.version.body}</div>
      <VersionAssets assets={p.version.assets} />
      {p.publishedAt && p.publishedUrl && (
        <p className="text-sm"><a className={textLink} href={p.publishedUrl} target="_blank" rel="noreferrer">View published post</a> · {dateLabel.format(p.publishedAt)} UTC</p>
      )}
      {p.publishedAt && !p.publishedUrl && p.metaAttempt?.remotePostId && canPublish && !paused && account?.connected && (
        <ContentForm>
          <Hidden values={{ kind: "publishMeta", publicationId: p.id, revision: p.revision }} />
          <button className={primary}>Refresh post link</button>
        </ContentForm>
      )}
      {connected && account?.platform !== "linkedin" && p.publishedAt && p.metaAttempt?.remotePostId && <MetaPostInsights publicationId={p.id} />}
      {admin && !p.publishedAt && p.metaAttempt && !p.metaAttempt.remotePostId && !p.metaAttempt.canResumePreparation
        && Date.now() - p.metaAttempt.startedAt.getTime() >= 600_000 && (
          <ContentForm>
            <Hidden values={{ kind: "resolveMeta", publicationId: p.id, revision: p.revision }} />
            <label className="block">What did you find on the approved account?
              <select className={field} name="resolution" required defaultValue="">
                <option value="" disabled>Choose an outcome</option>
                <option value="found">The post is there</option>
                <option value="absent">The post is absent. Require new approval.</option>
              </select>
            </label>
            <label className="block">Public link if the post is there<input className={field} type="url" name="url" /></label>
            <label className="block"><input type="checkbox" name="confirm" value="yes" required /> I checked the approved account for this post.</label>
            <button className={primary}>Record checked outcome</button>
          </ContentForm>
      )}
      {admin && !p.publishedAt && p.metaAttempt?.canResumePreparation && (
        <details>
          <summary className="cursor-pointer font-medium">Cancel {preparing} preparation</summary>
          <ContentForm>
            <Hidden values={{ kind: "resolveMeta", publicationId: p.id, revision: p.revision, resolution: "cancelPreparation", url: "" }} />
            <label className="block"><input type="checkbox" name="confirm" value="yes" required /> Cancel this preparation and require a new approval.</label>
            <button className={primary}>Cancel preparation</button>
          </ContentForm>
        </details>
      )}
      {canEdit && !p.publishedAt && !p.metaAttempt && (
        <>
          <details>
            <summary className="cursor-pointer font-medium">Edit account or schedule</summary>
            <PlanFields key={p.revision} contentId={p.contentId} publication={p} accounts={accounts} />
          </details>
          {!approved && !awaitingReview && (
            <ContentForm>
              <Hidden values={{ kind: "submit", publicationId: p.id }} />
              <button className={primary}>Submit for approval</button>
            </ContentForm>
          )}
        </>
      )}
      {admin && awaitingReview && (
        <ContentForm>
          <Hidden values={{ kind: "decide", publicationId: p.id, revision: p.revision }} />
          <div className="flex flex-wrap gap-2">
            <button className={primary} name="decision" value="approve">Approve</button>
            <button className="rounded-lg border px-3 py-2 text-sm font-medium" name="decision" value="decline">Decline</button>
          </div>
        </ContentForm>
      )}
      {approved && canPublish && !p.publishedAt && (
        paused ? <p className="text-sm text-gray-600">Publishing is paused.</p> : connected ? (
          p.metaAttempt && !p.metaAttempt.remotePostId && !p.metaAttempt.canResumePreparation ? <p className="text-sm">Check the destination for this post before taking any further action.</p>
            : !account?.connected ? <p className="text-sm">Reconnect this account in Social accounts.</p>
            : p.scheduledAt > new Date() ? <p className="text-sm">Publishing opens at the approved time.</p> : (
              <ContentForm>
                <Hidden values={{ kind: "publishMeta", publicationId: p.id, revision: p.revision }} />
                <button className={primary}>{p.metaAttempt?.canResumePreparation ? `Check ${preparing}`
                  : p.metaAttempt ? "Refresh post link" : account?.platform === "linkedin" ? "Publish to LinkedIn" : "Publish to Meta"}</button>
              </ContentForm>
            )
        ) : (
          <ContentForm>
            <Hidden values={{ kind: "record", publicationId: p.id, revision: p.revision }} />
            <label className="block">Public post link<input className={field} type="url" name="url" required /></label>
            <button className={primary}>Record published post</button>
          </ContentForm>
        )
      )}
      {p.decisions.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">Approval history</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {p.decisions.map((entry) => (
              <li key={entry.id}>{entry.approved ? "Approved" : "Declined"} on {dateLabel.format(entry.decidedAt)} UTC · Version {versionNumbers.get(entry.versionId)} · {destinationLabel(entry.destinationAccountId, accounts)} · Scheduled {dateLabel.format(entry.scheduledAt)} UTC</li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

export default async function MarketingContentPage({ searchParams }: {
  searchParams: Promise<{ tab?: string; month?: string }>;
}) {
  const session = await getCurrentSession();
  const admin = session.role === "admin";
  const { tab, month } = await searchParams;
  const active = tab === "queue" || tab === "calendar" || (tab === "settings" && admin) ? tab : "content";
  const view = await contentWorkspaceView(session);
  const owned = new Set(view.content.filter((item) => item.authorId === session.userId).map((item) => item.id));
  const selectedMonth = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : new Date().toISOString().slice(0, 7);
  const monthDate = new Date(selectedMonth + "-01T00:00:00Z");
  const monthLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(monthDate);
  const versionNumbers = new Map(view.content.flatMap((item) => item.versions.map((version) => [version.id, version.number] as const)));
  const days = new Map<string, Publication[]>();
  for (const publication of view.publications) {
    const day = publication.scheduledAt.toISOString().slice(0, 10);
    if (!day.startsWith(selectedMonth)) continue;
    const scheduled = days.get(day);
    if (scheduled) scheduled.push(publication);
    else days.set(day, [publication]);
  }
  const monthLink = (offset: number) => {
    const target = new Date(monthDate);
    target.setUTCMonth(target.getUTCMonth() + offset);
    return `/marketing/content?tab=calendar&month=${target.toISOString().slice(0, 7)}`;
  };
  const publicationCard = (p: Publication) => <PublicationCard key={p.id} publication={p} versionNumbers={versionNumbers} canEdit={admin || owned.has(p.contentId)} admin={admin} canPublish={view.canPublish} paused={view.paused} accounts={view.metaAccounts} />;

  return (
    <main id="main" className="mx-auto min-h-screen w-full min-w-0 max-w-screen-sm space-y-4 bg-gray-50 px-5 py-6">
      <Link className={textLink} href="/marketing">← Marketing</Link>
      <h1 className="text-2xl font-semibold">{tabs[active]}</h1>
      <nav aria-label="Content tools" className="flex flex-wrap gap-4 border-b pb-3">
        <Link href="/marketing/content/briefs" className={textLink}>Creative briefs</Link>
        <Link href="/marketing/social" className={textLink}>Social accounts</Link>
        {Object.entries(tabs).filter(([key]) => key !== "settings" || admin).map(([key, label]) => (
          <Link key={key} className={textLink} href={`/marketing/content?tab=${key}`} aria-current={key === active ? "page" : undefined}>{label}</Link>
        ))}
      </nav>

      {active === "content" && admin && <ContentDraftAssistant />}
      {active === "content" && (
        <>
          <details className={card}>
            <summary className="cursor-pointer font-semibold">New content item</summary>
            <ContentFields campaigns={view.campaigns} assets={view.assets} />
          </details>
          {view.content.length === 0 && <p className="text-sm text-gray-600">No content items yet.</p>}
          {view.content.map((item) => {
            const version = item.versions[0];
            const canEdit = admin || owned.has(item.id);
            return (
              <section key={item.id} className={`${card} space-y-3 wrap-anywhere`}>
                <h2 className="font-semibold">{version.title}</h2>
                <p className="text-sm text-gray-600">Version {version.number}</p>
                <p className="whitespace-pre-wrap text-sm">{version.body}</p>
                <VersionAssets assets={version.assets} />
                {canEdit && (
                  <>
                    <details><summary className="cursor-pointer font-medium">Edit content</summary><ContentFields key={version.id} item={item} campaigns={view.campaigns} assets={view.assets} /></details>
                    <details><summary className="cursor-pointer font-medium">Plan a publication</summary><PlanFields contentId={item.id} accounts={view.metaAccounts} /></details>
                  </>
                )}
                {item.versions.length > 1 && (
                  <details><summary className="cursor-pointer font-medium">Version history</summary>
                    <ul className="mt-2 space-y-2 text-sm">{item.versions.map((saved) => (
                      <li key={saved.id}><strong>Version {saved.number} · {saved.title}</strong><p className="whitespace-pre-wrap">{saved.body}</p><VersionAssets assets={saved.assets} /></li>
                    ))}</ul>
                  </details>
                )}
                {admin && <details><summary className="cursor-pointer text-sm font-medium text-red-700">Delete content item</summary>
                  <ContentForm>
                    <Hidden values={{ kind: "delete", contentId: item.id }} />
                    <label className="block text-sm"><input type="checkbox" name="confirm" value="yes" required /> Delete this item, its versions, planned publications and approval history</label>
                    <button className="rounded-lg bg-red-700 px-3 py-2 text-sm font-medium text-white">Delete item</button>
                  </ContentForm>
                </details>}
              </section>
            );
          })}
        </>
      )}

      {active === "queue" && (
        <>
          {view.paused && <p role="status" className="rounded-lg bg-amber-100 p-3 text-sm">Publishing is paused for this workspace.</p>}
          {view.publications.length === 0 && <p className="text-sm text-gray-600">Plan a publication from a content item to get started.</p>}
          {view.publications.map(publicationCard)}
        </>
      )}

      {active === "calendar" && (
        <>
          <div className={`${card} flex flex-wrap items-center justify-between gap-2`}>
            <Link className={textLink} href={monthLink(-1)}>Previous month</Link>
            <h2 className="font-semibold">{monthLabel} (UTC)</h2>
            <Link className={textLink} href={monthLink(1)}>Next month</Link>
          </div>
          {days.size === 0 && <p className="text-sm text-gray-600">No publications scheduled this month.</p>}
          {[...days].map(([day, items]) => (
            <section key={day} className="space-y-2">
              <h2 className="font-semibold">{day}</h2>
              {items.map(publicationCard)}
            </section>
          ))}
        </>
      )}

      {active === "settings" && (
        <>
          <section className={card}>
            <h2 className="font-semibold">Workspace publishing</h2>
            <p className="mb-2 text-sm text-gray-600">{view.paused ? "Paused" : "Enabled"}</p>
            <ContentForm>
              <Hidden values={{ kind: "pause", paused: view.paused ? "no" : "yes" }} />
              <button className={primary}>{view.paused ? "Resume publishing" : "Pause publishing"}</button>
            </ContentForm>
          </section>
          <section className={`${card} space-y-3`}>
            <h2 className="font-semibold">Publishing permission</h2>
            {view.members.map((member) => (
              <ContentForm key={member.userId}>
                <Hidden values={{ kind: "permission", userId: member.userId, allowed: member.canPublishMarketing ? "no" : "yes" }} />
                <p className="text-sm font-semibold">{member.user.name}</p>
                <button className={primary}>{member.canPublishMarketing ? "Remove publishing permission" : "Allow publishing"}</button>
              </ContentForm>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
