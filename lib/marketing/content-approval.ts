export type PublicationTarget = {
  versionId: string;
  destinationAccountId: string;
  scheduledAt: Date;
};

export function matchesApprovedTarget(approved: PublicationTarget | null, current: PublicationTarget): boolean {
  if (!approved) return false;
  return approved.versionId === current.versionId
    && approved.destinationAccountId === current.destinationAccountId
    && approved.scheduledAt.getTime() === current.scheduledAt.getTime();
}

type RevisionedTarget = PublicationTarget & { revision: number };
type PublicationDecision = RevisionedTarget & { approved: boolean };

export function hasExactPublicationApproval(
  requestedRevision: number,
  decision: PublicationDecision | null,
  publication: RevisionedTarget,
): boolean {
  return requestedRevision === publication.revision
    && decision?.approved === true
    && decision.revision === publication.revision
    && matchesApprovedTarget(decision, publication);
}
