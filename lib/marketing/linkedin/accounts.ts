import "server-only";
import { z } from "zod";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { metaAccountContext, sealMetaCredential } from "../meta/credentials";
import { listLinkedInOrganizations } from "./client";

export const linkedInGrant = z.object({ token: z.string().min(1), expiresAt: z.number() });

export async function availableLinkedInOrganizations(ctx: CurrentSession, token: string) {
  if (ctx.role !== "admin") return [];
  return listLinkedInOrganizations(token);
}

export async function connectLinkedInOrganization(ctx: CurrentSession, grant: z.infer<typeof linkedInGrant>, input: unknown) {
  const id = z.string().regex(/^\d{1,40}$/).safeParse(input);
  if (ctx.role !== "admin" || !id.success || grant.expiresAt <= Date.now()) return false;
  const organization = (await availableLinkedInOrganizations(ctx, grant.token)).find((entry) => entry.id === id.data);
  if (!organization) return false;
  return prisma.$transaction(async (tx) => {
    const actor = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: ctx.userId } },
      select: { role: true },
    });
    if (actor?.role !== "admin") return false;
    const identity = { workspaceId: ctx.workspaceId, platform: "linkedin" as const, remoteId: organization.id };
    const encryptedToken = sealMetaCredential(grant.token, metaAccountContext(ctx.workspaceId, "linkedin", organization.id));
    const data = { label: organization.name, encryptedToken, encryptedInsightsToken: null, tokenExpiresAt: new Date(grant.expiresAt) };
    await tx.marketingMetaAccount.upsert({
      where: { workspaceId_platform_remoteId: identity }, create: { ...identity, ...data }, update: data,
    });
    return true;
  });
}
