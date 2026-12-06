import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { lockQualifiedAttribution } from "@/lib/marketing/service";

// Reverses one change the assistant made. Only the person it acted for
// (or a workspace admin) can undo it. A field someone has changed since
// is left alone, so an undo never overwrites later work.

type Obj = Record<string, unknown>;
const asDate = (v: unknown) => (typeof v === "string" ? new Date(v) : v === null ? null : undefined);
const same = (a: unknown, b: unknown) => {
  const n = (v: unknown) => (v instanceof Date ? v.toISOString() : v ?? null);
  return n(a) === n(b);
};

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });

  let id = "";
  try {
    id = String(((await req.json()) as { id?: string }).id ?? "");
  } catch {
    /* fall through */
  }
  const a = await prisma.assistantAction.findFirst({ where: { id, workspaceId: session.workspaceId } });
  if (!a) return NextResponse.json({ error: "Nothing to undo." }, { status: 404 });
  if (a.userId !== session.userId && session.role !== "admin") {
    return NextResponse.json({ error: "Only the person it acted for, or an admin, can undo this." }, { status: 403 });
  }
  if (a.undoneAt) return NextResponse.json({ ok: true, message: "Already undone." });

  const before = (a.before ?? {}) as Obj;
  const after = (a.after ?? {}) as Obj;
  const ws = session.workspaceId;
  let message = "Undone.";
  const skipped: string[] = [];

  // Restores each field whose current value is still what the assistant set.
  function restore(current: Obj, fields: string[], dateFields: string[] = []): Obj {
    const data: Obj = {};
    for (const f of fields) {
      if (!(f in before)) continue;
      if (f in after && !same(current[f], dateFields.includes(f) ? asDate(after[f]) : after[f])) {
        skipped.push(f);
        continue;
      }
      data[f] = dateFields.includes(f) ? asDate(before[f]) : before[f];
    }
    return data;
  }

  switch (a.kind) {
    case "lead_created": {
      await prisma.lead.deleteMany({ where: { id: a.targetId, workspaceId: ws } });
      message = "Lead removed.";
      break;
    }
    case "lead_updated":
    case "follow_up_set": {
      const lead = await prisma.lead.findFirst({ where: { id: a.targetId, workspaceId: ws } });
      if (!lead) return NextResponse.json({ error: "That lead no longer exists." }, { status: 404 });
      const fields = a.kind === "lead_updated"
        ? ["contactName", "phone", "email", "industry", "source", "value", "notes"]
        : ["nextFollowUpOn", "nextAction"];
      const data = restore(lead as unknown as Obj, fields, ["nextFollowUpOn"]);
      if (Object.keys(data).length) {
        await prisma.$transaction([
          prisma.lead.update({ where: { id: lead.id }, data: data as Prisma.LeadUpdateInput }),
          prisma.leadActivity.create({
            data: { leadId: lead.id, workspaceId: ws, userId: session.userId, kind: "note", body: `Undid assistant change: ${a.label}.`, payload: { by: "undo" } },
          }),
        ]);
      }
      break;
    }
    case "stage_changed": {
      const lead = await prisma.lead.findFirst({ where: { id: a.targetId, workspaceId: ws }, select: { id: true, stage: true } });
      if (!lead) return NextResponse.json({ error: "That lead no longer exists." }, { status: 404 });
      if (lead.stage !== after.stage) {
        return NextResponse.json({ error: "The stage has changed since, so this wasn't undone." }, { status: 409 });
      }
      await prisma.$transaction([
        prisma.lead.update({
          where: { id: lead.id },
          data: {
            stage: before.stage as Prisma.LeadUpdateInput["stage"],
            closedAt: asDate(before.closedAt) ?? null,
            lostReason: (before.lostReason as string | null) ?? null,
          },
        }),
        lockQualifiedAttribution(prisma, ws, lead.id),
        prisma.leadActivity.create({
          data: {
            leadId: lead.id, workspaceId: ws, userId: session.userId, kind: "stage_changed",
            body: "Undid assistant change.", payload: { from: lead.stage, to: before.stage as string, by: "undo" },
          },
        }),
      ]);
      break;
    }
    case "activity_logged": {
      await prisma.leadActivity.deleteMany({ where: { id: a.targetId, workspaceId: ws } });
      message = "Entry removed from the timeline.";
      break;
    }
    case "opportunity_created": {
      await prisma.opportunity.deleteMany({ where: { id: a.targetId, workspaceId: ws } });
      message = "Opportunity removed.";
      break;
    }
    case "experiment_created": {
      await prisma.salesExperiment.deleteMany({ where: { id: a.targetId, workspaceId: ws } });
      message = "Experiment removed.";
      break;
    }
    case "fact_created": {
      await prisma.companyFact.deleteMany({ where: { id: a.targetId, workspaceId: ws } });
      message = "Fact removed.";
      break;
    }
    case "fact_updated": {
      const fact = await prisma.companyFact.findFirst({ where: { id: a.targetId, workspaceId: ws } });
      if (!fact) return NextResponse.json({ error: "That fact no longer exists." }, { status: 404 });
      if (fact.body !== after.body || fact.title !== after.title) {
        return NextResponse.json({ error: "The fact has been edited since, so this wasn't undone." }, { status: 409 });
      }
      await prisma.companyFact.update({
        where: { id: fact.id },
        data: {
          category: String(before.category),
          title: String(before.title),
          body: String(before.body),
          reviewBy: asDate(before.reviewBy) ?? null,
          updatedById: (before.updatedById as string | null) ?? null,
        },
      });
      message = "Fact restored.";
      break;
    }
    case "package_created": {
      // Archive rather than delete, in case a quote already uses it.
      await prisma.servicePackage.updateMany({ where: { id: a.targetId, workspaceId: ws }, data: { archivedAt: new Date() } });
      message = "Package removed.";
      break;
    }
    case "package_updated": {
      const p = await prisma.servicePackage.findFirst({ where: { id: a.targetId, workspaceId: ws } });
      if (!p) return NextResponse.json({ error: "That package no longer exists." }, { status: 404 });
      if (p.name !== after.name || p.price !== after.price) {
        return NextResponse.json({ error: "The package has been edited since, so this wasn't undone." }, { status: 409 });
      }
      await prisma.servicePackage.update({
        where: { id: p.id },
        data: {
          name: String(before.name),
          description: (before.description as string | null) ?? null,
          price: Number(before.price),
          unit: (before.unit as string | null) ?? null,
          ...("currency" in before
            ? {
                currency: String(before.currency),
                billing: String(before.billing),
                priceIsFrom: Boolean(before.priceIsFrom),
                offerGroup: (before.offerGroup as string | null) ?? null,
                offerLimit: (before.offerLimit as number | null) ?? null,
                regularPrice: (before.regularPrice as number | null) ?? null,
                regularAfterMonths: (before.regularAfterMonths as number | null) ?? null,
              }
            : {}),
        },
      });
      message = "Package restored.";
      break;
    }
    case "proposal_created": {
      const pr = await prisma.proposal.findFirst({ where: { id: a.targetId, workspaceId: ws }, select: { status: true } });
      if (pr && pr.status !== "draft") {
        return NextResponse.json({ error: "That proposal has been sent since, so it wasn't removed." }, { status: 409 });
      }
      await prisma.proposal.deleteMany({ where: { id: a.targetId, workspaceId: ws, status: "draft" } });
      message = "Proposal removed.";
      break;
    }
    case "proposal_updated": {
      const pr = await prisma.proposal.findFirst({ where: { id: a.targetId, workspaceId: ws } });
      if (!pr) return NextResponse.json({ error: "That proposal no longer exists." }, { status: 404 });
      if (pr.status !== "draft") return NextResponse.json({ error: "That proposal has been sent since." }, { status: 409 });
      const data: Prisma.ProposalUpdateInput = {};
      if ("sections" in before) data.sections = before.sections as Prisma.InputJsonValue;
      if ("currency" in before) data.currency = String(before.currency);
      if ("validUntil" in before) data.validUntil = asDate(before.validUntil) ?? null;
      await prisma.proposal.update({ where: { id: pr.id }, data });
      message = "Proposal restored.";
      break;
    }
    case "proposal_item_added": {
      const it = await prisma.proposalItem.findFirst({ where: { id: a.targetId, proposal: { workspaceId: ws } }, include: { proposal: { select: { status: true } } } });
      if (it && it.proposal.status !== "draft") return NextResponse.json({ error: "That proposal has been sent since." }, { status: 409 });
      await prisma.proposalItem.deleteMany({ where: { id: a.targetId, proposal: { workspaceId: ws, status: "draft" } } });
      message = "Line removed.";
      break;
    }
    case "proposal_item_updated": {
      const it = await prisma.proposalItem.findFirst({ where: { id: a.targetId, proposal: { workspaceId: ws } }, include: { proposal: { select: { status: true } } } });
      if (!it) return NextResponse.json({ error: "That line no longer exists." }, { status: 404 });
      if (it.proposal.status !== "draft") return NextResponse.json({ error: "That proposal has been sent since." }, { status: 409 });
      if (it.unitPrice !== after.unitPrice || it.quantity !== after.quantity) {
        return NextResponse.json({ error: "That line has been changed since, so this wasn't undone." }, { status: 409 });
      }
      await prisma.proposalItem.update({
        where: { id: it.id },
        data: {
          unitPrice: Number(before.unitPrice),
          quantity: Number(before.quantity),
          adjustReason: (before.adjustReason as string | null) ?? null,
          approval: String(before.approval ?? "none"),
          approvedById: (before.approvedById as string | null) ?? null,
          approvedAt: asDate(before.approvedAt) ?? null,
        },
      });
      message = "Line restored.";
      break;
    }
    case "proposal_status": {
      const pr = await prisma.proposal.findFirst({ where: { id: a.targetId, workspaceId: ws }, include: { lead: { select: { id: true, stage: true } } } });
      if (!pr) return NextResponse.json({ error: "That proposal no longer exists." }, { status: 404 });
      if (pr.status !== after.status) {
        return NextResponse.json({ error: "The proposal's status has changed since, so this wasn't undone." }, { status: 409 });
      }
      const ops: Prisma.PrismaPromise<unknown>[] = [
        prisma.proposal.update({
          where: { id: pr.id },
          data: {
            status: String(before.status),
            sentAt: asDate(before.sentAt) ?? null,
            decidedAt: asDate(before.decidedAt) ?? null,
            declineReason: (before.declineReason as string | null) ?? null,
          },
        }),
        prisma.leadActivity.deleteMany({ where: { id: { in: (after.activityIds as string[]) ?? [] }, workspaceId: ws } }),
      ];
      // Put the lead back only if nobody has moved it since.
      if (before.leadStage && after.leadStage !== before.leadStage && pr.lead.stage === after.leadStage) {
        const back = String(before.leadStage);
        ops.push(
          prisma.lead.update({
            where: { id: pr.lead.id, workspaceId: ws },
            data: { stage: back as Prisma.LeadUpdateInput["stage"], closedAt: back === "won" || back === "lost" ? undefined : null },
          }),
          lockQualifiedAttribution(prisma, ws, pr.lead.id),
        );
      } else if (after.leadStage !== before.leadStage && pr.lead.stage !== after.leadStage) {
        skipped.push("lead stage");
      }
      await prisma.$transaction(ops);
      message = "Status change undone.";
      break;
    }
    case "agreement_created": {
      const ag = await prisma.agreement.findFirst({ where: { id: a.targetId, workspaceId: ws }, select: { status: true } });
      if (ag && ag.status !== "draft") {
        return NextResponse.json({ error: "That agreement has been sent or signed since, so it wasn't removed." }, { status: 409 });
      }
      await prisma.agreement.deleteMany({ where: { id: a.targetId, workspaceId: ws, status: "draft" } });
      message = "Agreement removed.";
      break;
    }
    case "agreement_updated": {
      const ag = await prisma.agreement.findFirst({ where: { id: a.targetId, workspaceId: ws } });
      if (!ag) return NextResponse.json({ error: "That agreement no longer exists." }, { status: 404 });
      if (ag.status !== "draft") return NextResponse.json({ error: "That agreement has been sent since." }, { status: 409 });
      const data: Prisma.AgreementUpdateInput = {};
      if ("clauses" in before) data.clauses = before.clauses as Prisma.InputJsonValue;
      if ("mergeValues" in before) data.mergeValues = before.mergeValues as Prisma.InputJsonValue;
      if ("effectiveDate" in before) data.effectiveDate = asDate(before.effectiveDate) ?? null;
      if ("startDate" in before) data.startDate = asDate(before.startDate) ?? null;
      await prisma.agreement.update({ where: { id: ag.id }, data });
      message = "Agreement restored.";
      break;
    }
    case "agreement_status": {
      const ag = await prisma.agreement.findFirst({ where: { id: a.targetId, workspaceId: ws }, include: { lead: { select: { id: true, stage: true } } } });
      if (!ag) return NextResponse.json({ error: "That agreement no longer exists." }, { status: 404 });
      if (ag.status !== after.status) {
        return NextResponse.json({ error: "The agreement's status has changed since, so this wasn't undone." }, { status: 409 });
      }
      const ops: Prisma.PrismaPromise<unknown>[] = [
        prisma.agreement.update({
          where: { id: ag.id },
          data: {
            status: String(before.status),
            sentAt: asDate(before.sentAt) ?? null,
            signedAt: asDate(before.signedAt) ?? null,
            signedById: (before.signedById as string | null) ?? null,
            signedNote: (before.signedNote as string | null) ?? null,
            cancelledAt: asDate(before.cancelledAt) ?? null,
            cancelReason: (before.cancelReason as string | null) ?? null,
          },
        }),
        prisma.leadActivity.deleteMany({ where: { id: { in: (after.activityIds as string[]) ?? [] }, workspaceId: ws } }),
      ];
      if (before.leadStage && after.leadStage !== before.leadStage) {
        if (ag.lead.stage === after.leadStage) {
          const back = String(before.leadStage);
          ops.push(
            prisma.lead.update({ where: { id: ag.lead.id, workspaceId: ws }, data: { stage: back as Prisma.LeadUpdateInput["stage"], closedAt: back === "won" || back === "lost" ? undefined : null } }),
            lockQualifiedAttribution(prisma, ws, ag.lead.id),
          );
        } else skipped.push("lead stage");
      }
      await prisma.$transaction(ops);
      message = "Status change undone.";
      break;
    }
    case "contact_created": {
      const c = await prisma.leadContact.findFirst({ where: { id: a.targetId, workspaceId: ws } });
      if (!c) {
        message = "Already removed.";
        break;
      }
      const ops: Prisma.PrismaPromise<unknown>[] = [prisma.leadContact.delete({ where: { id: c.id } })];
      if (c.isPrimary) {
        // Put the previous main contact back, if it's still there.
        const prev = typeof before.prevPrimary === "string" ? before.prevPrimary : null;
        if (prev) ops.push(prisma.leadContact.updateMany({ where: { id: prev, leadId: c.leadId }, data: { isPrimary: true } }));
        const lf = (before.lead ?? null) as Obj | null;
        if (lf) ops.push(prisma.lead.update({ where: { id: c.leadId }, data: { contactName: (lf.contactName as string | null) ?? null, phone: (lf.phone as string | null) ?? null, email: (lf.email as string | null) ?? null } }));
      }
      await prisma.$transaction(ops);
      message = "Person removed.";
      break;
    }
    case "contact_updated": {
      const c = await prisma.leadContact.findFirst({ where: { id: a.targetId, workspaceId: ws } });
      if (!c) return NextResponse.json({ error: "That person has been removed since." }, { status: 404 });
      const data = restore(c as unknown as Obj, ["name", "role", "phone", "email", "isDecisionMaker", "influence", "notes"]);
      const ops: Prisma.PrismaPromise<unknown>[] = [];
      if (Object.keys(data).length) ops.push(prisma.leadContact.update({ where: { id: c.id }, data: data as Prisma.LeadContactUpdateInput }));
      const lf = (before.lead ?? null) as Obj | null;
      if (before.isPrimary === false && after.isPrimary === true && c.isPrimary) {
        // It was made the main contact: hand that back.
        ops.push(prisma.leadContact.update({ where: { id: c.id }, data: { isPrimary: false } }));
        const prev = typeof before.prevPrimary === "string" ? before.prevPrimary : null;
        if (prev) ops.push(prisma.leadContact.updateMany({ where: { id: prev, leadId: c.leadId }, data: { isPrimary: true } }));
      }
      if (after.isPrimary === true && lf) {
        ops.push(prisma.lead.update({ where: { id: c.leadId }, data: { contactName: (lf.contactName as string | null) ?? null, phone: (lf.phone as string | null) ?? null, email: (lf.email as string | null) ?? null } }));
      }
      if (ops.length) await prisma.$transaction(ops);
      message = "Person restored.";
      break;
    }
    case "invoice_created": {
      const inv = await prisma.invoice.findFirst({ where: { id: a.targetId, workspaceId: ws }, select: { status: true } });
      if (inv && inv.status !== "draft") {
        return NextResponse.json({ error: "That invoice has been issued since, so it wasn't removed." }, { status: 409 });
      }
      await prisma.invoice.deleteMany({ where: { id: a.targetId, workspaceId: ws, status: "draft" } });
      message = "Invoice removed.";
      break;
    }
    case "client_created": {
      const inv = await prisma.invoice.count({ where: { clientId: a.targetId, workspaceId: ws } });
      if (inv) return NextResponse.json({ error: "That client has invoices now, so it wasn't removed." }, { status: 409 });
      await prisma.client.deleteMany({ where: { id: a.targetId, workspaceId: ws } });
      message = "Client removed.";
      break;
    }
    case "content_update_logged": {
      await prisma.contentUpdateRequest.deleteMany({ where: { id: a.targetId, carePlan: { client: { workspaceId: ws } } } });
      message = "Update removed.";
      break;
    }
    case "payment_recorded": {
      await prisma.$transaction([
        prisma.payment.deleteMany({ where: { id: a.targetId, workspaceId: ws } }),
        prisma.leadActivity.deleteMany({ where: { id: typeof after.activityId === "string" ? after.activityId : "", workspaceId: ws } }),
      ]);
      message = "Payment removed.";
      break;
    }
    default:
      return NextResponse.json({ error: "This change can't be undone." }, { status: 400 });
  }

  await prisma.assistantAction.update({ where: { id: a.id }, data: { undoneAt: new Date() } });
  revalidatePath("/crm", "layout");
  revalidatePath("/settings/company-facts");
  revalidatePath("/crm/packages");
  revalidatePath("/crm/proposals", "layout");
  revalidatePath("/crm/agreements", "layout");
  if (skipped.length) message = `Undone, except ${skipped.join(", ")}, which changed since.`;
  return NextResponse.json({ ok: true, message });
}
