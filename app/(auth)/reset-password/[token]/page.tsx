import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { lookupPasswordResetToken } from "@/lib/db/queries/password-reset";
import { CompleteResetForm } from "./complete-form";

export const metadata: Metadata = {
  title: "Choose a new password · Pacekeep",
};

export default async function CompleteResetPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const session = await getOptionalSession();
  if (session) redirect("/");

  const { token } = await params;
  // Fail fast: if the token is bad, show the message before the user
  // types a new password. Submission re-checks atomically.
  const lookup = await lookupPasswordResetToken(token);

  if (!lookup.ok) {
    const copy =
      lookup.reason === "expired"
        ? "This reset link has expired. Request a new one below."
        : lookup.reason === "used"
          ? "This reset link has already been used. If you still need to reset, request a new one."
          : "This reset link isn't valid. It may have been mistyped — request a new one below.";
    return (
      <div>
        <div
          className="mb-6 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          role="status"
        >
          <p className="font-medium">Link unavailable</p>
          <p className="mt-1">{copy}</p>
        </div>
        <div className="flex flex-col gap-2">
          <Link
            href="/reset-password"
            className="inline-flex w-full items-center justify-center rounded-md bg-[#2E7D45] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#266237]"
          >
            Request a new link
          </Link>
          <Link
            href="/signin"
            className="text-center text-sm text-gray-600 hover:underline"
          >
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-gray-900">Choose a new password</h1>
        <p className="mt-1 text-sm text-gray-600">
          At least 8 characters. Once set, you&apos;ll sign in with the new one.
        </p>
      </div>

      <CompleteResetForm token={token} />
    </div>
  );
}
