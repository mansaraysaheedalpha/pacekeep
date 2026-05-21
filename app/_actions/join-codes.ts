"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { createJoinCode, revokeJoinCode } from "@/lib/db/queries/join-codes";
import {
  generateJoinCodeSchema,
  revokeJoinCodeSchema,
  type GenerateJoinCodeInput,
  type RevokeJoinCodeInput,
} from "@/lib/zod-schemas";

type FieldErrors<K extends string> = Partial<Record<K | "form", string>>;
export type ActionResult<T, K extends string = string> =
  | { ok: true; data: T }
  | { ok: false; fieldErrors: FieldErrors<K> };

function fromZod<K extends string>(error: ZodError): FieldErrors<K> {
  const out: FieldErrors<K> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in out)) {
      (out as Record<string, string>)[key] = issue.message;
    }
  }
  return out;
}

export async function generateJoinCodeAction(
  raw: GenerateJoinCodeInput,
): Promise<
  ActionResult<
    {
      id: string;
      code: string;
      uses: number;
      maxUses: number | null;
      expiresAt: string | null;
      createdAt: string;
    },
    keyof GenerateJoinCodeInput
  >
> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return { ok: false, fieldErrors: { form: "Only admins can generate codes." } };
  }
  const parsed = generateJoinCodeSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const ws = await prisma.workspace.findUnique({
    where: { id: session.workspaceId },
    select: { slug: true },
  });
  if (!ws) return { ok: false, fieldErrors: { form: "Workspace not found." } };

  const created = await createJoinCode({
    workspaceId: session.workspaceId,
    slug: ws.slug,
    createdBy: session.userId,
    expiresIn: parsed.data.expiresIn,
    maxUses: parsed.data.maxUses,
  });

  revalidatePath("/settings");
  return {
    ok: true,
    data: {
      id: created.id,
      code: created.code,
      uses: created.uses,
      maxUses: created.maxUses,
      expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
      createdAt: created.createdAt.toISOString(),
    },
  };
}

export async function revokeJoinCodeAction(
  raw: RevokeJoinCodeInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return { ok: false, fieldErrors: { form: "Only admins can revoke codes." } };
  }
  const parsed = revokeJoinCodeSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const ok = await revokeJoinCode({
    workspaceId: session.workspaceId,
    id: parsed.data.id,
  });
  if (!ok) return { ok: false, fieldErrors: { form: "Code not found or already revoked." } };
  revalidatePath("/settings");
  return { ok: true, data: { id: parsed.data.id } };
}
