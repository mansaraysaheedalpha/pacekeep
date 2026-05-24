import "server-only";

// Thin wrapper around Resend. Three states:
//
//   "configured" — RESEND_API_KEY + RESEND_FROM both set; sends via Resend.
//   "absent"     — env vars missing; the function no-ops and logs the
//                   would-be email to stderr so dev can still test
//                   reset flows without a Resend account.
//   "invalid"    — Resend's client throws on init; logged once and
//                   we degrade to absent-style logging.
//
// Mirrors the VAPID guard pattern in lib/notifications/push.ts. Same
// philosophy: never crash a request because email isn't set up;
// degrade gracefully and log loudly.

import { Resend } from "resend";

const FROM = process.env.RESEND_FROM ?? "";
const API_KEY = process.env.RESEND_API_KEY ?? "";

type EmailState = "unknown" | "configured" | "absent" | "invalid";
let state: EmailState = "unknown";
let client: Resend | null = null;

function ensureClient(): Resend | null {
  if (state === "configured" && client) return client;
  if (state === "absent" || state === "invalid") return null;
  if (!API_KEY || !FROM) {
    state = "absent";
    return null;
  }
  try {
    client = new Resend(API_KEY);
    state = "configured";
    return client;
  } catch (err) {
    console.error("[email] Resend init failed — email disabled", err);
    state = "invalid";
    return null;
  }
}

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

// Send an email. Never throws — returns { ok: false, reason } so the
// caller can decide whether to surface the failure (usually no, for
// security: we never tell a user "no email was sent for that
// address" because it leaks which addresses are registered).
export async function sendEmail(
  msg: EmailMessage,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const c = ensureClient();
  if (!c) {
    // Dev-friendly: log enough to verify the flow without an email
    // provider configured.
    console.log("[email] (no Resend configured) would send →", {
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
    });
    return { ok: false, reason: "email_not_configured" };
  }
  try {
    await c.emails.send({
      from: FROM,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    });
    return { ok: true };
  } catch (err) {
    console.error("[email] send failed", err);
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "unknown",
    };
  }
}
