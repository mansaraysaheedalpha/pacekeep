import { z } from "zod";

// Pure rules for lead qualification (fit score) and the Deal Coach.
// No database or network here, so it can be unit-tested.

export const RECOMMENDATIONS = ["approach_now", "nurture", "not_a_fit"] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number];

export const RECOMMENDATION_LABEL: Record<Recommendation, string> = {
  approach_now: "Approach now",
  nurture: "Nurture",
  not_a_fit: "Not a fit",
};

export const SALES_METHODS = [
  "consultative",
  "spin",
  "challenger",
  "solution",
  "value_based",
  "account_based",
  "cross_upsell",
  "partnership",
] as const;
export type SalesMethod = (typeof SALES_METHODS)[number];

export const METHOD_LABEL: Record<SalesMethod, string> = {
  consultative: "Consultative selling",
  spin: "SPIN selling",
  challenger: "Challenger selling",
  solution: "Solution selling",
  value_based: "Value-based selling",
  account_based: "Account-based selling",
  cross_upsell: "Cross-sell / upsell",
  partnership: "Partnership selling",
};

// Whole number 0–100. Anything unusable becomes null.
export function clampScore(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v.trim()) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, Math.round(n)));
}

// Score bands: 70+ approach now, 40–69 nurture, under 40 not a fit.
export function recommendationFor(score: number): Recommendation {
  if (score >= 70) return "approach_now";
  if (score >= 40) return "nurture";
  return "not_a_fit";
}

// The model's recommendation wins only if it's within one band of the
// score (e.g. a 72 can be "nurture" when data is thin, never "not a fit").
export function resolveRecommendation(score: number, suggested: unknown): Recommendation {
  const banded = recommendationFor(score);
  const r = typeof suggested === "string" ? suggested.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  if (!(RECOMMENDATIONS as readonly string[]).includes(r)) return banded;
  const idx = (x: Recommendation) => RECOMMENDATIONS.indexOf(x);
  return Math.abs(idx(r as Recommendation) - idx(banded)) <= 1 ? (r as Recommendation) : banded;
}

export type ScoreTone = "good" | "mid" | "low";
export function scoreTone(score: number): ScoreTone {
  return score >= 70 ? "good" : score >= 40 ? "mid" : "low";
}

// Pulls the first JSON object out of model text (handles ```json fences
// and stray words around it). Returns null if there isn't one.
export function extractJson(text: string): unknown {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const src = fenced ? fenced[1] : text;
  const start = src.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(src.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const line = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/^\s*[-*•]\s*/, "").trim().slice(0, max))
    .pipe(z.string().min(1));

export type Qualification = { score: number; recommendation: Recommendation; reasons: string[] };

// Validates the scorer's output: score clamped, 3–5 reasons kept (fewer
// is accepted if at least one), recommendation reconciled with the score.
export function parseQualification(raw: unknown): Qualification | null {
  const obj = z
    .object({ score: z.unknown(), recommendation: z.unknown().optional(), reasons: z.array(z.unknown()).default([]) })
    .safeParse(raw);
  if (!obj.success) return null;
  const score = clampScore(obj.data.score);
  if (score === null) return null;
  const reasons: string[] = [];
  for (const r of obj.data.reasons) {
    const p = line(300).safeParse(r);
    if (p.success && reasons.length < 5) reasons.push(p.data);
  }
  if (reasons.length === 0) return null;
  return { score, recommendation: resolveRecommendation(score, obj.data.recommendation), reasons };
}

// Reasons as stored (Json column) → string[]; tolerant of bad data.
export function storedReasons(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 5) : [];
}

export type CoachAdvice = {
  meaning: string;
  response: string;
  method: SalesMethod;
  methodWhy: string;
  nextStep: string;
  followUpOn: string | null; // YYYY-MM-DD, today or later
  whatsapp: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// A follow-up date must be a real date, not in the past, within a year.
export function validFollowUp(v: unknown, today: string): string | null {
  if (typeof v !== "string" || !ISO_DATE.test(v.trim())) return null;
  const s = v.trim();
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
  const t = new Date(`${today}T00:00:00.000Z`).getTime();
  if (d.getTime() < t || d.getTime() > t + 366 * 86_400_000) return null;
  return s;
}

function normMethod(v: unknown): SalesMethod | null {
  if (typeof v !== "string") return null;
  const k = v.trim().toLowerCase().replace(/[\s/-]+/g, "_").replace(/_selling$/, "");
  if ((SALES_METHODS as readonly string[]).includes(k)) return k as SalesMethod;
  if (k === "value" || k === "value_based_selling") return "value_based";
  if (k.startsWith("cross") || k.startsWith("upsell")) return "cross_upsell";
  return null;
}

const text = (max: number) => z.string().trim().min(1).max(max * 2).transform((s) => s.slice(0, max));

export function parseCoach(raw: unknown, today: string): CoachAdvice | null {
  const r = z
    .object({
      meaning: text(800),
      response: text(1500),
      method: z.unknown(),
      method_why: text(600),
      next_step: text(400),
      follow_up_on: z.unknown().optional(),
      whatsapp: z.string().nullable().optional(),
    })
    .safeParse(raw);
  if (!r.success) return null;
  const method = normMethod(r.data.method) ?? "consultative";
  const wa = (r.data.whatsapp ?? "").trim().slice(0, 1500);
  return {
    meaning: r.data.meaning,
    response: r.data.response,
    method,
    methodWhy: r.data.method_why,
    nextStep: r.data.next_step,
    followUpOn: validFollowUp(r.data.follow_up_on, today),
    whatsapp: wa ? wa : null,
  };
}

// Timeline note text for "Save as note".
export function coachNote(a: CoachAdvice, situation: string): string {
  return [
    "Deal Coach",
    situation.trim() ? `Situation: ${situation.trim()}` : null,
    `What it means: ${a.meaning}`,
    `Suggested response: ${a.response}`,
    `Method: ${METHOD_LABEL[a.method]} — ${a.methodWhy}`,
    `Next step: ${a.nextStep}${a.followUpOn ? ` (by ${a.followUpOn})` : ""}`,
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 5000);
}

// Sales-list sort: scored leads by score (high first), unscored last.
export function sortByFit<T extends { qualification: { score: number } | null }>(rows: T[]): T[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const sa = a.r.qualification?.score ?? -1;
      const sb = b.r.qualification?.score ?? -1;
      return sb - sa || a.i - b.i;
    })
    .map((x) => x.r);
}
