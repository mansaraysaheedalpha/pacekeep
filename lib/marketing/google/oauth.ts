import "server-only";
import { z } from "zod";
import { openMetaCredential, sealMetaCredential } from "@/lib/marketing/meta/credentials";
import { GA4_SCOPE, GOOGLE_TOKEN_URL, GoogleApiError, SEARCH_CONSOLE_SCOPE, googleFetch } from "./auth";

// "Connect Google": an admin signs in once with the Google account that owns
// the GA4 property and Search Console site, and approves read-only access.
// Pacekeep keeps only the refresh token, sealed with META_TOKEN_ENCRYPTION_KEY.
// Never log the code, the refresh token or the access token.

export const googleStateCookie = "pacekeep-google-state";
export const googleScopes = [GA4_SCOPE, SEARCH_CONSOLE_SCOPE] as const;

export function googleOAuthConfig() {
  const { GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_CALLBACK_URL, META_TOKEN_ENCRYPTION_KEY } = process.env;
  if (!GOOGLE_OAUTH_CLIENT_ID || !GOOGLE_OAUTH_CLIENT_SECRET || !GOOGLE_OAUTH_CALLBACK_URL
    || !META_TOKEN_ENCRYPTION_KEY || !/^[a-f\d]{64}$/i.test(META_TOKEN_ENCRYPTION_KEY)) return null;
  const callback = z.url({ protocol: /^https$/ }).safeParse(GOOGLE_OAUTH_CALLBACK_URL);
  if (!callback.success) return null;
  return { clientId: GOOGLE_OAUTH_CLIENT_ID, secret: GOOGLE_OAUTH_CLIENT_SECRET, callback: callback.data };
}
export type GoogleOAuthConfig = NonNullable<ReturnType<typeof googleOAuthConfig>>;

export function googleAuthorizationUrl(config: GoogleOAuthConfig, nonce: string) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    response_type: "code", client_id: config.clientId, redirect_uri: config.callback, state: nonce,
    scope: googleScopes.join(" "),
    access_type: "offline", // ask for a refresh token
    prompt: "consent", // always return a refresh token, even on reconnect
    include_granted_scopes: "true",
  }).toString();
  return url.toString();
}

const codeResponse = z.object({ refresh_token: z.string().min(1), scope: z.string().optional() });

// Exchanges the callback code for a refresh token. Throws if Google did not
// grant both read-only scopes (the user can untick them on the consent screen).
export async function exchangeGoogleCode(config: GoogleOAuthConfig, code: string, fetcher: typeof fetch = fetch) {
  const json = await googleFetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, client_id: config.clientId,
      client_secret: config.secret, redirect_uri: config.callback,
    }),
  }, fetcher);
  const parsed = codeResponse.safeParse(json);
  if (!parsed.success) throw new GoogleApiError("Google did not return a refresh token.");
  const granted = new Set((parsed.data.scope ?? "").split(" "));
  if (parsed.data.scope && !googleScopes.every((scope) => granted.has(scope))) {
    throw new GoogleApiError("Allow both Analytics and Search Console access when you connect.");
  }
  return parsed.data.refresh_token;
}

const accessResponse = z.object({ access_token: z.string().min(1) });

export async function refreshGoogleAccessToken(config: GoogleOAuthConfig, refreshToken: string, fetcher: typeof fetch = fetch) {
  const json = await googleFetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token", refresh_token: refreshToken, client_id: config.clientId, client_secret: config.secret,
    }),
  }, fetcher).catch((error) => {
    // invalid_grant: revoked, expired (Testing-mode apps expire after 7 days) or password changed.
    if (error instanceof GoogleApiError && /\b400\b/.test(error.message)) {
      throw new GoogleApiError("Google access has expired or was removed. Click “Connect Google” again.");
    }
    throw error;
  });
  const parsed = accessResponse.safeParse(json);
  if (!parsed.success) throw new GoogleApiError("Google sent an unexpected token response.");
  return parsed.data.access_token;
}

const tokenContext = (workspaceId: string) => JSON.stringify(["google-analytics", workspaceId]);
export const sealGoogleRefreshToken = (workspaceId: string, token: string) => sealMetaCredential(token, tokenContext(workspaceId));
export const openGoogleRefreshToken = (workspaceId: string, sealed: string) => openMetaCredential(sealed, tokenContext(workspaceId));
