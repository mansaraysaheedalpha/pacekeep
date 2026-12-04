"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { archiveServicePackageAction, saveServicePackageAction } from "@/app/_actions/quotes";
import { formatMoney } from "@/lib/crm/constants";

export type ClientPackage = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  unit: string | null;
  archived: boolean;
};

const EMPTY = { id: "", name: "", description: "", price: "", unit: "" };

export function PackagesScreen({ packages }: { packages: ClientPackage[] }) {
  const router = useRouter();
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = packages.filter((p) => !p.archived);
  const archived = packages.filter((p) => p.archived);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const res = await saveServicePackageAction({ ...form, id: form.id || undefined });
      if (!res.ok) return setError(res.error);
      showToast({ kind: "success", message: "Package saved." });
      setForm(null);
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive(p: ClientPackage) {
    try {
      const res = await archiveServicePackageAction({ id: p.id, archived: !p.archived });
      if (!res.ok) return showToast({ kind: "error", message: res.error });
      router.refresh();
    } catch {
      showNetworkErrorToast();
    }
  }

  const row = (p: ClientPackage) => (
    <li key={p.id} className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className={p.archived ? "font-medium text-gray-500" : "font-medium text-gray-900"}>{p.name}</p>
        {p.description ? <p className="text-xs text-gray-500">{p.description}</p> : null}
        <p className="mt-0.5 text-sm tabular-nums text-gray-800">
          {formatMoney(p.price)}
          {p.unit ? <span className="text-gray-500"> / {p.unit}</span> : null}
        </p>
      </div>
      <div className="flex shrink-0 gap-1">
        {!p.archived ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setForm({ id: p.id, name: p.name, description: p.description ?? "", price: String(p.price), unit: p.unit ?? "" })
            }
          >
            Edit
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => toggleArchive(p)}>
          {p.archived ? "Restore" : "Archive"}
        </Button>
      </div>
    </li>
  );

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-10">
      <header className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-3">
        <Link href="/crm" aria-label="Back to sales" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-lg font-semibold text-gray-900">Service packages</h1>
        <Button size="sm" onClick={() => setForm({ ...EMPTY })}>
          <Plus className="mr-1 h-4 w-4" /> New
        </Button>
      </header>

      <section className="px-5 pt-4">
        <p className="mb-3 text-sm text-gray-600">
          Your standard offerings and prices. Pick them when building a quote so pricing stays consistent.
        </p>
        {active.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white p-6 text-center text-sm text-gray-500">
            No packages yet. Add your first one, e.g. &ldquo;Website Starter&rdquo; or &ldquo;Monthly support&rdquo;.
          </div>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">{active.map(row)}</ul>
        )}
        {archived.length > 0 ? (
          <>
            <h2 className="mb-2 mt-6 text-xs font-semibold uppercase tracking-wide text-gray-500">Archived</h2>
            <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">{archived.map(row)}</ul>
          </>
        ) : null}
      </section>

      <Sheet open={form !== null} onClose={() => setForm(null)} title={form?.id ? "Edit package" : "New package"}>
        {form ? (
          <form onSubmit={save} className="space-y-3">
            <div>
              <Label htmlFor="pkg-name">Name *</Label>
              <Input id="pkg-name" className="mt-1" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="pkg-desc">Description</Label>
              <Textarea id="pkg-desc" className="mt-1" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="pkg-price">Price *</Label>
                <Input id="pkg-price" className="mt-1" inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="pkg-unit">Per (optional)</Label>
                <Input id="pkg-unit" className="mt-1" placeholder="month, page, hour…" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
              </div>
            </div>
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" className="flex-1" onClick={() => setForm(null)}>Cancel</Button>
              <Button type="submit" className="flex-1" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
            </div>
          </form>
        ) : null}
      </Sheet>
    </main>
  );
}
