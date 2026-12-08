import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { CurrentSession } from "@/lib/auth/session";
import { briefCommand, briefNext, BRIEF_STATES } from "./brief-logic";
import { briefSpec } from "./platform-specs";
import { appendContentVersion } from "./content-version";

const fail = (error: string) => ({ ok: false as const, error });
const done = (id: string) => ({ ok: true as const, data: { id } });
const unavailable = () => fail("This brief or one of its linked records is unavailable in this workspace.");

export async function listBriefs(ctx: CurrentSession) {
  return prisma.creativeBrief.findMany({
    where: { workspaceId: ctx.workspaceId }, orderBy: [{ deadline: "asc" }, { id: "asc" }],
    select: { id: true, title: true, status: true, deadline: true },
  });
}

export async function getBrief(ctx: CurrentSession, id: string) {
  return prisma.creativeBrief.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    include: {
      campaign: { select: { name: true } }, audience: { select: { name: true } },
      assets: { where: { asset: { workspaceId: ctx.workspaceId, status: "ready" } }, include: { asset: { select: { name: true } } } },
    },
  });
}

export async function briefChoices(ctx: CurrentSession) {
  const { workspaceId } = ctx;
  const [campaigns, audiences, content, members, assets] = await Promise.all([
    prisma.campaign.findMany({ where: { workspaceId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.audience.findMany({ where: { workspaceId, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.marketingContent.findMany({ where: { workspaceId }, select: { id: true, campaignId: true,
      versions: { orderBy: { number: "desc" }, take: 1, select: { title: true } } } }),
    prisma.workspaceMember.findMany({ where: { workspaceId }, select: { userId: true, user: { select: { name: true } } }, orderBy: { user: { name: "asc" } } }),
    prisma.marketingAsset.findMany({ where: { workspaceId, status: "ready" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { campaigns, audiences, content: content.map((item) => ({ ...item, name: item.versions[0]?.title ?? "Untitled" })),
    members: members.map((item) => ({ id: item.userId, name: item.user.name })), assets };
}

export async function runBriefCommand(ctx: CurrentSession, raw: unknown) {
  if (ctx.role !== "admin") return fail("Only workspace admins can edit creative briefs.");
  const parsed = briefCommand.safeParse(raw);
  if (!parsed.success) return fail("Check the brief fields, links and required selections.");
  const data = parsed.data;
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx) => {
      const brief = data.id ? await tx.creativeBrief.findFirst({ where: { id: data.id, workspaceId } }) : null;
      if (data.id && !brief) return unavailable();
      if (data.kind === "save") {
        if (brief && brief.status !== "draft") return fail("Only draft briefs can be edited.");
        const { campaignId, audienceId, contentId, deadline, applyBrand, referenceIds, ...fields } = data.input;
        const people = [...new Set([fields.ownerId, ...(fields.assigneeId ? [fields.assigneeId] : [])])];
        const [campaign, audience, membership, assets, content, kit] = await Promise.all([
          tx.campaign.findFirst({ where: { id: campaignId, workspaceId }, select: { id: true } }),
          tx.audience.findFirst({ where: { id: audienceId, workspaceId, archivedAt: null }, select: { id: true } }),
          tx.workspaceMember.count({ where: { workspaceId, userId: { in: people } } }),
          tx.marketingAsset.count({ where: { workspaceId, id: { in: referenceIds }, status: "ready" } }),
          contentId ? tx.marketingContent.findFirst({ where: { id: contentId, workspaceId, OR: [{ campaignId }, { campaignId: null }] }, select: { id: true } }) : null,
          applyBrand ? tx.marketingBrandKit.findUnique({ where: { workspaceId }, include: {
            files: { where: { asset: { workspaceId, status: "ready" } }, select: { role: true, usage: true, asset: { select: { name: true } } } },
          } }) : null,
        ]);
        if (!campaign || !audience || membership !== people.length || assets !== referenceIds.length || (contentId && !content)) return unavailable();
        if (applyBrand && !kit) return fail("Save a brand kit before applying it to a brief.");
        const values = {
          ...fields, campaignId, audienceId, contentId, deadline: new Date(deadline + "T00:00:00Z"),
          specs: briefSpec(fields.platform, fields.format)!,
          brandSnapshot: kit ? { rules: kit.rules, files: kit.files } as Prisma.InputJsonObject : Prisma.DbNull,
        };
        const refs = referenceIds.map((assetId) => ({ assetId, kind: "reference" as const }));
        const saved = brief
          ? await tx.creativeBrief.update({ where: { id: brief.id, workspaceId }, data: { ...values, assets: { deleteMany: { kind: "reference" }, create: refs } } })
          : await tx.creativeBrief.create({ data: { ...values, workspaceId, assets: { create: refs } } });
        return done(saved.id);
      }
      if (!brief) return unavailable();
      if (data.kind === "delete") {
        await tx.creativeBrief.delete({ where: { id: brief.id, workspaceId } });
        return done(brief.id);
      }
      if (data.kind === "deliverable") {
        if (brief.status !== "in_progress") return fail("Move the brief to In progress before adding deliverables.");
        if (!await tx.marketingAsset.findFirst({ where: { id: data.assetId, workspaceId, status: "ready" }, select: { id: true } })) return unavailable();
        await tx.creativeBriefAsset.createMany({ data: [{ briefId: brief.id, assetId: data.assetId, kind: "deliverable", round: brief.deliveryRound }], skipDuplicates: true });
        return done(brief.id);
      }
      if (brief.status !== data.previous || !briefNext(brief.status).includes(data.status)) {
        return fail("The brief status changed. Refresh and choose an available next step.");
      }
      if (data.status === "ready" && (!brief.campaignId || !brief.audienceId)) return fail("Choose a campaign and an audience before marking this brief Ready.");
      if (data.status === "accepted" && !data.deliverableId) return fail("Choose the deliverable to accept.");
      let acceptedAssetId: string | undefined;
      if (data.status === "delivered" || data.status === "accepted") {
        const delivery = await tx.creativeBriefAsset.findFirst({ where: {
          briefId: brief.id, kind: "deliverable", round: brief.deliveryRound,
          ...(data.deliverableId ? { assetId: data.deliverableId } : {}), asset: { workspaceId, status: "ready" },
        }, select: { assetId: true } });
        if (!delivery) return fail("Add a ready deliverable for the current round.");
        if (data.status === "accepted") acceptedAssetId = delivery.assetId;
        if (data.status === "accepted" && data.attach) {
          const content = brief.contentId && await tx.marketingContent.findFirst({
            where: { id: brief.contentId, workspaceId, OR: [{ campaignId: brief.campaignId }, { campaignId: null }] },
            select: { id: true, versions: { orderBy: { number: "desc" }, take: 1, include: {
              assets: { where: { asset: { workspaceId, status: "ready" } }, select: { assetId: true } },
            } } },
          });
          if (!content || !content.versions[0]) return fail("This brief needs a linked content item to attach a deliverable.");
          const latest = content.versions[0];
          const attached = [...new Set([...latest.assets.map(({ assetId }) => assetId), delivery.assetId])];
          if (attached.length > 25) return fail("This content version already has 25 attachments.");
          await appendContentVersion(tx, workspaceId, content.id, latest, attached);
        }
      }
      await tx.creativeBrief.update({ where: { id: brief.id, workspaceId }, data: {
        status: data.status, ...(acceptedAssetId ? { acceptedAssetId, acceptedAt: new Date() } : {}), ...(data.status === "changes_requested" ? { deliveryRound: { increment: 1 } } : {}),
      } });
      const recipients = await tx.workspaceMember.findMany({
        where: { workspaceId, userId: { in: [brief.ownerId, ...(brief.assigneeId ? [brief.assigneeId] : [])] } },
        select: { userId: true },
      });
      const preferences = await tx.notificationPreferences.findMany({ where: { userId: { in: recipients.map(({ userId }) => userId) }, notifyCreativeBriefStatus: true }, select: { userId: true } });
      if (preferences.length) await tx.notification.createMany({ data: preferences.map(({ userId }) => ({
        workspaceId, userId, kind: "creative_brief_status", actorUserId: ctx.userId,
        payload: { briefId: brief.id, title: brief.title, status: BRIEF_STATES[data.status], url: `/marketing/content/briefs/${brief.id}` },
      })) });
      return done(brief.id);
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2003", "P2034"].includes(error.code)) {
      return fail("A linked record changed. Refresh the brief and try again.");
    }
    throw error;
  }
}
