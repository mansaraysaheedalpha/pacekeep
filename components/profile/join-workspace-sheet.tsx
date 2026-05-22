"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { joinWorkspaceAction } from "@/app/_actions/workspaces";
import { flushPageCache } from "@/lib/pwa/offline";

export function JoinWorkspaceSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function close() {
    setCode("");
    setError(null);
    onClose();
  }

  function onJoin() {
    setError(null);
    startTransition(async () => {
      const res = await joinWorkspaceAction({ code });
      if (res.ok) {
        queryClient.clear();
        void flushPageCache();
        router.replace("/");
        router.refresh();
        close();
        return;
      }
      setError(res.fieldErrors.code ?? res.fieldErrors.form ?? "Could not join.");
    });
  }

  return (
    <Sheet open={open} onClose={close} title="Join another workspace">
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="join-code">Join code</Label>
          <Input
            id="join-code"
            placeholder="TEAM-XXXX-XXXX"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            invalid={!!error}
          />
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
        <div className="flex gap-2 pt-1">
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
          <Button
            type="button"
            size="lg"
            className="flex-1"
            onClick={onJoin}
            disabled={pending}
          >
            {pending ? "Joining…" : "Join"}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
