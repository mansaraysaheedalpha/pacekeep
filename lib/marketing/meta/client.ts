import "server-only";
import { z } from "zod";
import { insightMetricNames, normalizePostInsights, type InsightsPlatform } from "./insights-logic";

const graphVersion = "v27.0";
const graphBase = `https://graph.facebook.com/${graphVersion}/`;
const objectId = z.string().regex(/^\d+(?:_\d+)?$/);
const idResponse = z.object({ id: objectId });
const postInsightsResponse = z.object({ data: z.array(z.object({
  name: z.string(), period: z.string(), values: z.array(z.object({ value: z.unknown() })).optional(),
  total_value: z.object({ value: z.unknown() }).optional(),
})) });
const pageResponse = z.object({
  data: z.array(z.object({
    id: objectId,
    name: z.string(),
    access_token: z.string().min(1),
    tasks: z.array(z.string()).optional(),
    instagram_business_account: z.object({ id: objectId, username: z.string() }).nullish(),
  })),
  paging: z.object({ cursors: z.object({ after: z.string() }).optional(), next: z.string().optional() }).optional(),
});

export class MetaRequestError extends Error {
  constructor(public readonly outcome: "rejected" | "unknown") {
    super(outcome === "rejected" ? "Meta rejected the request." : "Meta did not confirm the outcome.");
  }
}

async function graphRequest<T>(
  path: string,
  token: string,
  schema: z.ZodType<T>,
  options: { query?: URLSearchParams; form?: URLSearchParams } = {},
): Promise<T> {
  const url = new URL(graphBase + path);
  if (options.query) url.search = options.query.toString();
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.form ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}` },
      body: options.form,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new MetaRequestError("unknown");
  }

  const payload: unknown = await response.json().catch(() => null);
  if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429
    && z.object({ error: z.object({ code: z.number(), is_transient: z.literal(false).optional() }) }).safeParse(payload).success) {
    throw new MetaRequestError("rejected");
  }
  const parsed = schema.safeParse(payload);
  if (!response.ok || !parsed.success) throw new MetaRequestError("unknown");
  return parsed.data;
}

export async function listMetaPages(userToken: string) {
  const pages: z.infer<typeof pageResponse>["data"] = [];
  const cursors = new Set<string>();
  const query = new URLSearchParams({
    fields: "id,name,access_token,tasks,instagram_business_account{id,username}",
    limit: "100",
  });
  while (true) {
    const result = await graphRequest("me/accounts", userToken, pageResponse, { query });
    pages.push(...result.data);
    if (!result.paging?.next) return pages;
    const after = result.paging.cursors?.after;
    if (!after || cursors.has(after) || cursors.size >= 49) throw new MetaRequestError("unknown");
    cursors.add(after);
    query.set("after", after);
  }
}

export async function publishFacebookText(pageId: string, token: string, message: string) {
  const result = await graphRequest(`${objectId.parse(pageId)}/feed`, token, idResponse, {
    form: new URLSearchParams({ message }),
  });
  return result.id;
}

export async function createInstagramImage(accountId: string, token: string, imageUrl: string, caption: string) {
  const result = await graphRequest(`${objectId.parse(accountId)}/media`, token, idResponse, {
    form: new URLSearchParams({ image_url: imageUrl, caption }),
  });
  return result.id;
}

export async function publishInstagramImage(accountId: string, token: string, containerId: string) {
  const result = await graphRequest(`${objectId.parse(accountId)}/media_publish`, token, idResponse, {
    form: new URLSearchParams({ creation_id: objectId.parse(containerId) }),
  });
  return result.id;
}

export async function instagramImageReady(containerId: string, token: string) {
  const query = new URLSearchParams({ fields: "status_code" });
  const result = await graphRequest(objectId.parse(containerId), token, z.object({ status_code: z.string() }), { query });
  return result.status_code === "FINISHED";
}

export async function getMetaPostUrl(platform: "facebook" | "instagram", postId: string, token: string) {
  const field = platform === "facebook" ? "permalink_url" : "permalink";
  const result = await graphRequest(objectId.parse(postId), token, z.record(z.string(), z.unknown()), {
    query: new URLSearchParams({ fields: field }),
  });
  return z.url({ protocol: /^https$/ }).refine((value) => {
    const url = new URL(value);
    const domain = platform === "facebook" ? "facebook.com" : "instagram.com";
    return !url.username && !url.password && (url.hostname === domain || url.hostname.endsWith("." + domain));
  }).parse(result[field]);
}

export async function getMetaPostInsights(platform: InsightsPlatform, postId: string, token: string) {
  const query = new URLSearchParams({ metric: insightMetricNames(platform).join(",") });
  if (platform === "facebook") query.set("period", "lifetime");
  const result = await graphRequest(`${objectId.parse(postId)}/insights`, token, postInsightsResponse, { query });
  return normalizePostInsights(platform, result.data);
}
