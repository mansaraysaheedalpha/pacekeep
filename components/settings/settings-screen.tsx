"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  LogOut,
  MoreVertical,
  Trash2,
  UserCircle,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/icons/whatsapp";
import { signOutAction } from "@/app/_actions/auth";

import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { WORKSPACE_CURRENCIES } from "@/lib/workspace-currency";
import { cn } from "@/lib/utils";
import { firstName, formatActivityTime } from "@/lib/date";
import { flushPageCache } from "@/lib/pwa/offline";
import { clearMutationsFor } from "@/lib/offline/queue";
import { clearLocalForUser } from "@/lib/local/store";
import { useLocalMembersForWorkspace } from "@/lib/local/hooks";
import {
  removeMemberAction,
  updateMemberRoleAction,
} from "@/app/_actions/members";
import { revokeJoinCodeAction } from "@/app/_actions/join-codes";
import {
  leaveWorkspaceAction,
  updateWorkspaceLocaleAction,
  updateWorkspaceCurrencyAction,
  updateWorkspaceNameAction,
} from "@/app/_actions/workspaces";
import {
  WORKSPACE_LOCALES,
  type WorkspaceLocaleValue,
} from "@/lib/zod-schemas";
import { joinCodeShareMessage, whatsappShareUrl } from "@/lib/whatsapp";
import { GenerateCodeSheet } from "./generate-code-sheet";
import { DeleteWorkspaceSheet } from "./delete-workspace-sheet";
import { TeamsSection, type SettingsTeam } from "./teams-section";

export type SettingsMember = {
  userId: string;
  name: string;
  email: string;
  role: "admin" | "member";
  joinedAt: string;
};

export type SettingsJoinCode = {
  id: string;
  code: string;
  uses: number;
  maxUses: number | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

// OrphanedTargetEntry was dropped — see migration 20260526000000.
// Targets are team-owned now, so "ex-member still owns this target"
// is no longer a state that can exist.

export function SettingsScreen({
  workspace,
  currentUserId,
  myRole,
  members: initialMembers,
  activeCodes,
  inactiveCodes,
  codePrefix,
  counts,
  teams = [],
}: {
  workspace: { id: string; name: string; locale: string; defaultCurrency: string };
  currentUserId: string;
  myRole: "admin" | "member";
  members: SettingsMember[];
  activeCodes: SettingsJoinCode[];
  inactiveCodes: SettingsJoinCode[];
  codePrefix: string;
  counts: { plans: number; targets: number; codes: number };
  // v2: teams within this workspace, both active and archived.
  // Visible to every member; "New team" is gated to admins inside the
  // section component.
  teams?: SettingsTeam[];
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isAdmin = myRole === "admin";

  // L3: members list reads from the local store. Seed with the server
  // prop. After role changes / removals (server actions land), the
  // server-rendered prop refreshes via router.refresh() and the local
  // store catches up via the next hydration; the hook re-renders on
  // either source.
  const members = useLocalMembersForWorkspace(
    workspace.id,
    initialMembers.map((m) => ({ ...m, workspaceId: workspace.id })),
  );

  const [name, setName] = useState(workspace.name);
  const [editingName, setEditingName] = useState(false);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [showInactive, setShowInactive] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  const [memberMenuFor, setMemberMenuFor] = useState<string | null>(null);
  const [removeConfirmFor, setRemoveConfirmFor] = useState<SettingsMember | null>(null);
  const [, startTransition] = useTransition();
  const [localeOpen, setLocaleOpen] = useState(false);
  const [pendingLocale, setPendingLocale] = useState<string | null>(null);

  async function commitName() {
    if (!editingName) return;
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setNameError("Name is required.");
      return;
    }
    if (trimmed === workspace.name) {
      setEditingName(false);
      return;
    }
    setNameSaving(true);
    const res = await updateWorkspaceNameAction({ name: trimmed });
    setNameSaving(false);
    if (!res.ok) {
      setNameError(res.fieldErrors.name ?? res.fieldErrors.form ?? "Could not save.");
      return;
    }
    setEditingName(false);
    router.refresh();
  }

  function onCopyCode(c: SettingsJoinCode) {
    void navigator.clipboard.writeText(c.code).then(() => {
      setCopiedCodeId(c.id);
      setTimeout(() => setCopiedCodeId(null), 1500);
    });
  }

  // Build the wa.me share URL on the client so we can use the live
  // origin without depending on NEXT_PUBLIC_SITE_URL being set. On
  // mobile this opens the WhatsApp app via deep-link; on desktop it
  // opens WhatsApp Web. Renders to a new tab so the user keeps their
  // place in Pacekeep if the destination fails to launch.
  function onShareCodeOnWhatsApp(c: SettingsJoinCode) {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const text = joinCodeShareMessage({
      workspaceName: workspace.name,
      code: c.code,
      origin,
    });
    window.open(whatsappShareUrl(text), "_blank", "noopener,noreferrer");
  }

  function onChangeRole(m: SettingsMember, next: "admin" | "member") {
    setMemberMenuFor(null);
    startTransition(async () => {
      const res = await updateMemberRoleAction({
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
      const res = await removeMemberAction({ userId: target.userId });
      if (!res.ok) {
        setBannerError(res.fieldErrors.form ?? "Could not remove member.");
        return;
      }
      router.refresh();
    });
  }

  function onPickLocale(next: WorkspaceLocaleValue) {
    if (next === workspace.locale) {
      setLocaleOpen(false);
      return;
    }
    setPendingLocale(next);
    startTransition(async () => {
      const res = await updateWorkspaceLocaleAction({ locale: next });
      setPendingLocale(null);
      setLocaleOpen(false);
      if (!res.ok) {
        setBannerError(res.fieldErrors.form ?? "Could not change language.");
        return;
      }
      router.refresh();
    });
  }

  function onPickCurrency(next: string) {
    if (next === workspace.defaultCurrency) return;
    startTransition(async () => {
      const res = await updateWorkspaceCurrencyAction(next);
      if (!res.ok) {
        setBannerError(res.error);
        return;
      }
      router.refresh();
    });
  }

  function onConfirmLeave() {
    setLeaveOpen(false);
    startTransition(async () => {
      const res = await leaveWorkspaceAction();
      if (!res.ok) {
        setBannerError(res.fieldErrors.form ?? "Could not leave.");
        return;
      }
      queryClient.clear();
      void flushPageCache();
      // The user has left this workspace — any pending mutations they
      // had queued against it will 403 on the next drain. Purge them
      // along with the local read-model cache for this user (the next
      // page lands in either another workspace or /signin).
      void clearMutationsFor({
        userId: currentUserId,
        workspaceId: workspace.id,
      });
      void clearLocalForUser(currentUserId);
      if (res.data.nextWorkspaceId) {
        router.replace("/");
        router.refresh();
      } else {
        router.replace("/signin");
      }
    });
  }

  function onRevoke(c: SettingsJoinCode) {
    startTransition(async () => {
      const res = await revokeJoinCodeAction({ id: c.id });
      if (!res.ok) {
        setBannerError(res.fieldErrors.form ?? "Could not revoke.");
        return;
      }
      router.refresh();
    });
  }

  const onlyMember = members.length === 1 && members[0]?.userId === currentUserId;

  return (
    <main id="main" tabIndex={-1} className="flex min-h-screen flex-col bg-gray-50 pb-20">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-100 bg-gray-50/95 px-3 py-3 backdrop-blur">
        <Link
          href="/"
          aria-label="Back"
          className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-base font-semibold text-gray-900">Workspace</h1>
        <div className="w-10" />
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

      {/* Workspace name */}
      <SettingsSection title="Workspace">
        <div className="rounded-2xl border border-gray-200 bg-white p-4">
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
                    setName(workspace.name);
                  }
                }}
                autoFocus
                className="text-lg font-semibold"
                invalid={!!nameError}
              />
              {nameError && (
                <p className="mt-1 text-sm text-red-600">{nameError}</p>
              )}
              <p className="mt-1 text-xs text-gray-500">
                {nameSaving ? "Saving…" : "Press Enter to save · Esc to cancel"}
              </p>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
                  Name
                </p>
                <p className="mt-0.5 text-lg font-semibold text-gray-900">
                  {workspace.name}
                </p>
              </div>
              {isAdmin && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setName(workspace.name);
                    setEditingName(true);
                  }}
                >
                  Edit
                </Button>
              )}
            </div>
          )}
        </div>
        {/* Workspace language — drives the language of the weekly team
            digest's AI summary + suggestions. UI labels stay English. */}
        <div className="mt-3 flex items-center justify-between rounded-2xl border border-gray-200 bg-white p-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
              Language
            </p>
            <p className="mt-0.5 text-sm font-medium text-gray-900">
              {LOCALE_LABEL[workspace.locale] ?? "English"}
            </p>
            <p className="mt-1 text-xs text-gray-500">
              Used for the AI team digest. UI labels stay in English for now.
            </p>
          </div>
          {isAdmin && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setLocaleOpen(true)}
            >
              Change
            </Button>
          )}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
              Default currency
            </p>
            <p className="mt-1 text-xs text-gray-500">
              Used for new quotes, proposals, invoices and care plans. Existing records keep theirs.
            </p>
          </div>
          {isAdmin ? (
            <select
              aria-label="Default currency"
              value={workspace.defaultCurrency}
              onChange={(e) => onPickCurrency(e.target.value)}
              className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm"
            >
              {WORKSPACE_CURRENCIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          ) : (
            <p className="text-sm font-medium text-gray-900">{workspace.defaultCurrency}</p>
          )}
        </div>
      </SettingsSection>

      {/* Members */}
      <SettingsSection
        title="Members"
        subtitle={
          onlyMember
            ? "You're the only member. Share a join code to invite your team."
            : undefined
        }
      >
        <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {members.map((m, i) => {
            const isMe = m.userId === currentUserId;
            return (
              <li
                key={m.userId}
                className={cn(
                  "relative flex items-center justify-between gap-3 px-4 py-3",
                  i !== 0 && "border-t border-gray-100",
                )}
              >
                <div className="flex items-center gap-3">
                  <Avatar name={m.name} size="md" />
                  <div>
                    <p className="text-sm font-medium text-gray-900">
                      {m.name}{" "}
                      {isMe ? (
                        <span className="text-xs font-normal text-gray-500">(you)</span>
                      ) : null}
                    </p>
                    <p className="text-xs text-gray-500">{m.email}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
                      m.role === "admin"
                        ? "bg-[#2E7D45]/10 text-[#2E7D45]"
                        : "bg-gray-100 text-gray-600",
                    )}
                  >
                    {m.role === "admin" ? "Admin" : "Member"}
                  </span>
                  {isAdmin && !isMe ? (
                    <button
                      type="button"
                      aria-label="Member options"
                      onClick={() => setMemberMenuFor(m.userId)}
                      className="grid h-8 w-8 place-items-center rounded-full text-gray-600 hover:bg-gray-100"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  ) : isMe && !isAdmin ? (
                    <button
                      type="button"
                      onClick={() => setLeaveOpen(true)}
                      className="text-xs font-medium text-rose-600 hover:underline"
                    >
                      Leave
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </SettingsSection>

      {/* Company facts */}
      <SettingsSection title="Company facts" subtitle="What your team and the AI assistant know about the business.">
        <Link
          href="/settings/company-facts"
          className="flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-gray-900 hover:border-[#2E7D45]"
        >
          {isAdmin ? "Edit company facts" : "View company facts"}
          <span aria-hidden className="text-gray-400">›</span>
        </Link>
      </SettingsSection>

      {/* Quote branding */}
      <SettingsSection title="Quote branding" subtitle="Your logo and letterhead on quotations.">
        <Link
          href="/settings/branding"
          className="flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-gray-900 hover:border-[#2E7D45]"
        >
          {isAdmin ? "Edit letterhead" : "View letterhead"}
          <span aria-hidden className="text-gray-400">›</span>
        </Link>
      </SettingsSection>

      {/* Agreement templates (admin only) */}
      {isAdmin && (
        <SettingsSection title="Agreement templates" subtitle="The clauses used for client agreements.">
          <Link
            href="/settings/agreements"
            className="flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-gray-900 hover:border-[#2E7D45]"
          >
            Manage agreement templates
            <span aria-hidden className="text-gray-400">›</span>
          </Link>
        </SettingsSection>
      )}

      {/* Integrations (admin only) */}
      {isAdmin && (
        <SettingsSection title="Integrations" subtitle="Website enquiries straight into the CRM.">
          <Link
            href="/settings/integrations"
            className="flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-gray-900 hover:border-[#2E7D45]"
          >
            Website enquiries
            <span aria-hidden className="text-gray-400">›</span>
          </Link>
        </SettingsSection>
      )}

      {/* Onboarding progress (admin only) */}
      {isAdmin && (
        <SettingsSection title="Onboarding progress" subtitle="How far each member has got with the Guide.">
          <Link
            href="/settings/onboarding"
            className="flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-gray-900 hover:border-[#2E7D45]"
          >
            View onboarding progress
            <span aria-hidden className="text-gray-400">›</span>
          </Link>
        </SettingsSection>
      )}

      {/* Teams */}
      <TeamsSection teams={teams} isAdmin={isAdmin} />

      {/* Join codes (admin only) */}
      {isAdmin && (
        <SettingsSection
          title="Join codes"
          subtitle="Codes let new members join this workspace without an email invite."
        >
          <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
            {activeCodes.length === 0 ? (
              <p className="px-4 py-4 text-sm text-gray-500">No active codes.</p>
            ) : (
              <ul>
                {activeCodes.map((c, i) => (
                  <li
                    key={c.id}
                    className={cn(
                      "flex items-center justify-between gap-3 px-4 py-3",
                      i !== 0 && "border-t border-gray-100",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm text-gray-900">
                          {c.code}
                        </span>
                        <button
                          type="button"
                          aria-label="Copy code"
                          onClick={() => onCopyCode(c)}
                          className="grid h-7 w-7 place-items-center rounded-full text-gray-500 hover:bg-gray-100"
                        >
                          {copiedCodeId === c.id ? (
                            <Check className="h-3.5 w-3.5 text-[#2E7D45]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label="Share on WhatsApp"
                          title="Share on WhatsApp"
                          onClick={() => onShareCodeOnWhatsApp(c)}
                          className="grid h-7 w-7 place-items-center rounded-full hover:bg-[#25D366]/10"
                        >
                          <WhatsAppIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-0.5 text-xs text-gray-500">
                        {describeStatus(c)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRevoke(c)}
                      className="text-xs font-medium text-rose-600 hover:underline"
                    >
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="mt-3 flex items-center justify-between">
            <Button onClick={() => setGenerateOpen(true)} size="md">
              + Generate new code
            </Button>
            <button
              type="button"
              onClick={() => setShowInactive((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600 hover:text-gray-800"
            >
              {showInactive ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {showInactive ? "Hide inactive" : "Show inactive"}
            </button>
          </div>
          {showInactive && inactiveCodes.length > 0 ? (
            <ul className="mt-3 overflow-hidden rounded-2xl border border-gray-200 bg-gray-50">
              {inactiveCodes.map((c, i) => (
                <li
                  key={c.id}
                  className={cn(
                    "flex items-center justify-between gap-3 px-4 py-3",
                    i !== 0 && "border-t border-gray-200",
                  )}
                >
                  <div>
                    <span className="font-mono text-sm text-gray-500 line-through">
                      {c.code}
                    </span>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {describeStatus(c)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </SettingsSection>
      )}

      {/* Account — profile entry + sign out. Lives above the danger
          zone so the destructive workspace actions stay last. Profile
          itself has account-level controls (name/email/password) +
          its own sign-out button; this is the easy in-nav entry. */}
      <SettingsSection title="Account">
        <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          <li>
            <Link
              href="/profile"
              className="flex w-full items-center gap-3 px-4 py-3 hover:bg-gray-50"
            >
              <UserCircle className="h-5 w-5 shrink-0 text-gray-500" aria-hidden />
              <span className="flex-1 text-sm font-medium text-gray-900">
                Profile
              </span>
              <ChevronRight className="h-4 w-4 text-gray-400" aria-hidden />
            </Link>
          </li>
          <li className="border-t border-gray-100">
            <button
              type="button"
              onClick={async () => {
                // Same wipe sequence as the Profile sign-out button so
                // no ghost data leaks into the next signed-in session
                // on this device. Order matters: clear client caches
                // BEFORE calling signOutAction (which redirects).
                queryClient.clear();
                await Promise.all([
                  flushPageCache(),
                  clearMutationsFor({ userId: currentUserId }),
                  clearLocalForUser(currentUserId),
                ]);
                await signOutAction();
              }}
              className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-50"
            >
              <LogOut className="h-5 w-5 shrink-0 text-gray-500" aria-hidden />
              <span className="flex-1 text-sm font-medium text-gray-900">
                Sign out
              </span>
            </button>
          </li>
        </ul>
      </SettingsSection>

      {/* Danger zone */}
      <SettingsSection title="Danger zone">
        {isAdmin ? (
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl border border-rose-200 bg-white px-4 py-3 text-left hover:bg-rose-50"
          >
            <span className="flex items-center gap-3">
              <Trash2 className="h-4 w-4 text-rose-600" />
              <span className="text-sm font-medium text-rose-700">
                Delete workspace
              </span>
            </span>
            <span className="text-xs text-rose-500">Cannot be undone</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setLeaveOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl border border-rose-200 bg-white px-4 py-3 text-left hover:bg-rose-50"
          >
            <span className="text-sm font-medium text-rose-700">
              Leave workspace
            </span>
          </button>
        )}
      </SettingsSection>

      {/* Language picker */}
      <Sheet
        open={localeOpen}
        onClose={() => (pendingLocale ? undefined : setLocaleOpen(false))}
        title="Workspace language"
      >
        <p className="mb-3 text-xs text-gray-500">
          The weekly AI team digest will be written in this language. Task
          and target titles stay as written.
        </p>
        <ul className="space-y-1">
          {WORKSPACE_LOCALES.map((code) => {
            const selected = workspace.locale === code;
            const isPending = pendingLocale === code;
            return (
              <li key={code}>
                <button
                  type="button"
                  onClick={() => onPickLocale(code)}
                  disabled={pendingLocale !== null}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg px-3 py-3 text-left text-sm font-medium hover:bg-gray-50 disabled:opacity-60",
                    selected ? "text-[#2E7D45]" : "text-gray-800",
                  )}
                >
                  <span>{LOCALE_LABEL[code]}</span>
                  {isPending ? (
                    <span className="text-xs text-gray-500">Saving…</span>
                  ) : selected ? (
                    <span className="text-xs">✓</span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>

      {/* — Sheets — */}
      <GenerateCodeSheet
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        prefix={codePrefix}
      />
      <DeleteWorkspaceSheet
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        workspaceName={workspace.name}
        counts={counts}
        currentUserId={currentUserId}
        workspaceId={workspace.id}
      />

      {/* member kebab sheet */}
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
              {m.role === "member" ? (
                <li>
                  <SheetItem onClick={() => onChangeRole(m, "admin")}>
                    Make admin
                  </SheetItem>
                </li>
              ) : (
                <li>
                  <SheetItem onClick={() => onChangeRole(m, "member")}>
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
                  Remove from workspace
                </SheetItem>
              </li>
            </ul>
          );
        })()}
      </Sheet>

      <Sheet
        open={!!removeConfirmFor}
        onClose={() => setRemoveConfirmFor(null)}
        title="Remove member?"
      >
        {removeConfirmFor ? (
          <>
            <p className="text-sm text-gray-600">
              Remove{" "}
              <span className="font-semibold text-gray-900">
                {firstName(removeConfirmFor.name)}
              </span>{" "}
              from this workspace? They will lose access immediately. Their
              past contributions stay.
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
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title="Leave workspace?"
      >
        <p className="text-sm text-gray-600">
          You will lose access to{" "}
          <span className="font-semibold text-gray-900">{workspace.name}</span>{" "}
          immediately. You can re-join with a valid code.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => setLeaveOpen(false)}
          >
            Cancel
          </Button>
          <button
            type="button"
            onClick={onConfirmLeave}
            className="flex h-11 flex-1 items-center justify-center rounded-md bg-rose-600 text-sm font-medium text-white hover:bg-rose-700"
          >
            Leave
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

// Human labels for the locale codes the workspace picker offers.
// Keep aligned with LANGUAGE_NAMES in lib/notifications/llm-summary.ts —
// these labels are display-only; the prompt-side mapping is authoritative.
const LOCALE_LABEL: Record<string, string> = {
  en: "English",
  fr: "French",
  pt: "Portuguese",
  sw: "Swahili",
  kri: "Krio",
};

function SettingsSection({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-5 px-5">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        {title}
      </h2>
      {subtitle && <p className="mb-2 text-sm text-gray-600">{subtitle}</p>}
      {children}
    </section>
  );
}

function describeStatus(c: SettingsJoinCode): string {
  if (c.revokedAt) {
    return `Revoked ${formatActivityTime(new Date(c.revokedAt))}`;
  }
  if (c.expiresAt && new Date(c.expiresAt).getTime() <= Date.now()) {
    return "Expired";
  }
  if (c.maxUses !== null && c.uses >= c.maxUses) {
    return "Used up";
  }
  const parts: string[] = [];
  if (c.maxUses !== null) {
    parts.push(`${c.uses} of ${c.maxUses} uses`);
  } else if (c.uses > 0) {
    parts.push(`Used ${c.uses} ${c.uses === 1 ? "time" : "times"}`);
  } else {
    parts.push("Unused");
  }
  if (c.expiresAt) {
    const ms = new Date(c.expiresAt).getTime() - Date.now();
    const hours = Math.round(ms / (60 * 60 * 1000));
    if (hours < 24) parts.push(`expires in ${hours}h`);
    else parts.push(`expires in ${Math.round(hours / 24)}d`);
  } else {
    parts.push("never expires");
  }
  return parts.join(" · ");
}
