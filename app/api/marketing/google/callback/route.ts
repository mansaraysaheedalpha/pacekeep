import { NextRequest, NextResponse } from "next/server";
import { getOptionalSession } from "@/lib/auth/session";
import { googleOAuthConfig, googleStateCookie } from "@/lib/marketing/google/oauth";
import { readMetaFlow } from "@/lib/marketing/meta/oauth";
import { connectGoogleAccount } from "@/lib/marketing/web-analytics/service";

export async function GET(request: NextRequest) {
  const ctx = await getOptionalSession();
  const config = googleOAuthConfig();
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const target = new URL("/marketing/analytics", request.nextUrl.origin);
  const expected = ctx && readMetaFlow(ctx, "google-state", request.cookies.get(googleStateCookie)?.value);
  let connected = false;
  if (config && ctx && code && expected && state === expected) {
    // Credentials and provider payloads never appear in the response.
    connected = await connectGoogleAccount(ctx, config, code).then((r) => r.ok, () => false);
  }
  target.searchParams.set("google", connected ? "connected" : "failed");
  const response = NextResponse.redirect(target);
  response.cookies.delete(googleStateCookie);
  return response;
}
