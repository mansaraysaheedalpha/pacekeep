"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { BLOCKED_REASON_MAX, blockedReasonError } from "@/lib/tasks/blocked";

/** Asks why a task is blocked before marking it Blocked. */
export function BlockedReasonSheet({
  open,
  initial,
  onCancel,
  onSave,
}: {
  open: boolean;
  initial?: string | null;
  onCancel: () => void;
  onSave: (reason: string) => void;
}) {
  return (
    <Sheet open={open} onClose={onCancel} title="Why is it blocked?">
      {open ? <Form initial={initial ?? ""} onCancel={onCancel} onSave={onSave} /> : null}
    </Sheet>
  );
}

function Form({ initial, onCancel, onSave }: { initial: string; onCancel: () => void; onSave: (reason: string) => void }) {
  const [reason, setReason] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const err = blockedReasonError("blocked", reason);
        if (err) return setError(err);
        onSave(reason.trim());
      }}
    >
      <Textarea
        aria-label="Blocked reason"
        rows={3}
        maxLength={BLOCKED_REASON_MAX}
        value={reason}
        invalid={Boolean(error)}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. Waiting for the client's logo files"
        autoFocus
      />
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" className="flex-1" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1">
          Mark blocked
        </Button>
      </div>
    </form>
  );
}
