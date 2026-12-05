import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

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
        },
      });
      message = "Package restored.";
      break;
    }
    default:
      return NextResponse.json({ error: "This change can't be undone." }, { status: 400 });
  }

  await prisma.assistantAction.update({ where: { id: a.id }, data: { undoneAt: new Date() } });
  revalidatePath("/crm", "layout");
  revalidatePath("/settings/company-facts");
  revalidatePath("/crm/packages");
  if (skipped.length) message = `Undone, except ${skipped.join(", ")}, which changed since.`;
  return NextResponse.json({ ok: true, message });
}
