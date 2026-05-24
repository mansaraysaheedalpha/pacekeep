"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { completePasswordResetAction } from "@/app/_actions/password-reset";
import {
  completePasswordResetSchema,
  type CompletePasswordResetInput,
} from "@/lib/zod-schemas";

export function CompleteResetForm({ token }: { token: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CompletePasswordResetInput>({
    resolver: zodResolver(completePasswordResetSchema),
    defaultValues: { token, newPassword: "" },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = await completePasswordResetAction({
        token,
        newPassword: values.newPassword,
      });
      if (result.ok) {
        router.replace("/signin?reset=success");
        return;
      }
      const { fieldErrors } = result;
      if (fieldErrors.newPassword) {
        setError("newPassword", { message: fieldErrors.newPassword });
      }
      if (fieldErrors.form) setFormError(fieldErrors.form);
    });
  });

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <input type="hidden" {...register("token")} value={token} />

      <div className="space-y-1.5">
        <Label htmlFor="newPassword">New password</Label>
        <Input
          id="newPassword"
          type="password"
          autoComplete="new-password"
          invalid={!!errors.newPassword}
          {...register("newPassword")}
        />
        {errors.newPassword && (
          <p className="text-sm text-red-600">{errors.newPassword.message}</p>
        )}
      </div>

      {formError && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {formError}
        </p>
      )}

      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Saving…" : "Save new password"}
      </Button>
    </form>
  );
}
