"use server";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { connectLinkedInOrganization, linkedInGrant } from "@/lib/marketing/linkedin/accounts";
import { linkedInAuthorizationUrl, linkedInConfig, linkedInGrantCookie, linkedInStateCookie } from "@/lib/marketing/linkedin/oauth";
import { metaCookieOptions, protectMetaFlow, readMetaFlow } from "@/lib/marketing/meta/oauth";

export async function startLinkedInConnection() {
  const ctx = await getCurrentSession();
  const config = linkedInConfig();
  if (ctx.role !== "admin" || !config) redirect("/marketing/social?connection=failed");
  const nonce = randomUUID();
  const jar = await cookies();
  jar.delete(linkedInGrantCookie);
  jar.set(linkedInStateCookie, protectMetaFlow(ctx, "linkedin-state", nonce), metaCookieOptions);
  redirect(linkedInAuthorizationUrl(config, nonce));
}

export async function finishLinkedInConnection(fields: FormData) {
  const ctx = await getCurrentSession();
  const jar = await cookies();
  const raw = readMetaFlow(ctx, "linkedin-grant", jar.get(linkedInGrantCookie)?.value);
  jar.delete(linkedInGrantCookie);
  let connected = false;
  try {
    const grant = raw ? linkedInGrant.parse(JSON.parse(raw)) : null;
    connected = !!grant && await connectLinkedInOrganization(ctx, grant, fields.get("organizationId"));
  } catch {
    connected = false;
  }
  redirect(connected ? "/marketing/social?connection=connected" : "/marketing/social?connection=failed");
}
