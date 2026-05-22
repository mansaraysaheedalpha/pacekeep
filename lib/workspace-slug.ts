// Derive a kebab-case slug from a human-typed workspace name.
//
//   "Acme Corp"      -> "acme-corp"
//   "Marie's Bakery" -> "maries-bakery"
//   "123 Industries" -> "123-industries"
//   "Cafe Society"   -> "cafe-society"
//   ""               -> ""              (caller picks fallback)
//   "   ---   "      -> ""
//
// Pure; no DB access. Uniqueness handling lives in the calling action.
//
// We build the combining-mark regex from explicit \u escapes via RegExp so
// this file stays plain ASCII in source (no encoding surprises across
// editors / pre-commit hooks).
const COMBINING_MARKS = new RegExp("[\\u0300-\\u036f]", "g");

export function baseSlugFromName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(COMBINING_MARKS, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
