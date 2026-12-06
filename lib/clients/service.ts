import "server-only";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db/prisma";
import { workspaceCurrency } from "@/lib/workspace-currency-service";
import { todayUtc } from "@/lib/date";
import { proposalTotals } from "@/lib/proposals/logic";
import { parseDay } from "@/lib/invoices/logic";
import {
  CARE_CURRENCIES, CLIENT_STATUSES, canEditPlanPrice, setupPriceBlocker, foundingEndDate, monthlyUsage, prefillFromItems, renewalDate, type PlanPrefill,
} from "@/lib/clients/logic";

// Clients (won leads) and their monthly care plans.
// Members can set up clients and log updates; prices: admin or lead owner.

export type Ctx = { workspaceId: string; userId: string; role: string; by?: "assistant" };
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

async function record(ctx: Ctx, kind: string, label: string, targetId: string, after: Record<string, unknown> = {}) {
  const a = await prisma.assistantAction.create({
    data: { workspaceId: ctx.workspaceId, userId: ctx.userId, kind, label, targetId, before: {}, after: JSON.parse(JSON.stringify(after)) },
    select: { id: true },
  });
  return a.id;
}

function revalidate(leadId: string, clientId?: string) {
  revalidatePath(`/crm/${leadId}`);
  if (clientId) revalidatePath(`/crm/clients/${clientId}`);
  revalidatePath("/crm", "layout");
  revalidatePath("/");
}

const planSelect = {
  id: true, clientId: true, packageId: true, agreementId: true, name: true, currency: true, monthlyPrice: true, startedOn: true, renewsOn: true,
  foundingRate: true, foundingEndsOn: true, regularPrice: true, updatesPerMonth: true, status: true,
} as const;

export async function listClients(workspaceId: string) {
  return prisma.client.findMany({
    where: { workspaceId },
    orderBy: { startedOn: "desc" },
    include: {
      lead: { select: { id: true, company: true, ownerId: true } },
      carePlans: { select: { ...planSelect, requests: { select: { requestedOn: true }, where: { requestedOn: { gte: monthStart() } } } } },
    },
  });
}

function monthStart(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function getClient(workspaceId: string, id: string) {
  return prisma.client.findFirst({
    where: { id, workspaceId },
    include: {
      lead: { select: { id: true, company: true, contactName: true, ownerId: true } },
      carePlans: {
        orderBy: { startedOn: "asc" },
        select: { ...planSelect, requests: { orderBy: { requestedOn: "desc" }, take: 40, select: { id: true, requestedOn: true, description: true, status: true, doneOn: true } } },
      },
    },
  });
}

export async function getClientForLead(workspaceId: string, leadId: string) {
  return prisma.client.findFirst({ where: { workspaceId, leadId }, select: { id: true, status: true, startedOn: true, carePlans: { select: { id: true, name: true, status: true, currency: true, monthlyPrice: true } } } });
}

/** Prefill from the latest signed agreement's proposal, else the latest accepted proposal. */
export async function planPrefills(workspaceId: string, leadId: string): Promise<{ plans: PlanPrefill[]; agreementId: string | null; oneOff: number; currency: string | null }> {
  const ag = await prisma.agreement.findFirst({
    where: { workspaceId, leadId, status: "signed", proposalId: { not: null } },
    orderBy: { signedAt: "desc" },
    select: { id: true, proposalId: true },
  });
  const proposal = await prisma.proposal.findFirst({
    where: ag?.proposalId ? { id: ag.proposalId, workspaceId } : { workspaceId, leadId, status: "accepted" },
    orderBy: { decidedAt: "desc" },
    include: { items: { orderBy: { position: "asc" } } },
  });
  if (!proposal) return { plans: [], agreementId: ag?.id ?? null, oneOff: 0, currency: null };
  return {
    plans: prefillFromItems(proposal.items, proposal.currency),
    agreementId: ag?.id ?? null,
    oneOff: proposalTotals(proposal.items).oneOff,
    currency: proposal.currency,
  };
}

export type PlanInput = {
  packageId?: string | null;
  agreementId?: string | null;
  name?: string;
  currency?: string;
  monthlyPrice?: number | string;
  startedOn?: string;
  renewsOn?: string | null;
  foundingRate?: boolean;
  foundingEndsOn?: string | null;
  regularAfterMonths?: number | null;
  regularPrice?: number | string | null;
  updatesPerMonth?: number | string;
  status?: string;
};

const int = (v: unknown) => (typeof v === "number" ? v : /^\d+$/.test(String(v ?? "").replace(/[,\s]/g, "")) ? Number(String(v).replace(/[,\s]/g, "")) : NaN);

function cleanPlan(input: PlanInput, defaultCurrency = "USD") {
  const name = (input.name ?? "").trim().slice(0, 120);
  if (!name) return { error: "Name the care plan." } as const;
  const currency = (input.currency || defaultCurrency).toUpperCase();
  if (!(CARE_CURRENCIES as readonly string[]).includes(currency)) return { error: "Unsupported currency." } as const;
  const monthlyPrice = int(input.monthlyPrice);
  if (!Number.isInteger(monthlyPrice) || monthlyPrice < 0 || monthlyPrice > 1e9) return { error: "Enter the monthly price as a whole number." } as const;
  const startedOn = parseDay(input.startedOn) ?? todayUtc();
  const renewsOn = parseDay(input.renewsOn ?? null) ?? renewalDate(startedOn);
  const foundingRate = !!input.foundingRate;
  const foundingEndsOn = foundingRate ? parseDay(input.foundingEndsOn ?? null) ?? foundingEndDate(startedOn, input.regularAfterMonths ?? 12) : null;
  const rp = input.regularPrice == null || input.regularPrice === "" ? null : int(input.regularPrice);
  if (rp !== null && (!Number.isInteger(rp) || rp < 0)) return { error: "Enter the regular price as a whole number." } as const;
  const updatesPerMonth = int(input.updatesPerMonth ?? 2);
  if (!Number.isInteger(updatesPerMonth) || updatesPerMonth < 0 || updatesPerMonth > 100) return { error: "Updates per month must be a whole number." } as const;
  const status = input.status === "ended" ? "ended" : "active";
  return {
    value: {
      name, currency, monthlyPrice, startedOn, renewsOn, foundingRate, foundingEndsOn, regularPrice: foundingRate ? rp : null, updatesPerMonth, status,
      packageId: input.packageId || null, agreementId: input.agreementId || null,
    },
  } as const;
}

export async function setUpClient(
  ctx: Ctx,
  leadId: string,
  input: { startedOn?: string; notes?: string | null; plans?: PlanInput[] },
): Promise<Result<{ id: string; undoId?: string }>> {
  const lead = await prisma.lead.findFirst({ where: { id: leadId, workspaceId: ctx.workspaceId }, select: { id: true, company: true, stage: true, ownerId: true } });
  if (!lead) return fail("Lead not found.");
  if (lead.stage !== "won") {
    const signed = await prisma.agreement.count({ where: { leadId, workspaceId: ctx.workspaceId, status: "signed" } });
    if (!signed) return fail("Mark the lead as won (or sign an agreement) first.");
  }
  const existing = await prisma.client.findFirst({ where: { leadId }, select: { id: true } });
  if (existing) return fail("This lead is already a client.");
  const plans = [];
  for (const p of input.plans ?? []) {
    const c = cleanPlan(p, await workspaceCurrency(ctx.workspaceId));
    if ("error" in c) return fail(c.error as string);
    plans.push(c.value);
  }
  if (plans.length && !canEditPlanPrice(ctx, lead)) {
    const pre = await planPrefills(ctx.workspaceId, leadId);
    const blocked = setupPriceBlocker(plans, pre.plans);
    if (blocked) return fail(blocked);
  }
  const startedOn = parseDay(input.startedOn) ?? todayUtc();
  const client = await prisma.client.create({
    data: {
      workspaceId: ctx.workspaceId, leadId, startedOn, notes: input.notes?.trim().slice(0, 2000) || null, createdBy: ctx.userId,
      carePlans: { create: plans },
    },
    select: { id: true },
  });
  const undoId = ctx.by === "assistant" ? await record(ctx, "client_created", `Set up ${lead.company} as a client`, client.id, { leadId }) : undefined;
  revalidate(leadId, client.id);
  return { ok: true, data: { id: client.id, undoId } };
}

async function loadClient(ctx: Ctx, clientId: string) {
  return prisma.client.findFirst({ where: { id: clientId, workspaceId: ctx.workspaceId }, select: { id: true, leadId: true, lead: { select: { ownerId: true, company: true } } } });
}

export async function updateClient(ctx: Ctx, clientId: string, input: { status?: string; notes?: string | null }): Promise<Result<null>> {
  const c = await loadClient(ctx, clientId);
  if (!c) return fail("Client not found.");
  const data: { status?: string; notes?: string | null } = {};
  if (input.status) {
    if (!(CLIENT_STATUSES as readonly string[]).includes(input.status)) return fail("Unknown status.");
    data.status = input.status;
  }
  if (input.notes !== undefined) data.notes = input.notes?.trim().slice(0, 2000) || null;
  await prisma.client.update({ where: { id: clientId }, data });
  revalidate(c.leadId, clientId);
  return { ok: true, data: null };
}

export async function savePlan(ctx: Ctx, clientId: string, planId: string | null, input: PlanInput): Promise<Result<{ id: string }>> {
  const c = await loadClient(ctx, clientId);
  if (!c) return fail("Client not found.");
  const v = cleanPlan(input, await workspaceCurrency(ctx.workspaceId));
  if ("error" in v) return fail(v.error as string);
  const canPrice = canEditPlanPrice(ctx, c.lead);
  if (planId) {
    const p = await prisma.clientCarePlan.findFirst({ where: { id: planId, clientId }, select: planSelect });
    if (!p) return fail("Care plan not found.");
    const priceChanged = p.monthlyPrice !== v.value.monthlyPrice || p.regularPrice !== v.value.regularPrice || p.currency !== v.value.currency
      || p.foundingRate !== v.value.foundingRate || (p.foundingEndsOn?.getTime() ?? 0) !== (v.value.foundingEndsOn?.getTime() ?? 0);
    if (priceChanged && !canPrice) return fail("Only an admin or the lead's owner can change care-plan prices.");
    await prisma.clientCarePlan.update({ where: { id: planId }, data: v.value });
    revalidate(c.leadId, clientId);
    return { ok: true, data: { id: planId } };
  }
  if (!canPrice) return fail("Only an admin or the lead's owner can add a priced care plan.");
  const p = await prisma.clientCarePlan.create({ data: { ...v.value, clientId }, select: { id: true } });
  revalidate(c.leadId, clientId);
  return { ok: true, data: { id: p.id } };
}

export async function logContentUpdate(
  ctx: Ctx,
  carePlanId: string,
  input: { description?: string; requestedOn?: string | null; done?: boolean },
): Promise<Result<{ id: string; clientId: string; used: number; allowance: number; over: boolean; undoId?: string }>> {
  const plan = await prisma.clientCarePlan.findFirst({
    where: { id: carePlanId, client: { workspaceId: ctx.workspaceId } },
    select: { id: true, name: true, updatesPerMonth: true, clientId: true, client: { select: { leadId: true, lead: { select: { company: true } } } } },
  });
  if (!plan) return fail("Care plan not found.");
  const description = (input.description ?? "").trim().slice(0, 1000);
  if (!description) return fail("Say what was asked for.");
  const requestedOn = parseDay(input.requestedOn ?? null) ?? todayUtc();
  const r = await prisma.contentUpdateRequest.create({
    data: { carePlanId, requestedOn, description, status: input.done ? "done" : "requested", doneOn: input.done ? requestedOn : null, createdBy: ctx.userId },
    select: { id: true },
  });
  const month = await prisma.contentUpdateRequest.findMany({ where: { carePlanId, requestedOn: { gte: monthStart(requestedOn) } }, select: { requestedOn: true } });
  const u = monthlyUsage(month, plan.updatesPerMonth, requestedOn);
  const undoId = ctx.by === "assistant"
    ? await record(ctx, "content_update_logged", `Logged an update for ${plan.client.lead.company}`, r.id, { clientId: plan.clientId })
    : undefined;
  revalidate(plan.client.leadId, plan.clientId);
  return { ok: true, data: { id: r.id, clientId: plan.clientId, used: u.used, allowance: u.allowance, over: u.used > u.allowance, undoId } };
}

export async function setUpdateDone(ctx: Ctx, requestId: string, done: boolean): Promise<Result<null>> {
  const r = await prisma.contentUpdateRequest.findFirst({
    where: { id: requestId, carePlan: { client: { workspaceId: ctx.workspaceId } } },
    select: { id: true, carePlan: { select: { clientId: true, client: { select: { leadId: true } } } } },
  });
  if (!r) return fail("Update not found.");
  await prisma.contentUpdateRequest.update({ where: { id: requestId }, data: { status: done ? "done" : "requested", doneOn: done ? todayUtc() : null } });
  revalidate(r.carePlan.client.leadId, r.carePlan.clientId);
  return { ok: true, data: null };
}

export async function deleteUpdate(ctx: Ctx, requestId: string): Promise<Result<null>> {
  const r = await prisma.contentUpdateRequest.findFirst({
    where: { id: requestId, carePlan: { client: { workspaceId: ctx.workspaceId } } },
    select: { id: true, carePlan: { select: { clientId: true, client: { select: { leadId: true } } } } },
  });
  if (!r) return fail("Update not found.");
  await prisma.contentUpdateRequest.delete({ where: { id: requestId } });
  revalidate(r.carePlan.client.leadId, r.carePlan.clientId);
  return { ok: true, data: null };
}

/** Today rows: founding-rate ends and renewals within `days`, plans at their update limit. */
export async function careAlerts(workspaceId: string, days = 30) {
  const today = todayUtc();
  const horizon = new Date(today.getTime() + days * 86_400_000);
  const plans = await prisma.clientCarePlan.findMany({
    where: {
      status: "active",
      client: { workspaceId, status: "active" },
    },
    select: {
      ...planSelect,
      client: { select: { id: true, lead: { select: { company: true } } } },
      requests: { where: { requestedOn: { gte: monthStart(today) } }, select: { requestedOn: true } },
    },
    take: 500,
  });
  const rows: { key: string; clientId: string; company: string; kind: "founding" | "renewal" | "limit"; date: Date | null; text: string }[] = [];
  for (const p of plans) {
    const company = p.client.lead.company;
    if (p.foundingRate && p.foundingEndsOn && p.foundingEndsOn >= today && p.foundingEndsOn <= horizon) {
      rows.push({
        key: `f-${p.id}`, clientId: p.client.id, company, kind: "founding", date: p.foundingEndsOn,
        text: `Founding rate ends ${p.foundingEndsOn.toISOString().slice(0, 10)}${p.regularPrice != null ? ` · then ${p.currency} ${p.regularPrice.toLocaleString("en-US")}/mo` : ""}`,
      });
    }
    if (p.renewsOn >= today && p.renewsOn <= horizon) {
      rows.push({ key: `r-${p.id}`, clientId: p.client.id, company, kind: "renewal", date: p.renewsOn, text: `${p.name} renews ${p.renewsOn.toISOString().slice(0, 10)}` });
    }
    const u = monthlyUsage(p.requests, p.updatesPerMonth, today);
    if (u.atLimit) rows.push({ key: `u-${p.id}`, clientId: p.client.id, company, kind: "limit", date: null, text: `Used ${u.used} of ${u.allowance} updates this month` });
  }
  return rows.sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity));
}
