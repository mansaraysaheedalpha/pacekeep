"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { startProjectFromLeadAction } from "@/app/_actions/projects-from-leads";
import { DEFAULT_ONBOARDING_TASKS } from "@/lib/crm/project";
import type { ClientMember } from "@/components/current-plan/types";

export function StartProjectSheet({
  open,
  onClose,
  leadId,
  company,
  teams,
  members,
  defaultAssigneeId,
}: {
  open: boolean;
  onClose: () => void;
  leadId: string;
  company: string;
  teams: { id: string; name: string }[];
  members: ClientMember[];
  defaultAssigneeId: string | null;
}) {
  const router = useRouter();
  const [teamId, setTeamId] = useState(teams[0]?.id ?? "");
  const [title, setTitle] = useState(`Delivery: ${company}`);
  const [startsOn, setStartsOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [durationDays, setDurationDays] = useState("30");
  const [tasks, setTasks] = useState(() => DEFAULT_ONBOARDING_TASKS.map((t) => ({ ...t, on: true })));
  const [assignees, setAssignees] = useState<Set<string>>(() => new Set(defaultAssigneeId ? [defaultAssigneeId] : []));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await startProjectFromLeadAction({
        leadId,
        teamId,
        title,
        startsOn,
        durationDays: Math.max(1, Number(durationDays) || 30),
        tasks: tasks.filter((t) => t.on).map(({ title, dayOffset }) => ({ title, dayOffset })),
        assigneeUserIds: [...assignees],
      });
      if (!res.ok) return setError(res.error);
      showToast({ kind: "success", message: "Delivery project created." });
      onClose();
      router.push(`/targets/${res.data.targetId}`);
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Start delivery project">
      {teams.length === 0 ? (
        <p className="text-sm text-gray-600">
          Create a team first (Projects → Settings → Teams). The project will be tracked as a target under that team.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <div>
            <Label htmlFor="sp-title">Project name</Label>
            <Input id="sp-title" className="mt-1" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-1">
              <Label htmlFor="sp-team">Team</Label>
              <select id="sp-team" value={teamId} onChange={(e) => setTeamId(e.target.value)} className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-2 text-sm">
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="sp-start">Start</Label>
              <Input id="sp-start" type="date" className="mt-1" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="sp-days">Days</Label>
              <Input id="sp-days" inputMode="numeric" className="mt-1" value={durationDays} onChange={(e) => setDurationDays(e.target.value)} />
            </div>
          </div>
          <fieldset>
            <legend className="text-sm font-medium text-gray-800">Starter tasks</legend>
            <ul className="mt-1 space-y-1">
              {tasks.map((t, i) => (
                <li key={i}>
                  <label className="flex items-start gap-2 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={t.on}
                      onChange={(e) => setTasks((ts) => ts.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))}
                    />
                    <span>{t.title} <span className="text-xs text-gray-400">· day {t.dayOffset}</span></span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <fieldset>
            <legend className="text-sm font-medium text-gray-800">Assign tasks to</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {members.map((m) => {
                const on = assignees.has(m.userId);
                return (
                  <button
                    key={m.userId}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setAssignees((s) => {
                        const n = new Set(s);
                        if (on) n.delete(m.userId);
                        else n.add(m.userId);
                        return n;
                      })
                    }
                    className={on ? "rounded-full border border-[#2E7D45] bg-[#2E7D45]/10 px-3 py-1 text-xs text-[#2E7D45]" : "rounded-full border border-gray-200 px-3 py-1 text-xs text-gray-700"}
                  >
                    {m.name}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" className="flex-1" onClick={onClose}>Cancel</Button>
            <Button type="submit" className="flex-1" disabled={busy}>{busy ? "Creating…" : "Create project"}</Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
