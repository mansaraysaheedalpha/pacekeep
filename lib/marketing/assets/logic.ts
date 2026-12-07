export const MAX_ASSET_BYTES = 4_000_000;
export const ASSET_ACCEPT = ".jpg,.jpeg,.png,.gif,.webp,.pdf";

export function assetContentType(bytes: Uint8Array): string | null {
  const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value);
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (starts(255, 216, 255)) return "image/jpeg";
  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return "image/png";
  if (["GIF87a", "GIF89a"].includes(ascii(0, 6))) return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  return null;
}

export function cleanAssetName(name: string): string {
  return Array.from(name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().toWellFormed()).slice(0, 120).join("") || "Asset";
}

export function assetDisposition(name: string): string {
  const encoded = encodeURIComponent(cleanAssetName(name)).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename*=UTF-8''${encoded}`;
}

export function sameAssetSet(left: readonly string[], right: readonly string[]): boolean {
  const a = new Set(left);
  const b = new Set(right);
  return a.size === b.size && [...a].every((id) => b.has(id));
}
