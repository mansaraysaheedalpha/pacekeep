"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, Lock, Plus, Trash2, Unlock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { showToast } from "@/components/ui/toast";
import {
  archiveAgreementTemplateAction,
  newAgreementTemplateVersionAction,
  publishAgreementTemplateAction,
  saveAgreementTemplateAction,
} from "@/app/_actions/agreements";
import { MERGE_FIELDS, publishBlocker, type Clause } from "@/lib/agreements/logic";
import { cn } from "@/lib/utils";

type Template = { id: string; name: string; status: string; version: number; clauses: Clause[] };

export function AgreementTemplateEditor({ template: t }: { template: Template }) {
  const router = useRouter();
  const editable = t.status === "draft";
  const [name, setName] = useState(t.name);
  const [clauses, setClauses] = useState<Clause[]>(t.clauses);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    setName(t.name);
    setClauses(t.clauses);
    setDirty(false);
  }, [t]);

  const change = (next: Clause[]) => {
    setClauses(next);
    setDirty(true);
  };
  const patch = (i: number, p: Partial<Clause>) => change(clauses.map((c, n) => (n === i ? { ...c, ...p } : c)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= clauses.length) return;
    const next = [...clauses];
    [next[i], next[j]] = [next[j], next[i]];
    change(next);
  };

  async function run<T>(fn: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>, success?: string): Promise<T | null> {
    setBusy(true);
    try {
      const res = await fn();
      if (!res.ok) {
        showToast({ kind: "error", message: res.error });
        return null;
      }
      if (success) showToast({ kind: "success", message: success });
      router.refresh();
      return res.data;
    } catch {
      showToast({ kind: "error", message: "You seem to be offline. Try again." });
      return null;
    } finally {
      setBusy(false);
    }
  }

  const save = async () => {
    const d = await run(() => saveAgreementTemplateAction(t.id, { name, clauses }), "Saved.");
    if (d !== null) setDirty(false);
    return d !== null;
  };

  const blocker = publishBlocker(clauses);

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-40">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/settings/agreements" aria-label="Back" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-xl font-semibold text-gray-900">Version {t.version}</h1>
        <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium capitalize text-gray-700">{t.status}</span>
      </header>

      {!editable ? (
        <div className="mx-5 mt-3 flex gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
          <p>This version is {t.status}, so it can&apos;t change. Agreements made from it keep their copy. Edit it to start a new draft version.</p>
        </div>
      ) : null}

      <section className="mx-5 mt-4 rounded-xl border border-gray-200 bg-white p-3 text-sm">
        <label className="block">
          <span className="text-xs text-gray-500">Template name (shown as the agreement title)</span>
          <input
            value={name}
            disabled={!editable}
            maxLength={200}
            onChange={(e) => {
              setName(e.target.value);
              setDirty(true);
            }}
            className="mt-1 h-11 w-full rounded-md border border-gray-300 px-2 text-base disabled:bg-gray-50"
          />
        </label>
        <button type="button" onClick={() => setHelp(true)} className="mt-2 text-sm font-medium text-[#2E7D45] underline">
          Merge fields cheat sheet
        </button>
      </section>

      <section className="mx-5 mt-4 space-y-3">
        {clauses.map((c, i) => (
          <div key={c.id} className="rounded-xl border border-gray-200 bg-white p-3">
            <div className="flex items-center gap-1">
              <span className="text-sm font-semibold text-gray-500">{i + 1}.</span>
              <input
                value={c.heading}
                disabled={!editable}
                maxLength={200}
                placeholder="Heading"
                onChange={(e) => patch(i, { heading: e.target.value })}
                className="h-10 min-w-0 flex-1 rounded-md border border-transparent px-1 text-sm font-semibold text-gray-900 focus:border-gray-300 disabled:bg-white"
              />
              {editable ? (
                <>
                  <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-gray-100">
                    <ArrowUp className="h-4 w-4 text-gray-500" />
                  </button>
                  <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-gray-100">
                    <ArrowDown className="h-4 w-4 text-gray-500" />
                  </button>
                  <button type="button" aria-label="Remove clause" onClick={() => change(clauses.filter((_, n) => n !== i))} className="grid h-8 w-8 place-items-center rounded-full hover:bg-gray-100">
                    <Trash2 className="h-4 w-4 text-gray-500" />
                  </button>
                </>
              ) : null}
            </div>
            <textarea
              value={c.body}
              disabled={!editable}
              rows={8}
              maxLength={8000}
              placeholder="Clause text. Use {{client.company}} etc. for details filled in automatically."
              onChange={(e) => patch(i, { body: e.target.value })}
              className="mt-1 w-full rounded-md border border-gray-300 p-2 text-[15px] leading-6 disabled:bg-gray-50"
            />
            <button
              type="button"
              disabled={!editable}
              onClick={() => patch(i, { locked: !c.locked })}
              className={cn("mt-1 flex items-center gap-1 text-xs font-medium", c.locked ? "text-gray-900" : "text-gray-500")}
            >
              {c.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              {c.locked ? "Locked: can't be changed on agreements" : "Unlocked: can be edited on a draft agreement"}
            </button>
          </div>
        ))}
        {editable ? (
          <Button
            variant="secondary"
            className="w-full"
            disabled={clauses.length >= 60}
            onClick={() => change([...clauses, { id: `c${Date.now().toString(36)}`, heading: "", body: "", locked: false }])}
          >
            <Plus className="mr-1 h-4 w-4" /> Add clause
          </Button>
        ) : null}
      </section>

      <div className="fixed inset-x-0 bottom-16 z-20 mx-auto flex max-w-screen-sm gap-2 border-t border-gray-200 bg-white px-4 py-3">
        {editable ? (
          <>
            <Button variant="secondary" className="flex-1" disabled={busy || !dirty} onClick={() => void save()}>
              {dirty ? "Save draft" : "Saved"}
            </Button>
            <Button
              className="flex-1"
              disabled={busy || Boolean(blocker)}
              title={blocker ?? undefined}
              onClick={async () => {
                if (dirty && !(await save())) return;
                const d = await run(() => publishAgreementTemplateAction(t.id), "Published. New agreements can use this version.");
                if (d) router.push("/settings/agreements");
              }}
            >
              Publish
            </Button>
          </>
        ) : (
          <Button
            className="flex-1"
            disabled={busy}
            onClick={async () => {
              const d = await run(() => newAgreementTemplateVersionAction(t.id));
              if (d) router.push(`/settings/agreements/${d.id}`);
            }}
          >
            Edit (new draft version)
          </Button>
        )}
        {t.status !== "archived" ? (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (!window.confirm(t.status === "draft" ? "Discard this draft version?" : "Archive this template? New agreements won't be able to use it.")) return;
              const d = await run(() => archiveAgreementTemplateAction(t.id), "Archived.");
              if (d !== null) router.push("/settings/agreements");
            }}
          >
            Archive
          </Button>
        ) : null}
      </div>
      {editable && blocker ? <p className="mx-5 mt-3 text-sm text-amber-700">To publish: {blocker}</p> : null}

      <Sheet open={help} onClose={() => setHelp(false)} title="Merge fields">
        <div className="max-h-[60vh] space-y-2 overflow-y-auto text-sm">
          <p className="text-gray-600">Type these in a clause; they&apos;re filled in when an agreement is created. You can also make your own, like {"{{client.domain}}"}: it&apos;s filled in by hand on the agreement.</p>
          <ul className="divide-y divide-gray-100">
            {MERGE_FIELDS.map((f) => (
              <li key={f.key} className="py-1.5">
                <code className="text-[13px] text-gray-900">{`{{${f.key}}}`}</code>
                <span className="block text-xs text-gray-500">{f.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </Sheet>
    </main>
  );
}
