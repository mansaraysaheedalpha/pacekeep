import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { hasExactPublicationApproval, matchesApprovedTarget } from "./content-approval";
import { appendContentVersion } from "./content-version";
import { normalizeLineBreaks } from "./line-breaks";
import { sameAssetSet } from "./assets/logic";
import { metaDestination, metaDestinationPrefix } from "./meta/accounts";
import { publishToMeta } from "./meta/publish";

const id = z.string().min(1).max(100);
const optionalId = z.union([id, z.literal("")]).transform((value) => value || null);
const schedule = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
  .transform((value) => value + ":00Z").pipe(z.iso.datetime()).transform((value) => new Date(value));
const postUrl = z.url({ protocol: /^https$/ }).max(2000).refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password;
}, "Enter a public HTTPS link.");
const slot = {
  destinationAccountId: z.string().trim().max(160),
  connectedAccountId: optionalId.optional(),
  scheduledAt: schedule,
};
const command = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("save"), contentId: optionalId, campaignId: optionalId,
    title: z.string().trim().min(1).max(160), body: z.string().transform(normalizeLineBreaks).pipe(z.string().trim().min(1).max(10_000)),
    assetIds: z.array(z.uuid()).max(25).transform((ids) => [...new Set(ids)]).optional(),
  }),
  z.object({ kind: z.literal("plan"), contentId: id, publicationId: optionalId, ...slot }),
  z.object({ kind: z.literal("submit"), publicationId: id }),
  z.object({ kind: z.literal("decide"), publicationId: id, revision: z.coerce.number().int().positive(), decision: z.enum(["approve", "decline"]) }),
  z.object({ kind: z.literal("record"), publicationId: id, revision: z.coerce.number().int().positive(), url: postUrl }),
  z.object({ kind: z.literal("publishMeta"), publicationId: id, revision: z.coerce.number().int().positive() }),
  z.object({ kind: z.literal("resolveMeta"), publicationId: id, revision: z.coerce.number().int().positive(),
    resolution: z.enum(["found", "absent", "cancelPreparation"]), url: z.union([postUrl, z.literal("")]), confirm: z.literal("yes"),
  }),
  z.object({ kind: z.literal("pause"), paused: z.enum(["yes", "no"]) }),
  z.object({ kind: z.literal("permission"), userId: id, allowed: z.enum(["yes", "no"]) }),
  z.object({ kind: z.literal("delete"), contentId: id, confirm: z.literal("yes") }),
]);

const failure = (error: string) => ({ ok: false as const, error });
const success = { ok: true as const, data: null };
const inaccessible = () => failure("This item is unavailable or you don’t have permission.");
const adminCommands = new Set(["decide", "pause", "permission", "delete", "resolveMeta"]);

function contentOwnedBy(ctx: CurrentSession) {
  return { workspaceId: ctx.workspaceId, ...(ctx.role === "admin" ? {} : { authorId: ctx.userId }) };
}

export async function runContentCommand(ctx: CurrentSession, input: unknown) {
  const parsed = command.safeParse(input);
  if (!parsed.success) return failure("Check the required fields and use a valid UTC date, time or HTTPS link.");
  const data = parsed.data;
  const { userId, workspaceId } = ctx;
  if (adminCommands.has(data.kind) && ctx.role !== "admin") return inaccessible();
  if (data.kind === "publishMeta") return publishToMeta(ctx, data.publicationId, data.revision);

  try {
    return await prisma.$transaction(async (tx) => {
      if (data.kind === "pause") {
        await tx.workspace.update({ where: { id: workspaceId }, data: { marketingPublishingPaused: data.paused === "yes" } });
        return success;
      }
      if (data.kind === "permission") {
        const changed = await tx.workspaceMember.updateMany({
          where: { workspaceId, userId: data.userId }, data: { canPublishMarketing: data.allowed === "yes" },
        });
        return changed.count ? success : inaccessible();
      }
      if (data.kind === "delete") {
        const removed = await tx.marketingContent.deleteMany({ where: {
          id: data.contentId, workspaceId, publications: { none: { publishedAt: null, metaAttempt: { isNot: null } } },
        } });
        return removed.count ? success : inaccessible();
      }
      if (data.kind === "save") {
        const { contentId, campaignId, title, body, assetIds } = data;
        if (campaignId && !await tx.campaign.findFirst({ where: { id: campaignId, workspaceId }, select: { id: true } })) return inaccessible();
        if (assetIds?.length) {
          const count = await tx.marketingAsset.count({ where: { workspaceId, status: "ready", id: { in: assetIds } } });
          if (count !== assetIds.length) return failure("Choose assets that are ready in this workspace.");
        }
        const withAssets = (ids: string[]) => ids.length ? { assets: { create: ids.map((assetId) => ({ assetId })) } } : {};
        if (!contentId) {
          await tx.marketingContent.create({
            data: { workspaceId, campaignId, authorId: userId, versions: { create: { number: 1, title, body, ...withAssets(assetIds ?? []) } } },
          });
          return success;
        }
        const content = await tx.marketingContent.findFirst({
          where: { ...contentOwnedBy(ctx), id: contentId },
          include: { versions: { orderBy: { number: "desc" }, take: 1, include: {
            assets: { where: { asset: { workspaceId } }, select: { assetId: true } },
          } } },
        });
        if (!content) return inaccessible();
        const latest = content.versions[0];
        const currentAssets = latest.assets.map(({ assetId }) => assetId);
        const nextAssets = assetIds ?? currentAssets;
        if (content.campaignId !== campaignId) {
          await tx.marketingContent.update({ where: { id: contentId, workspaceId }, data: { campaignId } });
        }
        if (latest.title !== title || latest.body !== body || !sameAssetSet(currentAssets, nextAssets)) {
          await appendContentVersion(tx, workspaceId, contentId, { number: latest.number, title, body }, nextAssets);
        }
        return success;
      }
      if (data.kind === "plan") {
        const { contentId, publicationId, connectedAccountId, scheduledAt } = data;
        let destinationAccountId = data.destinationAccountId;
        if (connectedAccountId) {
          const account = await tx.marketingMetaAccount.findFirst({
            where: { id: connectedAccountId, workspaceId, encryptedToken: { not: null } }, select: { id: true },
          });
          if (!account) return inaccessible();
          destinationAccountId = metaDestination(account.id);
        } else if (!destinationAccountId || destinationAccountId.startsWith(metaDestinationPrefix)) {
          return failure("Enter a manual destination or choose a connected account.");
        }
        const content = await tx.marketingContent.findFirst({
          where: { ...contentOwnedBy(ctx), id: contentId },
          include: { versions: { orderBy: { number: "desc" }, take: 1, select: { id: true } } },
        });
        if (!content) return inaccessible();
        const target = { versionId: content.versions[0].id, destinationAccountId, scheduledAt };
        if (!publicationId) {
          await tx.marketingPublication.create({ data: { ...target, workspaceId, contentId } });
          return success;
        }
        const publication = await tx.marketingPublication.findFirst({
          where: { id: publicationId, workspaceId, contentId, publishedAt: null, metaAttempt: null },
        });
        if (!publication) return inaccessible();
        if (!matchesApprovedTarget(publication, target)) {
          await tx.marketingPublication.update({
            where: { id: publication.id, workspaceId }, data: { ...target, revision: { increment: 1 }, submitted: false },
          });
        }
        return success;
      }

      const publication = await tx.marketingPublication.findFirst({
        where: {
          id: data.publicationId, workspaceId,
          content: data.kind === "submit" ? contentOwnedBy(ctx) : { workspaceId },
        },
        include: { decisions: { orderBy: { revision: "desc" }, take: 1 }, metaAttempt: true },
      });
      if (!publication) return inaccessible();
      const decision = publication.decisions[0];
      const currentDecision = decision?.revision === publication.revision ? decision : null;
      if (data.kind === "resolveMeta") {
        const attempt = publication.metaAttempt;
        if (publication.publishedAt || !attempt || attempt.remotePostId || attempt.revision !== data.revision
          || publication.revision !== data.revision) return inaccessible();
        if (data.resolution === "cancelPreparation" ? !attempt.canResumePreparation
          : attempt.canResumePreparation || Date.now() - attempt.startedAt.getTime() < 600_000) {
          return failure("Wait ten minutes from the attempt and refresh the queue before confirming its outcome.");
        }
        const account = await tx.marketingMetaAccount.findFirst({
          where: { id: publication.destinationAccountId.slice(metaDestinationPrefix.length), workspaceId },
          select: { platform: true },
        });
        if (!account || !publication.destinationAccountId.startsWith(metaDestinationPrefix)) return inaccessible();
        if (data.resolution === "found") {
          if (!data.url) return failure("Enter the public post link.");
          const host = new URL(data.url).hostname;
          const platformDomain = { facebook: "facebook.com", instagram: "instagram.com", linkedin: "linkedin.com" }[account.platform];
          if (host !== platformDomain && !host.endsWith("." + platformDomain)) {
            return failure("Enter a link from the approved platform.");
          }
          await tx.marketingPublication.update({
            where: { id: publication.id, workspaceId },
            data: { publishedUrl: data.url, publishedAt: new Date(), publishedBy: attempt.publisherId },
          });
        } else {
          const latest = await tx.marketingContentVersion.findFirst({
            where: { contentId: publication.contentId, content: { workspaceId } },
            orderBy: { number: "desc" }, select: { id: true },
          });
          if (!latest) return inaccessible();
          await tx.marketingMetaPublicationAttempt.deleteMany({ where: { publicationId: publication.id, publication: { workspaceId } } });
          await tx.marketingPublication.update({
            where: { id: publication.id, workspaceId },
            data: { versionId: latest.id, revision: { increment: 1 }, submitted: false },
          });
        }
        return success;
      }
      if (data.kind === "record") {
        const membership = await tx.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId, userId } },
          select: { canPublishMarketing: true, workspace: { select: { marketingPublishingPaused: true } } },
        });
        if (!membership?.canPublishMarketing) return inaccessible();
        if (publication.publishedAt) {
          return publication.publishedUrl === data.url ? success : failure("This publication already has a recorded link.");
        }
        if (membership.workspace.marketingPublishingPaused) return failure("Publishing is paused for this workspace.");
        if (publication.destinationAccountId.startsWith(metaDestinationPrefix)) {
          return failure("Use connected publishing for this destination.");
        }
        if (!hasExactPublicationApproval(data.revision, currentDecision, publication)) {
          return failure("The current version, account and schedule need approval.");
        }
        await tx.marketingPublication.update({
          where: { workspaceId, id: publication.id },
          data: { publishedUrl: data.url, publishedAt: new Date(), publishedBy: userId },
        });
        return success;
      }
      if (publication.publishedAt) return failure("This publication has already been recorded.");
      if (data.kind === "submit") {
        if (currentDecision?.approved || (publication.submitted && !currentDecision)) return success;
        await tx.marketingPublication.update({
          where: { workspaceId, id: publication.id },
          data: { submitted: true, ...(currentDecision ? { revision: { increment: 1 } } : {}) },
        });
        return success;
      }
      if (data.revision !== publication.revision || !publication.submitted || currentDecision) {
        return failure("This request has changed. Refresh it before reviewing.");
      }
      await tx.marketingApproval.create({
        data: {
          publicationId: publication.id, revision: publication.revision, versionId: publication.versionId,
          destinationAccountId: publication.destinationAccountId, scheduledAt: publication.scheduledAt,
          approved: data.decision === "approve", reviewerId: userId,
        },
      });
      return success;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code)) {
      return failure("Another change was saved first. Refresh and try again.");
    }
    throw error;
  }
}

export async function contentWorkspaceView(ctx: CurrentSession) {
  const { workspaceId, userId, role } = ctx;
  const versionAssets = {
    where: { asset: { workspaceId, status: "ready" as const } },
    select: { asset: { select: { id: true, name: true } } },
  };
  const [content, publications, campaigns, settings, members, assets, metaAccounts] = await prisma.$transaction([
    prisma.marketingContent.findMany({
      where: { workspaceId }, orderBy: { createdAt: "desc" },
      include: { versions: { orderBy: { number: "desc" }, include: { assets: versionAssets } } },
    }),
    prisma.marketingPublication.findMany({
      where: { workspaceId, content: { workspaceId } }, orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
      include: {
        version: { include: { assets: versionAssets } }, decisions: { orderBy: { revision: "desc" } },
        metaAttempt: { select: { remotePostId: true, startedAt: true, canResumePreparation: true } },
      },
    }),
    prisma.campaign.findMany({ where: { workspaceId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { canPublishMarketing: true, workspace: { select: { marketingPublishingPaused: true } } },
    }),
    prisma.workspaceMember.findMany({
      where: { workspaceId, ...(role === "admin" ? {} : { userId }) }, orderBy: { user: { name: "asc" } },
      select: { userId: true, canPublishMarketing: true, user: { select: { name: true } } },
    }),
    prisma.marketingAsset.findMany({
      where: { workspaceId, status: "ready" }, orderBy: { name: "asc" }, select: { id: true, name: true },
    }),
    prisma.marketingMetaAccount.findMany({
      where: { workspaceId }, orderBy: { label: "asc" },
      select: { id: true, platform: true, label: true, encryptedToken: true },
    }),
  ], { isolationLevel: "RepeatableRead" });
  return {
    content, publications, campaigns, members, assets,
    metaAccounts: metaAccounts.map(({ encryptedToken, ...account }) => ({ ...account, connected: !!encryptedToken })),
    canPublish: settings?.canPublishMarketing ?? false,
    paused: settings?.workspace.marketingPublishingPaused ?? false,
  };
}
