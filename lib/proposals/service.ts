import "server-only";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";

import { proposalAcceptedValue } from "@/lib/crm/deal-value";
import { prisma } from "@/lib/db/prisma";
import { lockQualifiedAttribution } from "@/lib/marketing/service";
import { workspaceCurrency } from "@/lib/workspace-currency-service";
import type { LeadStageValue } from "@/lib/crm/constants";
import {
  canApproveDiscount,
  canManageProposal,
  canTransition,
  checkPrice,
  copyPackageToItem,
  isEditable,
  nextVersion,
  offerUsage,
  proposalLabel,
  proposalTotals,
  sendBlocker,
  SECTION_KEYS,
  stageAfter,
  type Sections,
} from "@/lib/proposals/logic";

// All proposal changes go through here, from the screens and from the
// assistant, so the rules are enforced in one place.

export type Ctx = { workspaceId: string; userId: string; role: string; by?: "assistant" };
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const CURRENCIES = ["USD", "SLE", "EUR", "GBP"] as const;
const fail = (error: string) => ({ ok: false as const, error });

function json(o: Record<string, unknown>) {
  return JSON.parse(JSON.stringify(o, (_k, v) => (v instanceof Date ? v.toISOString() : v)));
}

// Undo log (same table the assistant uses).
async function record(ctx: Ctx, kind: string, label: string, targetId: string, before: Record<string, unknown> = {}, after: Record<string, unknown> = {}) {
  const a = await prisma.assistantAction.create({
    data: { workspaceId: ctx.workspaceId, userId: ctx.userId, kind, label, targetId, before: json(before), after: json(after) },
    select: { id: true },
  });
  return a.id;
}

function revalidate(leadId: string, proposalId?: string) {
  revalidatePath(`/crm/${leadId}`);
  if (proposalId) revalidatePath(`/crm/proposals/${proposalId}`);
  revalidatePath("/crm", "layout");
}

async function loadForWrite(ctx: Ctx, id: string) {
  const p = await prisma.proposal.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    include: { items: { orderBy: { position: "asc" } }, lead: { select: { id: true, ownerId: true, stage: true, company: true } } },
  });
  if (!p) return { error: "Proposal not found." } as const;
  if (!canManageProposal({ userId: ctx.userId, role: ctx.role }, p, p.lead)) {
    return { error: "Only the lead's owner, the proposal's creator or an admin can change this proposal." } as const;
  }
  return { p } as const;
}

export async function getProposal(workspaceId: string, id: string) {
  return prisma.proposal.findFirst({
    where: { id, workspaceId },
    include: {
      items: { orderBy: { position: "asc" } },
      lead: { select: { id: true, company: true, contactName: true, ownerId: true, stage: true } },
      creator: { select: { name: true } },
    },
  });
}

export async function listProposals(workspaceId: string, leadId?: string) {
  return prisma.proposal.findMany({
    where: { workspaceId, ...(leadId ? { leadId } : {}) },
    orderBy: [{ number: "desc" }, { version: "desc" }],
    include: { items: { select: { billing: true, quantity: true, unitPrice: true, approval: true } }, lead: { select: { company: true } } },
    take: 200,
  });
}

export async function createProposal(ctx: Ctx, leadId: string, opts: { currency?: string; validDays?: number } = {}): Promise<Result<{ id: string; label: string; undoId: string }>> {
  const lead = await prisma.lead.findFirst({ where: { id: leadId, workspaceId: ctx.workspaceId }, select: { id: true, company: true } });
  if (!lead) return fail("Lead not found.");
  const currency = (CURRENCIES as readonly string[]).includes(opts.currency ?? "") ? opts.currency! : await workspaceCurrency(ctx.workspaceId);
  const validUntil = new Date(Date.now() + (opts.validDays ?? 30) * 86_400_000);
  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await prisma.proposal.aggregate({ where: { workspaceId: ctx.workspaceId }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    try {
      const p = await prisma.proposal.create({
        data: { workspaceId: ctx.workspaceId, leadId, number, version: 1, currency, validUntil, sections: {}, createdBy: ctx.userId },
        select: { id: true },
      });
      const label = `Created proposal ${proposalLabel(number, 1)} for ${lead.company}`;
      const undoId = await record(ctx, "proposal_created", label, p.id);
      revalidate(leadId, p.id);
      return { ok: true, data: { id: p.id, label: proposalLabel(number, 1), undoId } };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue; // number taken: retry
      throw e;
    }
  }
  return fail("Couldn't create the proposal. Try again.");
}

const sectionsSchema = z.record(z.string(), z.string().max(6000));

export async function updateProposal(
  ctx: Ctx,
  id: string,
  patch: { sections?: Sections; currency?: string; validUntil?: string | null },
): Promise<Result<{ undoId: string | null }>> {
  const r = await loadForWrite(ctx, id);
  if ("error" in r) return fail(r.error!);
  const { p } = r;
  if (!isEditable(p.status)) return fail("This proposal has been sent, so it's locked. Create a new version to change it.");
  const data: Prisma.ProposalUpdateInput = {};
  const before: Record<string, unknown> = {};
  if (patch.sections) {
    const parsed = sectionsSchema.safeParse(patch.sections);
    if (!parsed.success) return fail("Each section can be up to 6,000 characters.");
    const cur = (p.sections ?? {}) as Sections;
    const merged: Record<string, string> = { ...cur };
    for (const [k, v] of Object.entries(parsed.data)) {
      if (!(SECTION_KEYS as string[]).includes(k)) continue;
      merged[k] = v;
    }
    data.sections = merged;
    before.sections = cur;
  }
  if (patch.currency && patch.currency !== p.currency) {
    if (!(CURRENCIES as readonly string[]).includes(patch.currency)) return fail("Unsupported currency.");
    if (p.items.length) return fail("Remove the packages before changing the currency, so prices are converted correctly.");
    data.currency = patch.currency;
    before.currency = p.currency;
  }
  if (patch.validUntil !== undefined) {
    const d = patch.validUntil ? new Date(patch.validUntil) : null;
    if (d && Number.isNaN(d.getTime())) return fail("Invalid date.");
    data.validUntil = d;
    before.validUntil = p.validUntil;
  }
  if (Object.keys(data).length === 0) return { ok: true, data: { undoId: null } };
  await prisma.proposal.update({ where: { id }, data });
  const undoId = ctx.by === "assistant" ? await record(ctx, "proposal_updated", `Edited ${proposalLabel(p.number, p.version)}`, id, before, { updatedAt: new Date() }) : null;
  revalidate(p.leadId, id);
  return { ok: true, data: { undoId } };
}

export async function addItem(ctx: Ctx, proposalId: string, packageId: string, rate: number | null): Promise<Result<{ itemId: string; undoId: string }>> {
  const r = await loadForWrite(ctx, proposalId);
  if ("error" in r) return fail(r.error!);
  const { p } = r;
  if (!isEditable(p.status)) return fail("This proposal is locked. Create a new version to change it.");
  if (p.items.length >= 30) return fail("A proposal can have up to 30 lines.");
  const pkg = await prisma.servicePackage.findFirst({ where: { id: packageId, workspaceId: ctx.workspaceId, archivedAt: null } });
  if (!pkg) return fail("Package not found. Only saved service packages can be added.");
  let item;
  try {
    item = copyPackageToItem(pkg, p.currency, rate);
  } catch (e) {
    return fail((e as Error).message);
  }
  const created = await prisma.proposalItem.create({
    data: { ...item, proposalId, position: (p.items.at(-1)?.position ?? 0) + 1 },
    select: { id: true },
  });
  const undoId = await record(ctx, "proposal_item_added", `Added ${pkg.name} to ${proposalLabel(p.number, p.version)}`, created.id);
  revalidate(p.leadId, proposalId);
  return { ok: true, data: { itemId: created.id, undoId } };
}

export async function updateItem(
  ctx: Ctx,
  itemId: string,
  patch: { unitPrice?: number; quantity?: number; reason?: string | null },
): Promise<Result<{ approval: string; undoId: string }>> {
  const item = await prisma.proposalItem.findFirst({ where: { id: itemId, proposal: { workspaceId: ctx.workspaceId } } });
  if (!item) return fail("Line not found.");
  const r = await loadForWrite(ctx, item.proposalId);
  if ("error" in r) return fail(r.error!);
  if (!isEditable(r.p.status)) return fail("This proposal is locked. Create a new version to change it.");
  const quantity = patch.quantity ?? item.quantity;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return fail("Quantity must be 1 to 1000.");
  const unitPrice = patch.unitPrice ?? item.unitPrice;
  const reason = patch.reason ?? item.adjustReason;
  const check = checkPrice(item, unitPrice, reason);
  if (!check.ok) return fail(check.error);
  const before = { unitPrice: item.unitPrice, quantity: item.quantity, adjustReason: item.adjustReason, approval: item.approval, approvedById: item.approvedById, approvedAt: item.approvedAt };
  // An already-approved discount stays approved if the price doesn't change.
  const approval = check.approval === "pending" && item.approval === "approved" && unitPrice === item.unitPrice ? "approved" : check.approval;
  const after = {
    unitPrice,
    quantity,
    adjustReason: check.reasonRequired ? (reason ?? "").trim().slice(0, 500) : null,
    approval,
    ...(approval === "approved" ? {} : { approvedById: null, approvedAt: null }),
  };
  await prisma.proposalItem.update({ where: { id: itemId }, data: after });
  const undoId = await record(ctx, "proposal_item_updated", `Changed ${item.name} on ${proposalLabel(r.p.number, r.p.version)}`, itemId, before, after);
  revalidate(r.p.leadId, item.proposalId);
  return { ok: true, data: { approval, undoId } };
}

export async function removeItem(ctx: Ctx, itemId: string): Promise<Result<null>> {
  const item = await prisma.proposalItem.findFirst({ where: { id: itemId, proposal: { workspaceId: ctx.workspaceId } } });
  if (!item) return fail("Line not found.");
  const r = await loadForWrite(ctx, item.proposalId);
  if ("error" in r) return fail(r.error!);
  if (!isEditable(r.p.status)) return fail("This proposal is locked.");
  await prisma.proposalItem.delete({ where: { id: itemId } });
  revalidate(r.p.leadId, item.proposalId);
  return { ok: true, data: null };
}

export async function decideDiscount(ctx: Ctx, itemId: string, approve: boolean): Promise<Result<null>> {
  const item = await prisma.proposalItem.findFirst({
    where: { id: itemId, proposal: { workspaceId: ctx.workspaceId } },
    include: { proposal: { select: { createdBy: true, leadId: true, status: true, id: true } } },
  });
  if (!item) return fail("Line not found.");
  if (item.approval !== "pending") return fail("Nothing to approve on this line.");
  if (!isEditable(item.proposal.status)) return fail("This proposal is locked.");
  const admins = await prisma.workspaceMember.count({ where: { workspaceId: ctx.workspaceId, role: "admin" } });
  if (!canApproveDiscount({ userId: ctx.userId, role: ctx.role }, item.proposal, admins)) {
    return fail(ctx.role === "admin" ? "Another admin needs to approve a discount on a proposal you created." : "Only an admin can approve this.");
  }
  await prisma.proposalItem.update({
    where: { id: itemId },
    data: { approval: approve ? "approved" : "rejected", approvedById: ctx.userId, approvedAt: new Date() },
  });
  revalidate(item.proposal.leadId, item.proposal.id);
  return { ok: true, data: null };
}

async function moveLead(ctx: Ctx, lead: { id: string; stage: string }, to: LeadStageValue, note: string) {
  const closing = to === "won" || to === "lost";
  const [, , a] = await prisma.$transaction([
    prisma.lead.update({ where: { id: lead.id, workspaceId: ctx.workspaceId }, data: { stage: to, closedAt: closing ? new Date() : null } }),
    lockQualifiedAttribution(prisma, ctx.workspaceId, lead.id),
    prisma.leadActivity.create({
      data: { leadId: lead.id, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "stage_changed", body: note, payload: { from: lead.stage, to, by: ctx.by ?? "proposal" } },
      select: { id: true },
    }),
  ]);
  return a.id;
}

export async function setStatus(
  ctx: Ctx,
  id: string,
  to: "sent" | "accepted" | "declined" | "expired",
  opts: { reason?: string | null; markWon?: boolean } = {},
): Promise<Result<{ undoId: string; stage: string | null; offerWarnings: string[] }>> {
  const r = await loadForWrite(ctx, id);
  if ("error" in r) return fail(r.error!);
  const { p } = r;
  if (!canTransition(p.status, to)) return fail(`A ${p.status} proposal can't be marked ${to}.`);
  const label = proposalLabel(p.number, p.version);
  const offerWarnings: string[] = [];

  if (to === "sent") {
    const blocker = sendBlocker(p.items);
    if (blocker) return fail(blocker);
  }
  if (to === "declined" && !(opts.reason && opts.reason.trim().length >= 3)) return fail("Say why the client declined.");
  if (to === "accepted") {
    const groups = [...new Set(p.items.map((i) => i.offerGroup).filter(Boolean))] as string[];
    if (groups.length) {
      const [packages, accepted] = await Promise.all([
        prisma.servicePackage.findMany({ where: { workspaceId: ctx.workspaceId, offerGroup: { in: groups } }, select: { offerGroup: true, offerLimit: true } }),
        prisma.proposalItem.findMany({
          where: { offerGroup: { in: groups }, proposal: { workspaceId: ctx.workspaceId, status: "accepted" } },
          select: { proposalId: true, offerGroup: true },
        }),
      ]);
      for (const g of offerUsage(packages, accepted, p.id)) {
        if (!groups.includes(g.group)) continue;
        if (g.left <= 0) return fail(`All ${g.limit} "${g.group}" slots are taken. Use the regular price, or ask an admin to raise the limit.`);
        if (g.left - 1 <= 1) offerWarnings.push(`Only ${g.left - 1} "${g.group}" slot${g.left - 1 === 1 ? "" : "s"} left after this.`);
      }
    }
  }

  const now = new Date();
  const before = { status: p.status, sentAt: p.sentAt, decidedAt: p.decidedAt, declineReason: p.declineReason, leadStage: p.lead.stage };
  const data: Prisma.ProposalUpdateInput = { status: to };
  if (to === "sent") {
    data.sentAt = now;
    if (!p.shareToken) data.shareToken = newShareToken();
  }
  if (to === "accepted" || to === "declined") data.decidedAt = now;
  if (to === "declined") data.declineReason = opts.reason!.trim().slice(0, 500);
  await prisma.proposal.update({ where: { id }, data });
  if (to === "accepted") {
    await prisma.lead.update({
      where: { id: p.leadId },
      data: { acceptedValue: proposalAcceptedValue(proposalTotals(p.items)), acceptedCurrency: p.currency, acceptedFrom: `Proposal ${label}` },
    });
  }

  const activityIds: string[] = [];
  const body =
    to === "sent" ? `Proposal ${label} sent.` : to === "accepted" ? `Proposal ${label} accepted.` : to === "declined" ? `Proposal ${label} declined: ${opts.reason!.trim()}` : `Proposal ${label} expired.`;
  const log = await prisma.leadActivity.create({
    data: { leadId: p.leadId, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "note", body, payload: { type: "proposal", proposalId: id, status: to, by: ctx.by ?? "user" } },
    select: { id: true },
  });
  activityIds.push(log.id);

  let stage: LeadStageValue | null = null;
  if (to === "accepted" && opts.markWon && p.lead.stage !== "won") stage = "won";
  else if (to === "sent" || to === "accepted") stage = stageAfter(to, p.lead.stage);
  if (stage) activityIds.push(await moveLead(ctx, p.lead, stage, `Moved by proposal ${label}.`));

  const undoId = await record(ctx, "proposal_status", `Marked ${label} ${to}`, id, before, { status: to, leadStage: stage ?? p.lead.stage, activityIds });
  revalidate(p.leadId, id);
  return { ok: true, data: { undoId, stage, offerWarnings } };
}

/** Editing a sent proposal: copy it into a new draft version. */
export async function newVersion(ctx: Ctx, id: string): Promise<Result<{ id: string; label: string; undoId: string }>> {
  const r = await loadForWrite(ctx, id);
  if ("error" in r) return fail(r.error!);
  const { p } = r;
  if (p.status === "draft") return fail("This is still a draft; edit it directly.");
  const versions = await prisma.proposal.findMany({ where: { workspaceId: ctx.workspaceId, number: p.number }, select: { version: true, status: true, id: true } });
  const draft = versions.find((v) => v.status === "draft");
  if (draft) return fail(`Version ${draft.version} is already a draft. Edit that one.`);
  const version = nextVersion(versions.map((v) => v.version));
  const created = await prisma.proposal.create({
    data: {
      workspaceId: ctx.workspaceId,
      leadId: p.leadId,
      number: p.number,
      version,
      currency: p.currency,
      validUntil: new Date(Date.now() + 30 * 86_400_000),
      sections: p.sections ?? {},
      createdBy: ctx.userId,
      items: {
        create: p.items.map((i) => ({
          position: i.position, packageId: i.packageId, name: i.name, description: i.description, billing: i.billing, unit: i.unit,
          quantity: i.quantity, listPrice: i.listPrice, packageCurrency: i.packageCurrency, rate: i.rate, priceIsFrom: i.priceIsFrom,
          offerGroup: i.offerGroup, regularPrice: i.regularPrice, regularAfterMonths: i.regularAfterMonths, unitPrice: i.unitPrice,
          adjustReason: i.adjustReason, approval: i.approval, approvedById: i.approvedById, approvedAt: i.approvedAt,
        })),
      },
    },
    select: { id: true },
  });
  const label = proposalLabel(p.number, version);
  const undoId = await record(ctx, "proposal_created", `Created ${label}`, created.id);
  revalidate(p.leadId, created.id);
  return { ok: true, data: { id: created.id, label, undoId } };
}

/** Pending discount approvals an admin can act on (for Today). */
export async function pendingApprovals(workspaceId: string) {
  return prisma.proposalItem.findMany({
    where: { approval: "pending", proposal: { workspaceId, status: "draft" } },
    select: { id: true, name: true, proposal: { select: { id: true, number: true, version: true, lead: { select: { company: true } } } } },
    take: 50,
  });
}


function newShareToken() {
  return randomBytes(18).toString("base64url");
}

/** Turn the client link on or off. "reset" issues a new link (the old one stops working). */
export async function setSharing(ctx: Ctx, id: string, mode: "on" | "off" | "reset"): Promise<Result<{ token: string | null; enabled: boolean }>> {
  const loaded = await loadForWrite(ctx, id);
  if ("error" in loaded) return fail(loaded.error as string);
  const p = loaded.p;
  if (p.status === "draft") return fail("Mark the proposal as sent before sharing it.");
  const data: Prisma.ProposalUpdateInput = { shareEnabled: mode !== "off" };
  if (mode === "reset" || !p.shareToken) data.shareToken = newShareToken();
  const u = await prisma.proposal.update({ where: { id }, data, select: { shareToken: true, shareEnabled: true } });
  revalidate(p.leadId, id);
  return { ok: true, data: { token: u.shareToken, enabled: u.shareEnabled } };
}

export async function getSharedProposal(token: string) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  return prisma.proposal.findUnique({
    where: { shareToken: token },
    include: {
      items: { orderBy: { position: "asc" } },
      lead: { select: { company: true, contactName: true, phone: true, email: true } },
      workspace: { select: { name: true, branding: true } },
    },
  });
}
