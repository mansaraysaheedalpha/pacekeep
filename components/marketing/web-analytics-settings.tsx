"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  backfillWebAnalyticsAction, saveWebAnalyticsSettingsAction, testWebAnalyticsConnectionAction,
} from "@/app/_actions/marketing-web-analytics";
import { disconnectGoogleConnection, startGoogleConnection } from "@/app/_actions/marketing-google";
import { card, field, primary } from "@/components/marketing/styles";

const secondary = "inline-flex min-h-10 items-center rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-900 disabled:opacity-60";

export function WebAnalyticsSettings({ isAdmin, google, clientEmail, settings }: {
  isAdmin: boolean;
  // connectedAt: ISO time of the stored Google sign-in; available: the OAuth client is configured in Vercel.
  google: { connectedAt: string | null; available: boolean; result: "connected" | "failed" | null };
  clientEmail: string | null;
  settings: { ga4PropertyId: string | null; searchConsoleSiteUrl: string | null; lastSyncAt: string | null; lastSyncError: string | null } | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; lines: string[] } | null>(null);
  const configured = !!(settings?.ga4PropertyId || settings?.searchConsoleSiteUrl);

  function run(task: () => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>, done: (data: unknown) => string[]) {
    setMessage(null);
    start(async () => {
      try {
        const result = await task();
        setMessage(result.ok ? { ok: true, lines: done(result.data) } : { ok: false, lines: [result.error] });
        router.refresh();
      } catch {
        setMessage({ ok: false, lines: ["Something went wrong. Refresh and try again."] });
      }
    });
  }

  return (
    <section aria-labelledby="ga-settings-heading" className={card}>
      <h2 id="ga-settings-heading" className="text-lg font-semibold">Google Analytics and Search Console</h2>
      {google.result === "connected" && <p role="status" className="mt-2 text-sm text-[#2E7D45]">Google connected.</p>}
      {google.result === "failed" && <p role="alert" className="mt-2 text-sm text-red-700">Google was not connected. Try again, and allow both Analytics and Search Console access.</p>}
      <p className="mt-1 text-sm text-gray-600">
        {google.connectedAt
          ? `Connected to Google on ${new Date(google.connectedAt).toUTCString()}. Pacekeep has read-only access to Analytics and Search Console.`
          : clientEmail
            ? <>Using the service account <span className="break-all font-mono text-xs text-gray-900">{clientEmail}</span>. You can connect a Google account instead.</>
            : "Not connected. Sign in with the Google account that owns your GA4 property and Search Console site."}
      </p>
      {isAdmin && (
        <div className="mt-3 flex flex-wrap gap-2">
          {google.available
            ? <form action={startGoogleConnection}><button type="submit" className={google.connectedAt ? secondary : primary}>{google.connectedAt ? "Reconnect Google" : "Connect Google"}</button></form>
            : <p className="text-sm text-gray-500">Connect Google needs GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and GOOGLE_OAUTH_CALLBACK_URL in Vercel (docs/STAGE_4_ANALYTICS.md).</p>}
          {google.connectedAt && <form action={disconnectGoogleConnection}><button type="submit" className={secondary}>Disconnect</button></form>}
        </div>
      )}
      <p className="mt-2 text-xs text-gray-500">
        {settings?.lastSyncAt ? `Last import: ${new Date(settings.lastSyncAt).toUTCString()}.` : "No import yet."} Pacekeep imports the last 3 days every morning at 04:00 UTC.
      </p>
      {settings?.lastSyncError && <p role="alert" className="mt-2 break-words text-sm text-red-700">Last error: {settings.lastSyncError}</p>}

      {isAdmin ? (
        <form
          className="mt-3 space-y-3 text-sm"
          action={(fields) => run(() => saveWebAnalyticsSettingsAction(fields), () => ["Saved."])}
        >
          <label className="block">GA4 property ID
            <input name="ga4PropertyId" inputMode="numeric" className={field} defaultValue={settings?.ga4PropertyId ?? ""} placeholder="123456789" />
          </label>
          <label className="block">Search Console property
            <input name="searchConsoleSiteUrl" className={field} defaultValue={settings?.searchConsoleSiteUrl ?? ""} placeholder="sc-domain:example.com" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primary} disabled={pending}>Save</button>
            <button type="button" className={secondary} disabled={pending || !configured}
              onClick={() => run(testWebAnalyticsConnectionAction, (data) => data as string[])}>Test connection</button>
            <button type="button" className={secondary} disabled={pending || !configured}
              onClick={() => run(backfillWebAnalyticsAction, (data) => [`Imported ${(data as { days: number }).days} days.`])}>Backfill last 30 days</button>
          </div>
          {pending && <p className="text-gray-500" aria-live="polite">Working… a backfill can take a minute.</p>}
        </form>
      ) : (
        <p className="mt-3 text-sm text-gray-500">Only the workspace admin can change these settings.</p>
      )}
      {message && (
        <ul role="status" className={`mt-2 space-y-1 break-words text-sm ${message.ok ? "text-gray-900" : "text-red-700"}`}>
          {message.lines.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
    </section>
  );
}
