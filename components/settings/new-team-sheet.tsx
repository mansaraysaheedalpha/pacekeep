"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { createTeamAction } from "@/app/_actions/teams";

export function NewTeamSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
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
      setError("Team name is required.");
      return;
    }
    setSaving(true);
    setError(null);
    const res = await createTeamAction({ name: trimmed });
    setSaving(false);
    if (!res.ok) {
      setError(res.fieldErrors.name ?? res.fieldErrors.form ?? "Could not save.");
      return;
    }
    reset();
    onClose();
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
      title="New team"
    >
      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label
            htmlFor="team-name"
            className="text-xs font-medium uppercase tracking-wide text-gray-500"
          >
            Name
          </label>
          <Input
            id="team-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Engineering"
            autoFocus
            maxLength={60}
            disabled={saving}
            invalid={!!error}
            className="mt-1"
          />
          {error ? (
            <p className="mt-1 text-sm text-rose-600">{error}</p>
          ) : (
            <p className="mt-1 text-xs text-gray-500">
              You&apos;ll be the first team admin. Add more members from the
              team page.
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
            {saving ? "Creating…" : "Create team"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
