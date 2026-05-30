"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { createWorkspaceAction } from "@/app/_actions/workspaces";
import { flushPageCache } from "@/lib/pwa/offline";
import { clearLocalForUser } from "@/lib/local/store";

// "+ New workspace" sheet, opened from inside the WorkspaceSwitcher.
// Mirrors NewTeamSheet visually so the create-flow feels familiar.
//
// On success: switch session is already done server-side (the action
// calls unstable_update). We additionally wipe every client-side cache
// — same sequence as the switcher's onPick — so the prior workspace's
// rows don't briefly render in the new scope. Then route to / and
// refresh.

export function NewWorkspaceSheet({
  open,
  onClose,
  currentUserId,
}: {
  open: boolean;
  onClose: () => void;
  currentUserId: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setName("");
    setError(null);
    setSaving(false);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError("Workspace name is required.");
      return;
    }
    setSaving(true);
    setError(null);
    const res = await createWorkspaceAction({ name: trimmed });
    if (!res.ok) {
      setSaving(false);
      setError(
        res.fieldErrors.name ?? res.fieldErrors.form ?? "Could not create.",
      );
      return;
    }

    // Same wipe sequence as WorkspaceSwitcher.onPick — no stale-data
    // leak from the previous tenant into the new one.
    queryClient.clear();
    await Promise.all([flushPageCache(), clearLocalForUser(currentUserId)]);
    reset();
    onClose();
    router.replace("/");
    router.refresh();
  }

  return (
    <Sheet
      open={open}
      onClose={() => {
        if (saving) return;
        reset();
        onClose();
      }}
      title="New workspace"
    >
      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label
            htmlFor="workspace-name"
            className="text-xs font-medium uppercase tracking-wide text-gray-500"
          >
            Name
          </label>
          <Input
            id="workspace-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Acme Inc"
            autoFocus
            maxLength={80}
            disabled={saving}
            invalid={!!error}
            className="mt-1"
          />
          {error ? (
            <p className="mt-1 text-sm text-rose-600">{error}</p>
          ) : (
            <p className="mt-1 text-xs text-gray-500">
              You&apos;ll be the first admin and get an invite code to share
              with teammates.
            </p>
          )}
        </div>
        <div className="flex gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => {
              reset();
              onClose();
            }}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={saving}>
            {saving ? "Creating…" : "Create workspace"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
