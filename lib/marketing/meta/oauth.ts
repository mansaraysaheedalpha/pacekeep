import "server-only";
import { z } from "zod";
import type { CurrentSession } from "@/lib/auth/session";
import { openMetaCredential, sealMetaCredential } from "./credentials";

const tokenSchema = z.object({ access_token: z.string().min(1) });
export const metaStateCookie = "pacekeep-meta-state";
export const metaGrantCookie = "pacekeep-meta-grant";
const flowLifetime = 600;
export type MetaFlowPurpose = "state" | "grant" | "linkedin-state" | "linkedin-grant" | "google-state";

export function metaConfig() {
  const { META_APP_ID, META_APP_SECRET, META_LOGIN_CONFIG_ID, META_CALLBACK_URL, META_TOKEN_ENCRYPTION_KEY } = process.env;
  if (!META_APP_ID || !META_APP_SECRET || !META_LOGIN_CONFIG_ID || !META_CALLBACK_URL
    || !META_TOKEN_ENCRYPTION_KEY || !/^[a-f\d]{64}$/i.test(META_TOKEN_ENCRYPTION_KEY)) return null;
  const callback = z.url({ protocol: /^https$/ }).safeParse(META_CALLBACK_URL);
  if (!callback.success) return null;
  return { appId: META_APP_ID, secret: META_APP_SECRET, configId: META_LOGIN_CONFIG_ID, callback: callback.data };
}

export const metaCookieOptions = {
  httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: flowLifetime,
} as const;

function context(ctx: CurrentSession, purpose: string) {
  return JSON.stringify(["meta-login", purpose, ctx.workspaceId, ctx.userId]);
}

export function protectMetaFlow(ctx: CurrentSession, purpose: MetaFlowPurpose, value: string) {
  return sealMetaCredential(JSON.stringify({ value, expiresAt: Date.now() + flowLifetime * 1000 }), context(ctx, purpose));
}

export function readMetaFlow(ctx: CurrentSession, purpose: MetaFlowPurpose, cookie?: string) {
  if (!cookie || ctx.role !== "admin") return null;
  try {
    const raw = JSON.parse(openMetaCredential(cookie, context(ctx, purpose)));
    const parsed = z.object({ value: z.string().min(1), expiresAt: z.number() }).parse(raw);
    return parsed.expiresAt > Date.now() ? parsed.value : null;
  } catch {
    return null;
  }
}

export function metaAuthorizationUrl(config: NonNullable<ReturnType<typeof metaConfig>>, nonce: string) {
  const url = new URL("https://www.facebook.com/v27.0/dialog/oauth");
  url.search = new URLSearchParams({
    client_id: config.appId, redirect_uri: config.callback, config_id: config.configId, state: nonce,
    response_type: "code", override_default_response_type: "true",
  }).toString();
  return url.toString();
}

export async function exchangeMetaCode(config: NonNullable<ReturnType<typeof metaConfig>>, code: string) {
  async function exchange(fields: Record<string, string>) {
    const url = new URL("https://graph.facebook.com/v27.0/oauth/access_token");
    url.search = new URLSearchParams({ client_id: config.appId, client_secret: config.secret, ...fields }).toString();
    const response = await fetch(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Meta account authorization failed.");
    return tokenSchema.parse(await response.json()).access_token;
  }
  const shortToken = await exchange({ code, redirect_uri: config.callback });
  return exchange({ grant_type: "fb_exchange_token", fb_exchange_token: shortToken });
}
