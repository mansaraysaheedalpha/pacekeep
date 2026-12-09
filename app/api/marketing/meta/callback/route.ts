import { NextRequest, NextResponse } from "next/server";
import { getOptionalSession } from "@/lib/auth/session";
import { exchangeMetaCode, metaConfig, metaCookieOptions, metaGrantCookie, metaStateCookie, protectMetaFlow, readMetaFlow } from "@/lib/marketing/meta/oauth";

export async function GET(request: NextRequest) {
  const ctx = await getOptionalSession();
  const config = metaConfig();
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const target = new URL("/marketing/social", request.nextUrl.origin);
  const response = NextResponse.redirect(target);
  response.cookies.delete(metaStateCookie);
  response.cookies.delete(metaGrantCookie);
  const expected = ctx && readMetaFlow(ctx, "state", request.cookies.get(metaStateCookie)?.value);
  if (config && ctx && code && expected && state === expected) {
    try {
      const token = await exchangeMetaCode(config, code);
      response.cookies.set(metaGrantCookie, protectMetaFlow(ctx, "grant", token), metaCookieOptions);
      return response;
    } catch {
      // Credentials and provider payloads must never appear in the response.
    }
  }
  target.searchParams.set("connection", "failed");
  response.headers.set("Location", target.toString());
  return response;
}
