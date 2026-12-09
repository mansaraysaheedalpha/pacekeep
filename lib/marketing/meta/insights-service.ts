import "server-only";
import { z } from "zod";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { metaDestinationPrefix } from "./accounts";
import { getMetaPostInsights, MetaRequestError } from "./client";
import { metaAccountContext, openMetaCredential } from "./credentials";

const unavailable = { ok: false as const, error: "Insights are unavailable for this publication." };
const reconnect = { ok: false as const, error: "Ask a workspace admin to reconnect this account with insights access." };

export async function readMetaPostInsights(ctx: CurrentSession, input: unknown) {
  const id = z.string().cuid().safeParse(input);
  if (!id.success) return unavailable;
  const { workspaceId } = ctx;
  const post = await prisma.marketingPublication.findFirst({
    where: {
      id: id.data, workspaceId, content: { workspaceId }, publishedAt: { not: null },
      destinationAccountId: { startsWith: metaDestinationPrefix },
    },
    select: { destinationAccountId: true, revision: true, metaAttempt: { select: { remotePostId: true, revision: true } } },
  });
  if (!post?.metaAttempt?.remotePostId || post.metaAttempt.revision !== post.revision) return unavailable;
  const account = await prisma.marketingMetaAccount.findFirst({
    where: { workspaceId, id: post.destinationAccountId.slice(metaDestinationPrefix.length), encryptedToken: { not: null } },
    select: { platform: true, remoteId: true, encryptedToken: true, encryptedInsightsToken: true },
  });
  if (!account) return reconnect;
  const { platform, remoteId } = account;
  if (platform === "linkedin") return { ok: false as const, error: "LinkedIn post insights are not available yet." };
  const credential = platform === "instagram" ? account.encryptedInsightsToken : account.encryptedToken;
  if (!credential) return reconnect;
  try {
    const context = metaAccountContext(workspaceId, platform === "instagram" ? "instagram-insights" : platform, remoteId);
    const token = openMetaCredential(credential, context);
    const metrics = await getMetaPostInsights(platform, post.metaAttempt.remotePostId, token);
    return { ok: true as const, data: { metrics, checkedAt: new Date().toISOString() } };
  } catch (error) {
    if (error instanceof MetaRequestError && error.outcome === "rejected") {
      return { ok: false as const, error: "Meta did not provide insights for this post. Check whether it still exists and whether the account has insights access." };
    }
    return { ok: false as const, error: "Could not load insights right now. Try again shortly." };
  }
}
