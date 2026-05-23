"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Plus } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { InstallPrompt } from "@/components/install-prompt";
import { cn } from "@/lib/utils";
import { signOutAction } from "@/app/_actions/auth";
import {
  updateEmailAction,
  updateNameAction,
  updatePasswordAction,
} from "@/app/_actions/profile";
import { switchWorkspaceAction } from "@/app/_actions/workspaces";
import { flushPageCache } from "@/lib/pwa/offline";
import { clearMutationsFor } from "@/lib/offline/queue";
import { clearLocalForUser } from "@/lib/local/store";
import { useLocalMembershipsForUser } from "@/lib/local/hooks";
import { EditFieldSheet } from "./edit-field-sheet";
import { JoinWorkspaceSheet } from "./join-workspace-sheet";

export type ProfileMembership = {
  workspaceId: string;
  name: string;
  role: "admin" | "member";
};

export function ProfileScreen({
  user,
  currentWorkspaceId,
  memberships: initialMemberships,
  unreadCount = 0,
}: {
  user: { id: string; name: string; email: string };
  currentWorkspaceId: string;
  memberships: ProfileMembership[];
  unreadCount?: number;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  // L3: the workspaces list reads from the local store. Server prop
  // seeds first paint. Joining a new workspace, leaving one, or being
  // removed all update the local store and re-render here.
  const memberships = useLocalMembershipsForUser(user.id, initialMemberships);

  const [editingName, setEditingName] = useState(false);
  const [editingEmail, setEditingEmail] = useState(false);
  const [editingPassword, setEditingPassword] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);

  async function onPickWorkspace(workspaceId: string) {
    if (workspaceId === currentWorkspaceId) return;
    const res = await switchWorkspaceAction({ workspaceId });
    if (res.ok) {
      queryClient.clear();
      void flushPageCache();
      router.replace("/");
      router.refresh();
    }
  }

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
        <h1 className="text-base font-semibold text-gray-900">Profile</h1>
        <NotificationBellPresentation unread={unreadCount} />
      </header>

      <section className="flex flex-col items-center px-5 pt-6 text-center">
        <Avatar name={user.name} size="lg" />
        <p className="mt-3 text-lg font-semibold text-gray-900">{user.name}</p>
        <p className="text-sm text-gray-500">{user.email}</p>
      </section>

      {/* Install affordance — renders nothing if already standalone. */}
      <InstallPrompt />

      <SettingsBlock title="Account">
        <Row label="Change name" value={user.name} onClick={() => setEditingName(true)} />
        <Row label="Change email" value={user.email} onClick={() => setEditingEmail(true)} />
        <Row label="Change password" value="••••••••" onClick={() => setEditingPassword(true)} />
      </SettingsBlock>

      <SettingsBlock title="Workspaces">
        <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {memberships.map((m, i) => (
            <li
              key={m.workspaceId}
              className={cn(
                "flex items-center justify-between gap-3 px-4 py-3",
                i !== 0 && "border-t border-gray-100",
              )}
            >
              <button
                type="button"
                onClick={() => onPickWorkspace(m.workspaceId)}
                className="flex flex-1 items-center gap-3 text-left"
              >
                <Avatar name={m.name} size="md" />
                <div>
                  <p className="text-sm font-medium text-gray-900">{m.name}</p>
                  <p className="text-xs text-gray-500">
                    {m.role === "admin" ? "Admin" : "Member"}
                  </p>
                </div>
              </button>
              {m.workspaceId === currentWorkspaceId ? (
                <span className="inline-flex items-center rounded-full bg-[#2E7D45]/10 px-2 py-0.5 text-xs font-medium text-[#2E7D45]">
                  Current
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setJoinOpen(true)}
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#2E7D45] hover:underline"
        >
          <Plus className="h-4 w-4" />
          Join another workspace
        </button>
      </SettingsBlock>

      <SettingsBlock title="Notifications">
        <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          <li>
            <Link
              href="/notifications"
              className="flex w-full items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50"
            >
              <span className="text-sm font-medium text-gray-900">Inbox</span>
              <ChevronRight className="h-4 w-4 text-gray-400" />
            </Link>
          </li>
          <li className="border-t border-gray-100">
            <Link
              href="/notifications/preferences"
              className="flex w-full items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50"
            >
              <span className="text-sm font-medium text-gray-900">
                Notification preferences
              </span>
              <ChevronRight className="h-4 w-4 text-gray-400" />
            </Link>
          </li>
        </ul>
      </SettingsBlock>

      <section className="mt-6 px-5">
        <button
          type="button"
          onClick={async () => {
            // Wipe every client-side store before the server-side
            // redirect so the next signed-in user can't see ghost data
            // from this session: TanStack Query cache, the SW's page
            // cache, the L2 offline-mutation queue, and the L3
            // local-first read model.
            queryClient.clear();
            await Promise.all([
              flushPageCache(),
              clearMutationsFor({ userId: user.id }),
              clearLocalForUser(user.id),
            ]);
            await signOutAction();
          }}
          className="w-full rounded-xl border border-rose-200 bg-white px-4 py-3 text-sm font-medium text-rose-700 hover:bg-rose-50"
        >
          Sign out
        </button>
      </section>

      <EditFieldSheet
        open={editingName}
        onClose={() => setEditingName(false)}
        title="Change name"
        label="Name"
        initialValue={user.name}
        autoComplete="name"
        onSubmit={async ({ value }) => {
          const res = await updateNameAction({ name: value });
          if (res.ok) {
            router.refresh();
            return { ok: true };
          }
          return {
            ok: false,
            field: "value",
            message:
              res.fieldErrors.name ?? res.fieldErrors.form ?? "Could not save.",
          };
        }}
      />

      <EditFieldSheet
        open={editingEmail}
        onClose={() => setEditingEmail(false)}
        title="Change email"
        label="Email"
        type="email"
        initialValue={user.email}
        autoComplete="email"
        requireCurrentPassword
        onSubmit={async ({ value, currentPassword }) => {
          const res = await updateEmailAction({
            email: value,
            currentPassword: currentPassword ?? "",
          });
          if (res.ok) {
            router.refresh();
            return { ok: true };
          }
          if (res.fieldErrors.currentPassword) {
            return {
              ok: false,
              field: "currentPassword",
              message: res.fieldErrors.currentPassword,
            };
          }
          return {
            ok: false,
            field: "value",
            message: res.fieldErrors.email ?? res.fieldErrors.form ?? "Could not save.",
          };
        }}
      />

      <EditFieldSheet
        open={editingPassword}
        onClose={() => setEditingPassword(false)}
        title="Change password"
        label="New password"
        type="password"
        autoComplete="new-password"
        requireCurrentPassword
        submitLabel="Update password"
        onSubmit={async ({ value, currentPassword }) => {
          const res = await updatePasswordAction({
            newPassword: value,
            currentPassword: currentPassword ?? "",
          });
          if (res.ok) return { ok: true };
          if (res.fieldErrors.currentPassword) {
            return {
              ok: false,
              field: "currentPassword",
              message: res.fieldErrors.currentPassword,
            };
          }
          return {
            ok: false,
            field: "value",
            message:
              res.fieldErrors.newPassword ?? res.fieldErrors.form ?? "Could not update.",
          };
        }}
      />

      <JoinWorkspaceSheet
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
      />
    </main>
  );
}

function SettingsBlock({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-5 px-5">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({
  label,
  value,
  onClick,
  disabled,
}: {
  label: string;
  value: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center justify-between rounded-2xl border border-gray-200 bg-white px-4 py-3 text-left hover:border-gray-300 disabled:opacity-60 disabled:hover:border-gray-200"
    >
      <div>
        <p className="text-sm font-medium text-gray-700">{label}</p>
        <p className="mt-0.5 truncate text-xs text-gray-500">{value}</p>
      </div>
      <ChevronRight className="h-4 w-4 text-gray-400" aria-hidden />
    </button>
  );
}

