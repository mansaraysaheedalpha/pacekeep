"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { lockQualifiedAttribution } from "@/lib/marketing/service";
import {
  quoteSchema,
  servicePackageSchema,
  setQuoteStatusSchema,
  type QuoteInput,
  type ServicePackageInput,
  type SetQuoteStatusInput,
} from "@/lib/crm/schemas";
import { quoteNumberLabel, quoteTotals } from "@/lib/crm/quotes";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

function firstIssue(e: { issues: { message: string }[] }): string {
  return e.issues[0]?.message ?? "Check the form and try again.";
}

// ─── Service packages ────────────────────────────────────────────────

export async function saveServicePackageAction(raw: ServicePackageInput): Promise<Result<{ id: string }>> {
  const session = await getCurrentSession();
  const parsed = servicePackageSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const d = parsed.data;
  const data = {
    name: d.name,
    description: d.description || null,
    price: Number(d.price),
    unit: d.unit || null,
    currency: d.currency ?? "USD",
    billing: d.billing ?? "one_off",
    priceIsFrom: d.priceIsFrom ?? false,
    offerGroup: d.offerGroup || null,
    offerLimit: d.offerGroup && d.offerLimit ? Number(d.offerLimit) : null,
    regularPrice: d.regularPrice ? Number(d.regularPrice) : null,
    regularAfterMonths: d.regularAfterMonths ? Number(d.regularAfterMonths) : null,
  };
  if (data.offerGroup && !data.offerLimit) return { ok: false, error: "Set how many slots the offer has." };
  let id: string;
  if (d.id) {
    const found = await prisma.servicePackage.findFirst({
      where: { id: d.id, workspaceId: session.workspaceId },
      select: { id: true },
    });
    if (!found) return { ok: false, error: "Package not found." };
    await prisma.servicePackage.update({ where: { id: d.id }, data });
    id = d.id;
  } else {
    id = (
      await prisma.servicePackage.create({
        data: { ...data, workspaceId: session.workspaceId },
        select: { id: true },
      })
    ).id;
  }
  revalidatePath("/crm/packages");
  return { ok: true, data: { id } };
}

export async function archiveServicePackageAction(raw: { id: string; archived: boolean }): Promise<Result<null>> {
  const session = await getCurrentSession();
  const res = await prisma.servicePackage.updateMany({
    where: { id: raw.id, workspaceId: session.workspaceId },
    data: { archivedAt: raw.archived ? new Date() : null },
  });
  if (res.count === 0) return { ok: false, error: "Package not found." };
  revalidatePath("/crm/packages");
  return { ok: true, data: null };
}

// ─── Quotes ──────────────────────────────────────────────────────────

export async function createQuoteAction(raw: QuoteInput): Promise<Result<{ id: string }>> {
  const session = await getCurrentSession();
  const parsed = quoteSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const d = parsed.data;

  const lead = await prisma.lead.findFirst({
    where: { id: d.leadId, workspaceId: session.workspaceId },
    select: { id: true, value: true },
  });
  if (!lead) return { ok: false, error: "Lead not found." };

  const totals = quoteTotals(d.items, d.discount, d.taxPercent);

  // Per-workspace sequential numbering; retry if two quotes race for
  // the same number (unique index on workspace_id + number).
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const quote = await prisma.$transaction(async (tx) => {
        const last = await tx.quote.aggregate({
          where: { workspaceId: session.workspaceId },
          _max: { number: true },
        });
        const number = (last._max.number ?? 0) + 1;
        const q = await tx.quote.create({
          data: {
            workspaceId: session.workspaceId,
            leadId: d.leadId,
            number,
            currency: d.currency,
            discount: d.discount,
            taxPercent: d.taxPercent,
            validUntil: d.validUntil ? new Date(`${d.validUntil}T00:00:00.000Z`) : null,
            notes: d.notes || null,
            createdBy: session.userId,
            items: {
              create: d.items.map((it, i) => ({ ...it, position: i })),
            },
          },
          select: { id: true, number: true },
        });
        await tx.leadActivity.create({
          data: {
            leadId: d.leadId,
            workspaceId: session.workspaceId,
            userId: session.userId,
            kind: "quote_created",
            body: `${quoteNumberLabel(q.number)} · ${d.currency} ${totals.total.toLocaleString("en-US")}`,
            payload: { quoteId: q.id },
          },
        });
        // A draft quote never changes the lead's estimated value; the
        // accepted value is recorded when the quote is accepted.
        return q;
      });
      revalidatePath(`/crm/${d.leadId}`);
      revalidatePath("/crm");
      return { ok: true, data: { id: quote.id } };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
  return { ok: false, error: "Couldn't number the quote. Try again." };
}

export async function setQuoteStatusAction(raw: SetQuoteStatusInput): Promise<Result<null>> {
  const session = await getCurrentSession();
  const parsed = setQuoteStatusSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { id, status } = parsed.data;

  const q = await prisma.quote.findFirst({
    where: { id, workspaceId: session.workspaceId },
    select: {
      id: true, status: true, number: true, leadId: true, sentAt: true, currency: true, discount: true, taxPercent: true,
      items: { select: { description: true, quantity: true, unitPrice: true } },
    },
  });
  if (!q) return { ok: false, error: "Quote not found." };
  if (q.status === status) return { ok: true, data: null };

  await prisma.$transaction(async (tx) => {
    await tx.quote.update({
      where: { id },
      data: { status, sentAt: status === "sent" ? q.sentAt ?? new Date() : q.sentAt },
    });
    await tx.leadActivity.create({
      data: {
        leadId: q.leadId,
        workspaceId: session.workspaceId,
        userId: session.userId,
        kind: "quote_status_changed",
        body: `${quoteNumberLabel(q.number)} marked ${status}`,
        payload: { quoteId: id, from: q.status, to: status },
      },
    });
    // Accepting a quote records what the client accepted on the lead.
    if (status === "accepted") {
      await tx.lead.update({
        where: { id: q.leadId },
        data: {
          acceptedValue: quoteTotals(q.items, q.discount, q.taxPercent).total,
          acceptedCurrency: q.currency,
          acceptedFrom: quoteNumberLabel(q.number),
        },
      });
    }
    // Sending a quote moves an early-stage lead to "Proposal sent".
    if (status === "sent") {
      const moved = await tx.lead.updateMany({
        where: { id: q.leadId, workspaceId: session.workspaceId, stage: { in: ["prospect", "contacted", "meeting"] } },
        data: { stage: "proposal" },
      });
      if (moved.count) await lockQualifiedAttribution(tx, session.workspaceId, q.leadId);
    }
  });

  revalidatePath(`/crm/quotes/${id}`);
  revalidatePath(`/crm/${q.leadId}`);
  revalidatePath("/crm");
  return { ok: true, data: null };
}
