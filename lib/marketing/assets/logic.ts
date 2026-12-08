export function assetContentType(bytes: Uint8Array): string | null {
  const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value);
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (starts(255, 216, 255)) return "image/jpeg";
  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return "image/png";
  if (["GIF87a", "GIF89a"].includes(ascii(0, 6))) return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  if (ascii(4, 8) === "ftyp" && bytes.length >= 16) {
    const boxLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
    const brands = [ascii(8, 12)];
    for (let offset = 16; offset + 4 <= Math.min(boxLength, bytes.length); offset += 4) {
      brands.push(ascii(offset, offset + 4));
    }
    if (brands.includes("qt  ")) return "video/quicktime";
    if (brands.some((brand) => /^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash|MSNV)$/.test(brand))) return "video/mp4";
  }
  if (starts(0x1a, 0x45, 0xdf, 0xa3)) {
    // EBML DocType element (0x4282), with a four-byte payload.
    const docType = ascii(4, bytes.length).includes("\x42\x82\x84webm");
    if (docType) return "video/webm";
  }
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
