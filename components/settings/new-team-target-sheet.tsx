"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { dispatchMutation } from "@/lib/offline/drain";
import {
  TARGET_CADENCES,
  type TargetCadenceValue,
} from "@/lib/zod-schemas";

// "+ New target" sheet for a v2 (team-owned) target. Required fields:
// title, cadence, startsOn, endsOn. Notes is optional. ownerUserId is
// not collected here — assignment happens on the target detail page
// since teams typically distribute work across multiple people.
//
// UX detail: when the user picks a cadence (or changes it), endsOn
// auto-fills to startsOn + cadence-length so the common case is one
// tap. The user can override either date manually afterward.

const CADENCE_LABEL: Record<TargetCadenceValue, string> = {
  week: "Weekly",
  month: "Monthly",
  quarter: "Quarterly",
  year: "Yearly",
};

// Length of one cadence window in days, used only to seed endsOn.
// Approximate by intent — the user can edit after.
const CADENCE_DAYS: Record<TargetCadenceValue, number> = {
  week: 7,
  month: 30,
  quarter: 90,
  year: 365,
};

function todayIso(): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map((s) => Number.parseInt(s, 10));
  if (!y || !m || !d) return iso;
  const base = Date.UTC(y, m - 1, d);
  // -1 so a 7-day weekly window starting May 1 ends May 7 inclusive.
  const next = new Date(base + (days - 1) * 24 * 60 * 60 * 1000);
  return next.toISOString().slice(0, 10);
}

export function NewTeamTargetSheet({
  open,
  onClose,
  teamId,
  workspaceId,
  currentUserId,
}: {
  open: boolean;
  onClose: () => void;
  teamId: string;
  workspaceId: string;
  currentUserId: string;
}) {
  const router = useRouter();

  const initialStarts = useMemo(() => todayIso(), []);

  const [title, setTitle] = useState("");
  const [cadence, setCadence] = useState<TargetCadenceValue>("month");
  const [startsOn, setStartsOn] = useState(initialStarts);
  const [endsOn, setEndsOn] = useState(() =>
    addDaysIso(initialStarts, CADENCE_DAYS.month),
  );
  const [endsOnEdited, setEndsOnEdited] = useState(false);
  const [notes, setNotes] = useState("");

  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // When the user picks a different cadence (and hasn't manually edited
  // endsOn), refresh endsOn to match. Same when startsOn moves.
  useEffect(() => {
    if (endsOnEdited) return;
    setEndsOn(addDaysIso(startsOn, CADENCE_DAYS[cadence]));
  }, [cadence, startsOn, endsOnEdited]);

  function reset() {
    setTitle("");
    setCadence("month");
    setStartsOn(initialStarts);
    setEndsOn(addDaysIso(initialStarts, CADENCE_DAYS.month));
    setEndsOnEdited(false);
    setNotes("");
    setErrors({});
    setSaving(false);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    const nextErrors: Record<string, string> = {};
    if (trimmedTitle.length === 0) nextErrors.title = "Title is required.";
    if (!startsOn) nextErrors.startsOn = "Pick a start date.";
    if (!endsOn) nextErrors.endsOn = "Pick an end date.";
    if (startsOn && endsOn && endsOn < startsOn) {
      nextErrors.endsOn = "End date must be on or after start date.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const res = await dispatchMutation({
        action: "createTarget",
        args: {
          title: trimmedTitle,
          teamId,
          cadence,
          startsOn,
          endsOn,
          notes: notes.trim() ? notes.trim() : undefined,
        },
        userId: currentUserId,
        workspaceId,
        targetId: null,
        planId: null,
      });
      setSaving(false);
      if (res.kind === "conflict") {
        setErrors({ form: res.error });
        return;
      }
      if (res.kind === "queued") {
        showToast({
          kind: "info",
          message: "Saved locally — will sync when you reconnect.",
        });
      }
      reset();
      onClose();
      router.refresh();
    } catch (_err) {
      setSaving(false);
      showNetworkErrorToast();
    }
  }

  return (
    <Sheet
      open={open}
      onClose={() => {
        if (saving) return;
        reset();
        onClose();
      }}
      title="New project"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="target-title"
            className="text-xs font-medium uppercase tracking-wide text-gray-500"
          >
            Title
          </label>
          <Input
            id="target-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Onboard 5 new farmers"
            autoFocus
            maxLength={200}
            disabled={saving}
            invalid={!!errors.title}
            className="mt-1"
          />
          {errors.title ? (
            <p className="mt-1 text-sm text-rose-600">{errors.title}</p>
          ) : null}
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
            Cadence
          </p>
          <div className="mt-1 grid grid-cols-4 gap-2">
            {TARGET_CADENCES.map((c) => (
              <button
                key={c}
                type="button"
                disabled={saving}
                onClick={() => setCadence(c)}
                className={cn(
                  "h-10 rounded-md border text-xs font-medium",
                  cadence === c
                    ? "border-[#2E7D45] bg-[#2E7D45]/10 text-[#2E7D45]"
                    : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50",
                )}
              >
                {CADENCE_LABEL[c]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="target-starts"
              className="text-xs font-medium uppercase tracking-wide text-gray-500"
            >
              Starts
            </label>
            <Input
              id="target-starts"
              type="date"
              value={startsOn}
              onChange={(e) => setStartsOn(e.target.value)}
              disabled={saving}
              invalid={!!errors.startsOn}
              className="mt-1"
            />
            {errors.startsOn ? (
              <p className="mt-1 text-sm text-rose-600">{errors.startsOn}</p>
            ) : null}
          </div>
          <div>
            <label
              htmlFor="target-ends"
              className="text-xs font-medium uppercase tracking-wide text-gray-500"
            >
              Ends
            </label>
            <Input
              id="target-ends"
              type="date"
              value={endsOn}
              onChange={(e) => {
                setEndsOn(e.target.value);
                setEndsOnEdited(true);
              }}
              disabled={saving}
              invalid={!!errors.endsOn}
              className="mt-1"
            />
            {errors.endsOn ? (
              <p className="mt-1 text-sm text-rose-600">{errors.endsOn}</p>
            ) : null}
          </div>
        </div>

        <div>
          <label
            htmlFor="target-notes"
            className="text-xs font-medium uppercase tracking-wide text-gray-500"
          >
            Notes <span className="text-gray-400">(optional)</span>
          </label>
          <Textarea
            id="target-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            disabled={saving}
            maxLength={5000}
            placeholder="Context, links, anything useful…"
            className="mt-1"
          />
        </div>

        {errors.form ? (
          <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {errors.form}
          </p>
        ) : null}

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
            {saving ? "Creating…" : "Create project"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
