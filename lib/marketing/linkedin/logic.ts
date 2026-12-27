// LinkedIn "little text" commentary reserves these characters; a backslash makes each literal.
const reserved = /[\\|{}@[\]()<>#*_~]/g;

export const linkedInCommentaryLimit = 3000;

export const linkedInImageBytes = 8_000_000;
export const linkedInImageTypes = ["image/jpeg", "image/png"];
export const linkedInVideoBytes = { min: 75_000, max: 200_000_000 };

/** The one file a LinkedIn post can carry, or null when LinkedIn or Pacekeep cannot send it. */
export function linkedInMediaKind(asset: { contentType: string; sizeBytes: number }) {
  if (linkedInImageTypes.includes(asset.contentType)) return asset.sizeBytes <= linkedInImageBytes ? "image" : null;
  if (asset.contentType !== "video/mp4") return null;
  return asset.sizeBytes >= linkedInVideoBytes.min && asset.sizeBytes <= linkedInVideoBytes.max ? "video" : null;
}

// A whole word after "#" that contains a letter. Skips URL fragments and words with underscores.
const hashtag = /(?<![\p{L}\p{N}\p{M}_&/#=?.-])#(?=[\p{N}\p{M}]*\p{L})([\p{L}\p{N}\p{M}]+)(?![\p{L}\p{N}\p{M}_])/gu;

const escapeText = (text: string) => text.replace(reserved, (char) => "\\" + char);

export function escapeLinkedInCommentary(text: string) {
  let result = "";
  let end = 0;
  for (const match of text.matchAll(hashtag)) {
    result += `${escapeText(text.slice(end, match.index))}{hashtag|\\#|${match[1]}}`;
    end = match.index + match[0].length;
  }
  return result + escapeText(text.slice(end));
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
