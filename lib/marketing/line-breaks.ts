/** Browsers submit form text with "\r\n" line breaks, which LinkedIn shows as two breaks each. */
export const normalizeLineBreaks = (text: string) => text.replace(/\r\n?/g, "\n");
