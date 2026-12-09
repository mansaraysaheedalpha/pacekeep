import "server-only";
import { z } from "zod";

export const linkedInStateCookie = "pacekeep-linkedin-state";
export const linkedInGrantCookie = "pacekeep-linkedin-grant";
export const linkedInScopes = "w_organization_social r_organization_social rw_organization_admin";

export function linkedInConfig() {
  const { LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET, LINKEDIN_CALLBACK_URL, META_TOKEN_ENCRYPTION_KEY } = process.env;
  if (!LINKEDIN_CLIENT_ID || !LINKEDIN_CLIENT_SECRET || !LINKEDIN_CALLBACK_URL
    || !META_TOKEN_ENCRYPTION_KEY || !/^[a-f\d]{64}$/i.test(META_TOKEN_ENCRYPTION_KEY)) return null;
  const callback = z.url({ protocol: /^https$/ }).safeParse(LINKEDIN_CALLBACK_URL);
  if (!callback.success) return null;
  return { clientId: LINKEDIN_CLIENT_ID, secret: LINKEDIN_CLIENT_SECRET, callback: callback.data };
}

type Config = NonNullable<ReturnType<typeof linkedInConfig>>;

export function linkedInAuthorizationUrl(config: Config, nonce: string) {
  const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
  url.search = new URLSearchParams({
    response_type: "code", client_id: config.clientId, redirect_uri: config.callback, state: nonce, scope: linkedInScopes,
  }).toString();
  return url.toString();
}

export async function exchangeLinkedInCode(config: Config, code: string) {
  const response = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, client_id: config.clientId,
      client_secret: config.secret, redirect_uri: config.callback,
    }),
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("LinkedIn authorization failed.");
  const token = z.object({ access_token: z.string().min(1), expires_in: z.number().int().positive() }).parse(await response.json());
  return { token: token.access_token, expiresAt: Date.now() + token.expires_in * 1000 };
}
