"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

// Live status of a background AI job (lib/ai/jobs): what it's doing, how
// far it's got, and a Cancel button. The job keeps running if the user
// leaves; they get a notification when it's ready.

export type JobView = {
  id: string;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  error: string | null;
  result: unknown;
  progress?: { modelCalls: number; webSearches: number; maxModelCalls: number; maxWebSearches: number };
};

export const POLL_MS = 4000;

export async function fetchJob(id: string): Promise<JobView | null> {
  try {
    const res = await fetch(`/api/ai/jobs/${id}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as JobView;
  } catch {
    return null;
  }
}

export async function cancelAiJob(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/ai/jobs/${id}/cancel`, { method: "POST" });
    return res.ok;
  } catch {
    return false;
  }
}

export function JobProgress({ jobId, label, onCancelled }: { jobId: string | null; label?: string; onCancelled?: () => void }) {
  const [job, setJob] = useState<JobView | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const j = await fetchJob(jobId);
      if (!alive) return;
      if (j) setJob(j);
      if (!j || j.status === "queued" || j.status === "running") t = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      alive = false;
      if (t) clearTimeout(t);
    };
  }, [jobId]);

  const p = job?.progress;
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm text-gray-600">
      <p className="flex items-center gap-2">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        <span>{label ?? "Researching… this can take a few minutes. You can leave this page; we'll notify you when it's ready."}</span>
      </p>
      <div className="mt-2 flex items-center gap-3 text-xs text-gray-500">
        <span>
          {p ? `${p.webSearches} web searches · ${p.modelCalls} AI steps` : job?.status === "queued" ? "Starting…" : "Working…"}
        </span>
        {jobId ? (
          <button
            type="button"
            disabled={cancelling}
            onClick={async () => {
              setCancelling(true);
              if (await cancelAiJob(jobId)) onCancelled?.();
              setCancelling(false);
            }}
            className="ml-auto rounded-md border border-gray-300 px-2 py-1 text-gray-700 disabled:opacity-50"
          >
            {cancelling ? "Cancelling…" : "Cancel"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
