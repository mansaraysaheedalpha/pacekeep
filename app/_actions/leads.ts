"use server";

import { revalidatePath } from "next/cache";
import type { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { lockQualifiedAttribution } from "@/lib/marketing/service";
import {
  deleteLeadSchema,
  importLeadsSchema,
  type ImportLeadsInput,
  leadFieldsSchema,
  logLeadActivitySchema,
  setLeadStageSchema,
  updateLeadSchema,
  type LeadFieldsInput,
  type LogLeadActivityInput,
  type SetLeadStageInput,
  type UpdateLeadInput,
} from "@/lib/crm/schemas";

// Sales CRM mutations. Online-only (no offline queue): sales updates
// are made with a connection and need to be immediately visible to the
// rest of the team. Any workspace member can add and work leads;
// deleting is limited to the owner, the creator or a workspace admin.

type FieldErrors = Partial<Record<string, string>>;
export type LeadActionResult<T = { id: string }> =
  | { ok: true; data: T }
  | { ok: false; fieldErrors: FieldErrors };

function fromZod(error: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in out)) out[key] = issue.message;
  }
  return out;
}

const blank = (v: string | undefined) => (v && v.length > 0 ? v : null);
const toDate = (v: string | undefined) =>
  v ? new Date(`${v}T00:00:00.000Z`) : null;

function revalidateCrm(id?: string) {
  revalidatePath("/crm");
  if (id) revalidatePath(`/crm/${id}`);
}

// Owner must be a member of this workspace; anything else → null.
async function resolveOwner(workspaceId: string, ownerId: string | undefined) {
  if (!ownerId) return null;
  const m = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: ownerId } },
    select: { userId: true },
  });
  return m?.userId ?? null;
}

export async function createLeadAction(
  raw: LeadFieldsInput,
): Promise<LeadActionResult> {
  const session = await getCurrentSession();
  const parsed = leadFieldsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };
  const d = parsed.data;
  const ownerId = await resolveOwner(session.workspaceId, d.ownerId);

  const lead = await prisma.$transaction(async (tx) => {
    const created = await tx.lead.create({
      data: {
        workspaceId: session.workspaceId,
        company: d.company,
        contactName: blank(d.contactName),
        phone: blank(d.phone),
        email: blank(d.email),
        industry: blank(d.industry),
        source: blank(d.source),
        value: d.value ? Number(d.value) : null,
        ownerId,
        nextFollowUpOn: toDate(d.nextFollowUpOn),
        nextAction: blank(d.nextAction),
        notes: blank(d.notes),
        createdBy: session.userId,
      },
      select: { id: true },
    });
    await tx.leadActivity.create({
      data: {
        leadId: created.id,
        workspaceId: session.workspaceId,
        userId: session.userId,
        kind: "created",
      },
    });
    return created;
  });

  revalidateCrm();
  return { ok: true, data: lead };
}

export async function updateLeadAction(
  raw: UpdateLeadInput,
): Promise<LeadActionResult> {
  const session = await getCurrentSession();
  const parsed = updateLeadSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };
  const d = parsed.data;

  const current = await prisma.lead.findFirst({
    where: { id: d.id, workspaceId: session.workspaceId },
    select: { ownerId: true },
  });
  if (!current) return { ok: false, fieldErrors: { form: "Lead not found." } };
  const ownerId = await resolveOwner(session.workspaceId, d.ownerId);

  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: d.id },
      data: {
        company: d.company,
        contactName: blank(d.contactName),
        phone: blank(d.phone),
        email: blank(d.email),
        industry: blank(d.industry),
        source: blank(d.source),
        value: d.value ? Number(d.value) : null,
        ownerId,
        nextFollowUpOn: toDate(d.nextFollowUpOn),
        nextAction: blank(d.nextAction),
        notes: blank(d.notes),
      },
    });
    if (current.ownerId !== ownerId) {
      await tx.leadActivity.create({
        data: {
          leadId: d.id,
          workspaceId: session.workspaceId,
          userId: session.userId,
          kind: "owner_changed",
          payload: { from: current.ownerId, to: ownerId },
        },
      });
    }
  });

  revalidateCrm(d.id);
  return { ok: true, data: { id: d.id } };
}

export async function setLeadStageAction(
  raw: SetLeadStageInput,
): Promise<LeadActionResult> {
  const session = await getCurrentSession();
  const parsed = setLeadStageSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };
  const { id, stage, lostReason } = parsed.data;

  const current = await prisma.lead.findFirst({
    where: { id, workspaceId: session.workspaceId },
    select: { stage: true, closedAt: true },
  });
  if (!current) return { ok: false, fieldErrors: { form: "Lead not found." } };
  if (current.stage === stage) return { ok: true, data: { id } };

  const closing = stage === "won" || stage === "lost";
  await prisma.$transaction([
    prisma.lead.update({
      where: { id, workspaceId: session.workspaceId },
      data: {
        stage,
        closedAt: closing ? current.closedAt ?? new Date() : null,
        lostReason: stage === "lost" ? blank(lostReason) : null,
      },
    }),
    lockQualifiedAttribution(prisma, session.workspaceId, id),
    prisma.leadActivity.create({
      data: {
        leadId: id,
        workspaceId: session.workspaceId,
        userId: session.userId,
        kind: "stage_changed",
        body: stage === "lost" ? blank(lostReason) : null,
        payload: { from: current.stage, to: stage },
      },
    }),
  ]);

  revalidateCrm(id);
  return { ok: true, data: { id } };
}

export async function logLeadActivityAction(
  raw: LogLeadActivityInput,
): Promise<LeadActionResult> {
  const session = await getCurrentSession();
  const parsed = logLeadActivitySchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };
  const { id, kind, body, nextFollowUpOn, nextAction } = parsed.data;

  const exists = await prisma.lead.findFirst({
    where: { id, workspaceId: session.workspaceId },
    select: { id: true },
  });
  if (!exists) return { ok: false, fieldErrors: { form: "Lead not found." } };

  await prisma.$transaction([
    prisma.leadActivity.create({
      data: {
        leadId: id,
        workspaceId: session.workspaceId,
        userId: session.userId,
        kind,
        body,
      },
    }),
    // Logging a touchpoint bumps updatedAt; optionally reschedules the
    // next follow-up in the same step.
    prisma.lead.update({
      where: { id },
      data: {
        updatedAt: new Date(),
        ...(nextFollowUpOn ? { nextFollowUpOn: toDate(nextFollowUpOn) } : {}),
        ...(nextAction !== undefined && nextAction !== "" ? { nextAction } : {}),
      },
    }),
  ]);

  revalidateCrm(id);
  return { ok: true, data: { id } };
}

export async function deleteLeadAction(raw: {
  id: string;
}): Promise<LeadActionResult> {
  const session = await getCurrentSession();
  const parsed = deleteLeadSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const lead = await prisma.lead.findFirst({
    where: { id: parsed.data.id, workspaceId: session.workspaceId },
    select: { ownerId: true, createdBy: true },
  });
  if (!lead) return { ok: false, fieldErrors: { form: "Lead not found." } };
  const allowed =
    session.role === "admin" ||
    lead.ownerId === session.userId ||
    lead.createdBy === session.userId;
  if (!allowed) {
    return {
      ok: false,
      fieldErrors: { form: "Only the lead's owner, its creator or an admin can delete it." },
    };
  }

  await prisma.lead.delete({ where: { id: parsed.data.id } });
  revalidateCrm();
  return { ok: true, data: { id: parsed.data.id } };
}

// Bulk import from a spreadsheet. Skips rows whose company (case-
// insensitive) already exists in the workspace when skipDuplicates.
export async function importLeadsAction(
  raw: ImportLeadsInput,
): Promise<LeadActionResult<{ created: number; skipped: number; invalid: number }>> {
  const session = await getCurrentSession();
  const parsed = importLeadsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: { form: "The file has no usable rows." } };
  const { rows, skipDuplicates, via } = parsed.data;
  const ownerId = await resolveOwner(session.workspaceId, parsed.data.ownerId);

  const existing = skipDuplicates
    ? new Set(
        (
          await prisma.lead.findMany({
            where: { workspaceId: session.workspaceId },
            select: { company: true },
          })
        ).map((l) => l.company.trim().toLowerCase()),
      )
    : new Set<string>();

  let skipped = 0;
  let invalid = 0;
  const toCreate: typeof rows = [];
  for (const r of rows) {
    const key = r.company.trim().toLowerCase();
    if (existing.has(key)) {
      skipped++;
      continue;
    }
    existing.add(key);
    toCreate.push(r);
  }

  let created = 0;
  for (const r of toCreate) {
    const digits = (r.value ?? "").replace(/[^\d]/g, "");
    const value = digits && digits.length <= 9 ? Number(digits) : null;
    const email = r.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email) ? r.email : null;
    if (r.email && !email) invalid++;
    await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.create({
        data: {
          workspaceId: session.workspaceId,
          company: r.company,
          contactName: blank(r.contactName),
          phone: blank(r.phone),
          email,
          industry: blank(r.industry),
          source: blank(r.source) ?? "Import",
          value,
          notes: blank(r.notes),
          ownerId,
          createdBy: session.userId,
        },
        select: { id: true },
      });
      await tx.leadActivity.create({
        data: {
          leadId: lead.id,
          workspaceId: session.workspaceId,
          userId: session.userId,
          kind: "imported",
          body: via === "quick_add" ? "Added with Quick add." : "Imported from a spreadsheet (CSV).",
        },
      });
    });
    created++;
  }

  revalidateCrm();
  return { ok: true, data: { created, skipped, invalid } };
}
