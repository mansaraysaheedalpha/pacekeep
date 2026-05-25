"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { dispatchMutation } from "@/lib/offline/drain";
import { z } from "zod";
import { type ClientMember, type ClientTarget } from "./types";

// Form-only schema: validates the user's typed input (all strings). The server
// action re-validates and transforms with the canonical `createTargetSchema`.
const formSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(200, "Title is too long."),
  notes: z.string().max(5000).optional(),
  ownerUserId: z.string().optional(),
  dueDate: z
    .string()
    .optional()
    .refine((s) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s), "Use YYYY-MM-DD."),
});
type Form = z.input<typeof formSchema>;

export function NewTargetSheet({
  open,
  onClose,
  planId,
  workspaceId,
  currentUserId,
  members,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  planId: string;
  workspaceId: string;
  currentUserId: string;
  members: ClientMember[];
  // Called with an optimistic ClientTarget — uses the clientOpId as a
  // temporary id offline. The drain controller will fire router.refresh()
  // on applied so the real row replaces the temp one.
  onCreated: (t: ClientTarget) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Form>({
    resolver: zodResolver(formSchema),
    defaultValues: { title: "", notes: "", ownerUserId: "", dueDate: "" },
  });

  function close() {
    reset();
    setFormError(null);
    onClose();
  }

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const args = {
        planId,
        title: values.title,
        notes: values.notes && values.notes.length > 0 ? values.notes : undefined,
        ownerUserId:
          values.ownerUserId && values.ownerUserId.length > 0
            ? values.ownerUserId
            : undefined,
        dueDate:
          values.dueDate && values.dueDate.length > 0 ? values.dueDate : undefined,
      };

      try {
        const res = await dispatchMutation({
          action: "createTarget",
          args,
          userId: currentUserId,
          workspaceId,
          targetId: null,
          planId,
        });

        if (res.kind === "conflict") {
          setFormError(res.error);
          return;
        }

        // Optimistically render the new target in the list using the
        // clientOpId as a temporary id. On `applied` the DrainController
        // fires router.refresh() and the real row replaces the temp;
        // on `queued`, the temp persists until reconnect.
        const owner =
          args.ownerUserId
            ? members.find((m) => m.userId === args.ownerUserId) ?? null
            : null;
        const optimistic: ClientTarget = {
          id: res.clientOpId,
          planId,
          workspaceId,
          // v1-shape optimistic row — created via the v1 new-target-sheet
          // which doesn't surface team/cadence/dates yet.
          teamId: null,
          cadence: null,
          startsOn: null,
          endsOn: null,
          title: values.title,
          notes: args.notes ?? null,
          status: "todo",
          dueDate:
            args.dueDate
              ? new Date(`${args.dueDate}T00:00:00.000Z`).toISOString()
              : null,
          completedAt: null,
          ownerUserId: args.ownerUserId ?? null,
          ownerName: owner?.name ?? null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        onCreated(optimistic);
        close();
        if (res.kind === "queued") {
          showToast({
            kind: "info",
            message: "Saved locally — will sync when you reconnect.",
          });
        }
      } catch (_err) {
        showNetworkErrorToast();
      }
    });
  });

  return (
    <Sheet open={open} onClose={close} title="New target">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="t-title">Title</Label>
          <Input
            id="t-title"
            autoFocus
            invalid={!!errors.title}
            placeholder="What needs to get done?"
            {...register("title")}
          />
          {errors.title && (
            <p className="text-sm text-red-600">{errors.title.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="t-owner">Owner</Label>
          <select
            id="t-owner"
            className="h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base outline-none focus:border-[#2E7D45] focus:ring-2 focus:ring-[#2E7D45]/30"
            {...register("ownerUserId")}
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="t-due">Due date</Label>
          <Input id="t-due" type="date" invalid={!!errors.dueDate} {...register("dueDate")} />
          {errors.dueDate && (
            <p className="text-sm text-red-600">{errors.dueDate.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="t-notes">Notes</Label>
          <Textarea
            id="t-notes"
            placeholder="Optional context"
            invalid={!!errors.notes}
            {...register("notes")}
          />
        </div>

        {formError && (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {formError}
          </p>
        )}

        <div className="flex gap-2 pt-2">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="flex-1"
            onClick={close}
            disabled={pending}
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
