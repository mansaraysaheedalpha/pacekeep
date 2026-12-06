import "server-only";

import { prisma } from "@/lib/db/prisma";
import { resolveCurrency, type WorkspaceCurrency } from "@/lib/workspace-currency";

/** The workspace's default currency (USD if unset). */
export async function workspaceCurrency(workspaceId: string): Promise<WorkspaceCurrency> {
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { defaultCurrency: true } });
  return resolveCurrency(null, ws?.defaultCurrency);
}
