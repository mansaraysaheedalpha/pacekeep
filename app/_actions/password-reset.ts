"use server";

import { ZodError } from "zod";

import {
  consumePasswordResetToken,
  mintPasswordResetToken,
} from "@/lib/db/queries/password-reset";
import { sendEmail } from "@/lib/email/send";
import {
  completePasswordResetSchema,
  requestPasswordResetSchema,
  type CompletePasswordResetInput,
  type RequestPasswordResetInput,
} from "@/lib/zod-schemas";

type FieldErrors<K extends string> = Partial<Record<K | "form", string>>;
export type ActionResult<T, K extends string = string> =
  | { ok: true; data: T }
  | { ok: false; fieldErrors: FieldErrors<K> };

function fromZod<K extends string>(error: ZodError): FieldErrors<K> {
  const out: FieldErrors<K> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in out)) {
      (out as Record<string, string>)[key] = issue.message;
    }
  }
  return out;
}

// Resolve the public origin for the reset link. NEXT_PUBLIC_SITE_URL wins
// (matches the metadataBase fallback chain in app/layout.tsx); else
// VERCEL_URL on a deploy; else localhost.
function publicOrigin(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

function buildResetEmail(params: {
  to: string;
  link: string;
  expiresAt: Date;
}) {
  const minutes = Math.max(
    1,
    Math.round((params.expiresAt.getTime() - Date.now()) / 60000),
  );
  const subject = "Reset your Pacekeep password";
  const text = [
    "Someone (hopefully you) asked to reset your Pacekeep password.",
    "",
    `Open this link within the next ${minutes} minutes to choose a new password:`,
    params.link,
    "",
    "If you didn't ask for this, you can safely ignore this email — your password won't change.",
  ].join("\n");
  const html = [
    "<p>Someone (hopefully you) asked to reset your Pacekeep password.</p>",
    `<p>Open this link within the next <strong>${minutes} minutes</strong> to choose a new password:</p>`,
    `<p><a href="${params.link}">${params.link}</a></p>`,
    "<p>If you didn't ask for this, you can safely ignore this email — your password won't change.</p>",
  ].join("");
  return { to: params.to, subject, text, html };
}

// Always returns ok. We never tell the caller whether an account exists,
// to avoid handing a free email-enumeration oracle to anyone with the
// signup form.
export async function requestPasswordResetAction(
  raw: RequestPasswordResetInput,
): Promise<ActionResult<{ sent: true }, keyof RequestPasswordResetInput>> {
  const parsed = requestPasswordResetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const minted = await mintPasswordResetToken(parsed.data.email);
  if (minted) {
    const link = `${publicOrigin()}/reset-password/${encodeURIComponent(minted.rawToken)}`;
    await sendEmail(
      buildResetEmail({
        to: parsed.data.email,
        link,
        expiresAt: minted.expiresAt,
      }),
    );
  }
  // Same response shape whether or not we sent — see comment above.
  return { ok: true, data: { sent: true } };
}

export async function completePasswordResetAction(
  raw: CompletePasswordResetInput,
): Promise<ActionResult<{ ok: true }, keyof CompletePasswordResetInput>> {
  const parsed = completePasswordResetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await consumePasswordResetToken({
    rawToken: parsed.data.token,
    newPassword: parsed.data.newPassword,
  });
  if (!result.ok) {
    switch (result.reason) {
      case "not_found":
        return {
          ok: false,
          fieldErrors: { form: "This reset link is invalid. Request a new one." },
        };
      case "expired":
        return {
          ok: false,
          fieldErrors: { form: "This reset link has expired. Request a new one." },
        };
      case "used":
        return {
          ok: false,
          fieldErrors: { form: "This reset link has already been used. Request a new one." },
        };
    }
  }
  return { ok: true, data: { ok: true } };
}
