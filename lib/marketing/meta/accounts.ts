import "server-only";
import { z } from "zod";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { listMetaPages } from "./client";
import { metaAccountContext, sealMetaCredential } from "./credentials";

export const metaDestinationPrefix = "meta:";
export const metaDestination = (id: string) => metaDestinationPrefix + id;

export async function listConnectedMetaAccounts(workspaceId: string) {
  return prisma.marketingMetaAccount.findMany({
    where: { workspaceId, encryptedToken: { not: null } },
    orderBy: [{ platform: "asc" }, { label: "asc" }],
    select: { id: true, platform: true, label: true, tokenExpiresAt: true },
  });
}

export async function availableMetaPages(ctx: CurrentSession, token: string) {
  if (ctx.role !== "admin") return [];
  return (await listMetaPages(token)).filter((page) =>
    page.tasks?.some((task) => task === "CREATE_CONTENT" || task === "PROFILE_PLUS_CREATE_CONTENT"));
}

export async function connectMetaPage(ctx: CurrentSession, token: string, input: unknown) {
  const id = z.string().regex(/^\d{1,40}$/).safeParse(input);
  if (ctx.role !== "admin" || !id.success) return false;
  const page = (await availableMetaPages(ctx, token)).find((entry) => entry.id === id.data);
  if (!page) return false;
  const facebook = { platform: "facebook" as const, remoteId: page.id, label: page.name };
  const instagram = page.instagram_business_account;
  const destinations = instagram
    ? [facebook, { platform: "instagram" as const, remoteId: instagram.id, label: `@${instagram.username}` }]
    : [facebook];
  return prisma.$transaction(async (tx) => {
    const actor = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: ctx.userId } },
      select: { role: true },
    });
    if (actor?.role !== "admin") return false;
    for (const { platform, remoteId, label } of destinations) {
      const identity = { workspaceId: ctx.workspaceId, platform, remoteId };
      const encryptedToken = sealMetaCredential(page.access_token, metaAccountContext(ctx.workspaceId, platform, remoteId));
      const encryptedInsightsToken = platform === "instagram"
        ? sealMetaCredential(token, metaAccountContext(ctx.workspaceId, "instagram-insights", remoteId))
        : null;
      await tx.marketingMetaAccount.upsert({
        where: { workspaceId_platform_remoteId: identity },
        create: { ...identity, label, encryptedToken, encryptedInsightsToken },
        update: { label, encryptedToken, encryptedInsightsToken },
      });
    }
    return true;
  });
}

export async function disconnectMetaAccount(ctx: CurrentSession, input: unknown) {
  const id = z.string().cuid().safeParse(input);
  if (ctx.role !== "admin" || !id.success) return false;
  const result = await prisma.marketingMetaAccount.updateMany({
    where: { workspaceId: ctx.workspaceId, id: id.data, encryptedToken: { not: null } },
    data: { encryptedToken: null, encryptedInsightsToken: null, tokenExpiresAt: null },
  });
  return result.count === 1;
}
