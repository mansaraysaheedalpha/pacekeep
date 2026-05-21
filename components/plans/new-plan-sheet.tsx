"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { createPlanAction } from "@/app/_actions/plans";
import { useQueryClient } from "@tanstack/react-query";

// Form-only schema: pure strings, so RHF + zodResolver don't have to deal with
// the `.transform()` Date coercion in the canonical schema.
const formSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required.").max(120, "Name is too long."),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."),
    carryOver: z.boolean().optional(),
  })
  .refine((v) => v.endsOn >= v.startsOn, {
    message: "End date must be on or after start date.",
    path: ["endsOn"],
  });

type Form = z.input<typeof formSchema>;

function suggestNext(prevEnd: Date | null): {
  name: string;
  startsOn: string;
  endsOn: string;
} {
  const today = new Date();
  let starts: Date;
  if (prevEnd) {
    starts = new Date(prevEnd.getTime() + 24 * 60 * 60 * 1000);
  } else {
    starts = today;
  }
  const ends = new Date(starts.getTime() + 29 * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const monthShort = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const name = `Month: ${monthShort(starts)} – ${monthShort(ends)}, ${ends.getUTCFullYear()}`;
  return { name, startsOn: fmt(starts), endsOn: fmt(ends) };
}

export function NewPlanSheet({
  open,
  onClose,
  previousPlan,
  unfinishedCount,
}: {
  open: boolean;
  onClose: () => void;
  previousPlan: { id: string; name: string; endsOn: string } | null;
  unfinishedCount: number;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);

  const suggestion = suggestNext(
    previousPlan ? new Date(previousPlan.endsOn) : null,
  );
  const showCarryOver = !!previousPlan && unfinishedCount > 0;

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<Form>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: suggestion.name,
      startsOn: suggestion.startsOn,
      endsOn: suggestion.endsOn,
      carryOver: showCarryOver,
    },
  });

  // Reset to fresh suggestion when reopened with new previousPlan.
  useEffect(() => {
    if (open) {
      reset({
        name: suggestion.name,
        startsOn: suggestion.startsOn,
        endsOn: suggestion.endsOn,
        carryOver: showCarryOver,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, previousPlan?.id]);

  function close() {
    setFormError(null);
    reset();
    onClose();
  }

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const res = await createPlanAction({
        name: values.name,
        startsOn: values.startsOn,
        endsOn: values.endsOn,
        carryOverFromPlanId:
          values.carryOver && previousPlan ? previousPlan.id : undefined,
      });
      if (res.ok) {
        // Drop any stale plan-targets caches; the new plan has different ids.
        queryClient.clear();
        close();
        router.push("/plans");
        router.refresh();
        return;
      }
      const f = res.fieldErrors;
      if (f.name) setError("name", { message: f.name });
      if (f.startsOn) setError("startsOn", { message: f.startsOn });
      if (f.endsOn) setError("endsOn", { message: f.endsOn });
      if (f.form) setFormError(f.form);
    });
  });

  return (
    <Sheet open={open} onClose={close} title="New plan">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="plan-name">Plan name</Label>
          <Input id="plan-name" invalid={!!errors.name} {...register("name")} />
          {errors.name && (
            <p className="text-sm text-red-600">{errors.name.message}</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="plan-start">Start date</Label>
            <Input
              id="plan-start"
              type="date"
              invalid={!!errors.startsOn}
              {...register("startsOn")}
            />
            {errors.startsOn && (
              <p className="text-sm text-red-600">{errors.startsOn.message}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="plan-end">End date</Label>
            <Input
              id="plan-end"
              type="date"
              invalid={!!errors.endsOn}
              {...register("endsOn")}
            />
            {errors.endsOn && (
              <p className="text-sm text-red-600">{errors.endsOn.message}</p>
            )}
          </div>
        </div>

        {showCarryOver ? (
          <label className="flex items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-3 text-sm">
            <input
              type="checkbox"
              defaultChecked
              className="mt-0.5 h-4 w-4 rounded border-gray-300 text-[#2E7D45] focus:ring-[#2E7D45]"
              {...register("carryOver")}
            />
            <span className="flex-1 text-gray-700">
              Carry over {unfinishedCount} unfinished{" "}
              {unfinishedCount === 1 ? "target" : "targets"} from{" "}
              <span className="font-medium text-gray-900">
                {previousPlan?.name}
              </span>
              .
            </span>
          </label>
        ) : null}

        {formError && (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {formError}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="flex-1"
            disabled={pending}
            onClick={close}
          >
            Cancel
          </Button>
          <Button type="submit" size="lg" className="flex-1" disabled={pending}>
            {pending ? "Creating…" : "Create"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
