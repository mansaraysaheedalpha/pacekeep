import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import {
  canMoveOpportunity,
  cleanAnswers,
  EXP_CHANNELS,
  EXP_OUTCOMES,
  EXP_STATUSES,
  experimentDatesError,
  experimentTally,
  isHttpUrl,
  OPP_KINDS,
  OPP_STATUSES,
} from "@/lib/opportunities/logic";

// All opportunity and experiment changes go through here, from the screens
// and from the assistant. Members can create and edit; admins can delete.

export type Ctx = { workspaceId: string; userId: string; role: string };
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

const s = (n: number) => z.string().trim().max(n);
const optText = (n: number) => s(n).nullish().transform((v) => (v ? v : null));

// ---- Opportunities -----------------------------------------------------

export const oppInput = z.object({
  title: s(160).min(2, "Give it a short title."),
  kind: z.enum(OPP_KINDS),
  status: z.enum(OPP_STATUSES).optional(),
  ownerId: z.string().nullish(),
  market: optText(200),
  problem: optText(1500),
  whoHasIt: optText(800),
  howToServe: optText(1500),
  pricingModel: optText(800),
  evidence: z.array(z.string().max(500)).max(10).optional(),
  answers: z.record(z.string(), z.string().max(2000)).optional(),
  packageId: z.string().nullish(),
});
export type OppInput = z.input<typeof oppInput>;

const OPP_SELECT = {
  id: true, title: true, kind: true, status: true, ownerId: true, market: true, problem: true, whoHasIt: true,
  howToServe: true, pricingModel: true, evidence: true, answers: true, packageId: true, createdAt: true, updatedAt: true,
  owner: { select: { name: true } },
  package: { select: { name: true } },
} as const;

export async function listOpportunities(workspaceId: string, status?: string) {
  return prisma.opportunity.findMany({
    where: { workspaceId, ...(status ? { status } : {}) },
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: OPP_SELECT,
  });
}
export async function getOpportunity(workspaceId: string, id: string) {
  return prisma.opportunity.findFirst({ where: { id, workspaceId }, select: OPP_SELECT });
}

async function checkRefs(ctx: Ctx, ownerId: string | null | undefined, packageId: string | null | undefined) {
  if (ownerId) {
    const m = await prisma.workspaceMember.findFirst({ where: { workspaceId: ctx.workspaceId, userId: ownerId } });
    if (!m) return "That owner isn't in this workspace.";
  }
  if (packageId) {
    const p = await prisma.servicePackage.findFirst({ where: { id: packageId, workspaceId: ctx.workspaceId } });
    if (!p) return "Service package not found.";
  }
  return null;
}

function revalidateOpps(id?: string) {
  revalidatePath("/crm/opportunities");
  if (id) revalidatePath(`/crm/opportunities/${id}`);
}

export async function saveOpportunity(ctx: Ctx, id: string | null, raw: OppInput): Promise<Result<{ id: string; created: boolean }>> {
  const p = oppInput.safeParse(raw);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the fields.");
  const i = p.data;
  const refErr = await checkRefs(ctx, i.ownerId, i.packageId);
  if (refErr) return fail(refErr);
  const data = {
    title: i.title,
    kind: i.kind,
    market: i.market,
    problem: i.problem,
    whoHasIt: i.whoHasIt,
    howToServe: i.howToServe,
    pricingModel: i.pricingModel,
    ...(i.ownerId !== undefined ? { ownerId: i.ownerId || null } : {}),
    ...(i.packageId !== undefined ? { packageId: i.packageId || null } : {}),
    ...(i.evidence ? { evidence: [...new Set(i.evidence.map((u) => u.trim()).filter(isHttpUrl))] } : {}),
    ...(i.answers ? { answers: cleanAnswers(i.answers) } : {}),
  };
  if (id) {
    const cur = await prisma.opportunity.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { status: true } });
    if (!cur) return fail("Opportunity not found.");
    if (i.status && !canMoveOpportunity(cur.status, i.status)) return fail(`Can't move from ${cur.status} to ${i.status}.`);
    await prisma.opportunity.update({ where: { id }, data: { ...data, ...(i.status ? { status: i.status } : {}) } });
    revalidateOpps(id);
    return { ok: true, data: { id, created: false } };
  }
  const count = await prisma.opportunity.count({ where: { workspaceId: ctx.workspaceId } });
  if (count >= 500) return fail("There are already 500 opportunities. Delete some dropped ones first.");
  const o = await prisma.opportunity.create({
    data: { ...data, workspaceId: ctx.workspaceId, status: "idea", ownerId: i.ownerId ?? ctx.userId, createdBy: ctx.userId },
    select: { id: true },
  });
  revalidateOpps();
  return { ok: true, data: { id: o.id, created: true } };
}

export async function setOpportunityStatus(ctx: Ctx, id: string, to: string): Promise<Result<null>> {
  const cur = await prisma.opportunity.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { status: true } });
  if (!cur) return fail("Opportunity not found.");
  if (!canMoveOpportunity(cur.status, to)) return fail(`Can't move from ${cur.status} to ${to}.`);
  await prisma.opportunity.update({ where: { id }, data: { status: to } });
  revalidateOpps(id);
  return { ok: true, data: null };
}

export async function deleteOpportunity(ctx: Ctx, id: string): Promise<Result<null>> {
  if (ctx.role !== "admin") return fail("Only admins can delete opportunities.");
  await prisma.opportunity.deleteMany({ where: { id, workspaceId: ctx.workspaceId } });
  revalidateOpps();
  return { ok: true, data: null };
}

// ---- Experiments ---------------------------------------------------------

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").nullish().transform((v) => v || null);
export const expInput = z.object({
  name: s(160).min(2, "Give it a short name."),
  hypothesis: optText(1000),
  segment: optText(200),
  channel: z.enum(EXP_CHANNELS),
  method: optText(1500),
  startedOn: z.union([date, z.literal("")]).transform((v) => v || null),
  endsOn: z.union([date, z.literal("")]).transform((v) => v || null),
  status: z.enum(EXP_STATUSES),
  resultNotes: optText(3000),
  outcome: z.enum(EXP_OUTCOMES).nullish().transform((v) => v ?? null),
  leadIds: z.array(z.string()).max(500).optional(),
});
export type ExpInput = z.input<typeof expInput>;

const toDate = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);

export async function listExperiments(workspaceId: string) {
  const rows = await prisma.salesExperiment.findMany({
    where: { workspaceId },
    orderBy: [{ updatedAt: "desc" }],
    take: 200,
    include: { leads: { select: { lead: { select: { stage: true } } } } },
  });
  return rows.map(({ leads, ...e }) => ({ ...e, tally: experimentTally(leads.map((l) => l.lead.stage)) }));
}

export async function getExperiment(workspaceId: string, id: string) {
  const e = await prisma.salesExperiment.findFirst({
    where: { id, workspaceId },
    include: { leads: { select: { lead: { select: { id: true, company: true, stage: true } } } } },
  });
  if (!e) return null;
  const leads = e.leads.map((l) => l.lead);
  return { ...e, leads, tally: experimentTally(leads.map((l) => l.stage)) };
}

export async function saveExperiment(ctx: Ctx, id: string | null, raw: ExpInput): Promise<Result<{ id: string; created: boolean }>> {
  const p = expInput.safeParse(raw);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the fields.");
  const i = p.data;
  const dErr = experimentDatesError(i.startedOn, i.endsOn);
  if (dErr) return fail(dErr);
  let leadIds: string[] | undefined;
  if (i.leadIds) {
    const found = await prisma.lead.findMany({ where: { workspaceId: ctx.workspaceId, id: { in: [...new Set(i.leadIds)] } }, select: { id: true } });
    leadIds = found.map((l) => l.id);
  }
  const data = {
    name: i.name, hypothesis: i.hypothesis, segment: i.segment, channel: i.channel, method: i.method,
    startedOn: toDate(i.startedOn), endsOn: toDate(i.endsOn), status: i.status, resultNotes: i.resultNotes, outcome: i.outcome,
  };
  let expId = id;
  let created = false;
  if (id) {
    const cur = await prisma.salesExperiment.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { id: true } });
    if (!cur) return fail("Experiment not found.");
    await prisma.salesExperiment.update({ where: { id }, data });
  } else {
    const count = await prisma.salesExperiment.count({ where: { workspaceId: ctx.workspaceId } });
    if (count >= 500) return fail("There are already 500 experiments.");
    const e = await prisma.salesExperiment.create({ data: { ...data, workspaceId: ctx.workspaceId, createdBy: ctx.userId }, select: { id: true } });
    expId = e.id;
    created = true;
  }
  if (leadIds && expId) {
    const eid = expId;
    await prisma.$transaction([
      prisma.salesExperimentLead.deleteMany({ where: { experimentId: eid, leadId: { notIn: leadIds } } }),
      prisma.salesExperimentLead.createMany({
        data: leadIds.map((leadId) => ({ experimentId: eid, leadId, workspaceId: ctx.workspaceId })),
        skipDuplicates: true,
      }),
    ]);
  }
  revalidatePath("/crm/experiments");
  revalidatePath(`/crm/experiments/${expId}`);
  return { ok: true, data: { id: expId!, created } };
}

export async function deleteExperiment(ctx: Ctx, id: string): Promise<Result<null>> {
  if (ctx.role !== "admin") return fail("Only admins can delete experiments.");
  await prisma.salesExperiment.deleteMany({ where: { id, workspaceId: ctx.workspaceId } });
  revalidatePath("/crm/experiments");
  return { ok: true, data: null };
}
