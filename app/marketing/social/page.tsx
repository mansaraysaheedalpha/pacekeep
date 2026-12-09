import Link from "next/link";
import { cookies } from "next/headers";
import { finishMetaConnection, removeMetaConnection, startMetaConnection } from "@/app/_actions/marketing-meta";
import { finishLinkedInConnection, startLinkedInConnection } from "@/app/_actions/marketing-linkedin";
import { availableLinkedInOrganizations, linkedInGrant } from "@/lib/marketing/linkedin/accounts";
import { linkedInConfig, linkedInGrantCookie } from "@/lib/marketing/linkedin/oauth";
import { getCurrentSession } from "@/lib/auth/session";
import { availableMetaPages, listConnectedMetaAccounts } from "@/lib/marketing/meta/accounts";
import { metaConfig, metaGrantCookie, readMetaFlow } from "@/lib/marketing/meta/oauth";

const button = "rounded-md border px-3 py-2 text-sm font-medium";
const platformLabels = { facebook: "Facebook", instagram: "Instagram", linkedin: "LinkedIn" };
const dateLabel = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

function readLinkedInGrant(raw: string | null) {
  try {
    return raw ? linkedInGrant.parse(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export default async function SocialAccountsPage({ searchParams }: {
  searchParams: Promise<{ connection?: string }>;
}) {
  const ctx = await getCurrentSession();
  const { connection } = await searchParams;
  const jar = await cookies();
  const token = readMetaFlow(ctx, "grant", jar.get(metaGrantCookie)?.value);
  const linkedIn = readLinkedInGrant(readMetaFlow(ctx, "linkedin-grant", jar.get(linkedInGrantCookie)?.value));
  const [accounts, pages, organizations] = await Promise.all([
    listConnectedMetaAccounts(ctx.workspaceId),
    token ? availableMetaPages(ctx, token).catch(() => null) : null,
    linkedIn ? availableLinkedInOrganizations(ctx, linkedIn.token).catch(() => null) : null,
  ]);
  const labels = {
    connected: "The selected account is connected.",
    disconnected: "Account disconnected.",
    failed: "Could not update the connection. Check your Page access and try again.",
  } as const;
  const message = connection === "connected" || connection === "disconnected" || connection === "failed"
    ? labels[connection] : null;

  return (
    <main className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      <Link className="text-sm underline" href="/marketing/content?tab=queue">Back to publishing queue</Link>
      <h1 className="text-2xl font-semibold">Social accounts</h1>
      {message && <p role="status">{message}</p>}
      {ctx.role === "admin" && (
        pages?.length ? (
          <form className="space-y-3 rounded-md border p-4" action={finishMetaConnection}>
            <label className="block" htmlFor="meta-page">Choose a Facebook Page</label>
            <select className="block w-full rounded-md border p-2" id="meta-page" name="pageId" required>
              {pages.map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}
            </select>
            <p className="text-sm">The linked Instagram professional account will connect with the Page when Meta makes it available.</p>
            <button className={button}>Connect selected Page</button>
          </form>
        ) : metaConfig() ? (
          <form action={startMetaConnection}>
            {token && <p className="mb-2 text-sm">No Pages with publishing access were found. Check your access in Meta and try again.</p>}
            <button className={button}>Connect Facebook and Instagram</button>
          </form>
        ) : <p className="text-sm">Meta account connection is unavailable in this environment.</p>
      )}
      {ctx.role === "admin" && (
        organizations?.length ? (
          <form className="space-y-3 rounded-md border p-4" action={finishLinkedInConnection}>
            <label className="block" htmlFor="linkedin-organization">Choose a LinkedIn organization</label>
            <select className="block w-full rounded-md border p-2" id="linkedin-organization" name="organizationId" required>
              {organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
            </select>
            <button className={button}>Connect selected organization</button>
          </form>
        ) : linkedInConfig() ? (
          <form action={startLinkedInConnection}>
            {linkedIn && <p className="mb-2 text-sm">No LinkedIn organizations with posting access were found. Check your page role and try again.</p>}
            <button className={button}>Connect LinkedIn</button>
          </form>
        ) : <p className="text-sm">LinkedIn connection is unavailable in this environment.</p>
      )}
      {accounts.length ? (
        <ul className="space-y-2">
          {accounts.map((account) => (
            <li className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3" key={account.id}>
              <span className="min-w-0 break-words">
                {platformLabels[account.platform]} · {account.label}
                {account.tokenExpiresAt && (
                  <span className="block text-sm">
                    {account.tokenExpiresAt > new Date() ? `Reconnect by ${dateLabel.format(account.tokenExpiresAt)}` : "Access expired. Reconnect to publish."}
                  </span>
                )}
              </span>
              {ctx.role === "admin" && (
                <form action={removeMetaConnection}>
                  <input type="hidden" name="accountId" value={account.id} />
                  <button className={button}>Disconnect</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      ) : <p>No social accounts connected.</p>}
    </main>
  );
}
