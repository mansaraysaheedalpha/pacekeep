// Google service-account auth without googleapis: a signed RS256 JWT is
// exchanged for an access token at https://oauth2.googleapis.com/token.
// See https://developers.google.com/identity/protocols/oauth2/service-account
// Never log the key, the assertion or the access token.

import { createSign } from "node:crypto";
import { z } from "zod";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
export const SEARCH_CONSOLE_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
export const GOOGLE_FETCH_TIMEOUT_MS = 20_000;

const serviceAccountSchema = z.object({
  client_email: z.string().email(),
  private_key: z.string().includes("PRIVATE KEY"),
  private_key_id: z.string().optional(),
});
export type ServiceAccount = z.infer<typeof serviceAccountSchema>;

// Reads GOOGLE_SERVICE_ACCOUNT_JSON. Returns null when unset or malformed.
export function readServiceAccount(raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON): ServiceAccount | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = serviceAccountSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const base64url = (input: string | Buffer) => Buffer.from(input).toString("base64url");

export function buildAssertion(account: ServiceAccount, scopes: readonly string[], nowSeconds = Math.floor(Date.now() / 1000)) {
  const header = { alg: "RS256", typ: "JWT", ...(account.private_key_id ? { kid: account.private_key_id } : {}) };
  const claims = {
    iss: account.client_email,
    scope: scopes.join(" "),
    aud: GOOGLE_TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600, // Google's maximum: one hour.
  };
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(account.private_key);
  return `${unsigned}.${base64url(signature)}`;
}

export class GoogleApiError extends Error {}

// fetch with a timeout. Error messages never contain request headers or bodies.
export async function googleFetch(url: string, init: RequestInit, fetcher: typeof fetch = fetch) {
  let response: Response;
  try {
    response = await fetcher(url, { ...init, signal: AbortSignal.timeout(GOOGLE_FETCH_TIMEOUT_MS) });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new GoogleApiError(timedOut ? "Google did not answer in time." : "Could not reach Google.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = (body as { error?: { message?: unknown }; error_description?: unknown } | null);
    const detail = typeof message?.error?.message === "string" ? message.error.message
      : typeof message?.error_description === "string" ? message.error_description : "";
    throw new GoogleApiError(`Google answered ${response.status}${detail ? `: ${detail.slice(0, 240)}` : "."}`);
  }
  return body;
}

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().optional() });

export async function getAccessToken(account: ServiceAccount, scopes: readonly string[], fetcher: typeof fetch = fetch) {
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion: buildAssertion(account, scopes),
  });
  const json = await googleFetch(GOOGLE_TOKEN_URL, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body,
  }, fetcher);
  const parsed = tokenSchema.safeParse(json);
  if (!parsed.success) throw new GoogleApiError("Google sent an unexpected token response.");
  return parsed.data.access_token;
}
