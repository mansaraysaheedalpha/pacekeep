import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { RequestResetForm } from "./request-form";

export const metadata: Metadata = {
  title: "Reset password · Pacekeep",
};

export default async function RequestResetPage() {
  const session = await getOptionalSession();
  if (session) redirect("/");

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-gray-900">Reset your password</h1>
        <p className="mt-1 text-sm text-gray-600">
          Enter your email and we&apos;ll send you a link to choose a new
          password.
        </p>
      </div>

      <RequestResetForm />

      <p className="mt-6 text-center text-sm text-gray-600">
        Remembered it?{" "}
        <Link href="/signin" className="font-medium text-[#2E7D45] hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
