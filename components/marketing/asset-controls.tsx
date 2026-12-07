"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { deleteMarketingAssetAction } from "@/app/_actions/marketing-assets";
import { ASSET_ACCEPT, MAX_ASSET_BYTES } from "@/lib/marketing/assets/logic";
import { field, primary } from "./styles";

export function AssetUpload() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get("file");
    if (!(file instanceof File) || !file.size) return setError("Choose a file to upload.");
    if (file.size > MAX_ASSET_BYTES) return setError("Choose a file no larger than 4 MB.");
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/marketing/assets", {
        method: "POST", headers: { "x-asset-name": encodeURIComponent(file.name) }, body: file,
      });
      if (response.ok) form.reset();
      else {
        const data = await response.json().catch(() => null);
        setError(data?.error || "Upload failed. Try again.");
      }
      router.refresh();
    } catch {
      setError("Upload failed. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={upload} className="space-y-2 text-sm">
      <label className="block">File<input type="file" name="file" className={field} accept={ASSET_ACCEPT} required /></label>
      <p className="text-gray-600">JPEG, PNG, GIF, WebP or PDF, up to 4 MB.</p>
      <button className={primary} disabled={pending}>{pending ? "Uploading…" : "Upload asset"}</button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </form>
  );
}

export function AssetDelete({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    if (!window.confirm(`Delete “${name}” from this workspace?`)) return;
    setPending(true);
    setError("");
    try {
      const result = await deleteMarketingAssetAction(id);
      if (!result.ok) setError(result.error);
      router.refresh();
    } catch {
      setError("Could not delete the file. Refresh and try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div>
      <button type="button" className="min-h-10 px-2 text-sm font-medium text-red-700" disabled={pending} onClick={remove}>
        {pending ? "Deleting…" : "Delete asset"}
      </button>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
