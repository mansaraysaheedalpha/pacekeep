import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { AuthToggle } from "../auth-toggle";
import { SignUpForm } from "./signup-form";

export const metadata: Metadata = {
  title: "Sign up · Pacekeep",
};

export default async function SignUpPage() {
  const session = await getOptionalSession();
  if (session) redirect("/");

  return (
    <div>
      <AuthToggle active="signup" />
      <SignUpForm />
    </div>
  );
}
