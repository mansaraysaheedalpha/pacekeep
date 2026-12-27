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

const imageUrn = z.string().regex(/^urn:li:image:[\w-]{1,200}$/);
const videoUrn = z.string().regex(/^urn:li:video:[\w-]{1,200}$/);
// Uploads carry the access token or the customer's file, so they may only go to LinkedIn.
const linkedInUploadUrl = z.url({ protocol: /^https$/, hostname: /(?:^|\.)linkedin\.com$/ });
const uploadTarget = z.object({ value: z.object({ image: imageUrn, uploadUrl: linkedInUploadUrl }) });
const videoUploadTarget = z.object({ value: z.object({
  video: videoUrn, uploadToken: z.string(),
  uploadInstructions: z.array(z.object({
    uploadUrl: linkedInUploadUrl, firstByte: z.number().int().nonnegative(), lastByte: z.number().int().positive(),
  })).min(1).max(200),
}) });
const mediaStatus = z.object({ status: z.string() });
const imageWaitMs = 30_000;

/** Uploads an image and waits until LinkedIn can show it. Nothing is posted by this call. */
export async function uploadLinkedInImage(organizationId: string, token: string, image: Uint8Array<ArrayBuffer>, contentType: string) {
  const started = await linkedInRequest("images?action=initializeUpload", token, {
    json: { initializeUploadRequest: { owner: organizationUrn(orgId.parse(organizationId)) } },
  });
  const { value } = uploadTarget.parse(await started.json());
  const uploaded = await fetch(value.uploadUrl, {
    method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": contentType }, body: image,
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(30_000),
  });
  if (!uploaded.ok) throw new Error("LinkedIn did not accept the image.");

  const deadline = Date.now() + imageWaitMs;
  do {
    const response = await linkedInRequest(`images/${encodeURIComponent(value.image)}`, token);
    const { status } = mediaStatus.parse(await response.json());
    if (status === "AVAILABLE") return value.image;
    if (status === "PROCESSING_FAILED") break;
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  } while (Date.now() < deadline);
  throw new Error("LinkedIn could not prepare the image.");
}

const videoPartBytes = 16 * 1024 * 1024;
const videoUploadMs = 180_000;
const videoWaitMs = 30_000;

/** Sends a video to LinkedIn in the parts it asks for. LinkedIn then processes it; nothing is posted by this call. */
export async function uploadLinkedInVideo(
  organizationId: string, token: string, sizeBytes: number,
  readPart: (firstByte: number, lastByte: number) => Promise<Uint8Array<ArrayBuffer>>,
) {
  const failed = new AbortController();
  const deadline = AbortSignal.any([failed.signal, AbortSignal.timeout(videoUploadMs)]);
  const started = await linkedInRequest("videos?action=initializeUpload", token, {
    json: { initializeUploadRequest: {
      owner: organizationUrn(orgId.parse(organizationId)), fileSizeBytes: sizeBytes, uploadCaptions: false, uploadThumbnail: false,
    } },
  });
  const { value } = videoUploadTarget.parse(await started.json());
  const parts = value.uploadInstructions;
  const coversFile = parts.every((part, i) => part.firstByte === (i ? parts[i - 1].lastByte + 1 : 0)
    && part.lastByte >= part.firstByte && part.lastByte - part.firstByte < videoPartBytes)
    && parts[parts.length - 1].lastByte === sizeBytes - 1;
  if (!coversFile) throw new Error("LinkedIn asked for unexpected video parts.");

  const uploadedPartIds: string[] = [];
  async function sendPart(index: number) {
    const { uploadUrl, firstByte, lastByte } = parts[index];
    const body = await readPart(firstByte, lastByte);
    for (let attempt = 1; ; attempt++) {
      deadline.throwIfAborted();
      // The address is already signed. LinkedIn does not expect the access token here.
      const response = await fetch(uploadUrl, {
        method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body,
        redirect: "error", cache: "no-store", signal: AbortSignal.any([deadline, AbortSignal.timeout(45_000)]),
      }).catch(() => null);
      const partId = response?.ok && response.headers.get("etag");
      if (partId) {
        uploadedPartIds[index] = partId;
        return;
      }
      if (attempt === 2) throw new Error("LinkedIn did not accept the video.");
    }
  }
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, parts.length) }, async () => {
    while (next < parts.length) {
      deadline.throwIfAborted();
      await sendPart(next++);
    }
  })).catch((error: unknown) => {
    failed.abort(); // Stop the other parts as soon as one cannot be sent.
    throw error;
  });

  await linkedInRequest("videos?action=finalizeUpload", token, {
    json: { finalizeUploadRequest: { video: value.video, uploadToken: value.uploadToken, uploadedPartIds } },
  });
  return value.video;
}

/** Waits briefly for a video so short clips publish in one step. "processing" means check again later. */
export async function waitForLinkedInVideo(video: string, token: string): Promise<"ready" | "processing" | "failed"> {
  const deadline = Date.now() + videoWaitMs;
  for (;;) {
    const response = await linkedInRequest(`videos/${encodeURIComponent(videoUrn.parse(video))}`, token);
    const { status } = mediaStatus.parse(await response.json());
    if (status === "AVAILABLE") return "ready";
    if (status === "PROCESSING_FAILED") return "failed";
    if (Date.now() >= deadline) return "processing";
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
}

export async function publishLinkedInPost(organizationId: string, token: string, text: string, media?: string) {
  const response = await linkedInRequest("posts", token, {
    json: {
      author: organizationUrn(orgId.parse(organizationId)),
      commentary: escapeLinkedInCommentary(text),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      ...(media ? { content: { media: { id: z.union([imageUrn, videoUrn]).parse(media) } } } : {}),
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    },
  });
  const urn = response.headers.get("x-restli-id");
  if (!urn || !/^urn:li:(?:share|ugcPost):\d{1,40}$/.test(urn)) throw new MetaRequestError("unknown");
  return urn;
}
