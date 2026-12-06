"use client";

import { fitSize, uploadError, UPLOAD_CHUNK_BYTES } from "@/lib/agreements/logic";

// Phone photos are large; shrink them in the browser before uploading
// (long edge ~2000px, JPEG). PDFs are sent as they are.
export async function compressImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const { w, h } = fitSize(bitmap.width, bitmap.height, 2000);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("no canvas");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, w, h);
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
  if (!blob) throw new Error("compress failed");
  const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return new File([blob], name, { type: "image/jpeg" });
}

/** Prepare and upload a signed copy in chunks. Returns an error message or null. */
export async function uploadSignedCopy(agreementId: string, picked: File, onProgress?: (pct: number) => void): Promise<string | null> {
  let file = picked;
  if (picked.type.startsWith("image/")) {
    try {
      file = await compressImage(picked);
    } catch {
      // Unsupported format (e.g. HEIC on some browsers): fall through to the type check.
      if (picked.type !== "image/jpeg" && picked.type !== "image/png") return "Couldn't read that photo. Try a JPEG or PDF.";
    }
  }
  const err = uploadError({ type: file.type, size: file.size });
  if (err) return err;
  const total = Math.ceil(file.size / UPLOAD_CHUNK_BYTES);
  for (let part = 0; part < total; part++) {
    const chunk = file.slice(part * UPLOAD_CHUNK_BYTES, (part + 1) * UPLOAD_CHUNK_BYTES);
    const q = new URLSearchParams({ part: String(part), total: String(total), name: file.name, type: file.type, size: String(file.size) });
    let res: Response;
    try {
      res = await fetch(`/api/crm/agreements/${agreementId}/signed-copy?${q}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: chunk });
    } catch {
      return "You seem to be offline. Try again.";
    }
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      return d.error ?? "Upload failed. Try again.";
    }
    onProgress?.(Math.round(((part + 1) / total) * 100));
  }
  return null;
}
