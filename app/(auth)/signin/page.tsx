import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { AuthToggle } from "../auth-toggle";
import { SignInForm } from "./signin-form";

export const metadata: Metadata = {
  title: "Sign in · Pacekeep",
};

export default async function SignInPage() {
  const session = await getOptionalSession();
  if (session) redirect("/");

  return (
    <div>
      <AuthToggle active="signin" />
      <SignInForm />
    </div>
  );
}
