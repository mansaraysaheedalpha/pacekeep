// Pure rules for a blocked task's reason. Marking a task Blocked needs a
// short reason; any other status clears it.

export const BLOCKED_REASON_MAX = 300;
export const BLOCKED_REASON_MIN = 3;

export function blockedReasonError(status: string, reason: string | null | undefined): string | null {
  if (status !== "blocked") return null;
  const r = (reason ?? "").trim();
  if (r.length < BLOCKED_REASON_MIN) return "Say briefly why the task is blocked.";
  if (r.length > BLOCKED_REASON_MAX) return `Keep the reason under ${BLOCKED_REASON_MAX} characters.`;
  return null;
}

/** The reason to store for a status: trimmed when blocked, null otherwise. */
export function blockedReasonFor(status: string, reason: string | null | undefined): string | null {
  if (status !== "blocked") return null;
  const r = (reason ?? "").trim();
  return r ? r.slice(0, BLOCKED_REASON_MAX) : null;
}
