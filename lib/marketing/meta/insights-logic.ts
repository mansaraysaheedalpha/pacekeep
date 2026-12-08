const postMetrics = {
  facebook: [
    { key: "post_media_view", label: "Views" },
    { key: "post_total_media_view_unique", label: "Unique viewers" },
  ],
  instagram: [
    { key: "views", label: "Views" },
    { key: "reach", label: "Accounts reached" },
    { key: "likes", label: "Likes" },
    { key: "comments", label: "Comments" },
    { key: "saved", label: "Saves" },
    { key: "shares", label: "Shares" },
  ],
} as const;

export type InsightsPlatform = keyof typeof postMetrics;
export type MetaPostInsight = { label: string; count: number | null };

export function insightMetricNames(platform: InsightsPlatform) {
  return postMetrics[platform].map(({ key }) => key);
}

export function normalizePostInsights(platform: InsightsPlatform, data: {
  name: string;
  period: string;
  values?: { value?: unknown }[];
  total_value?: { value?: unknown };
}[]): MetaPostInsight[] {
  return postMetrics[platform].map(({ key, label }) => {
    const row = data.find(({ name, period }) => name === key && period === "lifetime");
    const count = row?.values?.length === 1 ? row.values[0].value : row?.total_value?.value;
    return { label, count: typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null };
  });
}
