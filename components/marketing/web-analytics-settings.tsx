"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  backfillWebAnalyticsAction, saveWebAnalyticsSettingsAction, testWebAnalyticsConnectionAction,
} from "@/app/_actions/marketing-web-analytics";
import { card, field, primary } from "@/components/marketing/styles";

const secondary = "inline-flex min-h-10 items-center rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-900 disabled:opacity-60";

export function WebAnalyticsSettings({ isAdmin, clientEmail, settings }: {
  isAdmin: boolean;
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
      <p className="mt-1 text-sm text-gray-600">
        {clientEmail
          ? <>Give this Google account access: Viewer in GA4 and a user in Search Console. <span className="block break-all font-mono text-xs text-gray-900">{clientEmail}</span></>
          : "Google access is not set up yet. The service account key must be added in Vercel first (docs/STAGE_4_ANALYTICS.md)."}
      </p>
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
