import "server-only";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { lockQualifiedAttribution } from "@/lib/marketing/service";
import { TABEMPA_PHASE1_TEMPLATE } from "@/lib/agreements/default-template";
import {
  agreementLabel,
  agreementSendBlocker,
  agreementValues,
  applyClauseEdits,
  buildMergeValues,
  canCreateFromProposal,
  canManageAgreement,
  canTransitionAgreement,
  cleanManualValues,
  isAgreementEditable,
  parseClauses,
  publishBlocker,
  signedBlocker,
  sniffMatches,
  unresolvedFields,
  uploadError,
  SIGNED_COPY_MAX_BYTES,
  UPLOAD_CHUNK_BYTES,
  type Clause,
  type ClauseEdit,
  type MergeValues,
} from "@/lib/agreements/logic";

// All agreement and agreement-template changes go through here, from the
// screens and from the assistant, so the rules are enforced in one place.

export type Ctx = { workspaceId: string; userId: string; role: string; by?: "assistant" };
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });

function json(o: Record<string, unknown>) {
  return JSON.parse(JSON.stringify(o, (_k, v) => (v instanceof Date ? v.toISOString() : v)));
}

async function record(ctx: Ctx, kind: string, label: string, targetId: string, before: Record<string, unknown> = {}, after: Record<string, unknown> = {}) {
  const a = await prisma.assistantAction.create({
    data: { workspaceId: ctx.workspaceId, userId: ctx.userId, kind, label, targetId, before: json(before), after: json(after) },
    select: { id: true },
  });
  return a.id;
}

function revalidate(leadId?: string, agreementId?: string) {
  if (leadId) revalidatePath(`/crm/${leadId}`);
  if (agreementId) revalidatePath(`/crm/agreements/${agreementId}`);
  revalidatePath("/crm", "layout");
}

function parseDate(s: string | null | undefined): Date | null | "bad" {
  if (s === null || s === undefined || s === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "bad";
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "bad" : d;
}

const clausesOf = (v: unknown): Clause[] => {
  const r = parseClauses(v);
  return r.ok ? r.clauses : [];
};
const valuesOf = (v: unknown): MergeValues => (v && typeof v === "object" && !Array.isArray(v) ? (v as MergeValues) : {});

// ── Templates (admins only) ──────────────────────────────────────────

const adminOnly = (ctx: Ctx) => (ctx.role === "admin" ? null : "Only workspace admins can manage agreement templates.");

export async function listTemplates(workspaceId: string) {
  return prisma.agreementTemplate.findMany({
    where: { workspaceId },
    orderBy: [{ updatedAt: "desc" }],
    select: { id: true, groupId: true, name: true, status: true, version: true, publishedAt: true, updatedAt: true, clauses: true },
  });
}

/** Published templates people can create agreements from. */
export async function publishedTemplates(workspaceId: string) {
  return prisma.agreementTemplate.findMany({
    where: { workspaceId, status: "published" },
    orderBy: { name: "asc" },
    select: { id: true, name: true, version: true },
  });
}

export async function getTemplate(workspaceId: string, id: string) {
  return prisma.agreementTemplate.findFirst({ where: { id, workspaceId } });
}

export async function createTemplate(ctx: Ctx, opts: { name?: string; fromDefault?: boolean }): Promise<Result<{ id: string }>> {
  const no = adminOnly(ctx);
  if (no) return fail(no);
  const name = (opts.fromDefault ? TABEMPA_PHASE1_TEMPLATE.name : opts.name?.trim()) || "New agreement template";
  const clauses = opts.fromDefault ? TABEMPA_PHASE1_TEMPLATE.clauses : [{ id: "c1", heading: "Scope of Work", body: "", locked: false }];
  const t = await prisma.agreementTemplate.create({
    data: { workspaceId: ctx.workspaceId, groupId: randomUUID(), name: name.slice(0, 200), version: 1, status: "draft", clauses, createdBy: ctx.userId },
    select: { id: true },
  });
  revalidatePath("/settings/agreements", "layout");
  return { ok: true, data: { id: t.id } };
}

export async function saveTemplateDraft(ctx: Ctx, id: string, patch: { name?: string; clauses?: unknown }): Promise<Result<null>> {
  const no = adminOnly(ctx);
  if (no) return fail(no);
  const t = await getTemplate(ctx.workspaceId, id);
  if (!t) return fail("Template not found.");
  if (t.status !== "draft") return fail("Published versions can't be changed. Edit it to make a new draft version.");
  const data: Prisma.AgreementTemplateUpdateInput = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name || name.length > 200) return fail("Give the template a name (up to 200 characters).");
    data.name = name;
  }
  if (patch.clauses !== undefined) {
    const r = parseClauses(patch.clauses);
    if (!r.ok) return fail(r.error);
    data.clauses = r.clauses;
  }
  await prisma.agreementTemplate.update({ where: { id }, data });
  revalidatePath("/settings/agreements", "layout");
  return { ok: true, data: null };
}

export async function publishTemplate(ctx: Ctx, id: string): Promise<Result<{ version: number }>> {
  const no = adminOnly(ctx);
  if (no) return fail(no);
  const t = await getTemplate(ctx.workspaceId, id);
  if (!t) return fail("Template not found.");
  if (t.status !== "draft") return fail("Only a draft can be published.");
  const blocker = publishBlocker(clausesOf(t.clauses));
  if (blocker) return fail(blocker);
  await prisma.$transaction([
    // The older published version stops being offered; agreements made from it keep their copy.
    prisma.agreementTemplate.updateMany({ where: { workspaceId: ctx.workspaceId, groupId: t.groupId, status: "published" }, data: { status: "archived" } }),
    prisma.agreementTemplate.update({ where: { id }, data: { status: "published", publishedAt: new Date() } }),
  ]);
  revalidatePath("/settings/agreements", "layout");
  return { ok: true, data: { version: t.version } };
}

/** Editing a published (or archived) version: copy it into a new draft version. */
export async function newTemplateVersion(ctx: Ctx, id: string): Promise<Result<{ id: string }>> {
  const no = adminOnly(ctx);
  if (no) return fail(no);
  const t = await getTemplate(ctx.workspaceId, id);
  if (!t) return fail("Template not found.");
  if (t.status === "draft") return { ok: true, data: { id: t.id } };
  const versions = await prisma.agreementTemplate.findMany({ where: { workspaceId: ctx.workspaceId, groupId: t.groupId }, select: { id: true, version: true, status: true } });
  const draft = versions.find((v) => v.status === "draft");
  if (draft) return { ok: true, data: { id: draft.id } };
  const version = Math.max(...versions.map((v) => v.version)) + 1;
  const created = await prisma.agreementTemplate.create({
    data: { workspaceId: ctx.workspaceId, groupId: t.groupId, name: t.name, version, status: "draft", clauses: t.clauses ?? [], createdBy: ctx.userId },
    select: { id: true },
  });
  revalidatePath("/settings/agreements", "layout");
  return { ok: true, data: { id: created.id } };
}

export async function archiveTemplate(ctx: Ctx, id: string): Promise<Result<null>> {
  const no = adminOnly(ctx);
  if (no) return fail(no);
  const t = await getTemplate(ctx.workspaceId, id);
  if (!t) return fail("Template not found.");
  if (t.status === "archived") return { ok: true, data: null };
  await prisma.agreementTemplate.update({ where: { id }, data: { status: "archived" } });
  revalidatePath("/settings/agreements", "layout");
  return { ok: true, data: null };
}

// ── Agreements ───────────────────────────────────────────────────────

export async function getAgreement(workspaceId: string, id: string) {
  return prisma.agreement.findFirst({
    where: { id, workspaceId },
    include: {
      lead: { select: { id: true, company: true, contactName: true, phone: true, email: true, ownerId: true, stage: true } },
      proposal: { select: { id: true, number: true, version: true } },
      creator: { select: { name: true } },
      signedCopy: { select: { fileName: true, mimeType: true, size: true, complete: true, createdAt: true } },
    },
  });
}

export async function listAgreements(workspaceId: string, leadId?: string) {
  return prisma.agreement.findMany({
    where: { workspaceId, ...(leadId ? { leadId } : {}) },
    orderBy: { number: "desc" },
    select: {
      id: true, number: true, status: true, leadId: true, templateName: true, templateVersion: true, effectiveDate: true, signedAt: true,
      lead: { select: { company: true } }, proposal: { select: { number: true, version: true } },
      signedCopy: { select: { complete: true } },
    },
    take: 200,
  });
}

async function loadForWrite(ctx: Ctx, id: string) {
  const a = await prisma.agreement.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    include: { lead: { select: { id: true, ownerId: true, stage: true, company: true } }, signedCopy: { select: { complete: true } } },
  });
  if (!a) return { error: "Agreement not found." } as const;
  if (!canManageAgreement({ userId: ctx.userId, role: ctx.role }, a, a.lead)) {
    return { error: "Only the lead's owner, the agreement's creator or an admin can change this agreement." } as const;
  }
  return { a } as const;
}

export async function createAgreement(
  ctx: Ctx,
  proposalId: string,
  templateId: string,
  opts: { effectiveDate?: string | null; startDate?: string | null } = {},
): Promise<Result<{ id: string; label: string; undoId: string; missing: string[] }>> {
  const p = await prisma.proposal.findFirst({
    where: { id: proposalId, workspaceId: ctx.workspaceId },
    include: { items: { orderBy: { position: "asc" } }, lead: { select: { id: true, company: true, contactName: true, email: true, phone: true, ownerId: true } } },
  });
  if (!p) return fail("Proposal not found.");
  const why = canCreateFromProposal(p.status);
  if (why) return fail(why);
  if (!canManageAgreement({ userId: ctx.userId, role: ctx.role }, { createdBy: p.createdBy }, p.lead)) {
    return fail("Only the lead's owner, the proposal's creator or an admin can create this agreement.");
  }
  const t = await prisma.agreementTemplate.findFirst({ where: { id: templateId, workspaceId: ctx.workspaceId } });
  if (!t || t.status !== "published") return fail("Pick a published agreement template. Admins manage them in Settings → Agreement templates.");
  const eff = parseDate(opts.effectiveDate ?? new Date().toISOString().slice(0, 10));
  const start = parseDate(opts.startDate);
  if (eff === "bad" || start === "bad") return fail("Dates must be YYYY-MM-DD.");
  const ws = await prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { name: true, branding: true } });
  const clauses = clausesOf(t.clauses);

  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await prisma.agreement.aggregate({ where: { workspaceId: ctx.workspaceId }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    const values = buildMergeValues({
      number, effectiveDate: eff, startDate: start, lead: p.lead,
      proposal: { number: p.number, version: p.version, currency: p.currency, items: p.items },
      workspaceName: ws?.name ?? "", branding: ws?.branding ?? null,
    });
    try {
      const a = await prisma.agreement.create({
        data: {
          workspaceId: ctx.workspaceId, leadId: p.leadId, proposalId: p.id, templateId: t.id, templateName: t.name, templateVersion: t.version,
          number, clauses, mergeValues: values, effectiveDate: eff, startDate: start, createdBy: ctx.userId,
        },
        select: { id: true },
      });
      const label = agreementLabel(number);
      const undoId = await record(ctx, "agreement_created", `Created agreement ${label} for ${p.lead.company}`, a.id);
      revalidate(p.leadId, a.id);
      const missing = unresolvedFields(clauses, values);
      return { ok: true, data: { id: a.id, label, undoId, missing } };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
  return fail("Couldn't create the agreement. Try again.");
}

export type AgreementPatch = {
  clauses?: ClauseEdit[];
  values?: Record<string, string | null>;
  effectiveDate?: string | null;
  startDate?: string | null;
};

export async function updateAgreement(ctx: Ctx, id: string, patch: AgreementPatch): Promise<Result<{ undoId: string | null }>> {
  const r = await loadForWrite(ctx, id);
  if ("error" in r) return fail(r.error!);
  const { a } = r;
  if (!isAgreementEditable(a.status)) return fail("This agreement has been sent, so it's locked.");
  const data: Prisma.AgreementUpdateInput = {};
  const before: Record<string, unknown> = {};
  const curClauses = clausesOf(a.clauses);
  let values = { ...valuesOf(a.mergeValues) };
  let valuesChanged = false;

  if (patch.clauses?.length) {
    const res = applyClauseEdits(curClauses, patch.clauses);
    if (!res.ok) return fail(res.error);
    data.clauses = res.clauses;
    before.clauses = curClauses;
  }
  if (patch.values && Object.keys(patch.values).length) {
    const res = cleanManualValues(patch.values);
    if (!res.ok) return fail(res.error);
    // Date and number fields come from the agreement itself.
    for (const k of Object.keys(res.values)) if (k.startsWith("agreement.")) return fail("Change the dates with the date fields, not as values.");
    values = { ...values, ...res.values };
    valuesChanged = true;
  }
  let eff = a.effectiveDate;
  let start = a.startDate;
  if (patch.effectiveDate !== undefined) {
    const d = parseDate(patch.effectiveDate);
    if (d === "bad") return fail("Dates must be YYYY-MM-DD.");
    eff = d;
    data.effectiveDate = d;
    before.effectiveDate = a.effectiveDate;
  }
  if (patch.startDate !== undefined) {
    const d = parseDate(patch.startDate);
    if (d === "bad") return fail("Dates must be YYYY-MM-DD.");
    start = d;
    data.startDate = d;
    before.startDate = a.startDate;
  }
  if (patch.effectiveDate !== undefined || patch.startDate !== undefined) {
    values = { ...values, ...agreementValues(a.number, eff, start) };
    valuesChanged = true;
  }
  if (valuesChanged) {
    data.mergeValues = values;
    before.mergeValues = a.mergeValues;
  }
  if (Object.keys(data).length === 0) return { ok: true, data: { undoId: null } };
  await prisma.agreement.update({ where: { id }, data });
  const undoId = ctx.by === "assistant" ? await record(ctx, "agreement_updated", `Edited ${agreementLabel(a.number)}`, id, before, { updatedAt: new Date() }) : null;
  revalidate(a.leadId, id);
  return { ok: true, data: { undoId } };
}

async function moveLeadToWon(ctx: Ctx, lead: { id: string; stage: string }, note: string) {
  const [, , act] = await prisma.$transaction([
    prisma.lead.update({ where: { id: lead.id, workspaceId: ctx.workspaceId }, data: { stage: "won", closedAt: new Date() } }),
    lockQualifiedAttribution(prisma, ctx.workspaceId, lead.id),
    prisma.leadActivity.create({
      data: { leadId: lead.id, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "stage_changed", body: note, payload: { from: lead.stage, to: "won", by: ctx.by ?? "agreement" } },
      select: { id: true },
    }),
  ]);
  return act.id;
}

export async function setAgreementStatus(
  ctx: Ctx,
  id: string,
  to: "sent" | "signed" | "cancelled",
  opts: { reason?: string | null; noCopy?: boolean; note?: string | null; markWon?: boolean } = {},
): Promise<Result<{ undoId: string; stage: string | null }>> {
  const r = await loadForWrite(ctx, id);
  if ("error" in r) return fail(r.error!);
  const { a } = r;
  if (!canTransitionAgreement(a.status, to)) return fail(`A ${a.status} agreement can't be marked ${to}.`);
  const label = agreementLabel(a.number);
  const hasCopy = Boolean(a.signedCopy?.complete);

  if (to === "sent" || to === "signed") {
    const blocker = agreementSendBlocker({ clauses: clausesOf(a.clauses), values: valuesOf(a.mergeValues), effectiveDate: a.effectiveDate });
    if (blocker) return fail(blocker);
  }
  if (to === "signed") {
    const blocker = signedBlocker({ hasCopy, noCopy: Boolean(opts.noCopy), note: opts.note });
    if (blocker) return fail(blocker);
  }
  if (to === "cancelled" && !(opts.reason && opts.reason.trim().length >= 3)) return fail("Say why the agreement is cancelled.");

  const now = new Date();
  const before = { status: a.status, sentAt: a.sentAt, signedAt: a.signedAt, signedById: a.signedById, signedNote: a.signedNote, cancelledAt: a.cancelledAt, cancelReason: a.cancelReason, leadStage: a.lead.stage };
  const data: Prisma.AgreementUpdateInput = { status: to };
  if (to === "sent") data.sentAt = now;
  if (to === "signed") {
    data.signedAt = now;
    data.signedById = ctx.userId;
    data.signedNote = hasCopy ? (opts.note?.trim().slice(0, 500) || null) : `Signed on paper, no copy attached: ${opts.note!.trim().slice(0, 480)}`;
  }
  if (to === "cancelled") {
    data.cancelledAt = now;
    data.cancelReason = opts.reason!.trim().slice(0, 500);
  }
  await prisma.agreement.update({ where: { id }, data });

  const body =
    to === "sent" ? `Agreement ${label} sent.`
    : to === "signed" ? `Agreement ${label} signed${hasCopy ? " (signed copy attached)." : ". No copy attached: " + opts.note!.trim()}`
    : `Agreement ${label} cancelled: ${opts.reason!.trim()}`;
  const activityIds: string[] = [];
  const log = await prisma.leadActivity.create({
    data: { leadId: a.leadId, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "note", body, payload: { type: "agreement", agreementId: id, status: to, by: ctx.by ?? "user" } },
    select: { id: true },
  });
  activityIds.push(log.id);
  let stage: string | null = null;
  if (to === "signed" && opts.markWon && a.lead.stage !== "won" && a.lead.stage !== "lost") {
    activityIds.push(await moveLeadToWon(ctx, a.lead, `Moved to Won: agreement ${label} signed.`));
    stage = "won";
  }
  const undoId = await record(ctx, "agreement_status", `Marked ${label} ${to}`, id, before, { status: to, leadStage: stage ?? a.lead.stage, activityIds });
  revalidate(a.leadId, id);
  return { ok: true, data: { undoId, stage } };
}

// ── Signed copy (chunked upload) ─────────────────────────────────────

export async function uploadSignedChunk(
  ctx: Ctx,
  id: string,
  meta: { part: number; total: number; name: string; type: string; size: number },
  bytes: Buffer,
): Promise<Result<{ complete: boolean }>> {
  const r = await loadForWrite(ctx, id);
  if ("error" in r) return fail(r.error!);
  const { a } = r;
  if (a.status === "cancelled") return fail("This agreement is cancelled.");
  if (a.status === "signed" && a.signedCopy?.complete) return fail("A signed copy is already attached.");
  const err = uploadError(meta);
  if (err) return fail(err);
  const maxParts = Math.ceil(SIGNED_COPY_MAX_BYTES / UPLOAD_CHUNK_BYTES);
  if (!Number.isInteger(meta.part) || !Number.isInteger(meta.total) || meta.total < 1 || meta.total > maxParts || meta.part < 0 || meta.part >= meta.total) {
    return fail("Upload failed. Try again.");
  }
  if (bytes.length === 0 || bytes.length > UPLOAD_CHUNK_BYTES) return fail("Upload failed. Try again.");
  const fileName = meta.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "signed-copy";

  if (meta.part === 0) {
    if (!sniffMatches(meta.type, bytes.subarray(0, 8))) return fail("That file doesn't look like a PDF or photo.");
    await prisma.agreementSignedCopy.upsert({
      where: { agreementId: id },
      create: { agreementId: id, fileName, mimeType: meta.type, size: meta.size, data: new Uint8Array(bytes), complete: false, uploadedBy: ctx.userId },
      update: { fileName, mimeType: meta.type, size: meta.size, data: new Uint8Array(bytes), complete: false, uploadedBy: ctx.userId, createdAt: new Date() },
    });
  } else {
    const n = await prisma.$executeRaw`UPDATE agreement_signed_copies SET data = data || ${bytes} WHERE agreement_id = ${id} AND complete = false AND size = ${meta.size} AND octet_length(data) + ${bytes.length} <= ${meta.size}`;
    if (n !== 1) return fail("Upload got out of step. Start again.");
  }
  if (meta.part < meta.total - 1) return { ok: true, data: { complete: false } };

  const rows = await prisma.$queryRaw<{ len: number }[]>`SELECT octet_length(data)::int AS len FROM agreement_signed_copies WHERE agreement_id = ${id}`;
  if (rows[0]?.len !== meta.size) {
    await prisma.agreementSignedCopy.deleteMany({ where: { agreementId: id, complete: false } });
    return fail("The upload was incomplete. Try again.");
  }
  await prisma.agreementSignedCopy.update({ where: { agreementId: id }, data: { complete: true } });
  if (a.status === "signed") {
    // Signed earlier with no copy: attach it now and note it on the timeline.
    await prisma.leadActivity.create({
      data: { leadId: a.leadId, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "note", body: `Signed copy of agreement ${agreementLabel(a.number)} attached.`, payload: { type: "agreement", agreementId: id } },
    });
  }
  revalidate(a.leadId, id);
  return { ok: true, data: { complete: true } };
}

/** Remove an uploaded copy before the agreement is marked signed. */
export async function removeSignedCopy(ctx: Ctx, id: string): Promise<Result<null>> {
  const r = await loadForWrite(ctx, id);
  if ("error" in r) return fail(r.error!);
  if (r.a.status === "signed") return fail("The agreement is signed; its copy is kept.");
  await prisma.agreementSignedCopy.deleteMany({ where: { agreementId: id } });
  revalidate(r.a.leadId, id);
  return { ok: true, data: null };
}
