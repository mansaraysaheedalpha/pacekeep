import "server-only";

import { Prisma } from "@prisma/client";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { adminLandingCommands, draftDiffersFromSnapshot, isValidSlug, landingCommand, publicLandingBody } from "./logic";

const failure = (error: string) => ({ ok: false as const, error });
const success = { ok: true as const, data: null };
const inaccessible = () => failure("This page is unavailable or you don’t have permission.");

// Members edit their own pages; the workspace admin (Marketing lead) edits all.
function editableBy(ctx: CurrentSession) {
  return { workspaceId: ctx.workspaceId, ...(ctx.role === "admin" ? {} : { authorId: ctx.userId }) };
}

// The pk_c code of the campaign's first tracked link, or null.
async function campaignCode(tx: Prisma.TransactionClient, workspaceId: string, campaignId: string | null) {
  if (!campaignId) return null;
  const link = await tx.campaignLink.findFirst({
    where: { workspaceId, campaignId, campaign: { workspaceId } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { code: true },
  });
  return link?.code ?? null;
}

export async function runLandingCommand(ctx: CurrentSession, input: unknown) {
  const parsed = landingCommand.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0]?.message && parsed.error.issues[0].code === "custom"
    ? parsed.error.issues[0].message : "Check the required fields and their lengths.");
  const data = parsed.data;
  const { workspaceId, userId } = ctx;
  if (adminLandingCommands.has(data.kind) && ctx.role !== "admin") return inaccessible();

  try {
    return await prisma.$transaction(async (tx) => {
      if (data.kind === "save") {
        const { kind: _kind, pageId, campaignId, sections, ...fields } = data;
        if (campaignId && !await tx.campaign.findFirst({ where: { id: campaignId, workspaceId }, select: { id: true } })) {
          return inaccessible();
        }
        const rows = sections.map((section, position) => ({ ...section, position }));
        if (!pageId) {
          await tx.landingPage.create({
            data: { ...fields, workspaceId, campaignId, authorId: userId, sections: { create: rows } },
          });
          return success;
        }
        const page = await tx.landingPage.findFirst({ where: { ...editableBy(ctx), id: pageId }, select: { id: true } });
        if (!page) return inaccessible();
        await tx.landingPageSection.deleteMany({ where: { landingPageId: page.id, landingPage: { workspaceId } } });
        await tx.landingPage.update({
          where: { id: page.id, workspaceId },
          data: { ...fields, campaignId, sections: { create: rows } },
        });
        return success;
      }
      if (data.kind === "delete") {
        const removed = await tx.landingPage.deleteMany({ where: {
          ...editableBy(ctx), id: data.pageId,
          // Only the Marketing lead can take a live page down.
          ...(ctx.role === "admin" ? {} : { publishedAt: null }),
        } });
        return removed.count ? success : inaccessible();
      }
      const page = await tx.landingPage.findFirst({
        where: { id: data.pageId, workspaceId },
        include: { sections: { orderBy: { position: "asc" } } },
      });
      if (!page) return inaccessible();
      await tx.landingPagePublishedSection.deleteMany({ where: { landingPageId: page.id, landingPage: { workspaceId } } });
      if (data.kind === "unpublish") {
        await tx.landingPage.update({
          where: { id: page.id, workspaceId },
          data: {
            publishedSlug: null, publishedTitle: null, publishedDescription: null, publishedHeadline: null,
            publishedIntro: null, publishedCtaLabel: null, publishedCtaHref: null, publishedCampaignId: null,
            publishedCampaignCode: null, publishedAt: null, publishedBy: null,
          },
        });
        return success;
      }
      const code = await campaignCode(tx, workspaceId, page.campaignId);
      if (page.campaignId && !code) return failure("Add a tracked link to this campaign before publishing.");
      await tx.landingPage.update({
        where: { id: page.id, workspaceId },
        data: {
          publishedSlug: page.slug, publishedTitle: page.title, publishedDescription: page.description,
          publishedHeadline: page.headline, publishedIntro: page.intro, publishedCtaLabel: page.ctaLabel,
          publishedCtaHref: page.ctaHref, publishedCampaignId: page.campaignId, publishedCampaignCode: code,
          publishedAt: new Date(), publishedBy: userId,
          publishedSections: { create: page.sections.map(({ position, heading, body }) => ({ position, heading, body })) },
        },
      });
      return success;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return failure("Another page in this workspace already uses that address.");
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return failure("Another change was saved first. Refresh and try again.");
    }
    throw error;
  }
}

export async function landingPagesView(ctx: CurrentSession) {
  const { workspaceId } = ctx;
  const [pages, campaigns] = await prisma.$transaction([
    prisma.landingPage.findMany({
      where: { workspaceId }, orderBy: { createdAt: "desc" },
      include: {
        sections: { orderBy: { position: "asc" } },
        publishedSections: { orderBy: { position: "asc" } },
        campaign: { select: { name: true } },
        author: { select: { name: true } },
        publisher: { select: { name: true } },
      },
    }),
    prisma.campaign.findMany({ where: { workspaceId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ], { isolationLevel: "RepeatableRead" });
  return {
    campaigns,
    pages: pages.map((page) => ({
      ...page,
      canEdit: ctx.role === "admin" || page.authorId === ctx.userId,
      hasUnpublishedChanges: draftDiffersFromSnapshot(page, page),
    })),
  };
}

// Public read used by the website: only the published snapshot, only in the
// configured workspace.
export async function getPublishedLandingPage(workspaceId: string, slug: string) {
  if (!workspaceId || !isValidSlug(slug)) return null;
  const page = await prisma.landingPage.findFirst({
    where: { workspaceId, publishedSlug: slug, publishedAt: { not: null } },
    include: { publishedSections: { orderBy: { position: "asc" } } },
  });
  return page ? publicLandingBody(page) : null;
}
