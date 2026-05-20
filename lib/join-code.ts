// Join-code helpers.
// Format: <SLUG_PREFIX>-XXXX-XXXX
// The 4-char segments use Crockford-style alphabet (no 0/O/1/I/L).

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function randomSegment(rng: () => number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ALPHABET[Math.floor(rng() * ALPHABET.length)];
  }
  return out;
}

// Slug → prefix: uppercase, alpha only, first 4 chars.
// "agriconnect" → "AGRI", "tabempa-engineering" → "TABE".
export function prefixForSlug(slug: string): string {
  const cleaned = slug.replace(/[^a-zA-Z]/g, "").toUpperCase();
  return cleaned.slice(0, 4) || "TEAM";
}

export function generateJoinCode(slug: string, rng: () => number = Math.random): string {
  const prefix = prefixForSlug(slug);
  return `${prefix}-${randomSegment(rng, 4)}-${randomSegment(rng, 4)}`;
}

export type JoinCodeRow = {
  code: string;
  expiresAt: Date | null;
  maxUses: number | null;
  uses: number;
  revokedAt: Date | null;
};

export type JoinCodeFailure =
  | "not_found"
  | "expired"
  | "revoked"
  | "exhausted";

export function validateJoinCode(
  row: JoinCodeRow | null,
  now: Date = new Date(),
): { ok: true } | { ok: false; reason: JoinCodeFailure } {
  if (!row) return { ok: false, reason: "not_found" };
  if (row.revokedAt) return { ok: false, reason: "revoked" };
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: "expired" };
  }
  if (row.maxUses !== null && row.uses >= row.maxUses) {
    return { ok: false, reason: "exhausted" };
  }
  return { ok: true };
}
