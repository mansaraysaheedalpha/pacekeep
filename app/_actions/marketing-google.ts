"use server";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { googleAuthorizationUrl, googleOAuthConfig, googleStateCookie } from "@/lib/marketing/google/oauth";
import { metaCookieOptions, protectMetaFlow } from "@/lib/marketing/meta/oauth";
import { disconnectGoogleAccount } from "@/lib/marketing/web-analytics/service";

export async function startGoogleConnection() {
  const ctx = await getCurrentSession();
  const config = googleOAuthConfig();
  if (ctx.role !== "admin" || !config) redirect("/marketing/analytics?google=failed");
  const nonce = randomUUID();
  (await cookies()).set(googleStateCookie, protectMetaFlow(ctx, "google-state", nonce), metaCookieOptions);
  redirect(googleAuthorizationUrl(config, nonce));
}

export async function disconnectGoogleConnection() {
  await disconnectGoogleAccount(await getCurrentSession());
  revalidatePath("/marketing/analytics");
}
