"use server";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { connectMetaPage, disconnectMetaAccount } from "@/lib/marketing/meta/accounts";
import { metaAuthorizationUrl, metaConfig, metaCookieOptions, metaGrantCookie, metaStateCookie, protectMetaFlow, readMetaFlow } from "@/lib/marketing/meta/oauth";

export async function startMetaConnection() {
  const ctx = await getCurrentSession();
  const config = metaConfig();
  if (ctx.role !== "admin" || !config) redirect("/marketing/social?connection=failed");
  const nonce = randomUUID();
  const jar = await cookies();
  jar.delete(metaGrantCookie);
  jar.set(metaStateCookie, protectMetaFlow(ctx, "state", nonce), metaCookieOptions);
  redirect(metaAuthorizationUrl(config, nonce));
}

export async function finishMetaConnection(fields: FormData) {
  const ctx = await getCurrentSession();
  const jar = await cookies();
  const token = readMetaFlow(ctx, "grant", jar.get(metaGrantCookie)?.value);
  jar.delete(metaGrantCookie);
  const connected = token && await connectMetaPage(ctx, token, fields.get("pageId")).catch(() => false);
  redirect(connected ? "/marketing/social?connection=connected" : "/marketing/social?connection=failed");
}

export async function removeMetaConnection(fields: FormData) {
  const ctx = await getCurrentSession();
  const disconnected = await disconnectMetaAccount(ctx, fields.get("accountId"));
  redirect(disconnected ? "/marketing/social?connection=disconnected" : "/marketing/social?connection=failed");
}
