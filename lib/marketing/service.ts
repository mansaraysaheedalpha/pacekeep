import "server-only";

import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { QUALIFIED_STAGES, resolveTouch, summarizeFunnel, type FunnelWindow } from "./logic";
import { attributionChangeSchema, destinationWebsite, type campaignLinkSchema, type campaignSchema } from "./schemas";
import type { z } from "zod";

const fail = (error: string) => ({ ok: false as const, error });
const success = <T>(data: T) => ({ ok: true as const, data });

export async function saveCampaign(ctx: CurrentSession, { id, audienceIds, ...data }: z.output<typeof campaignSchema>) {
  if (ctx.role !== "admin") return fail("Only workspace admins can edit campaigns.");
  const { workspaceId } = ctx;
  return prisma.$transaction(async (tx) => {
    const owner = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: data.ownerId } },
      select: { userId: true },
    });
    if (!owner) return fail("Choose an owner in this workspace.");
    if (data.targetId && !await tx.target.findFirst({
      where: { workspaceId, id: data.targetId }, select: { id: true },
    })) return fail("Choose a target in this workspace.");
    if (data.marketingPlanId && !await tx.marketingPlan.findFirst({
      where: { workspaceId, id: data.marketingPlanId }, select: { id: true },
    })) return fail("Choose a marketing plan in this workspace.");
    if (audienceIds?.length) {
      const count = await tx.audience.count({ where: { workspaceId, id: { in: audienceIds } } });
      if (count !== audienceIds.length) return fail("Choose audiences in this workspace.");
    }

    if (id) {
      const result = await tx.campaign.updateMany({ where: { id, workspaceId }, data });
      if (!result.count) return fail("Campaign not found.");
      if (audienceIds) {
        await tx.campaignAudience.deleteMany({ where: { campaignId: id, campaign: { workspaceId } } });
        if (audienceIds.length) await tx.campaignAudience.createMany({
          data: audienceIds.map((audienceId) => ({ campaignId: id, audienceId })),
        });
      }
      return success({ id });
    }
    const campaign = await tx.campaign.create({
      data: { ...data, workspaceId, createdBy: ctx.userId, ...(audienceIds?.length
        ? { audiences: { create: audienceIds.map((audienceId) => ({ audienceId })) } } : {}) },
      select: { id: true },
    });
    return success(campaign);
  });
}

export async function createCampaignLink(ctx: CurrentSession, data: z.output<typeof campaignLinkSchema>) {
  const { workspaceId } = ctx;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const campaign = await tx.campaign.findFirst({
          where: { id: data.campaignId, workspaceId }, select: { ownerId: true },
        });
        if (!campaign) return fail("Campaign not found.");
        if (ctx.role !== "admin" && campaign.ownerId !== ctx.userId) {
          return fail("Only the campaign owner or a workspace admin can create links.");
        }
        const link = await tx.campaignLink.create({
          data: { ...data, workspaceId, code: randomBytes(6).toString("base64url"), createdBy: ctx.userId },
          select: { id: true },
        });
        return success(link);
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    }
  }
  return fail("Could not create a unique link code. Try again.");
}

// Site-relative landing paths (e.g. "/lp/web?x=1") keep only the path.
function sitePath(value: string): string | null {
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value.split(/[?#]/)[0];
}

type Enquiry = {
  pkCode?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  landingUrl?: string | null;
  selfReportedSource?: string | null;
  createdAt: Date | null;
};

export async function recordWebsiteTouch(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  leadId: string,
  inboundLeadId: string,
  enquiry: Enquiry,
  isNewLead: boolean,
  kind: "website_enquiry" | "booking" = "website_enquiry",
) {
  const code = enquiry.pkCode;
  const link = code ? await tx.campaignLink.findFirst({
    where: { workspaceId, code, campaign: { workspaceId } },
  }) : null;
  const touch = resolveTouch({ ...enquiry, workspaceId }, new Map(link ? [[link.code, link]] : []));
  let landingUrl = null;
  if (enquiry.landingUrl) {
    try {
      landingUrl = sitePath(enquiry.landingUrl) ?? destinationWebsite(enquiry.landingUrl);
    } catch {
      // Attribution metadata is optional and must not block the enquiry.
    }
  }
  const row = await tx.touchpoint.create({
    data: {
      workspaceId, leadId, inboundLeadId, kind, landingUrl,
      occurredAt: enquiry.createdAt ?? new Date(),
      ...(touch ?? { evidence: enquiry.selfReportedSource ? "self_reported" : null }),
    },
    select: { id: true },
  });
  await tx.lead.update({
    where: { id: leadId, workspaceId },
    data: {
      lastTouchpointId: row.id,
      ...(isNewLead ? { firstTouchpointId: row.id, attributedCampaignId: touch?.campaignId ?? null } : {}),
    },
  });
  if (enquiry.selfReportedSource) {
    await tx.lead.updateMany({
      where: { id: leadId, workspaceId, OR: [{ selfReportedSource: null }, { selfReportedSource: "" }] },
      data: { selfReportedSource: enquiry.selfReportedSource },
    });
  }
}

// Run after a stage write, in the same transaction. The null predicate
// preserves the original lock when a lead skips stages or re-enters Meeting.
export function lockQualifiedAttribution(tx: Prisma.TransactionClient, workspaceId: string, leadId: string) {
  return tx.lead.updateMany({
    where: { id: leadId, workspaceId, stage: { in: QUALIFIED_STAGES }, attributionLockedAt: null },
    data: { attributionLockedAt: new Date() },
  });
}

export async function changeAttribution(ctx: CurrentSession, raw: unknown) {
  const parsed = attributionChangeSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const { leadId, campaignId, reason } = parsed.data;
  const { workspaceId } = ctx;
  const where = { id: leadId, workspaceId, ...(ctx.role === "admin" ? {} : { ownerId: ctx.userId }) };
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findFirst({ where, select: { attributedCampaignId: true } });
    if (!lead) return fail("Only the lead owner or a workspace admin can change its attribution.");
    if (campaignId && !await tx.campaign.findFirst({ where: { id: campaignId, workspaceId }, select: { id: true } })) {
      return fail("Campaign not found.");
    }
    if (lead.attributedCampaignId === campaignId) return success(null);
    const updated = await tx.lead.updateMany({
      where: { ...where, attributedCampaignId: lead.attributedCampaignId },
      data: { attributedCampaignId: campaignId, attributionNote: reason },
    });
    if (!updated.count) return fail("Attribution changed while you were editing. Reload and try again.");
    await tx.attributionChange.create({
      data: {
        workspaceId, leadId, fromCampaignId: lead.attributedCampaignId, toCampaignId: campaignId,
        changedBy: ctx.userId, reason,
      },
    });
    return success(null);
  });
}

export function getCampaign(workspaceId: string, id: string) {
  return prisma.campaign.findFirst({
    where: { workspaceId, id },
    include: { audiences: { where: { audience: { workspaceId } }, select: { audienceId: true } } },
  });
}

export async function deleteCampaign(ctx: CurrentSession, id: string) {
  if (ctx.role !== "admin") return fail("Only workspace admins can delete campaigns.");
  const { workspaceId, userId } = ctx;
  const reason = "Campaign deleted";
  return prisma.$transaction(async (tx) => {
    const [campaign] = await tx.$queryRaw<{ id: string; name: string }[]>`
      SELECT id, name FROM campaigns WHERE id = ${id} AND workspace_id = ${workspaceId} FOR UPDATE
    `;
    if (!campaign) return fail("Campaign not found.");

    const credited = { workspaceId, attributedCampaignId: id };
    const leads = await tx.lead.findMany({ where: credited, select: { id: true } });
    if (leads.length) {
      await tx.attributionChange.createMany({
        data: leads.map((lead) => ({
          workspaceId, leadId: lead.id, fromCampaignId: id, fromCampaignName: campaign.name,
          toCampaignId: null, changedBy: userId, reason,
        })),
      });
      await tx.lead.updateMany({
        where: credited, data: { attributedCampaignId: null, attributionNote: reason },
      });
    }
    await tx.campaign.delete({ where: { id, workspaceId } });
    return success(null);
  }, { isolationLevel: "Serializable" });
}

export async function deleteCampaignLink(ctx: CurrentSession, campaignId: string, id: string) {
  if (ctx.role !== "admin") return fail("Only workspace admins can delete tracked links.");
  const deleted = await prisma.campaignLink.deleteMany({ where: { id, campaignId, workspaceId: ctx.workspaceId } });
  return deleted.count ? success(null) : fail("Tracked link not found.");
}

export function listCampaigns(workspaceId: string) {
  return prisma.campaign.findMany({
    where: { workspaceId }, orderBy: { name: "asc" }, select: { id: true, name: true, status: true },
  });
}

export async function campaignFormOptions(workspaceId: string) {
  const [members, targets, workspace, plans, audiences] = await Promise.all([
    prisma.workspaceMember.findMany({
      where: { workspaceId }, orderBy: { user: { name: "asc" } },
      select: { userId: true, user: { select: { name: true } } },
    }),
    prisma.target.findMany({ where: { workspaceId }, select: { id: true, title: true }, orderBy: { title: "asc" } }),
    prisma.workspace.findUnique({ where: { id: workspaceId }, select: { defaultCurrency: true } }),
    prisma.marketingPlan.findMany({ where: { workspaceId }, orderBy: { name: "asc" }, select: { id: true, name: true, status: true } }),
    prisma.audience.findMany({ where: { workspaceId }, orderBy: { name: "asc" }, select: { id: true, name: true, archivedAt: true } }),
  ]);
  return {
    members: members.map(({ userId, user }) => ({ id: userId, name: user.name })),
    targets,
    currency: workspace?.defaultCurrency ?? "",
    plans: plans.map(({ id, name, status }) => ({ id, name, archived: status === "archived" })),
    audiences: audiences.map(({ id, name, archivedAt }) => ({ id, name, archived: archivedAt !== null })),
  };
}

// Touch kinds counted per campaign and link: enquiries and Cal.com bookings.
export const RESPONSE_KINDS = ["website_enquiry", "booking"] as const;

export async function campaignLinks(workspaceId: string, campaignId: string) {
  const [links, branding] = await Promise.all([
    prisma.campaignLink.findMany({
      where: { workspaceId, campaignId }, orderBy: { createdAt: "desc" },
      include: { _count: { select: { touchpoints: { where: { workspaceId, kind: { in: [...RESPONSE_KINDS] } } } } } },
    }),
    prisma.workspaceBranding.findUnique({ where: { workspaceId }, select: { website: true } }),
  ]);
  return { links, website: branding?.website ?? "" };
}

export async function getLeadSource(workspaceId: string, id: string) {
  const lead = await prisma.lead.findFirst({
    where: { workspaceId, id },
    select: {
      firstTouchpointId: true, lastTouchpointId: true, attributedCampaignId: true,
      selfReportedSource: true, attributionNote: true,
    },
  });
  if (!lead) return null;
  const [campaign, touches] = await Promise.all([
    lead.attributedCampaignId ? prisma.campaign.findFirst({
      where: { workspaceId, id: lead.attributedCampaignId }, select: { id: true, name: true },
    }) : null,
    prisma.touchpoint.findMany({
      where: { workspaceId, leadId: id, id: { in: [lead.firstTouchpointId, lead.lastTouchpointId].filter((touch) => touch !== null) } },
      select: { id: true, channel: true, utmSource: true, evidence: true, occurredAt: true, kind: true, campaignLinkId: true },
    }),
  ]);
  const linkIds = touches.flatMap(({ campaignLinkId }) => campaignLinkId ? [campaignLinkId] : []);
  const links = linkIds.length ? await prisma.campaignLink.findMany({
    where: { workspaceId, id: { in: linkIds } },
    select: { id: true, label: true, campaignId: true },
  }) : [];
  const withLink = touches.map((touch) => ({ ...touch, link: links.find((link) => link.id === touch.campaignLinkId) }));
  return {
    campaign, selfReportedSource: lead.selfReportedSource, attributionNote: lead.attributionNote,
    first: withLink.find((touch) => touch.id === lead.firstTouchpointId),
    latest: withLink.find((touch) => touch.id === lead.lastTouchpointId),
  };
}

export async function campaignReport(workspaceId: string, window: FunnelWindow | null, scope?: string | readonly string[]) {
  const campaignId = typeof scope === "string" || scope === undefined ? scope : { in: [...scope] };
  const dateFilter = window ?? undefined;
  const credit = { workspaceId, attributedCampaignId: campaignId };
  const enquiryCounts = prisma.touchpoint.groupBy({
    by: ["campaignId", "kind"],
    where: { workspaceId, kind: { in: [...RESPONSE_KINDS] }, occurredAt: dateFilter, campaignId },
    _count: { _all: true },
  });
  const [leads, enquiries, payments] = await prisma.$transaction([
    prisma.lead.findMany({
      where: credit, orderBy: { company: "asc" },
      select: { id: true, company: true, attributedCampaignId: true, createdAt: true, stage: true, closedAt: true, attributionLockedAt: true },
    }),
    enquiryCounts,
    prisma.payment.findMany({
      where: { workspaceId, receivedOn: dateFilter, lead: credit },
      select: { amount: true, currency: true, receivedOn: true, lead: { select: { attributedCampaignId: true } } },
    }),
  ], { isolationLevel: "RepeatableRead" });

  type Group = { leads: typeof leads; enquiries: number; bookings: number; payments: typeof payments };
  const groups = new Map<string | null, Group>();
  function group(id: string | null) {
    const existing = groups.get(id);
    if (existing) return existing;
    const created: Group = { leads: [], enquiries: 0, bookings: 0, payments: [] };
    groups.set(id, created);
    return created;
  }
  for (const lead of leads) group(lead.attributedCampaignId).leads.push(lead);
  let enquiryTotal = 0;
  let bookingTotal = 0;
  for (const row of enquiries) {
    const g = group(row.campaignId);
    if (row.kind === "booking") {
      g.bookings += row._count._all;
      bookingTotal += row._count._all;
    } else {
      g.enquiries += row._count._all;
      enquiryTotal += row._count._all;
    }
  }
  for (const payment of payments) group(payment.lead.attributedCampaignId).payments.push(payment);
  return {
    leads,
    totals: summarizeFunnel(leads, enquiryTotal, payments, window, bookingTotal),
    forCampaign(id: string | null) {
      const row = group(id);
      return summarizeFunnel(row.leads, row.enquiries, row.payments, window, row.bookings);
    },
  };
}
