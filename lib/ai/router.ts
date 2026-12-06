import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { modelParams, parseRouterReply, ROUTER_PROMPT, routerInput, type Tier } from "@/lib/ai/models";

// Haiku 5.5 classifies a free-typed assistant message. Thinking is off
// (allowed on Haiku 5.5 at effort high or below) so the tiny max_tokens
// goes to the answer. Any failure falls back to the cheaper ACTION tier.
export async function routeMessage(text: string): Promise<Tier> {
  try {
    const client = new Anthropic({ maxRetries: 0, timeout: 6_000 });
    const res = await client.messages.create({
      ...modelParams("router"),
      max_tokens: 16,
      thinking: { type: "disabled" },
      system: ROUTER_PROMPT,
      messages: [{ role: "user", content: routerInput(text) }],
    });
    const out = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join(" ");
    return parseRouterReply(out);
  } catch (e) {
    console.error("[ai-router]", e);
    return "action";
  }
}
