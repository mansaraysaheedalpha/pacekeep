// One place that says which Claude model and effort each AI feature uses.
//
// DEEP   = Opus 5.5, effort medium: research and strategy (prospector,
//          opportunity research, Deal Coach, fit score with research,
//          research brief, insights analyst, deep assistant turns).
// ACTION = Sonnet 5.5, effort low: everyday assistant actions, drafting,
//          the Guide tutor, the weekly team digest, fit score without
//          research.
// ROUTER = Haiku 5.5: a tiny call that classifies a free-typed assistant
//          message as "deep" or "action".
//
// All three models take adaptive thinking (on by default; we don't send
// `thinking`), `output_config.effort`, `web_search_20260209` /
// `web_fetch_20260209` (Opus 5.5 and Sonnet 5.5), and reject forced
// tool_choice, so no feature forces a tool.

export type Tier = "deep" | "action";

export const MODELS = {
  deep: { model: "claude-opus-5-5", effort: "medium" },
  action: { model: "claude-sonnet-5-5", effort: "low" },
  router: { model: "claude-haiku-5-5", effort: "low" },
} as const;

/** Params to spread into messages.create for a tier. */
export function modelParams(tier: Tier | "router") {
  const m = MODELS[tier];
  return { model: m.model, output_config: { effort: m.effort } } as const;
}

// Buttons with a known purpose skip the router.
export const PURPOSES = ["research_brief", "draft_message", "analyst", "strategy"] as const;
export type Purpose = (typeof PURPOSES)[number];

const PURPOSE_TIER: Record<Purpose, Tier> = {
  research_brief: "deep",
  analyst: "deep",
  strategy: "deep",
  draft_message: "action",
};

export function isPurpose(v: unknown): v is Purpose {
  return typeof v === "string" && (PURPOSES as readonly string[]).includes(v);
}

export function tierForPurpose(p: Purpose): Tier {
  return PURPOSE_TIER[p];
}

export const ROUTER_PROMPT = `Classify the user's latest request to a CRM sales assistant. Reply with one word.
deep = needs research, strategy or analysis: web research on businesses or markets, finding prospects, researching a lead, sales/revenue analysis, pricing or service strategy, planning what to focus on.
action = an everyday action or quick answer: company facts, service packages, prices, leads, stages, follow-ups, logging activity, invoices, proposals, agreements, payments, drafting a message, small questions.
Reply "deep" or "action".`;

/** Reads the router's reply. Anything unclear is "action" (the cheap default). */
export function parseRouterReply(text: string): Tier {
  const t = text.trim().toLowerCase();
  if (/^\W*deep\b/.test(t)) return "deep";
  return "action";
}

/** Text the router sees: the latest user message, capped. */
export function routerInput(text: string): string {
  return text.length > 2000 ? `${text.slice(0, 2000)}…` : text;
}
