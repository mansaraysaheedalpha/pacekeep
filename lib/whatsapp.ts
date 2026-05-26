// WhatsApp share-intent helpers.
//
// `wa.me` is the universal share URL — works in mobile browsers (opens
// the WhatsApp app via deep-link on Android/iOS) and on desktop (opens
// WhatsApp Web). We don't pre-bind a phone number — the user picks the
// recipient inside WhatsApp. The pre-filled text is the only payload.
//
// Which WhatsApp app (Business vs personal) opens is decided by the
// OS-level default for the URL scheme — not something we can override
// from a web link.
//
// v2 scope: only workspace invite-code sharing remains. Target and team
// shares were removed because the recipient either already has
// workspace access (just navigate) or doesn't (the link won't grant it).

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// Message body for sharing a join code. `origin` should be
// `window.location.origin` from the calling client — that gives a link
// the recipient can paste straight into a browser without us needing
// NEXT_PUBLIC_SITE_URL set at build time.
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
