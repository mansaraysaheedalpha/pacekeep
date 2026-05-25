// WhatsApp share-intent helpers.
//
// `wa.me` is the universal share URL — works in mobile browsers
// (opens the WhatsApp app via deep-link on Android/iOS), and on
// desktop (opens WhatsApp Web). Sending it via `window.open` in a
// new tab is the right pattern: it keeps the user in Pacekeep if
// the destination fails to launch, and the WhatsApp share sheet on
// mobile is a native bottom-sheet that doesn't blank the current
// page.
//
// We don't pre-bind a phone number — the user picks the recipient
// inside WhatsApp. The pre-filled text is the only payload.

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// Message body for sharing a join code. `origin` should be
// `window.location.origin` from the calling client — that gives a
// link the recipient can paste straight into a browser without us
// needing NEXT_PUBLIC_SITE_URL set at build time.
export function joinCodeShareMessage(params: {
  workspaceName: string;
  code: string;
  origin: string;
}): string {
  const signupUrl = `${params.origin}/signup`;
  return [
    `Join my Pacekeep workspace "${params.workspaceName}":`,
    "",
    `Code: ${params.code}`,
    "",
    `Sign up here: ${signupUrl}`,
  ].join("\n");
}

// Message body for sharing a single target with a teammate. Tap
// recipients will land on the target detail page (routed through
// /signin if they're not authed). Status is deliberately omitted —
// it's stale the moment the message is sent. Due date is included
// when present because it's useful planning context.
export function targetShareMessage(params: {
  title: string;
  dueDate: string | null;
  origin: string;
  targetId: string;
}): string {
  const lines: string[] = [`Pacekeep target: "${params.title}"`];
  if (params.dueDate) {
    const formatted = new Date(params.dueDate).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
    lines.push(`Due: ${formatted}`);
  }
  lines.push("");
  lines.push(`Open: ${params.origin}/targets/${params.targetId}`);
  return lines.join("\n");
}

// Message body for sharing a team detail with a teammate. Workspace
// name omitted because the recipient already knows what workspace
// they're in if they can open the link. Counts (members, targets)
// also omitted — stale on tap and the recipient lands on the page
// where the live numbers are visible anyway.
export function teamShareMessage(params: {
  teamName: string;
  origin: string;
  teamId: string;
}): string {
  return [
    `Pacekeep team: "${params.teamName}"`,
    "",
    `Open: ${params.origin}/settings/teams/${params.teamId}`,
  ].join("\n");
}
