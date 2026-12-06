import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { Prisma, type Notification } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import {
  activityBody,
  findDuplicate,
  INBOUND_SOURCE_WEBSITE,
  keyPrefix,
  LEAD_SOURCE_WEBSITE,
  notificationText,
  rateLimitHit,
  type ParsedWebsiteLead,
  type RateWindow,
} from "@/lib/inbound/logic";

// Inbound lead feed: website enquiries arrive at /api/inbound/website-lead
// with a workspace key, and become CRM leads (or timeline entries on an
// existing open lead). Keys are managed by admins in Settings → Integrations.

export type Ctx = { workspaceId: string; userId: string; role: string };
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

export function hashKey(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

// ---- Key management (admin) -------------------------------------------

// Generates a new key and revokes any active ones (one live key per
// workspace keeps setup simple). The raw key is returned once and never
// stored.
export async function generateInboundKey(ctx: Ctx): Promise<Result<{ id: string; key: string; keyPrefix: string }>> {
  if (ctx.role !== "admin") return fail("Only workspace admins can manage integrations.");
  const raw = randomBytes(32).toString("base64url");
  const row = await prisma.$transaction(async (tx) => {
    await tx.inboundKey.updateMany({
      where: { workspaceId: ctx.workspaceId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return tx.inboundKey.create({
      data: {
        workspaceId: ctx.workspaceId,
        name: "Website",
        keyHash: hashKey(raw),
        keyPrefix: keyPrefix(raw),
        createdBy: ctx.userId,
      },
      select: { id: true, keyPrefix: true },
    });
  });
  return { ok: true, data: { id: row.id, key: raw, keyPrefix: row.keyPrefix } };
}

export async function revokeInboundKey(ctx: Ctx, id: string): Promise<Result<null>> {
  if (ctx.role !== "admin") return fail("Only workspace admins can manage integrations.");
  const res = await prisma.inboundKey.updateMany({
    where: { id, workspaceId: ctx.workspaceId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (res.count === 0) return fail("That key is already revoked.");
  return { ok: true, data: null };
}

export async function setInboundDefaultOwner(ctx: Ctx, ownerId: string | null): Promise<Result<null>> {
  if (ctx.role !== "admin") return fail("Only workspace admins can manage integrations.");
  if (ownerId) {
    const m = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: ownerId } },
      select: { userId: true },
    });
    if (!m) return fail("That person isn't in this workspace.");
  }
  await prisma.inboundSettings.upsert({
    where: { workspaceId: ctx.workspaceId },
    create: { workspaceId: ctx.workspaceId, defaultOwnerId: ownerId },
    update: { defaultOwnerId: ownerId },
  });
  return { ok: true, data: null };
}

export async function getIntegrationsView(workspaceId: string) {
  const [keys, settings, members, recent] = await Promise.all([
    prisma.inboundKey.findMany({
      where: { workspaceId, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, keyPrefix: true, createdAt: true, lastUsedAt: true, creator: { select: { name: true } } },
    }),
    prisma.inboundSettings.findUnique({ where: { workspaceId }, select: { defaultOwnerId: true } }),
    prisma.workspaceMember.findMany({
      where: { workspaceId },
      select: { userId: true, user: { select: { name: true } } },
      orderBy: { joinedAt: "asc" },
    }),
    prisma.inboundLead.count({
      where: { workspaceId, receivedAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
    }),
  ]);
  return {
    keys: keys.map((k) => ({
      id: k.id,
      keyPrefix: k.keyPrefix,
      createdAt: k.createdAt.toISOString(),
      lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
      createdByName: k.creator?.name ?? null,
    })),
    defaultOwnerId: settings?.defaultOwnerId ?? null,
    members: members.map((m) => ({ userId: m.userId, name: m.user.name })),
    receivedLast30Days: recent,
  };
}

// ---- Endpoint -----------------------------------------------------------

// Resolve a raw bearer key to its workspace. Null for unknown or revoked
// keys (callers must not say which).
export async function authenticateInboundKey(raw: string): Promise<{ id: string; workspaceId: string } | null> {
  if (raw.length < 20 || raw.length > 200) return null;
  const key = await prisma.inboundKey.findUnique({
    where: { keyHash: hashKey(raw) },
    select: { id: true, workspaceId: true, revokedAt: true },
  });
  if (!key || key.revokedAt) return null;
  return { id: key.id, workspaceId: key.workspaceId };
}

// Best-effort per-key rate limit, in memory per server instance. Enough to
// stop a runaway loop on the website; not a security boundary.
const windows = new Map<string, RateWindow>();
export function allowInboundRequest(keyId: string, now = Date.now()): boolean {
  const { allowed, state } = rateLimitHit(windows.get(keyId), now);
  windows.set(keyId, state);
  if (windows.size > 1000) {
    for (const [k, v] of windows) if (now - v.windowStart > 120_000) windows.delete(k);
  }
  return allowed;
}

export type ReceiveResult = {
  status: 200 | 201;
  leadId: string | null;
  duplicateOf?: string;
};

export async function receiveWebsiteLead(
  key: { id: string; workspaceId: string },
  e: ParsedWebsiteLead,
): Promise<ReceiveResult> {
  const workspaceId = key.workspaceId;

  void prisma.inboundKey
    .update({ where: { id: key.id }, data: { lastUsedAt: new Date() } })
    .catch(() => undefined);

  const existing = await findMapping(workspaceId, e.externalId);
  if (existing) return replay(existing);

  const settings = await prisma.inboundSettings.findUnique({
    where: { workspaceId },
    select: { defaultOwnerId: true },
  });
  let ownerId = settings?.defaultOwnerId ?? null;
  if (ownerId) {
    const m = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: ownerId } },
      select: { userId: true },
    });
    if (!m) ownerId = null;
  }

  let outcome: { leadId: string; duplicateOf?: string; company: string; ownerId: string | null };
  try {
    outcome = await prisma.$transaction(async (tx) => {
      // Claim the external id first: a concurrent retry fails here (P2002)
      // and is answered as a replay.
      const mapping = await tx.inboundLead.create({
        data: { workspaceId, source: INBOUND_SOURCE_WEBSITE, externalId: e.externalId },
        select: { id: true },
      });

      const candidates = await tx.lead.findMany({
        where: {
          workspaceId,
          stage: { notIn: ["won", "lost"] },
          OR: [
            { email: { equals: e.email, mode: "insensitive" } },
            { company: { equals: e.company, mode: "insensitive" } },
          ],
        },
        select: { id: true, company: true, email: true, ownerId: true },
        orderBy: { updatedAt: "desc" },
        take: 20,
      });
      const dup = findDuplicate(e, candidates);

      const payload = {
        type: "website_enquiry",
        externalId: e.externalId,
        topic: e.topic,
        sourceUrl: e.sourceUrl,
        submittedAt: e.createdAt ? e.createdAt.toISOString() : null,
      } as Prisma.InputJsonValue;

      if (dup) {
        await tx.leadActivity.create({
          data: { leadId: dup.id, workspaceId, kind: "note", body: activityBody(e), payload },
        });
        await tx.lead.update({ where: { id: dup.id }, data: { updatedAt: new Date() } });
        await tx.inboundLead.update({ where: { id: mapping.id }, data: { leadId: dup.id, duplicate: true } });
        // Tell whoever already owns that lead; fall back to the default owner.
        const owner = candidates.find((c) => c.id === dup.id)?.ownerId ?? ownerId;
        return { leadId: dup.id, duplicateOf: dup.id, company: dup.company, ownerId: owner };
      }

      const lead = await tx.lead.create({
        data: {
          workspaceId,
          company: e.company,
          contactName: e.name,
          email: e.email,
          source: LEAD_SOURCE_WEBSITE,
          stage: "prospect",
          notes: e.topic,
          ownerId,
        },
        select: { id: true },
      });
      await tx.leadActivity.createMany({
        data: [
          { leadId: lead.id, workspaceId, kind: "created", payload: { via: "website" } },
          { leadId: lead.id, workspaceId, kind: "note", body: activityBody(e), payload },
        ],
      });
      await tx.inboundLead.update({ where: { id: mapping.id }, data: { leadId: lead.id } });
      return { leadId: lead.id, company: e.company, ownerId };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const again = await findMapping(workspaceId, e.externalId);
      if (again) return replay(again);
    }
    throw err;
  }

  await notifyEnquiry(workspaceId, outcome.ownerId, outcome.leadId, outcome.company, e.topic).catch((err) =>
    console.error("[inbound] notify failed", err),
  );

  return { status: 201, leadId: outcome.leadId, ...(outcome.duplicateOf ? { duplicateOf: outcome.duplicateOf } : {}) };
}

function findMapping(workspaceId: string, externalId: string) {
  return prisma.inboundLead.findUnique({
    where: {
      workspaceId_source_externalId: { workspaceId, source: INBOUND_SOURCE_WEBSITE, externalId },
    },
    select: { leadId: true, duplicate: true },
  });
}

function replay(m: { leadId: string | null; duplicate: boolean }): ReceiveResult {
  return {
    status: 200,
    leadId: m.leadId,
    ...(m.duplicate && m.leadId ? { duplicateOf: m.leadId } : {}),
  };
}

// Tell the default owner (or, when there is none, every admin).
async function notifyEnquiry(
  workspaceId: string,
  ownerId: string | null,
  leadId: string,
  company: string,
  topic: string | null,
): Promise<void> {
  const recipients = ownerId
    ? [ownerId]
    : (
        await prisma.workspaceMember.findMany({
          where: { workspaceId, role: "admin" },
          select: { userId: true },
        })
      ).map((m) => m.userId);
  if (recipients.length === 0) return;

  const minted: Notification[] = [];
  for (const userId of recipients) {
    const prefs = await prisma.notificationPreferences.findUnique({
      where: { userId },
      select: { notifyTargetAssigned: true },
    });
    if (prefs && !prefs.notifyTargetAssigned) continue;
    minted.push(
      await prisma.notification.create({
        data: {
          workspaceId,
          userId,
          kind: "website_enquiry",
          payload: { leadId, company, topic, text: notificationText(company, topic) } as Prisma.InputJsonValue,
        },
      }),
    );
  }
  if (minted.length) {
    const { dispatchPushForNotifications } = await import("@/lib/notifications/push");
    await dispatchPushForNotifications(minted);
  }
}
