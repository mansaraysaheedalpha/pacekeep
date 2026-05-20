import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { Wordmark } from "@/components/wordmark";
import { SignOutButton } from "./signout-button";

export default async function HomePage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");

  const [user, membership] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.userId },
      select: { name: true },
    }),
    prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: session.workspaceId,
          userId: session.userId,
        },
      },
      select: { workspace: { select: { name: true } } },
    }),
  ]);

  // Defensive: a deleted user or membership means the session is stale.
  if (!user || !membership) redirect("/signin");

  return (
    <main className="flex min-h-screen flex-col bg-gray-50">
      <header className="flex items-center justify-between border-b border-gray-200 bg-white px-5 py-4">
        <Wordmark className="text-xl" />
        <SignOutButton />
      </header>
      <section className="flex flex-1 items-center justify-center px-5">
        <div className="max-w-sm text-center">
          <p className="text-lg text-gray-800">
            Hello, <span className="font-semibold">{user.name}</span>.
          </p>
          <p className="mt-1 text-gray-600">
            You&apos;re in{" "}
            <span className="font-semibold text-[#2E7D45]">
              {membership.workspace.name}
            </span>
            .
          </p>
        </div>
      </section>
    </main>
  );
}
