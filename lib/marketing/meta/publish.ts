import "server-only";
import { Prisma } from "@prisma/client";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { r2Storage, readAsset, readAssetRange, signAssetDownload } from "../assets/r2";
import { hasExactPublicationApproval } from "../content-approval";
import { normalizeLineBreaks } from "../line-breaks";
import { metaDestinationPrefix } from "./accounts";
import { createInstagramImage, getMetaPostUrl, getInstagramContainerStatus, MetaRequestError, publishFacebookText, publishInstagramImage } from "./client";
import { metaAccountContext, openMetaCredential } from "./credentials";
import { publishLinkedInPost, uploadLinkedInImage, uploadLinkedInVideo, waitForLinkedInVideo } from "../linkedin/client";
import { linkedInCommentaryLimit, linkedInMediaKind, linkedInPostUrl } from "../linkedin/logic";

const failure = (error: string) => ({ ok: false as const, error });
const success = { ok: true as const, data: null };
const checkPlatform = "The platform did not confirm the result. Check the destination account before publishing this post again.";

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
      where: { id: publicationId, workspaceId, publishedUrl: null, content: { workspaceId } },
      include: {
        decisions: { where: { revision }, take: 1 },
        metaAttempt: true,
        version: { include: { assets: { include: { asset: true } } } },
      },
    });
    if (!publication || !hasExactPublicationApproval(revision, publication.decisions[0] ?? null, publication)) {
      return failure("The current version, account and schedule need approval.");
    }
    if (publication.publishedAt && !publication.metaAttempt?.remotePostId) return failure("This item is already published.");
    if (!publication.destinationAccountId.startsWith(metaDestinationPrefix)) return failure("Choose a connected Meta account.");
    if (publication.scheduledAt > new Date()) return failure("Wait until the approved publication time.");
    if (publication.metaAttempt && !publication.metaAttempt.remotePostId && !publication.metaAttempt.canResumePreparation) {
      return failure(checkPlatform);
    }
    if (publication.metaAttempt?.canResumePreparation && Date.now() - publication.metaAttempt.startedAt.getTime() < 60_000) {
      return failure("Wait one minute between checks.");
    }

    const account = await tx.marketingMetaAccount.findFirst({
      where: { workspaceId, id: publication.destinationAccountId.slice(metaDestinationPrefix.length), encryptedToken: { not: null } },
    });
    if (!account?.encryptedToken) return failure("Reconnect this Meta account before publishing.");
    const { platform, remoteId } = account;
    const assets = publication.version.assets.map(({ asset }) => asset);
    const [image] = assets;
    const body = normalizeLineBreaks(publication.version.body); // Versions saved before the save-time fix still hold "\r\n".
    if (!publication.metaAttempt?.remotePostId) {
      const latest = await tx.marketingContentVersion.findFirst({
        where: { contentId: publication.contentId, content: { workspaceId } },
        orderBy: { number: "desc" }, select: { id: true },
      });
      if (latest?.id !== publication.versionId) {
        if (publication.metaAttempt?.canResumePreparation && latest) {
          await tx.marketingMetaPublicationAttempt.delete({ where: { publicationId } });
          await tx.marketingPublication.update({
            where: { id: publicationId, workspaceId },
            data: { versionId: latest.id, revision: { increment: 1 }, submitted: false },
          });
          return failure("The content changed. Submit its new version for approval.");
        }
        return failure("Save the publication schedule to submit the latest version for approval.");
      }
      if (platform === "facebook" && assets.length) return failure("Connected Facebook publishing currently supports text posts.");
      if (platform === "linkedin" && assets.length && (assets.length !== 1 || !linkedInMediaKind(image)
        || image.status !== "ready" || image.workspaceId !== workspaceId)) {
        return failure("Connected LinkedIn publishing supports text with one ready file: a JPEG or PNG image up to 8 MB, or an MP4 video from 75 KB to 200 MB.");
      }
      if (platform === "linkedin" && [...body].length > linkedInCommentaryLimit) {
        return failure("LinkedIn posts can have up to 3,000 characters.");
      }
      if (platform === "linkedin" && account.tokenExpiresAt && account.tokenExpiresAt <= new Date()) {
        return failure("Reconnect this LinkedIn organization before publishing.");
      }
      if (platform === "instagram" && (assets.length !== 1 || image.contentType !== "image/jpeg"
        || image.status !== "ready" || image.workspaceId !== workspaceId || image.sizeBytes > 8_000_000)) {
        return failure("Connected Instagram publishing requires one ready JPEG image up to 8 MB.");
      }
      if (platform === "instagram" && [...body].length > 2200) {
        return failure("Instagram captions can have up to 2,200 characters.");
      }
    }

    const token = openMetaCredential(account.encryptedToken, metaAccountContext(workspaceId, platform, remoteId));
    if (!publication.metaAttempt) {
      await tx.marketingMetaPublicationAttempt.create({ data: { publicationId, revision, publisherId: userId } });
    } else if (publication.metaAttempt.canResumePreparation) {
      await tx.marketingMetaPublicationAttempt.update({
        where: { publicationId, canResumePreparation: true },
        data: { canResumePreparation: false, startedAt: new Date(), publisherId: userId },
      });
    }
    return {
      ok: true as const, accountId: account.id, platform, remoteId, token, image, body,
      postId: publication.metaAttempt?.remotePostId,
      publisherId: publication.metaAttempt?.remotePostId ? publication.metaAttempt.publisherId : userId,
      containerId: publication.metaAttempt?.remoteContainerId ?? null,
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
    let containerId = claim.containerId;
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
      } else if (claim.platform === "linkedin") {
        const file = claim.image;
        let media: string | undefined;
        if (file && !containerId) {
          const storage = r2Storage();
          if (!storage) throw new Error("Storage unavailable.");
          await confirmSendingAllowed(claim.accountId);
          if (linkedInMediaKind(file) === "video") {
            containerId = await uploadLinkedInVideo(claim.remoteId, claim.token, file.sizeBytes,
              (firstByte, lastByte) => readAssetRange(storage, file.objectKey, firstByte, lastByte));
            const saved = await prisma.marketingMetaPublicationAttempt.updateMany({
              where: attempt, data: { remoteContainerId: containerId },
            });
            if (saved.count !== 1) return failure(checkPlatform);
          } else {
            media = await uploadLinkedInImage(claim.remoteId, claim.token, await readAsset(storage, file), file.contentType);
          }
        }
        if (containerId) {
          const status = await waitForLinkedInVideo(containerId, claim.token);
          if (status === "processing") {
            await prisma.marketingMetaPublicationAttempt.updateMany({ where: attempt, data: { canResumePreparation: true } });
            return failure("LinkedIn is still processing the video. Nothing is posted yet. Use Check LinkedIn video after one minute.");
          }
          if (status === "failed") {
            containerId = null;
            throw new Error("LinkedIn could not process the video.");
          }
          media = containerId;
        }
        await confirmSendingAllowed(claim.accountId);
        sentPublicationRequest = true;
        postId = await publishLinkedInPost(claim.remoteId, claim.token, claim.body, media);
      } else {
        if (!containerId) {
          const storage = r2Storage();
          if (!storage) throw new Error("Storage unavailable.");
          const imageUrl = await signAssetDownload(storage, claim.image.objectKey);
          containerId = await createInstagramImage(claim.remoteId, claim.token, imageUrl, claim.body);
          const saved = await prisma.marketingMetaPublicationAttempt.updateMany({
            where: attempt, data: { remoteContainerId: containerId },
          });
          if (saved.count !== 1) return failure(checkPlatform);
        }
        const status = await getInstagramContainerStatus(containerId, claim.token);
        if (status === "IN_PROGRESS") {
          await prisma.marketingMetaPublicationAttempt.updateMany({ where: attempt, data: { canResumePreparation: true } });
          return failure("Instagram is still processing the image. Use Check Instagram image after one minute.");
        }
        if (status === "ERROR" || status === "EXPIRED") {
          containerId = null;
          throw new Error("Instagram could not prepare the image.");
        }
        if (status !== "FINISHED") return failure(checkPlatform);
        await confirmSendingAllowed(claim.accountId);
        sentPublicationRequest = true;
        postId = await publishInstagramImage(claim.remoteId, claim.token, containerId);
      }
    } catch (error) {
      if (!sentPublicationRequest && containerId) {
        await prisma.marketingMetaPublicationAttempt.updateMany({
          where: attempt, data: { remoteContainerId: containerId, canResumePreparation: true },
        });
        return failure(claim.platform === "linkedin"
          ? "Could not check the LinkedIn video. Nothing is posted yet. Check the account or try again in a minute."
          : "Could not check the Instagram image. Check the account or try again shortly.");
      }
      if (!sentPublicationRequest || (error instanceof MetaRequestError && error.outcome === "rejected")) {
        await prisma.marketingMetaPublicationAttempt.deleteMany({ where: { ...attempt, remotePostId: null } });
        if (claim.platform === "linkedin") {
          return failure(!sentPublicationRequest && claim.image
            ? "LinkedIn could not prepare the image or video, so nothing was posted. Check the file and account, then try again."
            : "LinkedIn did not publish this post. Check the content and account before retrying.");
        }
        return failure("Meta did not publish this post. Check the content and account before retrying.");
      }
      return failure(checkPlatform);
    }
    try {
      await prisma.$transaction(async (tx) => {
        const saved = await tx.marketingMetaPublicationAttempt.updateMany({
          where: attempt, data: { remotePostId: postId },
        });
        if (saved.count !== 1) throw new Error("Missing publication attempt.");
        await tx.marketingPublication.update({
          where: { id: publicationId, workspaceId, revision, publishedAt: null },
          data: { publishedAt: new Date(), publishedBy: claim.publisherId },
        });
      });
    } catch {
      return failure(checkPlatform);
    }
  }

  try {
    const publishedUrl = claim.platform === "linkedin" ? linkedInPostUrl(postId)
      : await getMetaPostUrl(claim.platform, postId, claim.token);
    await prisma.marketingPublication.updateMany({
      where: { id: publicationId, workspaceId, revision, publishedUrl: null, metaAttempt: { remotePostId: postId } },
      data: { publishedUrl },
    });
    return success;
  } catch {
    return failure("Meta published this post. Choose Refresh post link to retrieve its link.");
  }
}
