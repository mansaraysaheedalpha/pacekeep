import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

import type { TeamDigestData } from "@/lib/db/queries/team-digest";

// LLM polish layer over the deterministic team digest.
//
// Takes the structured digest (counts, blocked items, overdue items,
// stalled owners, per-target progress) and asks Claude to produce:
//   • a 1-2 sentence English summary of the week
//   • 2-3 specific "what to ask the team next" suggestions, each
//     grounded in a named person or target from the data
//
// Failure model: this is an enhancement, not a blocker. ANY failure
// (missing API key, network error, validation mismatch, refusal) is
// swallowed and the function returns null. The cron route falls back
// to the structured-only digest the inbox card already renders.
//
// Cost-sensitive switch: this model ID is the only knob — flip to
// "claude-haiku-4-5" (~5× cheaper) if the per-week-per-team cost on
// Opus 4.7 turns out to be uneconomic for your workload.
const MODEL_ID = "claude-opus-4-7";

// Hard ceiling. The output is short JSON; this is purely to bound
// the worst-case run. Cron retries are off (max_retries: 0) so the
// cron returns on time even when Anthropic is slow.
const TIMEOUT_MS = 20_000;

// Strict Zod schema for the returned JSON. `client.messages.parse()`
// passes this through `output_config.format` AND validates the model
// response against it, returning a typed `parsed_output` (or null if
// parsing fails).
const summarySchema = z.object({
  summary: z
    .string()
    .min(1)
    .max(280)
    .describe(
      "1-2 sentences capturing the team's state this week. Concrete, not vibes. ≤ 280 chars.",
    ),
  suggestions: z
    .array(
      z
        .string()
        .min(1)
        .max(140)
        .describe(
          "A specific next-step the admin should consider. Must reference a named person or target from the data. ≤ 140 chars.",
        ),
    )
    .max(3)
    .describe(
      "0-3 specific actionable suggestions. Empty array is allowed when nothing notable to flag.",
    ),
});

export type DigestSummary = z.infer<typeof summarySchema>;

// Maps workspace.locale codes to the human-readable language name we
// pass to the model. Keep these aligned with whatever the workspace
// settings UI eventually allows. "kri" is non-standard but it's the
// closest match for Sierra Leone Krio in our wedge market; the model
// handles the fallback gracefully if the locale is "en" or unknown.
const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  fr: "French",
  pt: "Portuguese",
  sw: "Swahili",
  kri: "Krio (the English-based creole spoken in Sierra Leone)",
};

function languageNameForLocale(locale: string): string {
  return LANGUAGE_NAMES[locale] ?? "English";
}

// Stable across every team's digest — sits before the volatile data
// so any prompt-cache hit applies workspace-wide. Under Opus 4.7 the
// 4096-token minimum means this short system prompt won't actually
// cache, but the marker is harmless and ready for a longer prompt.
//
// IMPORTANT: language is NOT in this prompt. Putting it here would
// invalidate the cache for every workspace whose locale differs from
// English. The "Respond in <language>" instruction is appended to the
// volatile user message instead.
const SYSTEM_PROMPT = `You are summarising a small team's last 7 days of work for their admin. You receive a JSON object describing the team's activity — task counts, blocked items, overdue items, stalled assignees, and per-target progress.

Your job is to produce two things:

1. summary: 1-2 sentences (≤ 280 chars) capturing the team's state. Concrete, not vibes.
   GOOD: "Marketing closed 8 of 12 launch tasks; 2 owners are stalled on social copy."
   BAD:  "Marketing is making steady progress this week."

2. suggestions: 0-3 specific actions the admin should consider next. Each ≤ 140 chars and grounded in a named person or target from the data.
   GOOD: "Ask Saheed — he's been on the same task for 9 days."
   GOOD: "Three tasks in Onboard 5 farmers are overdue; reset deadlines or unblock."
   BAD:  "Keep the momentum going."
   BAD:  "Check in with the team."

CRITICAL RULES:
- Use ONLY data from the provided JSON. Never invent names, tasks, or numbers.
- If nothing is notable to flag, return an empty suggestions array.
- Suggestions must point at a specific person or target — not generalities.
- The recipient's language is specified in the user message. Respond in that language. Names, target titles, and task titles are quoted verbatim from the data — do not translate them.
- No markdown, no bullet syntax inside the strings.`;

let cachedClient: Anthropic | null = null;
function getClient(): Anthropic | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  if (cachedClient) return cachedClient;
  cachedClient = new Anthropic({
    apiKey,
    timeout: TIMEOUT_MS,
    maxRetries: 0,
  });
  return cachedClient;
}

export async function summariseTeamDigest(
  digest: TeamDigestData,
): Promise<DigestSummary | null> {
  const client = getClient();
  if (!client) return null;

  try {
    const response = await client.messages.parse({
      model: MODEL_ID,
      max_tokens: 1024,
      thinking: { type: "adaptive" },
      output_config: {
        effort: "medium",
        format: zodOutputFormat(summarySchema),
      },
      system: [
        {
          type: "text",
          text: SYSTEM_PROMPT,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Respond in ${languageNameForLocale(digest.locale)}.\n\nTeam digest JSON:\n\n${JSON.stringify(
                digest,
                null,
                2,
              )}`,
            },
          ],
        },
      ],
    });

    if (!response.parsed_output) return null;
    return response.parsed_output;
  } catch (err) {
    // Any failure (refusal, network, timeout, validation) degrades
    // to structured-only delivery. Log and move on.
    console.warn("[team-digest] LLM summary failed", err);
    return null;
  }
}
