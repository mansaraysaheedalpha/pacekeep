"use server";

import { revalidatePath } from "next/cache";
import type { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import {
  deleteLeadSchema,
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
      where: { id },
      data: {
        stage,
        closedAt: closing ? current.closedAt ?? new Date() : null,
        lostReason: stage === "lost" ? blank(lostReason) : null,
      },
    }),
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
  const { id, kind, body, nextFollowUpOn } = parsed.data;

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
      data:
        nextFollowUpOn !== undefined && nextFollowUpOn !== ""
          ? { nextFollowUpOn: toDate(nextFollowUpOn) }
          : { updatedAt: new Date() },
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
