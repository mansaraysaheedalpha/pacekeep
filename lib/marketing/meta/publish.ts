import "server-only";
import { Prisma } from "@prisma/client";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { r2Storage, signAssetDownload } from "../assets/r2";
import { hasExactPublicationApproval } from "../content-approval";
import { metaDestinationPrefix } from "./accounts";
import { createInstagramImage, getMetaPostUrl, instagramImageReady, MetaRequestError, publishFacebookText, publishInstagramImage } from "./client";
import { metaAccountContext, openMetaCredential } from "./credentials";

const failure = (error: string) => ({ ok: false as const, error });
const success = { ok: true as const, data: null };
const checkPlatform = "Meta did not confirm the result. Check the destination account before publishing this post again.";

export async function publishToMeta(ctx: CurrentSession, publicationId: string, revision: number) {
  const { workspaceId, userId } = ctx;
  const claim = await prisma.$transaction(async (tx) => {
    const membership = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { canPublishMarketing: true, workspace: { select: { marketingPublishingPaused: true } } },
    });
    if (!membership?.canPublishMarketing) return failure("You don’t have publishing permission.");
    if (membership.workspace.marketingPublishingPaused) return failure("Publishing is paused for this workspace.");

    const publication = await tx.marketingPublication.findFirst({
      where: { id: publicationId, workspaceId, publishedAt: null, content: { workspaceId } },
      include: {
        decisions: { where: { revision }, take: 1 },
        metaAttempt: true,
        version: { include: { assets: { include: { asset: true } } } },
      },
    });
    if (!publication || !hasExactPublicationApproval(revision, publication.decisions[0] ?? null, publication)) {
      return failure("The current version, account and schedule need approval.");
    }
    if (!publication.destinationAccountId.startsWith(metaDestinationPrefix)) return failure("Choose a connected Meta account.");
    if (publication.scheduledAt > new Date()) return failure("Wait until the approved publication time.");
    if (publication.metaAttempt && !publication.metaAttempt.remotePostId) return failure(checkPlatform);

    const account = await tx.marketingMetaAccount.findFirst({
      where: { workspaceId, id: publication.destinationAccountId.slice(metaDestinationPrefix.length), encryptedToken: { not: null } },
    });
    if (!account?.encryptedToken) return failure("Reconnect this Meta account before publishing.");
    const { platform, remoteId } = account;
    const assets = publication.version.assets.map(({ asset }) => asset);
    const [image] = assets;
    if (!publication.metaAttempt) {
      const latest = await tx.marketingContentVersion.findFirst({
        where: { contentId: publication.contentId, content: { workspaceId } },
        orderBy: { number: "desc" }, select: { id: true },
      });
      if (latest?.id !== publication.versionId) return failure("Save the publication schedule to submit the latest version for approval.");
      if (platform === "facebook" && assets.length) return failure("Connected Facebook publishing currently supports text posts.");
      if (platform === "instagram" && (assets.length !== 1 || image.contentType !== "image/jpeg"
        || image.status !== "ready" || image.workspaceId !== workspaceId || image.sizeBytes > 8_000_000)) {
        return failure("Connected Instagram publishing requires one ready JPEG image up to 8 MB.");
      }
      if (platform === "instagram" && [...publication.version.body].length > 2200) {
        return failure("Instagram captions can have up to 2,200 characters.");
      }
    }

    const token = openMetaCredential(account.encryptedToken, metaAccountContext(workspaceId, platform, remoteId));
    if (!publication.metaAttempt) {
      await tx.marketingMetaPublicationAttempt.create({ data: { publicationId, revision, publisherId: userId } });
    }
    return {
      ok: true as const, accountId: account.id, platform, remoteId, token, image, body: publication.version.body,
      postId: publication.metaAttempt?.remotePostId, publisherId: publication.metaAttempt?.publisherId ?? userId,
    };
  }, { isolationLevel: "Serializable" }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return failure("Another publisher changed this item. Refresh the queue.");
    }
    return failure("Pacekeep could not prepare this publication. Check the account connection and try again.");
  });
  if (!claim.ok) return claim;

  const attempt = { publicationId, revision, publication: { workspaceId } };
  let postId = claim.postId;
  if (!postId) {
    let sentPublicationRequest = false;
    async function confirmSendingAllowed(accountId: string) {
      const [membership, connected] = await Promise.all([
        prisma.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId, userId } },
          select: { canPublishMarketing: true, workspace: { select: { marketingPublishingPaused: true } } },
        }),
        prisma.marketingMetaAccount.findFirst({
          where: { id: accountId, workspaceId, encryptedToken: { not: null } }, select: { id: true },
        }),
      ]);
      if (!connected || !membership?.canPublishMarketing || membership.workspace.marketingPublishingPaused) {
        throw new Error("Publishing access changed.");
      }
    }
    try {
      if (claim.platform === "facebook") {
        await confirmSendingAllowed(claim.accountId);
        sentPublicationRequest = true;
        postId = await publishFacebookText(claim.remoteId, claim.token, claim.body);
      } else {
        const storage = r2Storage();
        if (!storage) throw new Error("Storage unavailable.");
        const imageUrl = await signAssetDownload(storage, claim.image.objectKey);
        const containerId = await createInstagramImage(claim.remoteId, claim.token, imageUrl, claim.body);
        let ready = await instagramImageReady(containerId, claim.token);
        for (let check = 0; !ready && check < 2; check++) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          ready = await instagramImageReady(containerId, claim.token);
        }
        if (!ready) throw new Error("Instagram is still processing the image.");
        await confirmSendingAllowed(claim.accountId);
        sentPublicationRequest = true;
        postId = await publishInstagramImage(claim.remoteId, claim.token, containerId);
      }
    } catch (error) {
      if (!sentPublicationRequest || (error instanceof MetaRequestError && error.outcome === "rejected")) {
        await prisma.marketingMetaPublicationAttempt.deleteMany({ where: { ...attempt, remotePostId: null } });
        return failure("Meta did not publish this post. Check the content and account before retrying.");
      }
      return failure(checkPlatform);
    }
    try {
      const saved = await prisma.marketingMetaPublicationAttempt.updateMany({
        where: attempt, data: { remotePostId: postId },
      });
      if (saved.count !== 1) return failure(checkPlatform);
    } catch {
      return failure(checkPlatform);
    }
  }

  try {
    const publishedUrl = await getMetaPostUrl(claim.platform, postId, claim.token);
    await prisma.marketingPublication.updateMany({
      where: { id: publicationId, workspaceId, revision, publishedAt: null, metaAttempt: { remotePostId: postId } },
      data: { publishedAt: new Date(), publishedUrl, publishedBy: claim.publisherId },
    });
    return success;
  } catch {
    return failure("Meta published this post. Choose Refresh post link to retrieve its link.");
  }
}
