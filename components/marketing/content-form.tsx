"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { marketingContentAction } from "@/app/_actions/marketing-content";

export function ContentForm({ children, className, action = marketingContentAction, resetOnSuccess = false }: {
  children: ReactNode; className?: string; action?: typeof marketingContentAction; resetOnSuccess?: boolean;
}) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof marketingContentAction>> | null>(null);
  const [pending, start] = useTransition();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form, (event.nativeEvent as SubmitEvent).submitter);
    setResult(null);
    start(async () => {
      try {
        const outcome = await action(fields);
        setResult(outcome);
        const newDraft = fields.get("kind") === "save" && !fields.get("contentId");
        const newPlan = fields.get("kind") === "plan" && !fields.get("publicationId");
        if (outcome.ok && (resetOnSuccess || newDraft || newPlan)) form.reset();
      } catch {
        setResult({ ok: false, error: "Could not save. Refresh and try again." });
      }
    });
  }
  return (
    <form onSubmit={submit} className={className}>
      <fieldset disabled={pending} className="min-w-0 space-y-2 disabled:opacity-60">{children}</fieldset>
      {result && (
        <p role={result.ok ? "status" : "alert"} className={`mt-2 text-sm ${result.ok ? "text-green-800" : "text-red-700"}`}>
          {result.ok ? "Saved." : result.error}
        </p>
      )}
    </form>
  );
}
