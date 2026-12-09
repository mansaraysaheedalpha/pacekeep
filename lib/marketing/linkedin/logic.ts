// LinkedIn "little text" commentary reserves these characters; a backslash makes each literal.
const reserved = /[\\|{}@[\]()<>#*_~]/g;

export const linkedInCommentaryLimit = 3000;

export function escapeLinkedInCommentary(text: string) {
  return text.replace(reserved, (char) => "\\" + char);
}

export const organizationUrn = (id: string) => `urn:li:organization:${id}`;

export function linkedInPostUrl(urn: string) {
  if (!/^urn:li:(?:share|ugcPost):\d{1,40}$/.test(urn)) throw new Error("Invalid LinkedIn post.");
  return `https://www.linkedin.com/feed/update/${urn}/`;
}

const postingRoles = new Set(["ADMINISTRATOR", "CONTENT_ADMIN", "DIRECT_SPONSORED_CONTENT_POSTER"]);

export function postingOrganizationIds(elements: { role?: string; state?: string; organization?: string; organizationTarget?: string }[]) {
  const ids = new Set<string>();
  for (const entry of elements) {
    const urn = entry.organizationTarget ?? entry.organization ?? "";
    const match = /^urn:li:organization:(\d{1,40})$/.exec(urn);
    if (match && entry.state === "APPROVED" && entry.role && postingRoles.has(entry.role)) ids.add(match[1]);
  }
  return [...ids];
}
