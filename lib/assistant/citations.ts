const knowledgePath = /^\/(?:marketing\/strategy(?:\/[\w-]+|#audience-[\w-]+)|settings\/company-facts#(?:brand|(?:fact|package)-[\w-]+))$/;

export function splitAssistantCitations(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = [];
  let position = 0;
  for (const match of text.matchAll(/\[([^\]\r\n]+)\]\(([^\s()]+)\)/g)) {
    const [raw, label, href] = match;
    if (!knowledgePath.test(href)) continue;
    if (match.index > position) parts.push({ text: text.slice(position, match.index) });
    parts.push({ text: label, href });
    position = match.index + raw.length;
  }
  if (position < text.length) parts.push({ text: text.slice(position) });
  return parts;
}
