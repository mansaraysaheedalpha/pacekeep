import { NextRequest, NextResponse } from "next/server";
import { getOptionalSession } from "@/lib/auth/session";
import { exchangeLinkedInCode, linkedInConfig, linkedInGrantCookie, linkedInStateCookie } from "@/lib/marketing/linkedin/oauth";
import { metaCookieOptions, protectMetaFlow, readMetaFlow } from "@/lib/marketing/meta/oauth";

export async function GET(request: NextRequest) {
  const ctx = await getOptionalSession();
  const config = linkedInConfig();
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const target = new URL("/marketing/social", request.nextUrl.origin);
  const response = NextResponse.redirect(target);
  response.cookies.delete(linkedInStateCookie);
  response.cookies.delete(linkedInGrantCookie);
  const expected = ctx && readMetaFlow(ctx, "linkedin-state", request.cookies.get(linkedInStateCookie)?.value);
  if (config && ctx && code && expected && state === expected) {
    try {
      const grant = await exchangeLinkedInCode(config, code);
      response.cookies.set(linkedInGrantCookie, protectMetaFlow(ctx, "linkedin-grant", JSON.stringify(grant)), metaCookieOptions);
      return response;
    } catch {
      // Credentials and provider payloads must never appear in the response.
    }
  }
  target.searchParams.set("connection", "failed");
  response.headers.set("Location", target.toString());
  return response;
}
