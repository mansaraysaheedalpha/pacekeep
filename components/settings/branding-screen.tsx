"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ImageUp, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { saveBrandingAction } from "@/app/_actions/branding";
import { Letterhead, LetterheadFooter, brandColor } from "@/components/crm/letterhead";

type Values = {
  logo: string;
  legalName: string;
  tagline: string;
  address: string;
  email: string;
  phone: string;
  website: string;
  regNo: string;
  color: string;
  footer: string;
  signatory: string;
};

// Shrinks an uploaded image to ≤ 480px on its longest side and returns a
// PNG data URL, so the logo stays small enough to store with the workspace.
async function resizeToDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("Could not read that image."));
      i.src = url;
    });
    const scale = Math.min(1, 480 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function BrandingScreen({
  canEdit,
  workspaceName,
  initial,
}: {
  canEdit: boolean;
  workspaceName: string;
  initial: Values;
}) {
  const router = useRouter();
  const [v, setV] = useState<Values>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setV((p) => ({ ...p, [k]: e.target.value }));

  async function onLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) {
      setError("Use a PNG, JPG or WebP image.");
      return;
    }
    try {
      const logo = await resizeToDataUrl(f);
      setV((p) => ({ ...p, logo }));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that image.");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await saveBrandingAction(v);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      showToast({ kind: "success", message: "Quote branding saved." });
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setSaving(false);
    }
  }

  const field = (k: keyof Values, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <Label htmlFor={`brand-${k}`}>{label}</Label>
      <Input id={`brand-${k}`} value={v[k]} onChange={set(k)} disabled={!canEdit} className="mt-1" {...props} />
    </div>
  );
  const area = (k: keyof Values, label: string, placeholder: string) => (
    <div>
      <Label htmlFor={`brand-${k}`}>{label}</Label>
      <Textarea id={`brand-${k}`} rows={3} value={v[k]} onChange={set(k)} disabled={!canEdit} placeholder={placeholder} className="mt-1" />
    </div>
  );

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-24">
      <header className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-3">
        <Link href="/settings" aria-label="Back to settings" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-lg font-semibold text-gray-900">Quote branding</h1>
      </header>

      <section className="px-5 pt-4">
        <p className="text-sm text-gray-600">
          Your letterhead on every quotation: logo, company details and a footer for payment terms or bank details.
        </p>
        {!canEdit ? (
          <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">Only workspace admins can change this.</p>
        ) : null}

        <h2 className="mt-5 text-xs font-semibold uppercase tracking-wide text-gray-500">Preview</h2>
        <div className="mt-2 rounded-xl border border-gray-200 bg-white p-4 text-sm">
          <Letterhead
            b={{ ...v, name: workspaceName }}
            right={<p className="text-xl font-semibold uppercase tracking-wide" style={{ color: brandColor(v.color) }}>Quotation</p>}
          />
          <p className="py-6 text-center text-xs text-gray-400">… quote lines …</p>
          <LetterheadFooter b={{ ...v, name: workspaceName }} footer={v.footer} />
        </div>

        <form onSubmit={save} className="mt-5 space-y-3" noValidate>
          <div>
            <Label>Logo</Label>
            <div className="mt-1 flex items-center gap-3">
              <div className="grid h-16 w-24 place-items-center rounded-md border border-dashed border-gray-300 bg-white">
                {v.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={v.logo} alt="Logo" className="max-h-14 max-w-[88px] object-contain" />
                ) : (
                  <span className="text-xs text-gray-400">None</span>
                )}
              </div>
              {canEdit ? (
                <>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm">
                    <ImageUp className="h-4 w-4" /> {v.logo ? "Replace" : "Upload"}
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={onLogo} />
                  </label>
                  {v.logo ? (
                    <button type="button" onClick={() => setV((p) => ({ ...p, logo: "" }))} className="inline-flex items-center gap-1 text-sm text-red-600">
                      <Trash2 className="h-4 w-4" /> Remove
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-gray-500">Use a logo that reads on white paper (dark or coloured, transparent PNG is best).</p>
          </div>

          {field("legalName", "Company legal name", { placeholder: workspaceName })}
          {field("tagline", "Tagline")}
          {area("address", "Address", "Street\nCity, Country")}
          <div className="grid grid-cols-2 gap-3">
            {field("email", "Email", { type: "email" })}
            {field("phone", "Phone", { type: "tel" })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {field("website", "Website")}
            {field("regNo", "Registration no.")}
          </div>
          <div>
            <Label htmlFor="brand-color">Accent colour</Label>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="color"
                aria-label="Pick accent colour"
                value={brandColor(v.color)}
                onChange={(e) => setV((p) => ({ ...p, color: e.target.value }))}
                disabled={!canEdit}
                className="h-11 w-14 rounded-md border border-gray-300 bg-white"
              />
              <Input id="brand-color" value={v.color} onChange={set("color")} disabled={!canEdit} placeholder="#0440A0" className="flex-1" />
            </div>
          </div>
          {field("signatory", "Signed by (optional)", { placeholder: "Name, Title" })}
          {area("footer", "Footer: payment terms / bank details", "e.g. Bank: …  Account name: …  Account no.: …")}

          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          {canEdit ? (
            <Button type="submit" className="w-full" disabled={saving}>
              {saving ? "Saving…" : "Save branding"}
            </Button>
          ) : null}
        </form>
      </section>
    </main>
  );
}
