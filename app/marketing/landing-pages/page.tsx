import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { landingPagesView } from "@/lib/marketing/landing/service";
import { DEFAULT_CTA_HREF, DEFAULT_CTA_LABEL, LANDING_LIMITS as L, publicLandingUrl } from "@/lib/marketing/landing/logic";
import { landingPageAction } from "@/app/_actions/marketing-landing-pages";
import { ContentForm } from "@/components/marketing/content-form";
import { LandingSectionsEditor } from "@/components/marketing/landing-sections-editor";
import { card, field, primary, textLink } from "@/components/marketing/styles";

export const metadata: Metadata = { title: "Landing pages" };

type View = Awaited<ReturnType<typeof landingPagesView>>;
type Page = View["pages"][number];
const dateLabel = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function Hidden({ values }: { values: Record<string, string> }) {
  return Object.entries(values).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
}

function DraftFields({ page, campaigns }: { page?: Page; campaigns: View["campaigns"] }) {
  return (
    <ContentForm action={landingPageAction} className="min-w-0">
      <Hidden values={{ kind: "save", pageId: page?.id ?? "" }} />
      <label className="block">Address (slug)
        <input className={field} name="slug" required maxLength={L.slug} pattern="[a-z0-9]+(-[a-z0-9]+)*"
          placeholder="solar-audit" defaultValue={page?.slug} autoCapitalize="none" spellCheck={false} />
        <span className="text-xs text-gray-600">Lowercase letters, numbers and hyphens. Shown at {publicLandingUrl("your-slug")}</span>
      </label>
      <label className="block">Browser title<input className={field} name="title" required maxLength={L.title} defaultValue={page?.title} /></label>
      <label className="block">Search description<textarea className={field} name="description" rows={2} required maxLength={L.description} defaultValue={page?.description} /></label>
      <label className="block">Headline<input className={field} name="headline" required maxLength={L.headline} defaultValue={page?.headline} /></label>
      <label className="block">Introduction<textarea className={field} name="intro" rows={3} maxLength={L.intro} defaultValue={page?.intro} /></label>
      <label className="block">Campaign
        <select className={field} name="campaignId" defaultValue={page?.campaignId ?? ""}>
          <option value="">No campaign</option>
          {campaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}
        </select>
      </label>
      <LandingSectionsEditor initial={page?.sections.map(({ heading, body }) => ({ heading, body })) ?? []} />
      <label className="block">Button label<input className={field} name="ctaLabel" maxLength={L.ctaLabel} placeholder={DEFAULT_CTA_LABEL} defaultValue={page?.ctaLabel} /></label>
      <label className="block">Button link<input className={field} name="ctaHref" maxLength={L.ctaHref} placeholder={DEFAULT_CTA_HREF} defaultValue={page?.ctaHref ?? DEFAULT_CTA_HREF} autoCapitalize="none" spellCheck={false} />
        <span className="text-xs text-gray-600">A page on the website, starting with /, for example /contact.</span>
      </label>
      <button className={primary}>{page ? "Save draft" : "Create draft"}</button>
    </ContentForm>
  );
}

function Status({ page }: { page: Page }) {
  if (!page.publishedAt) return <p className="text-sm text-gray-700">Draft · not published</p>;
  return (
    <div className="space-y-1 text-sm">
      <p className="text-green-800">Published {dateLabel.format(page.publishedAt)} UTC{page.publisher ? ` by ${page.publisher.name}` : ""}</p>
      <p className="wrap-anywhere">Public address: <a className={textLink} href={publicLandingUrl(page.publishedSlug ?? page.slug)} target="_blank" rel="noreferrer">{publicLandingUrl(page.publishedSlug ?? page.slug)}</a></p>
      {page.hasUnpublishedChanges && <p role="status" className="font-medium text-amber-800">Draft has unpublished changes</p>}
    </div>
  );
}

export default async function LandingPagesPage() {
  const session = await getCurrentSession();
  const { pages, campaigns } = await landingPagesView(session);
  const admin = session.role === "admin";
  return (
    <main id="main" className="mx-auto min-h-screen w-full min-w-0 max-w-screen-sm space-y-4 bg-gray-50 px-5 py-6">
      <Link href="/marketing" className={textLink}>← Marketing</Link>
      <h1 className="text-2xl font-semibold">Landing pages</h1>
      <p className="text-sm text-gray-700">Write pages here. The website shows a page only after the Marketing lead publishes it, and changes reach the site only when it is published again.</p>

      <details className={card}>
        <summary className="cursor-pointer font-semibold">New landing page</summary>
        <div className="mt-3"><DraftFields campaigns={campaigns} /></div>
      </details>

      {pages.length === 0 && <p className="text-sm text-gray-600">No landing pages yet.</p>}
      {pages.map((page) => (
        <section key={page.id} className={`${card} min-w-0 space-y-3`} aria-labelledby={`lp-${page.id}`}>
          <div>
            <h2 id={`lp-${page.id}`} className="wrap-anywhere text-lg font-semibold">{page.title}</h2>
            <p className="wrap-anywhere text-sm text-gray-600">/lp/{page.slug}{page.campaign ? ` · ${page.campaign.name}` : ""}{page.author ? ` · by ${page.author.name}` : ""}</p>
          </div>
          <Status page={page} />
          {page.canEdit ? (
            <details><summary className="cursor-pointer text-sm font-medium">Edit draft</summary>
              <div className="mt-3"><DraftFields page={page} campaigns={campaigns} /></div>
            </details>
          ) : <p className="text-sm text-gray-600">Only the author or the Marketing lead can edit this draft.</p>}
          {admin && (
            <div className="flex flex-wrap gap-3">
              <ContentForm action={landingPageAction}>
                <Hidden values={{ kind: "publish", pageId: page.id }} />
                <button className={primary}>{page.publishedAt ? "Publish changes" : "Publish"}</button>
              </ContentForm>
              {page.publishedAt && (
                <ContentForm action={landingPageAction}>
                  <Hidden values={{ kind: "unpublish", pageId: page.id }} />
                  <button className="min-h-10 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium">Unpublish</button>
                </ContentForm>
              )}
            </div>
          )}
          {page.canEdit && (admin || !page.publishedAt) && (
            <details><summary className="cursor-pointer text-sm font-medium text-red-700">Delete landing page</summary>
              <ContentForm action={landingPageAction}>
                <Hidden values={{ kind: "delete", pageId: page.id }} />
                <label className="block text-sm"><input type="checkbox" name="confirm" value="yes" required /> Delete this page and its draft{page.publishedAt ? ", and remove it from the website" : ""}</label>
                <button className="rounded-lg bg-red-700 px-3 py-2 text-sm font-medium text-white">Delete page</button>
              </ContentForm>
            </details>
          )}
        </section>
      ))}
    </main>
  );
}
