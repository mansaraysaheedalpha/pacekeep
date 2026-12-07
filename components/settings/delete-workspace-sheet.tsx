"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { deleteWorkspaceAction } from "@/app/_actions/workspaces";
import { flushPageCache } from "@/lib/pwa/offline";
import { clearMutationsFor } from "@/lib/offline/queue";
import { clearLocalForUser } from "@/lib/local/store";

export function DeleteWorkspaceSheet({
  open,
  onClose,
  workspaceName,
  counts,
  currentUserId,
  workspaceId,
}: {
  open: boolean;
  onClose: () => void;
  workspaceName: string;
  counts: { plans: number; targets: number; codes: number };
  currentUserId: string;
  workspaceId: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pending, startTransition] = useTransition();
  const [confirmName, setConfirmName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const armed = confirmName.trim() === workspaceName.trim() && !pending;

  function close() {
    setConfirmName("");
    setError(null);
    onClose();
  }

  function onDelete() {
    setError(null);
    startTransition(async () => {
      const res = await deleteWorkspaceAction({ confirmName });
      if (!res.ok) {
        setError(res.fieldErrors.confirmName ?? res.fieldErrors.form ?? "Could not delete.");
        return;
      }
      queryClient.clear();
      void flushPageCache();
      // The workspace is gone — any pending offline mutations targeting
      // it would 404 on the next drain. Purge them. The L3 local read
      // model is also wiped wholesale; the next page will re-hydrate
      // from whichever workspace we land in.
      void clearMutationsFor({ userId: currentUserId, workspaceId });
      void clearLocalForUser(currentUserId);
      if (res.data.nextWorkspaceId) {
        router.replace("/");
        router.refresh();
      } else {
        router.replace("/signin");
      }
    });
  }

  return (
    <Sheet open={open} onClose={close} title="Delete workspace?">
      <p className="text-sm text-gray-600">
        This will permanently delete{" "}
        <span className="font-semibold text-gray-900">{workspaceName}</span>{" "}
        and its <strong>{counts.targets}</strong>{" "}
        {counts.targets === 1 ? "project" : "projects"},{" "}
        <strong>{counts.plans}</strong>{" "}
        {counts.plans === 1 ? "plan" : "plans"}, and{" "}
        <strong>{counts.codes}</strong>{" "}
        {counts.codes === 1 ? "join code" : "join codes"}. This cannot be
        undone.
      </p>
      <div className="mt-4 space-y-1.5">
        <Label htmlFor="confirm">
          Type <span className="font-semibold">{workspaceName}</span> to confirm
        </Label>
        <Input
          id="confirm"
          value={confirmName}
          onChange={(e) => setConfirmName(e.target.value)}
          autoComplete="off"
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
      <div className="mt-5 flex gap-2">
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
        <button
          type="button"
          onClick={onDelete}
          disabled={!armed}
          className="flex h-12 flex-1 items-center justify-center rounded-md bg-rose-600 text-base font-medium text-white hover:bg-rose-700 disabled:opacity-50"
        >
          {pending ? "Deleting…" : "Delete workspace"}
        </button>
      </div>
    </Sheet>
  );
}
