import "server-only";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { brandInput, brandRules } from "./brand-logic";

export async function getBrandKit(workspaceId: string) {
  const kit = await prisma.marketingBrandKit.findUnique({
    where: { workspaceId },
    include: { files: { where: { asset: { workspaceId, status: "ready" } }, include: { asset: { select: { name: true } } }, orderBy: { role: "asc" } } },
  });
  if (!kit) return null;
  return { ...brandRules.parse(kit.rules), files: kit.files.map(({ assetId, role, usage, asset }) => ({ assetId, role, usage, name: asset.name })) };
}

export async function saveBrandKit(ctx: CurrentSession, raw: unknown) {
  if (ctx.role !== "admin") return { ok: false as const, error: "Only workspace admins can edit the brand kit." };
  const parsed = brandInput.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0].message };
  const { files, ...rules } = parsed.data;
  const { workspaceId } = ctx;
  return prisma.$transaction(async (tx) => {
    const ids = [...new Set(files.map(({ assetId }) => assetId))];
    if (ids.length && await tx.marketingAsset.count({ where: { workspaceId, status: "ready", id: { in: ids } } }) !== ids.length) {
      return { ok: false as const, error: "Choose ready files from this workspace." };
    }
    await tx.marketingBrandKit.upsert({
      where: { workspaceId },
      create: { workspaceId, rules, files: { create: files } },
      update: { rules, files: { deleteMany: {}, create: files } },
    });
    return { ok: true as const, data: null };
  }, { isolationLevel: "Serializable" });
}
