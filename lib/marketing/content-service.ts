import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { matchesApprovedTarget } from "./content-approval";
import { sameAssetSet } from "./assets/logic";

const id = z.string().min(1).max(100);
const optionalId = z.union([id, z.literal("")]).transform((value) => value || null);
const schedule = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
  .transform((value) => value + ":00Z").pipe(z.iso.datetime()).transform((value) => new Date(value));
const postUrl = z.url({ protocol: /^https$/ }).max(2000).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password;
}, "Enter a public HTTPS link.");
const slot = { destinationAccountId: z.string().trim().min(1).max(160), scheduledAt: schedule };
const command = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("save"), contentId: optionalId, campaignId: optionalId,
    title: z.string().trim().min(1).max(160), body: z.string().trim().min(1).max(10_000),
    assetIds: z.array(z.uuid()).max(25).transform((ids) => [...new Set(ids)]).optional(),
  }),
  z.object({ kind: z.literal("plan"), contentId: id, publicationId: optionalId, ...slot }),
  z.object({ kind: z.literal("submit"), publicationId: id }),
  z.object({ kind: z.literal("decide"), publicationId: id, revision: z.coerce.number().int().positive(), decision: z.enum(["approve", "decline"]) }),
  z.object({ kind: z.literal("record"), publicationId: id, revision: z.coerce.number().int().positive(), url: postUrl }),
  z.object({ kind: z.literal("pause"), paused: z.enum(["yes", "no"]) }),
  z.object({ kind: z.literal("permission"), userId: id, allowed: z.enum(["yes", "no"]) }),
  z.object({ kind: z.literal("delete"), contentId: id, confirm: z.literal("yes") }),
]);

const failure = (error: string) => ({ ok: false as const, error });
const success = { ok: true as const, data: null };
const inaccessible = () => failure("This item is unavailable or you don’t have permission.");
const adminCommands = new Set(["decide", "pause", "permission", "delete"]);

function contentOwnedBy(ctx: CurrentSession) {
  return { workspaceId: ctx.workspaceId, ...(ctx.role === "admin" ? {} : { authorId: ctx.userId }) };
}

export async function runContentCommand(ctx: CurrentSession, input: unknown) {
  const parsed = command.safeParse(input);
  if (!parsed.success) return failure("Check the required fields and use a valid UTC date, time or HTTPS link.");
  const data = parsed.data;
  const { userId, workspaceId } = ctx;
  if (adminCommands.has(data.kind) && ctx.role !== "admin") return inaccessible();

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
        const removed = await tx.marketingContent.deleteMany({ where: { id: data.contentId, workspaceId } });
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
          const version = await tx.marketingContentVersion.create({
            data: { contentId, number: latest.number + 1, title, body, ...withAssets(nextAssets) },
          });
          await tx.marketingPublication.updateMany({
            where: { workspaceId, contentId, publishedAt: null },
            data: { versionId: version.id, revision: { increment: 1 }, submitted: false },
          });
        }
        return success;
      }
      if (data.kind === "plan") {
        const { contentId, publicationId, destinationAccountId, scheduledAt } = data;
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
          where: { id: publicationId, workspaceId, contentId, publishedAt: null },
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
        include: { decisions: { orderBy: { revision: "desc" }, take: 1 } },
      });
      if (!publication) return inaccessible();
      const decision = publication.decisions[0];
      const currentDecision = decision?.revision === publication.revision ? decision : null;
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
        if (data.revision !== publication.revision || !currentDecision?.approved || !matchesApprovedTarget(currentDecision, publication)) {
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
  const [content, publications, campaigns, settings, members, assets] = await prisma.$transaction([
    prisma.marketingContent.findMany({
      where: { workspaceId }, orderBy: { createdAt: "desc" },
      include: { versions: { orderBy: { number: "desc" }, include: { assets: versionAssets } } },
    }),
    prisma.marketingPublication.findMany({
      where: { workspaceId, content: { workspaceId } }, orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
      include: { version: { include: { assets: versionAssets } }, decisions: { orderBy: { revision: "desc" } } },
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
  ], { isolationLevel: "RepeatableRead" });
  return {
    content, publications, campaigns, members, assets, canPublish: settings?.canPublishMarketing ?? false,
    paused: settings?.workspace.marketingPublishingPaused ?? false,
  };
}
