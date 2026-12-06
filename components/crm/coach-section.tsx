"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, Gauge, GraduationCap, Loader2, MessageCircle, NotebookPen, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { formatActivityTime } from "@/lib/date";
import { whatsappChatUrl } from "@/lib/crm/constants";
import { logLeadActivityAction } from "@/app/_actions/leads";
import {
  coachNote,
  METHOD_LABEL,
  RECOMMENDATION_LABEL,
  scoreTone,
  type CoachAdvice,
  type Recommendation,
} from "@/lib/coach/logic";

export type ClientQualification = {
  score: number;
  recommendation: Recommendation;
  reasons: string[];
  scoredAt: string; // ISO
};

const TONE: Record<ReturnType<typeof scoreTone>, string> = {
  good: "bg-emerald-100 text-emerald-800",
  mid: "bg-amber-100 text-amber-800",
  low: "bg-gray-200 text-gray-700",
};

export function FitBadge({ score, className }: { score: number; className?: string }) {
  return (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", TONE[scoreTone(score)], className)} title="Fit score">
      Fit {score}
    </span>
  );
}

async function post<T>(url: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: (json as { error?: string }).error ?? "Something went wrong." };
  return { ok: true, data: json as T };
}

export function CoachSection({
  leadId,
  phone,
  qualification,
}: {
  leadId: string;
  phone: string | null;
  qualification: ClientQualification | null;
}) {
  const router = useRouter();
  const [scoring, setScoring] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false);
  const [situation, setSituation] = useState("");
  const [coaching, setCoaching] = useState(false);
  const [advice, setAdvice] = useState<CoachAdvice | null>(null);
  const [saving, setSaving] = useState(false);

  async function score() {
    if (scoring) return;
    setScoring(true);
    try {
      const res = await post<ClientQualification>("/api/coach/score", { leadId, research: true });
      if (!res.ok) showToast({ kind: "error", message: res.error });
      else {
        showToast({ kind: "success", message: `Scored ${res.data.score}/100.` });
        router.refresh();
      }
    } catch {
      showNetworkErrorToast();
    } finally {
      setScoring(false);
    }
  }

  async function coach() {
    if (coaching) return;
    setCoaching(true);
    setAdvice(null);
    try {
      const res = await post<CoachAdvice>("/api/coach/advice", { leadId, situation });
      if (!res.ok) showToast({ kind: "error", message: res.error });
      else setAdvice(res.data);
    } catch {
      showNetworkErrorToast();
    } finally {
      setCoaching(false);
    }
  }

  async function save(withFollowUp: boolean) {
    if (!advice || saving) return;
    setSaving(true);
    try {
      const res = await logLeadActivityAction({
        id: leadId,
        kind: "note",
        body: withFollowUp ? `Follow-up set from Deal Coach: ${advice.nextStep}` : coachNote(advice, situation),
        ...(withFollowUp && advice.followUpOn ? { nextFollowUpOn: advice.followUpOn, nextAction: advice.nextStep.slice(0, 200) } : {}),
      });
      if (!res.ok) {
        showToast({ kind: "error", message: Object.values(res.fieldErrors).find(Boolean) ?? "Couldn't save." });
        return;
      }
      showToast({ kind: "success", message: withFollowUp ? `Follow-up set for ${advice.followUpOn}.` : "Saved to the timeline." });
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setSaving(false);
    }
  }

  // Same pattern as the WhatsApp sheet: queue the log, then open WhatsApp.
  // The user reviews and sends the message themselves.
  function openWhatsApp() {
    if (!advice?.whatsapp) return;
    const base = (phone ? whatsappChatUrl(phone) : null) ?? "https://wa.me/";
    const url = `${base}?text=${encodeURIComponent(advice.whatsapp)}`;
    const payload = JSON.stringify({ id: leadId, kind: "whatsapp", body: `[Deal Coach] ${advice.whatsapp.slice(0, 1000)}` });
    const queued = typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/crm/activity", new Blob([payload], { type: "text/plain" }));
    if (!queued) void fetch("/api/crm/activity", { method: "POST", body: payload, keepalive: true }).catch(() => {});
    window.open(url, "_blank", "noopener,noreferrer");
    setTimeout(() => router.refresh(), 800);
  }

  return (
    <section className="mx-5 mt-3 rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
          <Gauge className="h-4 w-4" /> Fit score
        </h2>
        {qualification ? (
          <span suppressHydrationWarning className="text-xs text-gray-500">{formatActivityTime(new Date(qualification.scoredAt))}</span>
        ) : null}
      </div>
      {qualification ? (
        <div className="mt-2">
          <div className="flex items-center gap-2">
            <FitBadge score={qualification.score} className="text-sm" />
            <span className="text-sm font-medium text-gray-900">{RECOMMENDATION_LABEL[qualification.recommendation]}</span>
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-gray-700">
            {qualification.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-1 text-sm text-gray-500">Not scored yet. The AI checks fit, need, ability to pay and who decides.</p>
      )}
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" className="flex-1" disabled={scoring} onClick={score}>
          {scoring ? <Loader2 className="h-4 w-4 animate-spin" /> : qualification ? <RefreshCw className="h-4 w-4" /> : <Gauge className="h-4 w-4" />}
          <span className="ml-1.5">{scoring ? "Scoring…" : qualification ? "Re-score" : "Score this lead"}</span>
        </Button>
        <Button className="flex-1" onClick={() => setCoachOpen(true)}>
          <GraduationCap className="h-4 w-4" />
          <span className="ml-1.5">Coach me</span>
        </Button>
      </div>
      {scoring ? <p className="mt-2 text-xs text-gray-500">This can take up to a minute.</p> : null}

      <Sheet open={coachOpen} onClose={() => setCoachOpen(false)} title="Deal Coach">
        <div className="space-y-3">
          <div>
            <Label htmlFor="coach-situation">What happened? (optional)</Label>
            <Textarea
              id="coach-situation"
              rows={3}
              className="mt-1"
              value={situation}
              onChange={(e) => setSituation(e.target.value)}
              placeholder="e.g. They said they already have a Facebook page and don't need a website"
            />
          </div>
          <Button className="w-full" disabled={coaching} onClick={coach}>
            {coaching ? <Loader2 className="h-4 w-4 animate-spin" /> : <GraduationCap className="h-4 w-4" />}
            <span className="ml-1.5">{coaching ? "Thinking…" : advice ? "Ask again" : "Coach me"}</span>
          </Button>

          {advice ? (
            <div className="space-y-3 text-sm">
              <Block title="What it really means">{advice.meaning}</Block>
              <Block title="What to say">{advice.response}</Block>
              <Block title={METHOD_LABEL[advice.method]}>{advice.methodWhy}</Block>
              <Block title="Next step">
                {advice.nextStep}
                {advice.followUpOn ? <span className="block text-xs text-gray-500">Follow up by {advice.followUpOn}</span> : null}
              </Block>
              {advice.whatsapp ? <Block title="WhatsApp draft">{advice.whatsapp}</Block> : null}
              <div className="grid grid-cols-1 gap-2">
                <Button variant="secondary" disabled={saving} onClick={() => save(false)}>
                  <NotebookPen className="h-4 w-4" /> <span className="ml-1.5">Save as note</span>
                </Button>
                {advice.followUpOn ? (
                  <Button variant="secondary" disabled={saving} onClick={() => save(true)}>
                    <CalendarPlus className="h-4 w-4" /> <span className="ml-1.5">Set follow-up ({advice.followUpOn})</span>
                  </Button>
                ) : null}
                {advice.whatsapp ? (
                  <Button variant="secondary" onClick={openWhatsApp}>
                    <MessageCircle className="h-4 w-4 text-[#25D366]" /> <span className="ml-1.5">Open in WhatsApp</span>
                  </Button>
                ) : null}
              </div>
              <p className="text-xs text-gray-500">Nothing is sent automatically. Check the advice before you use it.</p>
            </div>
          ) : null}
        </div>
      </Sheet>
    </section>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h3>
      <div className="mt-1 whitespace-pre-wrap text-gray-800">{children}</div>
    </div>
  );
}
