"use server";

import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { AuthError } from "next-auth";
import { ZodError } from "zod";

import { signIn, signOut } from "@/auth";
import { prisma } from "@/lib/db/prisma";
import {
  createWorkspaceSignUpSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/zod-schemas";
import { generateJoinCode, validateJoinCode } from "@/lib/join-code";
import { baseSlugFromName } from "@/lib/workspace-slug";

type FieldErrors = Partial<
  Record<
    "name" | "email" | "password" | "joinCode" | "workspaceName" | "form",
    string
  >
>;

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

// "Start a new team" sign-up. Mints a brand-new workspace owned by this user
// (admin role), an initial join code they can hand to teammates, then signs
// them in. Everything is in one transaction so partial state can't leak: if
// any step fails the workspace, user, membership, and code all roll back.
export async function createWorkspaceSignUpAction(
  formData: FormData,
): Promise<AuthActionResult> {
  const parsed = createWorkspaceSignUpSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    workspaceName: formData.get("workspaceName"),
  });
  if (!parsed.success) {
    return { ok: false, fieldErrors: fromZod(parsed.error) };
  }

  const { name, email, password, workspaceName } = parsed.data;

  // Email-taken short-circuit so we can return a clean field error rather
  // than relying on the P2002 unique-violation catch below.
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return { ok: false, fieldErrors: { email: "Email already in use." } };
  }

  const passwordHash = await bcrypt.hash(password, 10);

  try {
    await prisma.$transaction(async (tx) => {
      // Pick a unique slug. Worst case 99 sequential SELECTs; in practice 1.
      // The slug feeds prefixForSlug() so the join code reads as the team's
      // initials — "ACME-XXXX-XXXX".
      const base = baseSlugFromName(workspaceName) || "team";
      let slug = base;
      let suffix = 1;
      while (true) {
        const dupe = await tx.workspace.findUnique({
          where: { slug },
          select: { id: true },
        });
        if (!dupe) break;
        suffix += 1;
        slug = `${base}-${suffix}`;
        if (suffix > 99) {
          throw new SignUpError({
            workspaceName: "Couldn't pick a unique slug — try a different name.",
          });
        }
      }

      const workspace = await tx.workspace.create({
        data: { name: workspaceName, slug },
      });

      const user = await tx.user.create({
        data: { email, name, passwordHash },
      });

      await tx.workspaceMember.create({
        data: {
          userId: user.id,
          workspaceId: workspace.id,
          role: "admin",
        },
      });

      // First join code — saves the founder one trip to Settings. They'll
      // see it under Workspace Settings → Join codes immediately after
      // landing on /.
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateJoinCode(slug);
        const dupe = await tx.workspaceJoinCode.findUnique({
          where: { code },
          select: { id: true },
        });
        if (dupe) continue;
        await tx.workspaceJoinCode.create({
          data: {
            workspaceId: workspace.id,
            code,
            createdBy: user.id,
          },
        });
        return;
      }
      throw new Error("Could not generate a unique join code after 5 attempts");
    });
  } catch (err) {
    if (err instanceof SignUpError) {
      return { ok: false, fieldErrors: err.fieldErrors };
    }
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const target = (err.meta?.target as string[] | string | undefined) ?? "";
      if (Array.isArray(target) ? target.includes("email") : target.includes("email")) {
        return { ok: false, fieldErrors: { email: "Email already in use." } };
      }
      if (Array.isArray(target) ? target.includes("slug") : target.includes("slug")) {
        return {
          ok: false,
          fieldErrors: { workspaceName: "That workspace name is taken — try a variation." },
        };
      }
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
          form: "Workspace created, but sign-in failed. Try signing in.",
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
