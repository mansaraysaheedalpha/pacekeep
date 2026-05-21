// Seed script — idempotent.
//
// Creates:
//   • Two workspaces: AgriConnect, Tabempa Engineering Limited
//   • One active join code per workspace (printed at end)
//   • One "Month 1: May 19 – Jun 18, 2026" plan per workspace
//   • 6 sample targets for AgriConnect, 3 for Tabempa
//
// Re-running produces the same end state.

import { PrismaClient, TargetStatus } from "@prisma/client";
import { generateJoinCode, prefixForSlug } from "../lib/join-code";

const prisma = new PrismaClient();

const WORKSPACES = [
  { name: "AgriConnect", slug: "agriconnect" },
  { name: "Tabempa Engineering Limited", slug: "tabempa" },
];

const PLAN_NAME = "Month 1: May 19 – Jun 18, 2026";
const PLAN_STARTS = new Date("2026-05-19T00:00:00.000Z");
const PLAN_ENDS = new Date("2026-06-18T00:00:00.000Z");

// Sample target seeds keyed by workspace slug. Owner names are display-only
// labels — at seed time we don't have user accounts yet (those are created by
// real sign-ups), so ownerUserId stays null and the design-tool names live in
// the activity payload for traceability.
type SampleTarget = {
  title: string;
  notes?: string;
  status: TargetStatus;
  ownerLabel?: string;
  dueOffsetDays?: number | null; // relative to PLAN_STARTS; null → no due date
};

const SAMPLES: Record<string, SampleTarget[]> = {
  agriconnect: [
    {
      title: "Recruit chairman at Tombo Market",
      notes: "Initial outreach + intro meeting. Target end of week one.",
      status: TargetStatus.in_progress,
      ownerLabel: "Blessing",
      dueOffsetDays: 5,
    },
    {
      title: "Talk to 3 truck operators about Kenema route",
      status: TargetStatus.todo,
      ownerLabel: "Saheed",
      dueOffsetDays: 9,
    },
    {
      title: "Confirm cold-storage partner for Bo cluster",
      status: TargetStatus.blocked,
      notes: "Waiting on cost sheet from the supplier in Freetown.",
      ownerLabel: "Mariama",
      dueOffsetDays: 3,
    },
    {
      title: "Draft farmer onboarding script",
      status: TargetStatus.done,
      ownerLabel: "Blessing",
      dueOffsetDays: 1,
    },
    {
      title: "Map week-1 pickup schedule for Tombo",
      status: TargetStatus.todo,
      dueOffsetDays: 12,
    },
    {
      title: "Long-term: licensing conversation with MAFS",
      notes: "No hard deadline — keep on the radar.",
      status: TargetStatus.todo,
      ownerLabel: "Saheed",
      dueOffsetDays: null,
    },
  ],
  tabempa: [
    {
      title: "Set up client onboarding flow",
      status: TargetStatus.in_progress,
      ownerLabel: "Saheed",
      dueOffsetDays: 6,
    },
    {
      title: "Define MVP scope for Pacekeep",
      notes: "Tighten which screens land in v1 vs. v1.1.",
      status: TargetStatus.done,
      ownerLabel: "Saheed",
      dueOffsetDays: 0,
    },
    {
      title: "First retrospective with team",
      status: TargetStatus.todo,
      dueOffsetDays: 14,
    },
  ],
};

async function ensureWorkspace(name: string, slug: string) {
  return prisma.workspace.upsert({
    where: { slug },
    update: { name },
    create: { name, slug },
  });
}

async function ensureActiveJoinCode(workspaceId: string, slug: string) {
  const prefix = prefixForSlug(slug);
  const existing = await prisma.workspaceJoinCode.findFirst({
    where: {
      workspaceId,
      revokedAt: null,
      code: { startsWith: `${prefix}-` },
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    orderBy: { createdAt: "asc" },
  });
  if (existing) return existing;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateJoinCode(slug);
    const dupe = await prisma.workspaceJoinCode.findUnique({ where: { code } });
    if (dupe) continue;
    return prisma.workspaceJoinCode.create({
      data: { workspaceId, code },
    });
  }
  throw new Error("Could not generate a unique join code after 5 attempts");
}

async function ensurePlan(workspaceId: string) {
  const existing = await prisma.plan.findFirst({
    where: { workspaceId, name: PLAN_NAME },
  });
  if (existing) return existing;
  return prisma.plan.create({
    data: {
      workspaceId,
      name: PLAN_NAME,
      startsOn: PLAN_STARTS,
      endsOn: PLAN_ENDS,
    },
  });
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

async function ensureTargets(
  workspaceId: string,
  planId: string,
  samples: SampleTarget[],
) {
  // Idempotency key: (planId, title) — same plan can't contain two seeds with
  // identical titles. Safe for sample data.
  for (const s of samples) {
    const existing = await prisma.target.findFirst({
      where: { planId, title: s.title },
    });
    if (existing) continue;

    const dueDate =
      s.dueOffsetDays == null
        ? null
        : new Date(PLAN_STARTS.getTime() + s.dueOffsetDays * MS_PER_DAY);

    const target = await prisma.target.create({
      data: {
        workspaceId,
        planId,
        title: s.title,
        notes: s.notes,
        status: s.status,
        dueDate: dueDate ?? undefined,
        completedAt: s.status === TargetStatus.done ? new Date() : null,
      },
    });

    await prisma.targetActivity.create({
      data: {
        workspaceId,
        targetId: target.id,
        userId: null,
        action: "created",
        payload: {
          source: "seed",
          ownerLabel: s.ownerLabel ?? null,
          status: s.status,
        },
      },
    });
  }
}

// Idempotent backfill: for each workspace that has members but no admins,
// promote the earliest-joined member to admin. Fixes the chicken-and-egg
// where the seed creates a workspace but only `member` roles were ever
// minted, leaving the Settings → admin actions unreachable.
async function ensureFirstMemberIsAdmin() {
  const orphaned = await prisma.workspace.findMany({
    where: {
      members: {
        some: {},
        none: { role: "admin" },
      },
    },
    select: {
      id: true,
      name: true,
      members: {
        orderBy: { joinedAt: "asc" },
        take: 1,
        select: { userId: true },
      },
    },
  });
  const promoted: { workspace: string; userId: string }[] = [];
  for (const w of orphaned) {
    const first = w.members[0];
    if (!first) continue;
    await prisma.workspaceMember.update({
      where: {
        workspaceId_userId: { workspaceId: w.id, userId: first.userId },
      },
      data: { role: "admin" },
    });
    promoted.push({ workspace: w.name, userId: first.userId });
  }
  return promoted;
}

async function main() {
  const seeded: { workspace: string; code: string; plan: string; targets: number }[] = [];

  for (const w of WORKSPACES) {
    const workspace = await ensureWorkspace(w.name, w.slug);
    const code = await ensureActiveJoinCode(workspace.id, w.slug);
    const plan = await ensurePlan(workspace.id);
    const samples = SAMPLES[w.slug] ?? [];
    await ensureTargets(workspace.id, plan.id, samples);

    seeded.push({
      workspace: workspace.name,
      code: code.code,
      plan: plan.name,
      targets: samples.length,
    });
  }

  const promoted = await ensureFirstMemberIsAdmin();

  console.log("");
  console.log("──────────────────────────────────────────────");
  console.log(" Pacekeep — seeded workspaces & join codes");
  console.log("──────────────────────────────────────────────");
  for (const row of seeded) {
    console.log(`  ${row.workspace.padEnd(30)} ${row.code}`);
    console.log(`    └─ ${row.plan}  (${row.targets} sample targets)`);
  }
  console.log("──────────────────────────────────────────────");
  if (promoted.length > 0) {
    console.log("");
    console.log(`Promoted ${promoted.length} solo member${promoted.length === 1 ? "" : "s"} to admin:`);
    for (const p of promoted) {
      console.log(`  ${p.workspace.padEnd(30)} user=${p.userId}`);
    }
  }
  console.log("");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
