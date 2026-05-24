import "server-only";

import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db/prisma";

// Password reset tokens.
//
// Design:
//   • Raw token = 32 random bytes, base64url-encoded (43 chars). Lives only
//     in the email link, never on disk.
//   • Stored value = sha256(raw). Even a full DB read can't be replayed as
//     a working reset link.
//   • One-shot: usedAt is stamped on consumption; a second submit fails.
//   • TTL: 1 hour from issue.
//   • Rate limit: max 3 active (unused & unexpired) tokens per user. If a
//     fourth is requested, the oldest active one is invalidated by
//     stamping usedAt = now so it can't ride along.
//
// Email enumeration: the request action returns ok regardless of whether
// the email matches a user. Mint logic returns null when no user; the
// caller treats that the same as "minted but won't send."

const TOKEN_BYTES = 32;
const TTL_MS = 60 * 60 * 1000; // 1 hour
const MAX_ACTIVE_PER_USER = 3;

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function generateRawToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

// Returns { rawToken, expiresAt } when a user exists for `email`, else null.
// The caller is responsible for emailing rawToken; the server only stores
// the hash.
export async function mintPasswordResetToken(
  email: string,
): Promise<{ rawToken: string; expiresAt: Date; userId: string } | null> {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (!user) return null;

  // Rate-limit: keep at most MAX_ACTIVE_PER_USER active tokens. If we're
  // at the cap, invalidate the oldest so the new one fits.
  const now = new Date();
  const active = await prisma.passwordResetToken.findMany({
    where: {
      userId: user.id,
      usedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (active.length >= MAX_ACTIVE_PER_USER) {
    const toInvalidate = active
      .slice(0, active.length - (MAX_ACTIVE_PER_USER - 1))
      .map((r) => r.id);
    if (toInvalidate.length > 0) {
      await prisma.passwordResetToken.updateMany({
        where: { id: { in: toInvalidate } },
        data: { usedAt: now },
      });
    }
  }

  const rawToken = generateRawToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(now.getTime() + TTL_MS);

  await prisma.passwordResetToken.create({
    data: { userId: user.id, tokenHash, expiresAt },
  });

  return { rawToken, expiresAt, userId: user.id };
}

export type ResetTokenLookup =
  | { ok: true; userId: string; tokenId: string }
  | { ok: false; reason: "not_found" | "expired" | "used" };

// Lookup-only: does not consume. Used by the GET handler that shows the
// "set new password" form, to fail fast before the user types.
export async function lookupPasswordResetToken(
  rawToken: string,
): Promise<ResetTokenLookup> {
  if (!rawToken) return { ok: false, reason: "not_found" };
  const tokenHash = hashToken(rawToken);
  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });
  if (!row) return { ok: false, reason: "not_found" };
  if (row.usedAt) return { ok: false, reason: "used" };
  if (row.expiresAt.getTime() <= Date.now()) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, userId: row.userId, tokenId: row.id };
}

export type ConsumeResetResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "expired" | "used" };

// Atomic: re-checks the token inside a transaction (other tabs racing the
// same token can't both succeed) and updates the password in one go.
export async function consumePasswordResetToken(params: {
  rawToken: string;
  newPassword: string;
}): Promise<ConsumeResetResult> {
  const tokenHash = hashToken(params.rawToken);
  const newHash = await bcrypt.hash(params.newPassword, 10);

  return prisma.$transaction(async (tx) => {
    const row = await tx.passwordResetToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, expiresAt: true, usedAt: true },
    });
    if (!row) return { ok: false as const, reason: "not_found" as const };
    if (row.usedAt) return { ok: false as const, reason: "used" as const };
    if (row.expiresAt.getTime() <= Date.now()) {
      return { ok: false as const, reason: "expired" as const };
    }

    // Race guard: mark used only if it's still null. If two tabs raced,
    // the second updateMany returns count=0 and we bail without touching
    // the password.
    const claim = await tx.passwordResetToken.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claim.count !== 1) {
      return { ok: false as const, reason: "used" as const };
    }

    await tx.user.update({
      where: { id: row.userId },
      data: { passwordHash: newHash },
    });

    // Defence-in-depth: invalidate every other active reset token for
    // this user. If an attacker also has a token, that token's window
    // closes as soon as the legit user resets.
    await tx.passwordResetToken.updateMany({
      where: { userId: row.userId, id: { not: row.id }, usedAt: null },
      data: { usedAt: new Date() },
    });

    return { ok: true as const };
  });
}
