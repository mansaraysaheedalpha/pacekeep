import "server-only";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db/prisma";
import { cleanContact, nextPrimary, primaryLeadFields, reconcilePrimary, sortContacts, type ContactInput } from "@/lib/contacts/logic";

// All changes to a lead's people go through here, from the lead screen and
// from the assistant. The primary contact is mirrored onto the Lead's own
// contactName / phone / email, which the rest of the app (search, imports,
// WhatsApp, quotes, proposals, agreements) keeps using.

export type Ctx = { workspaceId: string; userId: string; role: string; by?: "assistant" };
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });

const CONTACT_SELECT = {
  id: true, leadId: true, name: true, role: true, phone: true, email: true, isDecisionMaker: true,
  influence: true, notes: true, isPrimary: true, createdAt: true,
} as const;

function json(o: Record<string, unknown>) {
  return JSON.parse(JSON.stringify(o, (_k, v) => (v instanceof Date ? v.toISOString() : v)));
}

async function record(ctx: Ctx, kind: string, label: string, targetId: string, before: Record<string, unknown> = {}, after: Record<string, unknown> = {}) {
  if (ctx.by !== "assistant") return undefined;
  const a = await prisma.assistantAction.create({
    data: { workspaceId: ctx.workspaceId, userId: ctx.userId, kind, label, targetId, before: json(before), after: json(after) },
    select: { id: true },
  });
  return a.id;
}

function revalidate(leadId: string) {
  revalidatePath(`/crm/${leadId}`);
  revalidatePath("/crm", "layout");
}

/**
 * A lead's people, primary first. Brings the primary row in line with the
 * Lead's own contact fields first (they can be edited elsewhere).
 */
export async function listContacts(workspaceId: string, leadId: string) {
  const lead = await prisma.lead.findFirst({ where: { id: leadId, workspaceId }, select: { contactName: true, phone: true, email: true } });
  if (!lead) return [];
  let rows = await prisma.leadContact.findMany({ where: { leadId, workspaceId }, select: CONTACT_SELECT, orderBy: { createdAt: "asc" } });
  const fix = reconcilePrimary(lead, rows);
  if (fix) {
    if (fix.op === "create") await prisma.leadContact.create({ data: { ...fix.data, workspaceId, leadId, isPrimary: true } });
    else await prisma.leadContact.update({ where: { id: fix.id }, data: fix.data });
    rows = await prisma.leadContact.findMany({ where: { leadId, workspaceId }, select: CONTACT_SELECT, orderBy: { createdAt: "asc" } });
  }
  return sortContacts(rows);
}

export type ContactRow = Awaited<ReturnType<typeof listContacts>>[number];

/** Add (contactId null) or update a person. makePrimary also syncs the Lead's contact fields. */
export async function saveContact(
  ctx: Ctx,
  leadId: string,
  contactId: string | null,
  input: ContactInput,
  opts: { makePrimary?: boolean } = {},
): Promise<Result<{ id: string; undoId?: string }>> {
  const c = cleanContact(input);
  if (!c.ok) return fail(c.error);
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, workspaceId: ctx.workspaceId },
    select: { id: true, company: true, contactName: true, phone: true, email: true },
  });
  if (!lead) return fail("Lead not found.");
  // Make sure a pre-existing Lead contact has its row before we add others.
  const existing = await listContacts(ctx.workspaceId, leadId);
  const leadBefore = { contactName: lead.contactName, phone: lead.phone, email: lead.email };

  if (contactId) {
    const old = existing.find((x) => x.id === contactId);
    if (!old) return fail("Contact not found.");
    const primary = old.isPrimary || Boolean(opts.makePrimary);
    await prisma.$transaction([
      ...(primary && !old.isPrimary ? [prisma.leadContact.updateMany({ where: { leadId, isPrimary: true }, data: { isPrimary: false } })] : []),
      prisma.leadContact.update({ where: { id: old.id }, data: { ...c.value, isPrimary: primary } }),
      ...(primary ? [prisma.lead.update({ where: { id: leadId }, data: primaryLeadFields(c.value) })] : []),
    ]);
    const prevPrimary = existing.find((x) => x.isPrimary)?.id ?? null;
    const undoId = await record(ctx, "contact_updated", `Updated ${c.value.name} at ${lead.company}`, old.id,
      { name: old.name, role: old.role, phone: old.phone, email: old.email, isDecisionMaker: old.isDecisionMaker, influence: old.influence, notes: old.notes, isPrimary: old.isPrimary, prevPrimary, lead: leadBefore },
      { ...c.value, isPrimary: primary });
    revalidate(leadId);
    return { ok: true, data: { id: old.id, undoId } };
  }

  if (existing.length >= 100) return fail("This lead already has 100 people.");
  const primary = existing.length === 0 || Boolean(opts.makePrimary);
  const prevPrimary = existing.find((x) => x.isPrimary)?.id ?? null;
  const created = await prisma.$transaction(async (tx) => {
    if (primary) await tx.leadContact.updateMany({ where: { leadId, isPrimary: true }, data: { isPrimary: false } });
    const row = await tx.leadContact.create({
      data: { ...c.value, workspaceId: ctx.workspaceId, leadId, isPrimary: primary, createdBy: ctx.userId },
      select: { id: true },
    });
    if (primary) await tx.lead.update({ where: { id: leadId }, data: primaryLeadFields(c.value) });
    return row;
  });
  const undoId = await record(ctx, "contact_created", `Added ${c.value.name} at ${lead.company}`, created.id,
    { prevPrimary: primary ? prevPrimary : undefined, lead: primary ? leadBefore : undefined }, { isPrimary: primary });
  revalidate(leadId);
  return { ok: true, data: { id: created.id, undoId } };
}

export async function setPrimaryContact(ctx: Ctx, contactId: string): Promise<Result<null>> {
  const c = await prisma.leadContact.findFirst({ where: { id: contactId, workspaceId: ctx.workspaceId }, select: CONTACT_SELECT });
  if (!c) return fail("Contact not found.");
  if (c.isPrimary) return { ok: true, data: null };
  await prisma.$transaction([
    prisma.leadContact.updateMany({ where: { leadId: c.leadId, isPrimary: true }, data: { isPrimary: false } }),
    prisma.leadContact.update({ where: { id: c.id }, data: { isPrimary: true } }),
    prisma.lead.update({ where: { id: c.leadId }, data: primaryLeadFields(c) }),
  ]);
  revalidate(c.leadId);
  return { ok: true, data: null };
}

export async function removeContact(ctx: Ctx, contactId: string): Promise<Result<null>> {
  const c = await prisma.leadContact.findFirst({ where: { id: contactId, workspaceId: ctx.workspaceId }, select: CONTACT_SELECT });
  if (!c) return fail("Contact not found.");
  await prisma.$transaction(async (tx) => {
    await tx.leadContact.delete({ where: { id: c.id } });
    if (!c.isPrimary) return;
    const rest = await tx.leadContact.findMany({ where: { leadId: c.leadId }, select: CONTACT_SELECT });
    const next = nextPrimary(rest);
    if (next) {
      await tx.leadContact.update({ where: { id: next.id }, data: { isPrimary: true } });
      await tx.lead.update({ where: { id: c.leadId }, data: primaryLeadFields(next) });
    } else {
      await tx.lead.update({ where: { id: c.leadId }, data: { contactName: null, phone: null, email: null } });
    }
  });
  revalidate(c.leadId);
  return { ok: true, data: null };
}
