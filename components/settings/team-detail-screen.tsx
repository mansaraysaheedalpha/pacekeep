"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Archive,
  MoreVertical,
  Plus,
  Target,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/icons/whatsapp";

import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";
import { firstName, formatDateRange } from "@/lib/date";
import {
  archiveTeamAction,
  removeTeamMemberAction,
  updateTeamAction,
  updateTeamMemberRoleAction,
} from "@/app/_actions/teams";
import { useLocalTargetsForTeam } from "@/lib/local/hooks";
import type { LocalTarget } from "@/lib/local/types";
import type { TargetStatusValue, TeamRoleValue } from "@/lib/zod-schemas";
import {
  AddTeamMemberSheet,
  type WorkspaceMemberOption,
} from "./add-team-member-sheet";
import { NewTeamTargetSheet } from "./new-team-target-sheet";
import { teamShareMessage, whatsappShareUrl } from "@/lib/whatsapp";

export type TeamDetailMember = {
  userId: string;
  name: string;
  email: string;
  role: TeamRoleValue;
  joinedAt: string;
};

// Was a custom row shape; now an alias for LocalTarget so the team
// detail server page can pass the same shape the L3 hook owns. Kept
// the export so any external callers (none currently) stay typed.
export type TeamDetailTarget = LocalTarget;

// Team detail page. Workspace admins can do everything; team admins can
// rename + manage members of THIS team; regular members get a read-only
// view. Permissions are also enforced server-side — this just hides the
// affordances that would 403.

export function TeamDetailScreen({
  workspaceName,
  team,
  members,
  candidates,
  recentTargets: initialRecentTargets,
  myCapabilities,
  workspaceId,
  currentUserId,
}: {
  workspaceName: string;
  team: {
    id: string;
    name: string;
    archivedAt: string | null;
    targetCount: number;
  };
  members: TeamDetailMember[];
  candidates: WorkspaceMemberOption[];
  // Up to ~5 most-recently-updated targets attached to this team.
  // Tap-through lands on the existing target detail route.
  recentTargets: TeamDetailTarget[];
  myCapabilities: {
    canManage: boolean; // rename, add/remove/role
    canArchive: boolean; // workspace_admin only
  };
  // Needed by NewTeamTargetSheet so target creates dispatch through
  // the L2 offline queue (same as every other create/mutate sheet).
  workspaceId: string;
  currentUserId: string;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  // L3: source of truth for the recent-targets list is the IndexedDB
  // local store. A new v2 target created via NewTeamTargetSheet
  // dispatches through the L2 queue, which predicted-applies into the
  // local store — this hook re-renders us so the new row appears
  // instantly without waiting for router.refresh() to reload server
  // props. Cap to 5 to match the prior server-rendered limit.
  const liveRecentTargets = useLocalTargetsForTeam(
    team.id,
    initialRecentTargets,
  );
  const recentTargets = liveRecentTargets.slice(0, 5);

  const [name, setName] = useState(team.name);
  const [editingName, setEditingName] = useState(false);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [bannerError, setBannerError] = useState<string | null>(null);
  const [memberMenuFor, setMemberMenuFor] = useState<string | null>(null);
  const [removeConfirmFor, setRemoveConfirmFor] = useState<TeamDetailMember | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [newTargetOpen, setNewTargetOpen] = useState(false);

  async function commitName() {
    if (!editingName) return;
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setNameError("Name is required.");
      return;
    }
    if (trimmed === team.name) {
      setEditingName(false);
      return;
    }
    setNameSaving(true);
    const res = await updateTeamAction({ id: team.id, name: trimmed });
    setNameSaving(false);
    if (!res.ok) {
      setNameError(
        res.fieldErrors.name ?? res.fieldErrors.form ?? "Could not save.",
      );
      return;
    }
    setEditingName(false);
    router.refresh();
  }

  function onChangeRole(m: TeamDetailMember, next: TeamRoleValue) {
    setMemberMenuFor(null);
    startTransition(async () => {
      const res = await updateTeamMemberRoleAction({
        teamId: team.id,
        userId: m.userId,
        role: next,
      });
      if (!res.ok) {
        setBannerError(res.fieldErrors.form ?? "Could not change role.");
        return;
      }
      router.refresh();
    });
  }

  function onConfirmRemove() {
    if (!removeConfirmFor) return;
    const target = removeConfirmFor;
    setRemoveConfirmFor(null);
    startTransition(async () => {
      const res = await removeTeamMemberAction({
        teamId: team.id,
        userId: target.userId,
      });
      if (!res.ok) {
        setBannerError(res.fieldErrors.form ?? "Could not remove member.");
        return;
      }
      router.refresh();
    });
  }

  function onConfirmArchive() {
    setArchiveOpen(false);
    startTransition(async () => {
      const res = await archiveTeamAction({ id: team.id });
      if (!res.ok) {
        setBannerError(res.fieldErrors.form ?? "Could not archive team.");
        return;
      }
      router.replace("/settings");
      router.refresh();
    });
  }

  const isArchived = !!team.archivedAt;

  // Share the team detail link via WhatsApp. Anyone in the workspace
  // can do this — recipients (already authed teammates) land directly
  // on the team detail; non-authed recipients bounce through /signin.
  function onShareOnWhatsApp() {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const text = teamShareMessage({
      teamName: team.name,
      origin,
      teamId: team.id,
    });
    window.open(whatsappShareUrl(text), "_blank", "noopener,noreferrer");
  }

  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex min-h-screen flex-col bg-gray-50 pb-20"
    >
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-100 bg-gray-50/95 px-3 py-3 backdrop-blur">
        <Link
          href="/settings"
          aria-label="Back"
          className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="truncate text-base font-semibold text-gray-900">
          {workspaceName}
        </h1>
        <button
          type="button"
          aria-label="Share team on WhatsApp"
          title="Share team on WhatsApp"
          onClick={onShareOnWhatsApp}
          className="grid h-10 w-10 place-items-center rounded-full hover:bg-[#25D366]/10"
        >
          <WhatsAppIcon className="h-5 w-5" />
        </button>
      </header>

      {bannerError ? (
        <div className="mx-5 mt-4 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {bannerError}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => setBannerError(null)}
          >
            dismiss
          </button>
        </div>
      ) : null}

      <section className="px-5 pt-5">
        {editingName ? (
          <div>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={nameSaving}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void commitName();
                }
                if (e.key === "Escape") {
                  setEditingName(false);
                  setNameError(null);
                  setName(team.name);
                }
              }}
              autoFocus
              className="text-2xl font-bold"
              invalid={!!nameError}
              maxLength={60}
            />
            {nameError ? (
              <p className="mt-1 text-sm text-red-600">{nameError}</p>
            ) : (
              <p className="mt-1 text-xs text-gray-500">
                {nameSaving ? "Saving…" : "Press Enter to save · Esc to cancel"}
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-[26px] font-bold leading-tight tracking-tight text-gray-900">
                {team.name}
              </h2>
              <p className="mt-1 text-sm text-gray-500">
                {members.length}{" "}
                {members.length === 1 ? "member" : "members"} ·{" "}
                {team.targetCount}{" "}
                {team.targetCount === 1 ? "target" : "targets"}
                {isArchived ? (
                  <span className="ml-2 inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                    Archived
                  </span>
                ) : null}
              </p>
            </div>
            {myCapabilities.canManage && !isArchived ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setName(team.name);
                  setEditingName(true);
                }}
              >
                Rename
              </Button>
            ) : null}
          </div>
        )}
      </section>

      {/* Targets — v2 team-owned. Shows the most recent few; full list
          surface will live elsewhere once we wire it. */}
      <section className="mt-5 px-5">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Targets
          </h3>
          {team.targetCount > recentTargets.length ? (
            <span className="text-xs text-gray-500">
              showing {recentTargets.length} of {team.targetCount}
            </span>
          ) : null}
        </div>
        {recentTargets.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-200 bg-white px-4 py-6 text-center">
            <Target className="mx-auto h-5 w-5 text-gray-400" />
            <p className="mt-2 text-sm font-medium text-gray-900">
              No targets yet
            </p>
            <p className="mt-0.5 text-xs text-gray-500">
              {myCapabilities.canManage && !isArchived
                ? "Create the first one — set a cadence and a date window."
                : "An admin hasn't created any targets for this team yet."}
            </p>
          </div>
        ) : (
          <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
            {recentTargets.map((t, i) => (
              <li
                key={t.id}
                className={cn(i !== 0 && "border-t border-gray-100")}
              >
                <Link
                  href={`/targets/${t.id}`}
                  className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-gray-50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900">
                      {t.title}
                    </p>
                    {t.startsOn && t.endsOn ? (
                      <p className="mt-0.5 text-xs text-gray-500">
                        {formatDateRange(
                          new Date(t.startsOn),
                          new Date(t.endsOn),
                        )}
                      </p>
                    ) : null}
                  </div>
                  <StatusPill status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {myCapabilities.canManage && !isArchived ? (
          <div className="mt-3">
            <Button size="md" onClick={() => setNewTargetOpen(true)}>
              <Plus className="mr-1 h-4 w-4" />
              New target
            </Button>
          </div>
        ) : null}
      </section>

      {/* Members list */}
      <section className="mt-5 px-5">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
          Members
        </h3>
        {members.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-gray-200 bg-white px-4 py-5 text-center text-sm text-gray-500">
            No one is on this team yet.
          </p>
        ) : (
          <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
            {members.map((m, i) => (
              <li
                key={m.userId}
                className={cn(
                  "flex items-center justify-between gap-3 px-4 py-3",
                  i !== 0 && "border-t border-gray-100",
                )}
              >
                <div className="flex items-center gap-3">
                  <Avatar name={m.name} size="md" />
                  <div>
                    <p className="text-sm font-medium text-gray-900">
                      {m.name}
                    </p>
                    <p className="text-xs text-gray-500">{m.email}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
                      m.role === "team_admin"
                        ? "bg-[#2E7D45]/10 text-[#2E7D45]"
                        : "bg-gray-100 text-gray-600",
                    )}
                  >
                    {m.role === "team_admin" ? "Team admin" : "Member"}
                  </span>
                  {myCapabilities.canManage && !isArchived ? (
                    <button
                      type="button"
                      aria-label="Member options"
                      onClick={() => setMemberMenuFor(m.userId)}
                      className="grid h-8 w-8 place-items-center rounded-full text-gray-600 hover:bg-gray-100"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {myCapabilities.canManage && !isArchived ? (
          <div className="mt-3">
            <Button size="md" onClick={() => setAddOpen(true)}>
              + Add member
            </Button>
          </div>
        ) : null}
      </section>

      {/* Danger zone */}
      {myCapabilities.canArchive && !isArchived ? (
        <section className="mt-5 px-5">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Danger zone
          </h3>
          <button
            type="button"
            onClick={() => setArchiveOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl border border-rose-200 bg-white px-4 py-3 text-left hover:bg-rose-50"
          >
            <span className="flex items-center gap-3">
              <Archive className="h-4 w-4 text-rose-600" />
              <span className="text-sm font-medium text-rose-700">
                Archive team
              </span>
            </span>
            <span className="text-xs text-rose-500">
              Existing targets stay
            </span>
          </button>
        </section>
      ) : null}

      {/* Sheets */}
      <AddTeamMemberSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        teamId={team.id}
        candidates={candidates}
      />

      <NewTeamTargetSheet
        open={newTargetOpen}
        onClose={() => setNewTargetOpen(false)}
        teamId={team.id}
        workspaceId={workspaceId}
        currentUserId={currentUserId}
      />

      <Sheet
        open={!!memberMenuFor}
        onClose={() => setMemberMenuFor(null)}
        title="Member options"
      >
        {(() => {
          const m = members.find((x) => x.userId === memberMenuFor);
          if (!m) return null;
          return (
            <ul className="space-y-1">
              {m.role === "team_member" ? (
                <li>
                  <SheetItem onClick={() => onChangeRole(m, "team_admin")}>
                    Make team admin
                  </SheetItem>
                </li>
              ) : (
                <li>
                  <SheetItem onClick={() => onChangeRole(m, "team_member")}>
                    Make member
                  </SheetItem>
                </li>
              )}
              <li>
                <SheetItem
                  destructive
                  onClick={() => {
                    setMemberMenuFor(null);
                    setRemoveConfirmFor(m);
                  }}
                >
                  Remove from team
                </SheetItem>
              </li>
            </ul>
          );
        })()}
      </Sheet>

      <Sheet
        open={!!removeConfirmFor}
        onClose={() => setRemoveConfirmFor(null)}
        title="Remove from team?"
      >
        {removeConfirmFor ? (
          <>
            <p className="text-sm text-gray-600">
              Remove{" "}
              <span className="font-semibold text-gray-900">
                {firstName(removeConfirmFor.name)}
              </span>{" "}
              from this team? They&apos;ll keep their workspace membership and
              any targets they own.
            </p>
            <div className="mt-4 flex gap-2">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => setRemoveConfirmFor(null)}
              >
                Cancel
              </Button>
              <button
                type="button"
                onClick={onConfirmRemove}
                className="flex h-11 flex-1 items-center justify-center rounded-md bg-rose-600 text-sm font-medium text-white hover:bg-rose-700"
              >
                Remove
              </button>
            </div>
          </>
        ) : null}
      </Sheet>

      <Sheet
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="Archive this team?"
      >
        <p className="text-sm text-gray-600">
          The team moves to the archived list under Workspace settings. Existing
          targets attached to it stay where they are but can no longer be
          reassigned to this team.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => setArchiveOpen(false)}
          >
            Cancel
          </Button>
          <button
            type="button"
            onClick={onConfirmArchive}
            className="flex h-11 flex-1 items-center justify-center rounded-md bg-rose-600 text-sm font-medium text-white hover:bg-rose-700"
          >
            Archive
          </button>
        </div>
      </Sheet>
    </main>
  );
}

function SheetItem({
  children,
  onClick,
  destructive,
}: {
  children: React.ReactNode;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center rounded-lg px-3 py-3 text-left text-sm font-medium hover:bg-gray-50",
        destructive ? "text-rose-700" : "text-gray-800",
      )}
    >
      {children}
    </button>
  );
}
