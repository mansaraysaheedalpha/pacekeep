"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, ScrollText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { showToast } from "@/components/ui/toast";
import { createAgreementTemplateAction } from "@/app/_actions/agreements";
import { cn } from "@/lib/utils";

type Row = { id: string; groupId: string; name: string; status: string; version: number; clauseCount: number; updatedAt: string };

const STYLE: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  published: "bg-emerald-50 text-emerald-800",
  archived: "bg-amber-50 text-amber-800",
};

export function AgreementTemplatesScreen({ isAdmin, templates }: { isAdmin: boolean; templates: Row[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function create(fromDefault: boolean) {
    setBusy(true);
    const res = await createAgreementTemplateAction(fromDefault).catch(() => ({ ok: false as const, error: "You seem to be offline. Try again." }));
    setBusy(false);
    if (!res.ok) return showToast({ kind: "error", message: res.error });
    router.push(`/settings/agreements/${res.data.id}`);
  }

  // One entry per template, listing its versions newest first.
  const groups = new Map<string, Row[]>();
  for (const t of templates) groups.set(t.groupId, [...(groups.get(t.groupId) ?? []), t]);
  const list = [...groups.values()].map((rows) => rows.sort((x, y) => y.version - x.version));

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-24">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/settings" aria-label="Back to settings" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-xl font-semibold text-gray-900">Agreement templates</h1>
      </header>

      {!isAdmin ? (
        <p className="mx-5 mt-4 text-sm text-gray-600">Only workspace admins can manage agreement templates.</p>
      ) : (
        <>
          <p className="mx-5 mt-3 text-sm text-gray-600">
            Agreements are made from a published template. Publishing freezes a version; editing it later makes a new draft version, and existing agreements keep the version they were made from.
          </p>
          <div className="mx-5 mt-4 flex flex-col gap-2">
            <Button disabled={busy} onClick={() => void create(true)}>
              Start from the Tabempa Phase 1 template
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => void create(false)}>
              <Plus className="mr-1 h-4 w-4" /> Blank template
            </Button>
          </div>
          {list.length === 0 ? (
            <p className="mx-5 mt-6 text-sm text-gray-500">No templates yet.</p>
          ) : (
            <ul className="mx-5 mt-5 space-y-3">
              {list.map((rows) => (
                <li key={rows[0].groupId} className="rounded-xl border border-gray-200 bg-white">
                  <div className="flex items-center gap-2 px-4 pt-3">
                    <ScrollText className="h-4 w-4 text-gray-400" />
                    <span className="flex-1 text-sm font-semibold text-gray-900">{rows[0].name}</span>
                  </div>
                  <ul className="divide-y divide-gray-100 px-2 pb-2">
                    {rows.map((t) => (
                      <li key={t.id}>
                        <Link href={`/settings/agreements/${t.id}`} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-gray-50">
                          <span className="flex-1 text-gray-700">
                            Version {t.version} · {t.clauseCount} clauses
                          </span>
                          <span className={cn("rounded-full px-2 py-0.5 text-xs capitalize", STYLE[t.status])}>{t.status}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}
