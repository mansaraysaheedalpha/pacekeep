// Guide knowledge: notifications, profile and settings.

export const ADMIN: Record<string, string> = {
  "notifications-profile": `# Notifications and your profile
The bell on Today opens Notifications: tasks or targets assigned to you, due soon, overdue, or completed by someone else, plus team digests. Notifications → Preferences lets you choose which ones you get, and turn on push notifications on this phone (allow them when the browser asks). Team admins can get a Monday digest of their team; workspace admins can opt in to a weekly rollup of every team.

Your initials on Today open your Profile: your name and details, the workspace you're in, and "Join another workspace" with a join code.`,

  settings: `# Settings for admins
The Settings tab. Everyone sees it; most changes need a workspace admin.

- Members: everyone in the workspace, their role (admin or member). Admins can change roles or remove members.
- Join codes: codes let new people join without an email invite. Admins generate, share (e.g. on WhatsApp) and revoke them.
- Workspace language.
- Company facts: what the team and AI know (see that topic).
- Quote branding: logo and letterhead used on quotes, proposals and agreements.
- Agreement templates (admins only): the clauses for client agreements; some can be locked.
- Onboarding progress (admins only): how far each member has got with this Guide.
- Teams: create and manage teams and their members.
- Danger zone: deleting the workspace cannot be undone.`,
};
