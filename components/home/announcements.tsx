"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Megaphone, Pin, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { createAnnouncementAction, deleteAnnouncementAction } from "@/app/_actions/announcements";
import type { TodayAnnouncement } from "@/lib/db/queries/today";

function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return mins <= 1 ? "just now" : `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

export function Announcements({
  items,
  teams,
  canPostToEveryone,
}: {
  items: TodayAnnouncement[];
  teams: { id: string; name: string }[];
  canPostToEveryone: boolean;
}) {
  const router = useRouter();
  const canPost = canPostToEveryone || teams.length > 0;
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<string>(canPostToEveryone ? "" : teams[0]?.id ?? "");
  const [pinned, setPinned] = useState(false);
  const [expires, setExpires] = useState<string>("7");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const SHOWN = 2;

  if (items.length === 0 && !canPost) return null;

  async function post(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await createAnnouncementAction({
        body,
        teamId: audience || undefined,
        pinned,
        expiresInDays: expires ? Number(expires) : null,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      showToast({ kind: "success", message: "Announcement posted." });
      setBody("");
      setPinned(false);
      setOpen(false);
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this announcement?")) return;
    try {
      const res = await deleteAnnouncementAction({ id });
      if (!res.ok) return showToast({ kind: "error", message: res.error });
      router.refresh();
    } catch {
      showNetworkErrorToast();
    }
  }

  return (
    <section className="mt-5" aria-labelledby="ann-h">
      <div className="mb-1.5 flex items-center justify-between">
        <h2 id="ann-h" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
          <Megaphone className="h-3.5 w-3.5" /> From management
        </h2>
        {canPost ? (
          <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-1 text-sm font-medium text-[#2E7D45]">
            <Plus className="h-4 w-4" /> Post
          </button>
        ) : null}
      </div>

      {items.length === 0 ? (
        // Posters just see the header with "Post"; no empty box.
        null
      ) : (
        <ul className="space-y-2">
          {(showAll ? items : items.slice(0, SHOWN)).map((a) => (
            <li key={a.id} className={`rounded-xl border bg-white px-3 py-2.5 ${a.pinned ? "border-amber-300" : "border-gray-200"}`}>
              <p className="whitespace-pre-wrap text-sm text-gray-900">{a.body}</p>
              <div className="mt-1.5 flex items-center gap-2 text-xs text-gray-500">
                {a.pinned ? <Pin className="h-3 w-3 text-amber-600" aria-label="Pinned" /> : null}
                <span className="min-w-0 flex-1 truncate">
                  {a.authorName ?? "Someone"}
                  {a.teamName ? ` · ${a.teamName}` : " · Everyone"} · {ago(a.createdAt)}
                </span>
                {a.canDelete ? (
                  <button type="button" aria-label="Remove announcement" onClick={() => remove(a.id)} className="text-gray-400 hover:text-red-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
            </li>
          ))}
          {items.length > SHOWN ? (
            <li>
              <button type="button" onClick={() => setShowAll((v) => !v)} className="w-full py-1 text-center text-xs font-medium text-[#2E7D45]">
                {showAll ? "Show less" : `Show ${items.length - SHOWN} more`}
              </button>
            </li>
          ) : null}
        </ul>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title="New announcement">
        <form onSubmit={post} className="space-y-3" noValidate>
          <div>
            <Label htmlFor="ann-body">Message</Label>
            <Textarea
              id="ann-body"
              rows={4}
              value={body}
              maxLength={500}
              onChange={(e) => setBody(e.target.value)}
              placeholder="e.g. Team meeting moved to Friday 10am."
              className="mt-1"
            />
            <p className="mt-1 text-right text-xs text-gray-400">{body.length}/500</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="ann-to">Send to</Label>
              <select
                id="ann-to"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base"
              >
                {canPostToEveryone ? <option value="">Everyone</option> : null}
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} team
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="ann-exp">Show for</Label>
              <select
                id="ann-exp"
                value={expires}
                onChange={(e) => setExpires(e.target.value)}
                className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base"
              >
                <option value="1">1 day</option>
                <option value="3">3 days</option>
                <option value="7">1 week</option>
                <option value="30">1 month</option>
                <option value="">Until removed</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="h-4 w-4" />
            Pin to the top
          </label>
          <p className="text-xs text-gray-500">Everyone it&apos;s sent to gets a notification.</p>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="flex gap-2 pt-1">
            <Button type="button" variant="ghost" className="flex-1" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="flex-1" disabled={busy || !body.trim()}>
              {busy ? "Posting…" : "Post"}
            </Button>
          </div>
        </form>
      </Sheet>
    </section>
  );
}
