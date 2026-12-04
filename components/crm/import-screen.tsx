"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { importLeadsAction } from "@/app/_actions/leads";
import { guessMapping, IMPORT_FIELDS, parseCsv, type ImportFieldKey } from "@/lib/crm/csv";
import type { ClientMember } from "@/components/current-plan/types";

const MAX_ROWS = 1000;

export function ImportScreen({
  members,
  currentUserId,
}: {
  members: ClientMember[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [fileName, setFileName] = useState<string | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<ImportFieldKey, number | null> | null>(null);
  const [ownerId, setOwnerId] = useState(currentUserId);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    const f = e.target.files?.[0];
    if (!f) return;
    if (!/\.csv$/i.test(f.name)) {
      setError("Please choose a .csv file. In Excel or Google Sheets use File → Save as / Download → CSV.");
      return;
    }
    const text = await f.text();
    const all = parseCsv(text);
    if (all.length < 2) {
      setError("The file needs a header row and at least one data row.");
      return;
    }
    setFileName(f.name);
    setHeaders(all[0]);
    setRows(all.slice(1, MAX_ROWS + 1));
    setMapping(guessMapping(all[0]));
    if (all.length - 1 > MAX_ROWS) setError(`Only the first ${MAX_ROWS} rows will be imported.`);
  }

  const mapped = useMemo(() => {
    if (!mapping) return [];
    return rows
      .map((r) => {
        const get = (k: ImportFieldKey) => {
          const i = mapping[k];
          return i === null ? undefined : (r[i] ?? "").trim() || undefined;
        };
        return {
          company: get("company") ?? "",
          contactName: get("contactName"),
          phone: get("phone"),
          email: get("email"),
          industry: get("industry"),
          source: get("source"),
          value: get("value"),
          notes: get("notes"),
        };
      })
      .filter((r) => r.company.length > 0);
  }, [rows, mapping]);

  async function onImport() {
    if (!mapping || mapping.company === null) {
      setError("Choose which column holds the company name.");
      return;
    }
    if (mapped.length === 0) {
      setError("No rows have a company name.");
      return;
    }
    setBusy(true);
    try {
      const res = await importLeadsAction({ rows: mapped, ownerId, skipDuplicates });
      if (!res.ok) {
        setError(res.fieldErrors.form ?? "Import failed.");
        return;
      }
      const { created, skipped } = res.data;
      showToast({
        kind: "success",
        message: `Imported ${created} lead${created === 1 ? "" : "s"}${skipped ? `, skipped ${skipped} already in the CRM` : ""}.`,
      });
      router.push("/crm");
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-10">
      <header className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-3">
        <Link href="/crm" aria-label="Back to sales" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-lg font-semibold text-gray-900">Import leads</h1>
      </header>

      <section className="space-y-4 px-5 pt-4">
        <p className="text-sm text-gray-600">
          Upload a CSV with one business per row and a header row (e.g. <em>Company, Contact, Phone, Email, Industry</em>).
          From Excel or Google Sheets, save or download the sheet as CSV first.
        </p>

        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 bg-white p-6 text-center hover:border-[#2E7D45]">
          <Upload className="h-6 w-6 text-gray-400" />
          <span className="text-sm font-medium text-gray-800">{fileName ?? "Choose a CSV file"}</span>
          <span className="text-xs text-gray-500">Up to {MAX_ROWS} rows</span>
          <input type="file" accept=".csv,text/csv" onChange={onFile} className="sr-only" />
        </label>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}

        {mapping ? (
          <>
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Match your columns</h2>
              <div className="space-y-2">
                {IMPORT_FIELDS.map((f) => (
                  <div key={f.key} className="flex items-center gap-3">
                    <Label htmlFor={`map-${f.key}`} className="w-36 shrink-0 text-sm font-normal">{f.label}</Label>
                    <select
                      id={`map-${f.key}`}
                      value={mapping[f.key] ?? ""}
                      onChange={(e) =>
                        setMapping({ ...mapping, [f.key]: e.target.value === "" ? null : Number(e.target.value) })
                      }
                      className="h-9 flex-1 rounded-md border border-gray-300 bg-white px-2 text-sm"
                    >
                      <option value="">— not imported —</option>
                      {headers.map((h, i) => (
                        <option key={i} value={i}>{h || `Column ${i + 1}`}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <div className="flex items-center gap-3">
                <Label htmlFor="imp-owner" className="w-36 shrink-0 text-sm font-normal">Assign to</Label>
                <select
                  id="imp-owner"
                  value={ownerId}
                  onChange={(e) => setOwnerId(e.target.value)}
                  className="h-9 flex-1 rounded-md border border-gray-300 bg-white px-2 text-sm"
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>{m.name}</option>
                  ))}
                </select>
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} />
                Skip companies already in the CRM
              </label>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Preview · {mapped.length} lead{mapped.length === 1 ? "" : "s"} ready
              </h2>
              <ul className="divide-y divide-gray-100 text-sm">
                {mapped.slice(0, 5).map((r, i) => (
                  <li key={i} className="py-1.5">
                    <span className="font-medium text-gray-900">{r.company}</span>
                    <span className="text-gray-500">
                      {[r.contactName, r.phone, r.industry].filter(Boolean).map((x) => ` · ${x}`).join("")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <Button className="w-full" disabled={busy || mapped.length === 0} onClick={onImport}>
              {busy ? "Importing…" : `Import ${mapped.length} lead${mapped.length === 1 ? "" : "s"}`}
            </Button>
          </>
        ) : null}
      </section>
    </main>
  );
}
