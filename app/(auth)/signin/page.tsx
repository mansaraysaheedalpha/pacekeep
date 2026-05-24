import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { AuthToggle } from "../auth-toggle";
import { SignInForm } from "./signin-form";

export const metadata: Metadata = {
  title: "Sign in · Pacekeep",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ reset?: string }>;
}) {
  const session = await getOptionalSession();
  if (session) redirect("/");

  const { reset } = await searchParams;
  const justReset = reset === "success";

  return (
    <div>
      <AuthToggle active="signin" />
      {justReset && (
        <div
          className="mb-4 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800"
          role="status"
        >
          Password updated. Sign in with your new password.
        </div>
      )}
      <SignInForm />
    </div>
  );
}
