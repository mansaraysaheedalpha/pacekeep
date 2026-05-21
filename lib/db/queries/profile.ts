import "server-only";

import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export async function getUserById(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true },
  });
}

export async function updateUserName(userId: string, name: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { name },
    select: { id: true, name: true, email: true },
  });
}

export type ProfileFailure =
  | "wrong_password"
  | "email_in_use"
  | "user_not_found";

export async function updateUserEmail(params: {
  userId: string;
  email: string;
  currentPassword: string;
}): Promise<
  | { ok: true; data: { id: string; name: string; email: string } }
  | { ok: false; reason: ProfileFailure }
> {
  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { id: true, passwordHash: true },
  });
  if (!user) return { ok: false, reason: "user_not_found" };

  const passOk = await bcrypt.compare(params.currentPassword, user.passwordHash);
  if (!passOk) return { ok: false, reason: "wrong_password" };

  try {
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { email: params.email },
      select: { id: true, name: true, email: true },
    });
    return { ok: true, data: updated };
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return { ok: false, reason: "email_in_use" };
    }
    throw err;
  }
}

export async function updateUserPassword(params: {
  userId: string;
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: true } | { ok: false; reason: ProfileFailure }> {
  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { id: true, passwordHash: true },
  });
  if (!user) return { ok: false, reason: "user_not_found" };

  const passOk = await bcrypt.compare(params.currentPassword, user.passwordHash);
  if (!passOk) return { ok: false, reason: "wrong_password" };

  const newHash = await bcrypt.hash(params.newPassword, 10);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: newHash },
  });
  return { ok: true };
}
