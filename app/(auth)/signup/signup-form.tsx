"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signUpAction } from "@/app/_actions/auth";
import { signUpSchema, type SignUpInput } from "@/lib/zod-schemas";

export function SignUpForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: "", email: "", password: "", joinCode: "" },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const fd = new FormData();
      fd.set("name", values.name);
      fd.set("email", values.email);
      fd.set("password", values.password);
      fd.set("joinCode", values.joinCode);
      const result = await signUpAction(fd);
      if (result.ok) {
        router.replace("/");
        router.refresh();
        return;
      }
      const { fieldErrors } = result;
      if (fieldErrors.name) setError("name", { message: fieldErrors.name });
      if (fieldErrors.email) setError("email", { message: fieldErrors.email });
      if (fieldErrors.password) setError("password", { message: fieldErrors.password });
      if (fieldErrors.joinCode) setError("joinCode", { message: fieldErrors.joinCode });
      if (fieldErrors.form) setFormError(fieldErrors.form);
    });
  });

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="name">Name</Label>
        <Input
          id="name"
          autoComplete="name"
          invalid={!!errors.name}
          {...register("name")}
        />
        {errors.name && (
          <p className="text-sm text-red-600">{errors.name.message}</p>
        )}
      </div>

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

      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          type="password"
          autoComplete="new-password"
          invalid={!!errors.password}
          {...register("password")}
        />
        {errors.password && (
          <p className="text-sm text-red-600">{errors.password.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="joinCode">Workspace join code</Label>
        <Input
          id="joinCode"
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="TEAM-XXXX-XXXX"
          invalid={!!errors.joinCode}
          {...register("joinCode")}
        />
        {errors.joinCode && (
          <p className="text-sm text-red-600">{errors.joinCode.message}</p>
        )}
      </div>

      {formError && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {formError}
        </p>
      )}

      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Creating account…" : "Create account"}
      </Button>
    </form>
  );
}
