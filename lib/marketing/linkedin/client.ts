import "server-only";
import { z } from "zod";
import { MetaRequestError } from "../meta/client";
import { escapeLinkedInCommentary, organizationUrn, postingOrganizationIds } from "./logic";

const apiBase = "https://api.linkedin.com/rest/";
export const linkedInVersion = "202611";
const orgId = z.string().regex(/^\d{1,40}$/);

async function linkedInRequest(path: string, token: string, init: { json?: unknown } = {}) {
  let response: Response;
  try {
    response = await fetch(apiBase + path, {
      method: init.json === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${token}`, "Linkedin-Version": linkedInVersion, "X-Restli-Protocol-Version": "2.0.0",
        ...(init.json === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: init.json === undefined ? undefined : JSON.stringify(init.json),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new MetaRequestError("unknown");
  }
  if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
    throw new MetaRequestError("rejected");
  }
  if (!response.ok) throw new MetaRequestError("unknown");
  return response;
}

export async function listLinkedInOrganizations(token: string) {
  const acl = z.object({ elements: z.array(z.object({
    role: z.string().optional(), state: z.string().optional(),
    organization: z.string().optional(), organizationTarget: z.string().optional(),
  })) });
  const response = await linkedInRequest("organizationAcls?q=roleAssignee&state=APPROVED&count=100", token);
  const parsed = acl.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new MetaRequestError("unknown");
  const ids = postingOrganizationIds(parsed.data.elements);
  if (!ids.length) return [];
  const lookup = await linkedInRequest(`organizationsLookup?ids=List(${ids.join(",")})`, token);
  const names = z.object({ results: z.record(z.string(), z.object({ localizedName: z.string().optional() })) })
    .safeParse(await lookup.json().catch(() => null));
  return ids.map((id) => ({
    id, name: (names.success && names.data.results[id]?.localizedName) || `LinkedIn organization ${id}`,
  }));
}

export async function publishLinkedInText(organizationId: string, token: string, text: string) {
  const response = await linkedInRequest("posts", token, {
    json: {
      author: organizationUrn(orgId.parse(organizationId)),
      commentary: escapeLinkedInCommentary(text),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    },
  });
  const urn = response.headers.get("x-restli-id");
  if (!urn || !/^urn:li:(?:share|ugcPost):\d{1,40}$/.test(urn)) throw new MetaRequestError("unknown");
  return urn;
}
