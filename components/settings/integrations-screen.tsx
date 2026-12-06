"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, KeyRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import {
  generateInboundKeyAction,
  revokeInboundKeyAction,
  setInboundDefaultOwnerAction,
} from "@/app/_actions/integrations";

type KeyRow = {
  id: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  createdByName: string | null;
};

function fmt(iso: string | null): string {
  if (!iso) return "never";
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    showToast({ kind: "success", message: `${what} copied` });
  } catch {
    showToast({ kind: "error", message: "Couldn't copy — select and copy it by hand." });
  }
}

export function IntegrationsScreen({
  keys,
  defaultOwnerId,
  members,
  receivedLast30Days,
  endpointUrl,
  calUrl,
}: {
  keys: KeyRow[];
  defaultOwnerId: string | null;
  members: { userId: string; name: string }[];
  receivedLast30Days: number;
  endpointUrl: string;
  calUrl: string;
}) {
  const router = useRouter();
  const [newKey, setNewKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState(defaultOwnerId ?? "");
  const active = keys[0] ?? null;

  async function generate() {
    if (active && !confirm("Generate a new key? The current key stops working straight away, so update the website with the new one.")) return;
    setBusy(true);
    try {
      const r = await generateInboundKeyAction();
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      setNewKey(r.data.key);
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    if (!confirm("Revoke this key? Website enquiries stop arriving until you set a new key.")) return;
    setBusy(true);
    try {
      const r = await revokeInboundKeyAction(id);
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      setNewKey(null);
      showToast({ kind: "success", message: "Key revoked" });
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  async function saveOwner(v: string) {
    setOwner(v);
    try {
      const r = await setInboundDefaultOwnerAction(v || null);
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      showToast({ kind: "success", message: "Saved" });
    } catch {
      showNetworkErrorToast();
    }
  }

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-24">
      <header className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-3">
        <Link href="/settings" aria-label="Back to settings" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-lg font-semibold text-gray-900">Integrations</h1>
      </header>

      <section className="px-5 pt-4">
        <div className="rounded-2xl border border-gray-200 bg-white p-4">
          <h2 className="text-base font-semibold text-gray-900">Website enquiries</h2>
          <p className="mt-1 text-sm text-gray-600">
            Enquiries from the website contact form become leads here automatically (source “Website”, stage Prospect).
            If an open lead already has the same email or company, the enquiry is added to that lead’s timeline instead.
          </p>
          <p className="mt-1 text-xs text-gray-500">{receivedLast30Days} received in the last 30 days (enquiries and consultation bookings).</p>

          <div className="mt-4">
            <Label>Endpoint URL</Label>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-md bg-gray-100 px-2 py-2 text-xs">{endpointUrl}</code>
              <Button type="button" size="sm" variant="secondary" onClick={() => copy(endpointUrl, "URL")} aria-label="Copy endpoint URL">
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="mt-4">
            <Label>Key</Label>
            {newKey ? (
              <div className="mt-1 rounded-md border border-amber-300 bg-amber-50 p-3">
                <p className="text-xs font-medium text-amber-900">Copy this key now — it won’t be shown again.</p>
                <div className="mt-2 flex items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded bg-white px-2 py-2 text-xs">{newKey}</code>
                  <Button type="button" size="sm" variant="secondary" onClick={() => copy(newKey, "Key")} aria-label="Copy key">
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ) : null}
            {active ? (
              <div className="mt-2 flex items-center justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <p className="font-mono text-gray-900">
                    <KeyRound className="mr-1 inline h-4 w-4 text-gray-400" />
                    {active.keyPrefix}…
                  </p>
                  <p className="text-xs text-gray-500">
                    Created {fmt(active.createdAt)}
                    {active.createdByName ? ` by ${active.createdByName}` : ""} · last used {fmt(active.lastUsedAt)}
                  </p>
                </div>
                <Button type="button" size="sm" variant="ghost" className="text-red-600" disabled={busy} onClick={() => revoke(active.id)}>
                  Revoke
                </Button>
              </div>
            ) : (
              <p className="mt-1 text-sm text-gray-500">No active key — the website can’t send enquiries yet.</p>
            )}
            <Button type="button" size="sm" className="mt-3" disabled={busy} onClick={generate}>
              {active ? "Regenerate key" : "Generate key"}
            </Button>
          </div>

          <div className="mt-4">
            <Label htmlFor="inbound-owner">Default owner for new website leads</Label>
            <select
              id="inbound-owner"
              className="mt-1 h-10 w-full rounded-md border border-gray-300 bg-white px-2 text-sm"
              value={owner}
              onChange={(e) => saveOwner(e.target.value)}
            >
              <option value="">Unassigned (notify all admins)</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4 rounded-md bg-gray-50 p-3 text-sm text-gray-700">
            <p className="font-medium text-gray-900">Setup</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              <li>Generate a key above and copy it.</li>
              <li>
                In the website’s Vercel project → Settings → Environment Variables, add{" "}
                <code className="text-xs">PACEKEEP_LEADS_URL</code> = the endpoint URL and{" "}
                <code className="text-xs">PACEKEEP_LEADS_KEY</code> = the key (Production, and Preview if wanted).
              </li>
              <li>Redeploy the website. New enquiries then appear in the CRM within seconds.</li>
              <li>Failed sends can be retried from the enquiry in the website admin (“Send to Pacekeep”).</li>
            </ol>
          </div>
        </div>
      </section>

      <section className="px-5 pt-4">
        <div className="rounded-2xl border border-gray-200 bg-white p-4">
          <h2 className="text-base font-semibold text-gray-900">Consultation bookings (Cal.com)</h2>
          <p className="mt-1 text-sm text-gray-600">
            When someone books the Strategy Consultation on Cal.com, it appears on their lead’s timeline as a meeting (a new
            lead with source “Website consultation” if there’s no open lead with the same email or company). Prospect and
            Contacted leads move to Meeting, and the follow-up date is set to the meeting day. Reschedules and cancellations
            are logged too, and the owner is notified.
          </p>

          <div className="mt-4">
            <Label>Subscriber URL</Label>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-md bg-gray-100 px-2 py-2 text-xs">{calUrl}</code>
              <Button type="button" size="sm" variant="secondary" onClick={() => copy(calUrl, "URL")} aria-label="Copy Cal.com subscriber URL">
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <p className="mt-1 text-xs text-gray-500">
              Replace <code>YOUR_KEY</code> with the Website enquiries key above.
            </p>
          </div>

          <div className="mt-4 rounded-md bg-gray-50 p-3 text-sm text-gray-700">
            <p className="font-medium text-gray-900">Setup</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              <li>In Cal.com → Settings → Developer → Webhooks → New.</li>
              <li>
                Subscriber URL = the URL above with <code className="text-xs">YOUR_KEY</code> replaced by the key.
              </li>
              <li>Event triggers: Booking Created, Booking Rescheduled, Booking Cancelled.</li>
              <li>Leave the secret and the custom payload template empty, then save. Cal’s “Ping test” should succeed.</li>
            </ol>
            <p className="mt-2 text-xs text-gray-500">
              The key is the same Website enquiries key and is only shown once. If it’s lost, regenerate it above and update
              the website’s <code>PACEKEEP_LEADS_KEY</code> as well as the Cal.com webhook URL.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
