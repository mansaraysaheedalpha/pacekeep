// Pure rules for revenue opportunities and sales experiments. No Prisma or
// server imports, so screens, the service and tests can all use them.

import { z } from "zod";

export const OPP_KINDS = ["existing_service", "existing_capability", "new_product", "recurring"] as const;
export type OppKind = (typeof OPP_KINDS)[number];
export const OPP_KIND_LABEL: Record<OppKind, string> = {
  existing_service: "Existing service",
  existing_capability: "Existing capability",
  new_product: "New product idea",
  recurring: "Recurring revenue",
};

export const OPP_STATUSES = ["idea", "investigating", "validated", "offering", "dropped"] as const;
export type OppStatus = (typeof OPP_STATUSES)[number];
export const OPP_STATUS_LABEL: Record<OppStatus, string> = {
  idea: "Idea",
  investigating: "Investigating",
  validated: "Validated",
  offering: "Offering",
  dropped: "Dropped",
};

// Forward one step, back one step, drop from anywhere, revive a dropped one
// as an idea.
const NEXT: Record<OppStatus, OppStatus[]> = {
  idea: ["investigating", "dropped"],
  investigating: ["idea", "validated", "dropped"],
  validated: ["investigating", "offering", "dropped"],
  offering: ["validated", "dropped"],
  dropped: ["idea"],
};
export function canMoveOpportunity(from: string, to: string): boolean {
  if (from === to) return true;
  return (NEXT[from as OppStatus] ?? []).includes(to as OppStatus);
}
export function nextStatuses(from: string): OppStatus[] {
  return NEXT[from as OppStatus] ?? [];
}

export const VALIDATION_QUESTIONS = [
  { key: "problem", label: "Is this a real customer problem?" },
  { key: "howMany", label: "How many businesses have it?" },
  { key: "payingNow", label: "Are they already paying for alternatives?" },
  { key: "cost", label: "What would it cost us to deliver?" },
  { key: "pricing", label: "What pricing model would work?" },
  { key: "reusable", label: "Can we build a reusable solution?" },
  { key: "validate", label: "How do we validate it (interviews, pilot)?" },
] as const;
export type AnswerKey = (typeof VALIDATION_QUESTIONS)[number]["key"];
export type Answers = Partial<Record<AnswerKey, string>>;

export function cleanAnswers(raw: unknown): Answers {
  const out: Answers = {};
  if (!raw || typeof raw !== "object") return out;
  for (const q of VALIDATION_QUESTIONS) {
    const v = (raw as Record<string, unknown>)[q.key];
    if (typeof v === "string" && v.trim()) out[q.key] = v.trim().slice(0, 2000);
  }
  return out;
}
export function answeredCount(a: Answers): number {
  return VALIDATION_QUESTIONS.filter((q) => (a[q.key] ?? "").trim()).length;
}

// ---- Research report -------------------------------------------------

export function isHttpUrl(u: string): boolean {
  try {
    const x = new URL(u);
    return x.protocol === "http:" || x.protocol === "https:";
  } catch {
    return false;
  }
}
// Normalised form used to match evidence against URLs the search returned.
export function normUrl(u: string): string {
  try {
    const x = new URL(u.trim());
    return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + x.search).toLowerCase();
  } catch {
    return u.trim().toLowerCase();
  }
}

// Every URL the model actually saw: web search results, fetched pages and
// citations. Walks the stored conversation JSON.
export function collectSeenUrls(messages: unknown): Set<string> {
  const seen = new Set<string>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 12 || v === null || v === undefined) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    const t = typeof o.type === "string" ? o.type : "";
    if (typeof o.url === "string" && (t.includes("result") || t.includes("citation") || t.includes("location") || t === "web_fetch_result" || t === "document")) {
      if (isHttpUrl(o.url)) seen.add(normUrl(o.url));
    }
    // Only tool outputs count, not what the model itself wrote.
    if (t === "text" || t === "tool_use" || t === "server_tool_use") {
      if (t === "text" && Array.isArray(o.citations)) walk(o.citations, depth + 1);
      return;
    }
    for (const k of Object.keys(o)) walk(o[k], depth + 1);
  };
  walk(messages, 0);
  return seen;
}

export type ReportItem = {
  title: string;
  kind: OppKind;
  problem: string;
  evidence: string[];
  whoHasIt: string;
  howToServe: string;
  pricingModel: string;
};
export type Report = { opportunities: ReportItem[]; note: string | null; dropped: number };

const itemSchema = z.object({
  title: z.string().trim().min(2).max(160),
  kind: z.enum(OPP_KINDS),
  problem: z.string().trim().min(1).max(1500),
  evidence: z.array(z.string().max(500)).max(10).default([]),
  who_has_it: z.string().trim().max(800).default(""),
  how_to_serve: z.string().trim().max(1500).default(""),
  pricing_model: z.string().trim().max(800).default(""),
});

export const MAX_REPORT_ITEMS = 6;

// Validates the model's submitted report. Keeps only evidence URLs that the
// search actually returned (when `seen` is given), and drops any opportunity
// left with no evidence: we never show unsupported claims.
export function parseReport(raw: unknown, seen?: Set<string>): Report {
  const top = z
    .object({ opportunities: z.array(z.unknown()).max(20), note: z.string().max(1000).nullable().optional() })
    .safeParse(raw);
  if (!top.success) return { opportunities: [], note: null, dropped: 0 };
  const out: ReportItem[] = [];
  let dropped = 0;
  for (const r of top.data.opportunities) {
    const p = itemSchema.safeParse(r);
    if (!p.success) {
      dropped++;
      continue;
    }
    const urls = [...new Set(p.data.evidence.map((u) => u.trim()).filter(isHttpUrl))].filter(
      (u) => !seen || seen.has(normUrl(u)),
    );
    if (urls.length === 0) {
      dropped++;
      continue;
    }
    if (out.length >= MAX_REPORT_ITEMS) break;
    out.push({
      title: p.data.title,
      kind: p.data.kind,
      problem: p.data.problem,
      evidence: urls.slice(0, 5),
      whoHasIt: p.data.who_has_it,
      howToServe: p.data.how_to_serve,
      pricingModel: p.data.pricing_model,
    });
  }
  return { opportunities: out, note: top.data.note?.trim() || null, dropped };
}

// ---- CRM summary sent to the research (aggregates only) ---------------

export type LeadAgg = { stage: string; industry: string | null; lostReason: string | null };
export function crmSummary(leads: LeadAgg[], top = 8) {
  const count = (xs: string[]) => {
    const m = new Map<string, number>();
    for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, top);
  };
  const clean = (s: string | null) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80) || "unknown";
  const won = leads.filter((l) => l.stage === "won");
  const lost = leads.filter((l) => l.stage === "lost");
  return {
    total: leads.length,
    won: won.length,
    lost: lost.length,
    wonByIndustry: count(won.map((l) => clean(l.industry))),
    lostReasons: count(lost.map((l) => clean(l.lostReason))),
  };
}
export function crmSummaryText(s: ReturnType<typeof crmSummary>): string {
  const list = (xs: [string, number][]) => (xs.length ? xs.map(([k, n]) => `${k} (${n})`).join(", ") : "none yet");
  return [
    `Leads in CRM: ${s.total}. Won: ${s.won}. Lost: ${s.lost}.`,
    `Won deals by industry: ${list(s.wonByIndustry)}.`,
    `Lost reasons: ${list(s.lostReasons)}.`,
  ].join("\n");
}

// ---- Sales experiments -------------------------------------------------

export const EXP_CHANNELS = ["whatsapp", "visit", "email", "call", "social", "other"] as const;
export type ExpChannel = (typeof EXP_CHANNELS)[number];
export const EXP_CHANNEL_LABEL: Record<ExpChannel, string> = {
  whatsapp: "WhatsApp", visit: "Visit", email: "Email", call: "Call", social: "Social", other: "Other",
};
export const EXP_STATUSES = ["planned", "running", "done"] as const;
export type ExpStatus = (typeof EXP_STATUSES)[number];
export const EXP_OUTCOMES = ["worked", "didnt", "unclear"] as const;
export type ExpOutcome = (typeof EXP_OUTCOMES)[number];
export const EXP_OUTCOME_LABEL: Record<ExpOutcome, string> = { worked: "Worked", didnt: "Didn't work", unclear: "Unclear" };

export type Tally = { total: number; won: number; lost: number; open: number; winRate: number | null };
// Win rate = won / (won + lost); null until something has closed.
export function experimentTally(stages: string[]): Tally {
  let won = 0;
  let lost = 0;
  for (const s of stages) {
    if (s === "won") won++;
    else if (s === "lost") lost++;
  }
  const closed = won + lost;
  return { total: stages.length, won, lost, open: stages.length - closed, winRate: closed ? Math.round((won / closed) * 100) : null };
}

// Dates are "YYYY-MM-DD". Returns an error message or null.
export function experimentDatesError(startedOn: string | null, endsOn: string | null): string | null {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (startedOn && !re.test(startedOn)) return "Start date is not valid.";
  if (endsOn && !re.test(endsOn)) return "End date is not valid.";
  if (startedOn && endsOn && endsOn < startedOn) return "The end date is before the start date.";
  return null;
}
