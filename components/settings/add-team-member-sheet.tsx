"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { addTeamMemberAction } from "@/app/_actions/teams";
import type { TeamRoleValue } from "@/lib/zod-schemas";

export type WorkspaceMemberOption = {
  userId: string;
  name: string;
  email: string;
};

// Picker sheet: every workspace member NOT already in the team is shown.
// Tapping a row enrolls them as a team_member (the default role); the
// detail screen exposes role changes after the fact.

export function AddTeamMemberSheet({
  open,
  onClose,
  teamId,
  candidates,
}: {
  open: boolean;
  onClose: () => void;
  teamId: string;
  candidates: WorkspaceMemberOption[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q),
    );
  }, [candidates, query]);

  function reset() {
    setQuery("");
    setPendingUserId(null);
    setError(null);
  }

  async function onAdd(userId: string, role: TeamRoleValue = "team_member") {
    if (pendingUserId) return;
    setPendingUserId(userId);
    setError(null);
    const res = await addTeamMemberAction({ teamId, userId, role });
    setPendingUserId(null);
    if (!res.ok) {
      setError(res.fieldErrors.form ?? "Could not add member.");
      return;
    }
    router.refresh();
  }

  return (
    <Sheet
      open={open}
      onClose={() => {
        if (pendingUserId) return;
        reset();
        onClose();
      }}
      title="Add to team"
    >
      {candidates.length === 0 ? (
        <p className="text-sm text-gray-500">
          Every workspace member is already on this team.
        </p>
      ) : (
        <div className="space-y-3">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or email"
            autoFocus
          />
          {error ? (
            <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}
          {filtered.length === 0 ? (
            <p className="px-1 py-3 text-sm text-gray-500">No matches.</p>
          ) : (
            <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
              {filtered.map((c, i) => (
                <li
                  key={c.userId}
                  className={cn(
                    "flex items-center justify-between gap-3 px-4 py-3",
                    i !== 0 && "border-t border-gray-100",
                  )}
                >
                  <div className="flex items-center gap-3">
                    <Avatar name={c.name} size="md" />
                    <div>
                      <p className="text-sm font-medium text-gray-900">
                        {c.name}
                      </p>
                      <p className="text-xs text-gray-500">{c.email}</p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => onAdd(c.userId)}
                    disabled={pendingUserId === c.userId}
                  >
                    {pendingUserId === c.userId ? "Adding…" : "Add"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Sheet>
  );
}
