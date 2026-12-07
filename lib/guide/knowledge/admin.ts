// Guide knowledge: notifications, profile and settings.

export const ADMIN: Record<string, string> = {
  "notifications-profile": `# Notifications and your profile
The bell on Today opens Notifications: tasks or targets assigned to you, due soon, overdue, or completed by someone else, plus team digests. Notifications → Preferences lets you choose which ones you get, and turn on push notifications on this phone (allow them when the browser asks). Team admins can get a Monday digest of their team; workspace admins can opt in to a weekly rollup of every team.

Your initials on Today open your Profile: your name and details, the workspace you're in, and "Join another workspace" with a join code.`,

  settings: `# Settings for admins
The Settings tab. Everyone sees it; most changes need a workspace admin.

- Workspace: name and Workspace language.
- Members: everyone in the workspace and their role (admin or member). Admins can change roles or remove members.
- Company Knowledge: brand, service packages, audiences, plans, positioning and rules shared with the team and AI.
- Quote branding: logo and letterhead used on quotes, proposals, agreements and invoices.
- Agreement templates (admins only): the clauses for client agreements; some can be locked.
- Integrations (admins only): Website enquiries. "Generate key", then copy the key straight away ("it won't be shown again") and the Endpoint URL into the website's settings (PACEKEEP_LEADS_KEY, PACEKEEP_LEADS_URL) and redeploy it. Choose the "Default owner for new website leads" (or Unassigned, which notifies all admins). "Regenerate key" or revoke if it leaks; enquiries stop until the website has the new key. Cal.com consultation bookings connect here too once available.
- Onboarding progress (admins only): which Guide topics each member has covered. The Guide itself is the Guide tab (or the ? icon): a tutor anyone can use, one short topic at a time; it explains but never changes data.
- Teams: create and manage teams and their members.
- Join codes (admins): let new people join without an email invite. Generate, share (e.g. on WhatsApp) and revoke them.
- Account: your Profile and signing out.
- Danger zone: deleting the workspace cannot be undone.`,
};
