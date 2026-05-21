import "server-only";

import { prisma } from "@/lib/db/prisma";
import { generateJoinCode } from "@/lib/join-code";
import type {
  JoinCodeExpiryOption,
  JoinCodeMaxUsesOption,
} from "@/lib/zod-schemas";

export type JoinCodeRow = {
  id: string;
  code: string;
  uses: number;
  maxUses: number | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

function activeFilter(now: Date = new Date()) {
  return {
    revokedAt: null as Date | null,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
}

export async function listJoinCodes(workspaceId: string): Promise<{
  active: JoinCodeRow[];
  inactive: JoinCodeRow[];
}> {
  const rows = await prisma.workspaceJoinCode.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      code: true,
      uses: true,
      maxUses: true,
      expiresAt: true,
      revokedAt: true,
      createdAt: true,
    },
  });
  const now = Date.now();
  const active: JoinCodeRow[] = [];
  const inactive: JoinCodeRow[] = [];
  for (const r of rows) {
    const usedUp = r.maxUses !== null && r.uses >= r.maxUses;
    const expired = r.expiresAt !== null && r.expiresAt.getTime() <= now;
    const isActive = !r.revokedAt && !usedUp && !expired;
    (isActive ? active : inactive).push(r);
  }
  return { active, inactive };
}

const EXPIRY_TO_MS: Record<JoinCodeExpiryOption, number | null> = {
  never: null,
  "1h": 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
};

const MAX_USES_TO_INT: Record<JoinCodeMaxUsesOption, number | null> = {
  unlimited: null,
  "1": 1,
  "2": 2,
  "5": 5,
  "10": 10,
};

export async function createJoinCode(params: {
  workspaceId: string;
  slug: string;
  createdBy: string;
  expiresIn: JoinCodeExpiryOption;
  maxUses: JoinCodeMaxUsesOption;
}): Promise<JoinCodeRow> {
  const { workspaceId, slug, createdBy, expiresIn, maxUses } = params;
  const ttl = EXPIRY_TO_MS[expiresIn];
  const expiresAt = ttl === null ? null : new Date(Date.now() + ttl);
  const maxUsesInt = MAX_USES_TO_INT[maxUses];

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateJoinCode(slug);
    const dupe = await prisma.workspaceJoinCode.findUnique({
      where: { code },
      select: { id: true },
    });
    if (dupe) continue;
    return prisma.workspaceJoinCode.create({
      data: {
        workspaceId,
        code,
        createdBy,
        expiresAt,
        maxUses: maxUsesInt,
      },
      select: {
        id: true,
        code: true,
        uses: true,
        maxUses: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
  }
  throw new Error("Could not generate a unique join code after 5 attempts");
}

export async function revokeJoinCode(params: {
  workspaceId: string;
  id: string;
}): Promise<boolean> {
  const r = await prisma.workspaceJoinCode.updateMany({
    where: { id: params.id, workspaceId: params.workspaceId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return r.count > 0;
}

// Used for the slug → prefix preview on the Generate sheet.
export { activeFilter };
