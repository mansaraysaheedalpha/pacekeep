// Seed script — idempotent.
// Creates the two starter workspaces (AgriConnect, Tabempa Engineering Limited)
// and one active join code per workspace.
//
// On every run, prints both codes so the developer can sign up against them.

import { PrismaClient } from "@prisma/client";
import { generateJoinCode, prefixForSlug } from "../lib/join-code";

const prisma = new PrismaClient();

const WORKSPACES = [
  {
    name: "AgriConnect",
    slug: "agriconnect",
  },
  {
    name: "Tabempa Engineering Limited",
    slug: "tabempa",
  },
];

async function ensureWorkspace(name: string, slug: string) {
  return prisma.workspace.upsert({
    where: { slug },
    update: { name },
    create: { name, slug },
  });
}

async function ensureActiveJoinCode(workspaceId: string, slug: string) {
  const prefix = prefixForSlug(slug);

  // Reuse an existing active code if one already exists for this workspace.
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

  // Otherwise create a fresh one — large keyspace makes collision extremely unlikely.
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

async function main() {
  const seeded: { workspace: string; code: string }[] = [];

  for (const w of WORKSPACES) {
    const workspace = await ensureWorkspace(w.name, w.slug);
    const code = await ensureActiveJoinCode(workspace.id, w.slug);
    seeded.push({ workspace: workspace.name, code: code.code });
  }

  console.log("");
  console.log("──────────────────────────────────────────────");
  console.log(" Pacekeep — seeded workspaces & join codes");
  console.log("──────────────────────────────────────────────");
  for (const row of seeded) {
    console.log(`  ${row.workspace.padEnd(30)} ${row.code}`);
  }
  console.log("──────────────────────────────────────────────");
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
