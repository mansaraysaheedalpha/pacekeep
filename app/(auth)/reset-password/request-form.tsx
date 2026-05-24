"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordResetAction } from "@/app/_actions/password-reset";
import {
  requestPasswordResetSchema,
  type RequestPasswordResetInput,
} from "@/lib/zod-schemas";

export function RequestResetForm() {
  const [pending, startTransition] = useTransition();
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RequestPasswordResetInput>({
    resolver: zodResolver(requestPasswordResetSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await requestPasswordResetAction(values);
      if (result.ok) {
        setSent(true);
        return;
      }
      const { fieldErrors } = result;
      if (fieldErrors.email) setError("email", { message: fieldErrors.email });
    });
  });

  if (sent) {
    // Intentionally generic — we don't tell the user whether the email
    // matched an account (no enumeration oracle).
    return (
      <div
        className="rounded-md border border-green-200 bg-green-50 p-4 text-sm text-green-800"
        role="status"
      >
        <p className="font-medium">Check your email.</p>
        <p className="mt-1">
          If an account exists for that address, we&apos;ve sent a reset link.
          The link is good for one hour.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          invalid={!!errors.email}
          {...register("email")}
        />
        {errors.email && (
          <p className="text-sm text-red-600">{errors.email.message}</p>
        )}
      </div>

      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Sending…" : "Send reset link"}
      </Button>
    </form>
  );
}
