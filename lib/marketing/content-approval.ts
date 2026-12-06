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
