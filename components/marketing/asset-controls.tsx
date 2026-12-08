"use client";

import { useRef, useState, type FormEvent } from "react";
import { completeMarketingAssetUploadAction, deleteMarketingAssetAction, prepareMarketingAssetUploadAction } from "@/app/_actions/marketing-assets";
import { ASSET_ACCEPT, ASSET_TYPES, ASSET_UPLOAD_HELP, isAssetType } from "@/lib/marketing/assets/constants";
import { field, primary } from "./styles";

type Upload = Extract<Awaited<ReturnType<typeof prepareMarketingAssetUploadAction>>, { ok: true }>["data"];

export function AssetUpload({ workspaceId, onUploaded }: { workspaceId: string; onUploaded?: (id: string) => Promise<string | null> }) {
  const [file, setFile] = useState<File>();
  const [phase, setPhase] = useState<"idle" | "preparing" | "uploading" | "verifying">("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const request = useRef<XMLHttpRequest | null>(null);
  const prepared = useRef<{ upload: Upload; sent: boolean } | null>(null);
  const pending = phase !== "idle";

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!file) return setError("Choose a file to upload.");
    const extension = file.name.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "";
    const contentType = isAssetType(file.type) ? file.type :
      Object.keys(ASSET_TYPES).filter(isAssetType).find((type) => ASSET_TYPES[type].extensions.includes(extension));
    if (!contentType) return setError("Choose a supported image, PDF or video.");
    const { limit } = ASSET_TYPES[contentType];
    if (!file.size || file.size > limit) return setError(`Choose a nonempty file up to ${limit / 1_000_000} MB for this type.`);
    setPhase("preparing");
    setError("");
    setProgress(0);
    try {
      let current = prepared.current;
      if (!current) {
        const result = await prepareMarketingAssetUploadAction({ workspaceId, name: file.name, contentType, sizeBytes: file.size });
        if (!result.ok) return setError(result.error);
        current = { upload: result.data, sent: false };
        prepared.current = current;
      }
      if (!current.sent) {
        setPhase("uploading");
        const transferError = await new Promise<string | null>((resolve) => {
          const xhr = new XMLHttpRequest();
          request.current = xhr;
          xhr.open("PUT", current.upload.url);
          for (const [name, value] of Object.entries(current.upload.headers)) xhr.setRequestHeader(name, value);
          xhr.upload.onprogress = ({ loaded }) => setProgress(Math.min(100, Math.floor(loaded / file.size * 100)));
          xhr.onload = () => {
            if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 412) return resolve(null);
            prepared.current = null;
            resolve("R2 could not accept the file. Try again.");
          };
          xhr.onerror = () => {
            prepared.current = null;
            resolve("The upload failed. Check your connection and try again.");
          };
          xhr.onabort = () => resolve("Upload canceled. Select Retry upload to try again.");
          xhr.send(file);
        });
        if (transferError) return setError(transferError);
        current.sent = true;
      }
      setPhase("verifying");
      const result = await completeMarketingAssetUploadAction(current.upload.id);
      if (!result.ok) {
        if ("status" in result && result.status !== 502) prepared.current = null;
        return setError(result.error);
      }
      form.reset();
      prepared.current = null;
      setFile(undefined);
      if (onUploaded) {
        const attachError = await onUploaded(result.data.id);
        if (attachError) setError("File uploaded. Choose it from existing assets to try attaching again.");
      }
    } catch {
      setError("Upload failed. Try again.");
    } finally {
      request.current = null;
      setPhase("idle");
    }
  }

  return (
    <form onSubmit={upload} className="space-y-2 text-sm">
      <label className="block">File<input type="file" name="file" className={`${field} max-w-full`} accept={ASSET_ACCEPT}
        disabled={pending} required onChange={(event) => {
          setFile(event.target.files?.[0]);
          setError("");
          prepared.current = null;
        }} /></label>
      <p className="text-gray-600">{ASSET_UPLOAD_HELP}</p>
      {phase === "uploading" && (
        <div className="flex flex-wrap items-center gap-2">
          <progress aria-label="Upload progress" value={progress} max={100} />
          <span>{progress}%</span>
          <button type="button" className="min-h-10 px-2 underline" onClick={() => request.current?.abort()}>Cancel upload</button>
        </div>
      )}
      <button className={primary} disabled={pending}>
        {phase === "preparing" ? "Preparing…" : phase === "uploading" ? "Uploading…" :
          phase === "verifying" ? "Verifying…" : error ? "Retry upload" : "Upload asset"}
      </button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </form>
  );
}

export function AssetDelete({ id, name }: { id: string; name: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    if (!window.confirm(`Delete “${name}” from this workspace?`)) return;
    setPending(true);
    setError("");
    try {
      const result = await deleteMarketingAssetAction(id);
      if (!result.ok) setError(result.error);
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
