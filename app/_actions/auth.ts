"use server";

import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { AuthError } from "next-auth";
import { ZodError } from "zod";

import { signIn, signOut } from "@/auth";
import { prisma } from "@/lib/db/prisma";
import { signInSchema, signUpSchema } from "@/lib/zod-schemas";
import { validateJoinCode } from "@/lib/join-code";

type FieldErrors = Partial<Record<"name" | "email" | "password" | "joinCode" | "form", string>>;

export type AuthActionResult =
  | { ok: true }
  | { ok: false; fieldErrors: FieldErrors };

function fromZod(error: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in out)) {
      out[key as keyof FieldErrors] = issue.message;
    }
  }
  return out;
}

export async function signInAction(formData: FormData): Promise<AuthActionResult> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { ok: false, fieldErrors: fromZod(parsed.error) };
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirect: false,
    });
    return { ok: true };
  } catch (err) {
    if (err instanceof AuthError) {
      return {
        ok: false,
        fieldErrors: { form: "Email or password is incorrect." },
      };
    }
    throw err;
  }
}

export async function signUpAction(formData: FormData): Promise<AuthActionResult> {
  const parsed = signUpSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    joinCode: formData.get("joinCode"),
  });
  if (!parsed.success) {
    return { ok: false, fieldErrors: fromZod(parsed.error) };
  }

  const { name, email, password, joinCode } = parsed.data;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return { ok: false, fieldErrors: { email: "Email already in use." } };
  }

  const passwordHash = await bcrypt.hash(password, 10);

  try {
    await prisma.$transaction(async (tx) => {
      // Lock the row implicitly via the conditional update at the end.
      const row = await tx.workspaceJoinCode.findUnique({
        where: { code: joinCode },
      });
      const check = validateJoinCode(row);
      if (!check.ok) {
        switch (check.reason) {
          case "not_found":
            throw new SignUpError({ joinCode: "Join code not found." });
          case "expired":
            throw new SignUpError({ joinCode: "Join code has expired." });
          case "revoked":
            throw new SignUpError({ joinCode: "Join code has been revoked." });
          case "exhausted":
            throw new SignUpError({
              joinCode: "Join code has been used too many times.",
            });
        }
      }
      // Non-null assertion is safe — validateJoinCode returns ok only when row is non-null.
      const code = row!;

      // Atomically increment uses, but only if maxUses is still available.
      // This makes concurrent signups safe: the second one will fail the where clause.
      // When maxUses is null we omit the uses check entirely — Postgres' INT4
      // bind doesn't accept a JS sentinel like Number.MAX_SAFE_INTEGER.
      const claim = await tx.workspaceJoinCode.updateMany({
        where: {
          id: code.id,
          revokedAt: null,
          ...(code.maxUses !== null ? { uses: { lt: code.maxUses } } : {}),
          ...(code.expiresAt ? { expiresAt: { gt: new Date() } } : {}),
        },
        data: { uses: { increment: 1 } },
      });
      if (claim.count !== 1) {
        throw new SignUpError({
          joinCode: "Join code has been used too many times.",
        });
      }

      const user = await tx.user.create({
        data: {
          email,
          name,
          passwordHash,
        },
      });

      // First member of a freshly-seeded workspace becomes admin. Otherwise
      // there's no path to ever reach admin status from inside the app, since
      // promoting members is itself an admin-only action.
      const existingMembers = await tx.workspaceMember.count({
        where: { workspaceId: code.workspaceId },
      });

      await tx.workspaceMember.create({
        data: {
          userId: user.id,
          workspaceId: code.workspaceId,
          role: existingMembers === 0 ? "admin" : "member",
        },
      });
    });
  } catch (err) {
    if (err instanceof SignUpError) {
      return { ok: false, fieldErrors: err.fieldErrors };
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, fieldErrors: { email: "Email already in use." } };
    }
    throw err;
  }

  try {
    await signIn("credentials", { email, password, redirect: false });
  } catch (err) {
    if (err instanceof AuthError) {
      return {
        ok: false,
        fieldErrors: {
          form: "Account created, but sign-in failed. Try signing in.",
        },
      };
    }
    throw err;
  }

  return { ok: true };
}

export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: "/signin" });
}

class SignUpError extends Error {
  fieldErrors: FieldErrors;
  constructor(fieldErrors: FieldErrors) {
    super("sign-up failed");
    this.fieldErrors = fieldErrors;
  }
}
