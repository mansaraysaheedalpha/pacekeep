import "server-only";

import { prisma } from "@/lib/db/prisma";
import { isStale, OPEN_STAGES, type LeadStageValue } from "@/lib/crm/constants";
import { collectedSince } from "@/lib/payments/logic";
import { invoiceTotal, owedByCurrency } from "@/lib/invoices/logic";
import { wonValueOf } from "@/lib/crm/deal-value";
import { todayUtc } from "@/lib/date";

// Sales numbers calculated from the CRM, used by the Insights screen and
// the assistant's revenue_report tool. Everything is computed here so the
// assistant quotes exact figures instead of estimating.

export type Period = "month" | "quarter" | "all";

// Rough chance of closing at each open stage, for the weighted forecast.
export const STAGE_WEIGHT: Record<string, number> = {
  prospect: 0.05,
  contacted: 0.1,
  meeting: 0.25,
  proposal: 0.5,
  negotiation: 0.7,
};

const DAY = 86_400_000;

function periodStart(p: Period, now: Date): Date | null {
  if (p === "all") return null;
  if (p === "month") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const q = Math.floor(now.getUTCMonth() / 3) * 3;
  return new Date(Date.UTC(now.getUTCFullYear(), q, 1));
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

export type Insights = Awaited<ReturnType<typeof computeInsights>>;

export async function computeInsights(workspaceId: string, period: Period, ownerId?: string) {
  const now = new Date();
  const from = periodStart(period, now);
  const inPeriod = (d: Date | null) => Boolean(d && (!from || d >= from));
  const leads = await prisma.lead.findMany({
    where: { workspaceId, ...(ownerId ? { ownerId } : {}) },
    select: { id: true, stage: true, value: true, acceptedValue: true, source: true, lostReason: true, closedAt: true, createdAt: true, updatedAt: true },
    take: 20000,
  });
  const ids = new Set(leads.map((l) => l.id));
  const changes = await prisma.leadActivity.findMany({
    where: { workspaceId, kind: "stage_changed", createdAt: { gte: new Date(now.getTime() - 365 * DAY) } },
    select: { leadId: true, payload: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: 50000,
  });

  // Cash actually received in the period (payments on these leads).
  const paid = await prisma.payment.findMany({
    where: { workspaceId, ...(from ? { receivedOn: { gte: from } } : {}), ...(ownerId ? { lead: { ownerId } } : {}) },
    select: { amount: true, currency: true, receivedOn: true },
    take: 50000,
  });
  const cashCollected = collectedSince(paid, from);

  // Owed right now: issued invoices not fully paid (void/drafts excluded).
  const issued = await prisma.invoice.findMany({
    where: { workspaceId, status: "issued", ...(ownerId ? { lead: { ownerId } } : {}) },
    select: { status: true, currency: true, dueOn: true, lines: { select: { quantity: true, unitPrice: true } }, payments: { select: { amount: true } } },
    take: 20000,
  });
  const receivables = owedByCurrency(
    issued.map((i) => ({ status: i.status, currency: i.currency, dueOn: i.dueOn, total: invoiceTotal(i.lines), paid: i.payments.reduce((a, p) => a + p.amount, 0) })),
    todayUtc(now),
  );

  // Open pipeline right now (not period-bound).
  const open = leads.filter((l) => (OPEN_STAGES as readonly string[]).includes(l.stage));
  const pipeline = OPEN_STAGES.map((s) => {
    const xs = open.filter((l) => l.stage === s);
    const value = xs.reduce((a, l) => a + (l.value ?? 0), 0);
    return { stage: s as LeadStageValue, count: xs.length, value, weighted: Math.round(value * STAGE_WEIGHT[s]) };
  });

  // Closed in the period.
  const won = leads.filter((l) => l.stage === "won" && inPeriod(l.closedAt));
  const lost = leads.filter((l) => l.stage === "lost" && inPeriod(l.closedAt));
  const wonValue = won.reduce((a, l) => a + wonValueOf(l), 0);
  const created = leads.filter((l) => inPeriod(l.createdAt));

  // Time in each stage, from stage-change history (last 12 months).
  const byLead = new Map<string, { at: Date; from: string; to: string }[]>();
  for (const c of changes) {
    if (!ids.has(c.leadId)) continue;
    const p = (c.payload ?? {}) as { from?: string; to?: string };
    if (!p.from || !p.to) continue;
    const arr = byLead.get(c.leadId) ?? [];
    arr.push({ at: c.createdAt, from: p.from, to: p.to });
    byLead.set(c.leadId, arr);
  }
  const stageDays: Record<string, number[]> = {};
  for (const l of leads) {
    const arr = byLead.get(l.id);
    if (!arr) continue;
    let enteredAt = l.createdAt;
    for (const c of arr) {
      (stageDays[c.from] ??= []).push((c.at.getTime() - enteredAt.getTime()) / DAY);
      enteredAt = c.at;
    }
  }
  const timeInStage = OPEN_STAGES.map((s) => ({ stage: s as LeadStageValue, avgDays: avg(stageDays[s] ?? []), samples: (stageDays[s] ?? []).length }));

  // Sources (leads created in the period, and what they turned into).
  const sourceMap = new Map<string, { leads: number; won: number; wonValue: number; lost: number }>();
  for (const l of created) {
    const k = l.source?.trim() || "Not set";
    const r = sourceMap.get(k) ?? { leads: 0, won: 0, wonValue: 0, lost: 0 };
    r.leads++;
    if (l.stage === "won") {
      r.won++;
      r.wonValue += wonValueOf(l);
    }
    if (l.stage === "lost") r.lost++;
    sourceMap.set(k, r);
  }
  const sources = [...sourceMap.entries()].map(([source, r]) => ({ source, ...r })).sort((a, b) => b.leads - a.leads).slice(0, 10);

  const reasonMap = new Map<string, number>();
  for (const l of lost) {
    const k = l.lostReason?.trim() || "No reason given";
    reasonMap.set(k, (reasonMap.get(k) ?? 0) + 1);
  }
  const lostReasons = [...reasonMap.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 6);

  // Won by month, last 6 months (always shown regardless of period).
  const months: { month: string; won: number; value: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    const xs = leads.filter((l) => l.stage === "won" && l.closedAt && l.closedAt >= d && l.closedAt < next);
    months.push({ month: d.toISOString().slice(0, 7), won: xs.length, value: xs.reduce((a, l) => a + wonValueOf(l), 0) });
  }

  const decided = won.length + lost.length;
  return {
    period,
    periodStart: from ? from.toISOString().slice(0, 10) : null,
    scope: ownerId ? "my leads" : "whole team",
    totals: {
      leads: leads.length,
      newLeads: created.length,
      openLeads: open.length,
      openValue: pipeline.reduce((a, p) => a + p.value, 0),
      weightedForecast: pipeline.reduce((a, p) => a + p.weighted, 0),
      openWithoutValue: open.filter((l) => !l.value).length,
      goingCold: open.filter((l) => isStale(l.updatedAt, now)).length,
      won: won.length,
      wonValue,
      lost: lost.length,
      winRate: decided ? Math.round((won.length / decided) * 100) : null,
      avgDeal: won.length ? Math.round(wonValue / won.length) : null,
      avgDaysToWin: avg(won.map((l) => (l.closedAt!.getTime() - l.createdAt.getTime()) / DAY)),
    },
    cashCollected,
    owed: receivables.owed,
    overdue: receivables.overdue,
    pipeline,
    timeInStage,
    sources,
    lostReasons,
    wonByMonth: months,
    notes: [
      "Weighted forecast counts open deals at: prospect 5%, contacted 10%, meeting 25%, proposal 50%, negotiation 70%.",
      "Cash collected is money recorded as received (Payments on each lead), by the date it was received, per currency.",
      "Owed is the unpaid balance on issued invoices (any date); overdue is the part past its due date.",
      "Time in stage uses stage changes from the last 12 months.",
      ...(leads.length < 10 ? ["There are fewer than 10 leads, so these numbers aren't meaningful yet."] : []),
    ],
  };
}
