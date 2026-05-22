"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  createWorkspaceSignUpAction,
  signUpAction,
} from "@/app/_actions/auth";
import {
  createWorkspaceSignUpSchema,
  signUpSchema,
  type CreateWorkspaceSignUpInput,
  type SignUpInput,
} from "@/lib/zod-schemas";

type Mode = "join" | "create";

export function SignUpForm() {
  const [mode, setMode] = useState<Mode>("join");

  return (
    <div className="space-y-4">
      <ModeToggle mode={mode} onChange={setMode} />
      {mode === "join" ? <JoinForm /> : <CreateForm />}
    </div>
  );
}

function ModeToggle({
  mode,
  onChange,
}: {
  mode: Mode;
  onChange: (m: Mode) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="How do you want to sign up?"
      className="grid grid-cols-2 gap-1 rounded-full border border-gray-200 bg-gray-100 p-1"
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === "join"}
        onClick={() => onChange("join")}
        className={cn(
          "h-9 rounded-full text-sm font-medium transition-colors",
          mode === "join"
            ? "bg-white text-gray-900 shadow-sm"
            : "text-gray-600 hover:text-gray-900",
        )}
      >
        Join a team
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "create"}
        onClick={() => onChange("create")}
        className={cn(
          "h-9 rounded-full text-sm font-medium transition-colors",
          mode === "create"
            ? "bg-white text-gray-900 shadow-sm"
            : "text-gray-600 hover:text-gray-900",
        )}
      >
        Start a team
      </button>
    </div>
  );
}

function JoinForm() {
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
      if (fieldErrors.password)
        setError("password", { message: fieldErrors.password });
      if (fieldErrors.joinCode)
        setError("joinCode", { message: fieldErrors.joinCode });
      if (fieldErrors.form) setFormError(fieldErrors.form);
    });
  });

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <p className="text-xs text-gray-500">
        Enter the join code your teammate shared with you.
      </p>
      <Field
        id="name"
        label="Name"
        autoComplete="name"
        error={errors.name?.message}
        {...register("name")}
      />
      <Field
        id="email"
        type="email"
        label="Email"
        autoComplete="email"
        inputMode="email"
        error={errors.email?.message}
        {...register("email")}
      />
      <Field
        id="password"
        type="password"
        label="Password"
        autoComplete="new-password"
        error={errors.password?.message}
        {...register("password")}
      />
      <Field
        id="joinCode"
        label="Workspace join code"
        autoComplete="off"
        autoCapitalize="characters"
        placeholder="TEAM-XXXX-XXXX"
        error={errors.joinCode?.message}
        {...register("joinCode")}
      />
      {formError && <FormError>{formError}</FormError>}
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Joining team…" : "Join team"}
      </Button>
    </form>
  );
}

function CreateForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CreateWorkspaceSignUpInput>({
    resolver: zodResolver(createWorkspaceSignUpSchema),
    defaultValues: { name: "", email: "", password: "", workspaceName: "" },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const fd = new FormData();
      fd.set("name", values.name);
      fd.set("email", values.email);
      fd.set("password", values.password);
      fd.set("workspaceName", values.workspaceName);
      const result = await createWorkspaceSignUpAction(fd);
      if (result.ok) {
        router.replace("/");
        router.refresh();
        return;
      }
      const { fieldErrors } = result;
      if (fieldErrors.name) setError("name", { message: fieldErrors.name });
      if (fieldErrors.email) setError("email", { message: fieldErrors.email });
      if (fieldErrors.password)
        setError("password", { message: fieldErrors.password });
      if (fieldErrors.workspaceName)
        setError("workspaceName", { message: fieldErrors.workspaceName });
      if (fieldErrors.form) setFormError(fieldErrors.form);
    });
  });

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <p className="text-xs text-gray-500">
        Create your team&apos;s workspace. You&apos;ll get an invite code to
        share with your teammates.
      </p>
      <Field
        id="workspaceName"
        label="Workspace name"
        autoComplete="organization"
        placeholder="Acme Corp"
        error={errors.workspaceName?.message}
        {...register("workspaceName")}
      />
      <Field
        id="cw-name"
        label="Your name"
        autoComplete="name"
        error={errors.name?.message}
        {...register("name")}
      />
      <Field
        id="cw-email"
        type="email"
        label="Email"
        autoComplete="email"
        inputMode="email"
        error={errors.email?.message}
        {...register("email")}
      />
      <Field
        id="cw-password"
        type="password"
        label="Password"
        autoComplete="new-password"
        error={errors.password?.message}
        {...register("password")}
      />
      {formError && <FormError>{formError}</FormError>}
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Creating workspace…" : "Create workspace"}
      </Button>
    </form>
  );
}

type FieldProps = {
  id: string;
  label: string;
  type?: string;
  error?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "id" | "type">;

const Field = function Field({
  id,
  label,
  type,
  error,
  ...rest
}: FieldProps & React.RefAttributes<HTMLInputElement>) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} invalid={!!error} {...rest} />
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
};

function FormError({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
      {children}
    </p>
  );
}
