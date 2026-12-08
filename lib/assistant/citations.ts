const knowledgePath = /^\/(?:marketing\/brand|marketing\/strategy(?:\/[\w-]+|#audience-[\w-]+)|settings\/company-facts#(?:brand|(?:fact|package)-[\w-]+))$/;

export function splitAssistantCitations(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = [];
  let position = 0;
  const references = /\[([^\]\r\n]+)\]\(([^\s()]+)\)|(^|[\s(])(\/[^\s()[\]{}<>"',;]+)/g;
  for (const match of text.matchAll(references)) {
    const [raw, label, markdownHref, prefix, barePath] = match;
    const href = markdownHref ?? barePath.replace(/[.:!?]+$/, "");
    if (!knowledgePath.test(href)) continue;
    const start = match.index + (prefix?.length ?? 0);
    if (start > position) parts.push({ text: text.slice(position, start) });
    parts.push({ text: label ?? href, href });
    position = start + (markdownHref ? raw.length : href.length);
  }
  if (position < text.length) parts.push({ text: text.slice(position) });
  return parts;
}
