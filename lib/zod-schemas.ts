import { z } from "zod";
import { blockedReasonError } from "@/lib/tasks/blocked";

export const TARGET_STATUSES = ["todo", "in_progress", "done", "blocked"] as const;
export type TargetStatusValue = (typeof TARGET_STATUSES)[number];

// Hoisted here so createTargetSchema below can reference it. v2 restructure
// (RESTRUCTURE.md): a target carries an explicit cadence + date window
// instead of being grouped under a monthly Plan.
export const TARGET_CADENCES = ["week", "month", "quarter", "year"] as const;
export type TargetCadenceValue = (typeof TARGET_CADENCES)[number];

export const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  password: z.string().min(1, "Enter your password."),
});

export type SignInInput = z.infer<typeof signInSchema>;

// Join code shape: prefix-XXXX-XXXX, all uppercase Crockford-ish alphabet.
export const JOIN_CODE_REGEX = /^[A-Z]{2,8}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

export const signUpSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name.")
    .max(80, "Name is too long."),
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(200, "Password is too long."),
  joinCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(JOIN_CODE_REGEX, "Join code looks like TEAM-XXXX-XXXX."),
});

export type SignUpInput = z.infer<typeof signUpSchema>;

// "Start a new team" path — no join code; the user creates the workspace
// and is enrolled as its first admin.
export const createWorkspaceSignUpSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name.")
    .max(80, "Name is too long."),
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(200, "Password is too long."),
  workspaceName: z
    .string()
    .trim()
    .min(1, "Enter a workspace name.")
    .max(80, "Workspace name is too long."),
});
export type CreateWorkspaceSignUpInput = z.infer<typeof createWorkspaceSignUpSchema>;

// Date-only fields come in over the wire as ISO date strings ("2026-05-19").
// Coerce to a UTC-midnight Date so it matches Postgres DATE columns.
const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
  .transform((s) => new Date(`${s}T00:00:00.000Z`))
  .refine((d) => !Number.isNaN(d.getTime()), "Invalid date.");

const optionalDateOnly = z
  .string()
  .optional()
  .transform((s) => (s && s.length > 0 ? s : undefined))
  .pipe(dateOnly.optional());

export const createPlanSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required.").max(120, "Name is too long."),
    startsOn: dateOnly,
    endsOn: dateOnly,
    carryOverFromPlanId: z.string().optional(),
  })
  .refine((v) => v.endsOn.getTime() >= v.startsOn.getTime(), {
    message: "End date must be on or after start date.",
    path: ["endsOn"],
  });
// "Input" types are the raw shape callers pass (strings for dates). "Output"
// types are what `schema.parse()` returns (transformed Date objects).
export type CreatePlanInput = z.input<typeof createPlanSchema>;
export type CreatePlanOutput = z.output<typeof createPlanSchema>;

export const updatePlanSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(1).max(120).optional(),
    startsOn: dateOnly.optional(),
    endsOn: dateOnly.optional(),
  })
  .refine(
    (v) =>
      !v.startsOn ||
      !v.endsOn ||
      v.endsOn.getTime() >= v.startsOn.getTime(),
    { message: "End date must be on or after start date.", path: ["endsOn"] },
  );
export type UpdatePlanInput = z.input<typeof updatePlanSchema>;
export type UpdatePlanOutput = z.output<typeof updatePlanSchema>;

// L2 mutation idempotency. The client mints a UUID per mutation and passes
// it here; the server replays cached results on retry. Optional so the
// existing online-only sites work without changes; required when L2
// queueing fires the action from the drain loop.
const clientOpId = z.string().uuid().optional();

// createTargetSchema (v2): every target attaches to a team and carries
// an explicit cadence + (startsOn, endsOn) window. The owner_user_id
// and dueDate fields were dropped in migration 20260526000000 — teams
// are the unit of ownership and endsOn is the de-facto due date.
//
// Legacy v1 planId is still accepted for back-compat with existing
// rows but no UI mints planId anymore; targets without a team are now
// only possible through historical data.
export const createTargetSchema = z
  .object({
    planId: z.string().optional(),
    teamId: z.string().optional(),
    cadence: z.enum(TARGET_CADENCES).optional(),
    startsOn: optionalDateOnly,
    endsOn: optionalDateOnly,
    title: z
      .string()
      .trim()
      .min(1, "Title is required.")
      .max(200, "Title is too long."),
    notes: z.string().max(5000).optional(),
    clientOpId,
  })
  .refine(
    (v) => {
      const hasPlan = typeof v.planId === "string" && v.planId.length > 0;
      const hasV2 =
        typeof v.teamId === "string" &&
        v.teamId.length > 0 &&
        v.cadence !== undefined &&
        v.startsOn !== undefined &&
        v.endsOn !== undefined;
      return hasPlan || hasV2;
    },
    {
      message:
        "Pick a team and cadence before saving.",
      path: ["teamId"],
    },
  )
  .refine(
    (v) =>
      !v.startsOn || !v.endsOn || v.endsOn.getTime() >= v.startsOn.getTime(),
    { message: "End date must be on or after start date.", path: ["endsOn"] },
  );
export type CreateTargetInput = z.input<typeof createTargetSchema>;
export type CreateTargetOutput = z.output<typeof createTargetSchema>;

// updateTargetSchema is a patch shape. Every field is optional; the
// server applies whichever the client sent and leaves the rest
// untouched. `teamId: null` is allowed and re-orphans the target from
// any team. Cadence + dates can be patched independently — the server
// rejects start>end via the refine below. dueDate and ownerUserId
// were dropped in migration 20260526000000.
export const updateTargetSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().trim().min(1).max(200).optional(),
    notes: z.string().max(5000).nullable().optional(),
    teamId: z
      .union([z.string().min(1), z.null()])
      .optional()
      .transform((v) => (v === "" ? null : v)),
    cadence: z.enum(TARGET_CADENCES).nullable().optional(),
    startsOn: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null()])
      .optional()
      .transform((v) => {
        if (v === undefined) return undefined;
        if (v === null) return null;
        return new Date(`${v}T00:00:00.000Z`);
      }),
    endsOn: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null()])
      .optional()
      .transform((v) => {
        if (v === undefined) return undefined;
        if (v === null) return null;
        return new Date(`${v}T00:00:00.000Z`);
      }),
    clientOpId,
  })
  .refine(
    (v) =>
      !v.startsOn ||
      !v.endsOn ||
      v.endsOn.getTime() >= v.startsOn.getTime(),
    { message: "End date must be on or after start date.", path: ["endsOn"] },
  );
export type UpdateTargetInput = z.input<typeof updateTargetSchema>;
export type UpdateTargetOutput = z.output<typeof updateTargetSchema>;

export const updateTargetStatusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(TARGET_STATUSES),
  clientOpId,
});
export type UpdateTargetStatusInput = z.input<typeof updateTargetStatusSchema>;

// assignTargetSchema was dropped along with Target.ownerUserId (migration
// 20260526000000). Tasks still have their own assignTaskSchema for
// assignee-level accountability.

export const deleteTargetSchema = z.object({
  id: z.string().min(1),
  clientOpId,
});
export type DeleteTargetInput = z.input<typeof deleteTargetSchema>;

// ─── Slice 3 schemas ──────────────────────────────────────────────────────

export const joinWorkspaceSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(JOIN_CODE_REGEX, "Join code looks like TEAM-XXXX-XXXX."),
});
export type JoinWorkspaceInput = z.input<typeof joinWorkspaceSchema>;

export const switchWorkspaceSchema = z.object({
  workspaceId: z.string().min(1),
});
export type SwitchWorkspaceInput = z.input<typeof switchWorkspaceSchema>;

export const updateWorkspaceNameSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(80, "Name is too long."),
});
export type UpdateWorkspaceNameInput = z.input<typeof updateWorkspaceNameSchema>;

// "+ New workspace" from inside the app (already-signed-in user).
// Different from createWorkspaceSignUpSchema, which also collects the
// new user's name/email/password. Here the actor is the current user;
// we only need the new workspace's name.
export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a workspace name.")
    .max(80, "Workspace name is too long."),
});
export type CreateWorkspaceInput = z.input<typeof createWorkspaceSchema>;

// Workspace locale — drives the language of LLM-generated content
// (today: the weekly team digest summary + suggestions). Keep the
// values in lockstep with LANGUAGE_NAMES in lib/notifications/llm-summary.ts;
// adding a code here without updating the map there silently falls
// back to English.
export const WORKSPACE_LOCALES = ["en", "fr", "pt", "sw", "kri"] as const;
export type WorkspaceLocaleValue = (typeof WORKSPACE_LOCALES)[number];

export const updateWorkspaceLocaleSchema = z.object({
  locale: z.enum(WORKSPACE_LOCALES),
});
export type UpdateWorkspaceLocaleInput = z.input<typeof updateWorkspaceLocaleSchema>;

export const deleteWorkspaceSchema = z.object({
  // Server still verifies against the workspace name — this is purely a UX
  // belt-and-braces "type the name to confirm" check.
  confirmName: z.string().min(1, "Type the workspace name to confirm."),
});
export type DeleteWorkspaceInput = z.input<typeof deleteWorkspaceSchema>;

export const WORKSPACE_ROLES = ["admin", "member"] as const;
export type WorkspaceRoleValue = (typeof WORKSPACE_ROLES)[number];

export const updateMemberRoleSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(WORKSPACE_ROLES),
});
export type UpdateMemberRoleInput = z.input<typeof updateMemberRoleSchema>;

export const removeMemberSchema = z.object({
  userId: z.string().min(1),
});
export type RemoveMemberInput = z.input<typeof removeMemberSchema>;

export const JOIN_CODE_EXPIRY_OPTIONS = ["never", "1h", "24h", "7d"] as const;
export type JoinCodeExpiryOption = (typeof JOIN_CODE_EXPIRY_OPTIONS)[number];

export const JOIN_CODE_MAX_USES_OPTIONS = [
  "unlimited",
  "1",
  "2",
  "5",
  "10",
] as const;
export type JoinCodeMaxUsesOption = (typeof JOIN_CODE_MAX_USES_OPTIONS)[number];

export const generateJoinCodeSchema = z.object({
  expiresIn: z.enum(JOIN_CODE_EXPIRY_OPTIONS).default("24h"),
  maxUses: z.enum(JOIN_CODE_MAX_USES_OPTIONS).default("unlimited"),
});
export type GenerateJoinCodeInput = z.input<typeof generateJoinCodeSchema>;

export const revokeJoinCodeSchema = z.object({
  id: z.string().min(1),
});
export type RevokeJoinCodeInput = z.input<typeof revokeJoinCodeSchema>;

// Profile

export const updateNameSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(80, "Name is too long."),
});
export type UpdateNameInput = z.input<typeof updateNameSchema>;

export const updateEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  currentPassword: z.string().min(1, "Enter your current password."),
});
export type UpdateEmailInput = z.input<typeof updateEmailSchema>;

// Notification preferences — partial patch shape. Every field optional; the
// server applies whichever the client sent.
export const updatePreferencesSchema = z.object({
  pushEnabled: z.boolean().optional(),
  notifyTargetAssigned: z.boolean().optional(),
  notifyTargetDueSoon: z.boolean().optional(),
  notifyTargetOverdue: z.boolean().optional(),
  notifyTargetCompletedByOther: z.boolean().optional(),
  notifyCreativeBriefStatus: z.boolean().optional(),
  notifyPlanActivity: z.boolean().optional(),
  notifyTeamDigest: z.boolean().optional(),
  notifyWorkspaceDigestRollup: z.boolean().optional(),
});
export type UpdatePreferencesInput = z.input<typeof updatePreferencesSchema>;

// Mark-read goes through the L2 dispatcher so it survives offline.
// clientOpId is optional for back-compat with direct online callers.
export const markNotificationReadSchema = z.object({
  id: z.string().min(1),
  clientOpId: z.string().uuid().optional(),
});
export type MarkNotificationReadInput = z.input<typeof markNotificationReadSchema>;

// Web Push subscription payload — shape mandated by the browser
// (PushSubscription.toJSON). Validate the keys we'll need; pass-through the rest.
export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url(),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});
export type PushSubscriptionInput = z.input<typeof pushSubscriptionSchema>;

// Password reset (email-based, two-step).
//
// Step 1 — request the email. We only need the address.
export const requestPasswordResetSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
});
export type RequestPasswordResetInput = z.input<typeof requestPasswordResetSchema>;

// Step 2 — submit the new password with the raw token from the email URL.
// Token shape: base64url, ~43 chars from 32 random bytes.
export const completePasswordResetSchema = z.object({
  token: z
    .string()
    .min(1, "Reset link is missing its token.")
    .max(200, "Reset token looks malformed."),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(200, "Password is too long."),
});
export type CompletePasswordResetInput = z.input<typeof completePasswordResetSchema>;

export const updatePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters.")
      .max(200, "Password is too long."),
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    message: "New password must be different from current.",
    path: ["newPassword"],
  });
export type UpdatePasswordInput = z.input<typeof updatePasswordSchema>;

// ─── v2 restructure (RESTRUCTURE.md) ──────────────────────────────────
// Schemas for the new Team / TeamMember / Task shapes. The v1 Target
// schemas above are intentionally left untouched in this PR — the v2
// Target server actions (which add team_id / cadence / starts_on /
// ends_on at write time) land in a follow-up. Until then, the new
// Target columns are populated by the backfill migration only.
// ─────────────────────────────────────────────────────────────────────

export const TEAM_ROLES = ["team_admin", "team_member"] as const;
export type TeamRoleValue = (typeof TEAM_ROLES)[number];

export const TASK_STATUSES = ["todo", "in_progress", "done", "blocked"] as const;
export type TaskStatusValue = (typeof TASK_STATUSES)[number];

// TARGET_CADENCES + TargetCadenceValue are hoisted to the top of this
// file (alongside TARGET_STATUSES) so createTargetSchema can reference
// them — see the v1/v2 createTargetSchema for the cross-shape refine.

// Wall-clock 'HH:MM' (00:00–23:59). No timezone. Display layer
// interprets in the workspace locale's timezone.
export const TIME_OF_DAY_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const timeOfDay = z
  .string()
  .regex(TIME_OF_DAY_REGEX, "Use HH:MM (24-hour).");

const optionalTimeOfDay = z
  .string()
  .optional()
  .transform((s) => (s && s.length > 0 ? s : undefined))
  .pipe(timeOfDay.optional());

// Teams

export const createTeamSchema = z.object({
  // Slug is derived server-side from `name` (slugified + uniqueness
  // suffix if needed). Keep the user input minimal.
  name: z
    .string()
    .trim()
    .min(1, "Team name is required.")
    .max(60, "Team name is too long."),
  clientOpId,
});
export type CreateTeamInput = z.input<typeof createTeamSchema>;

export const updateTeamSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(60).optional(),
  clientOpId,
});
export type UpdateTeamInput = z.input<typeof updateTeamSchema>;

export const archiveTeamSchema = z.object({
  id: z.string().min(1),
  clientOpId,
});
export type ArchiveTeamInput = z.input<typeof archiveTeamSchema>;

// Team membership — a workspace member is added to / removed from a
// team, or has their team-level role changed. Workspace-level role
// (admin/member) is independent and lives on WorkspaceMember.

export const addTeamMemberSchema = z.object({
  teamId: z.string().min(1),
  userId: z.string().min(1),
  role: z.enum(TEAM_ROLES).default("team_member"),
  clientOpId,
});
export type AddTeamMemberInput = z.input<typeof addTeamMemberSchema>;

export const removeTeamMemberSchema = z.object({
  teamId: z.string().min(1),
  userId: z.string().min(1),
  clientOpId,
});
export type RemoveTeamMemberInput = z.input<typeof removeTeamMemberSchema>;

export const updateTeamMemberRoleSchema = z.object({
  teamId: z.string().min(1),
  userId: z.string().min(1),
  role: z.enum(TEAM_ROLES),
  clientOpId,
});
export type UpdateTeamMemberRoleInput = z.input<typeof updateTeamMemberRoleSchema>;

// Tasks — leaf execution unit under a Target. Zero or more assignees
// (multi via the task_assignees join table — migration 20260530000000).
// dueTime is a wall-clock 'HH:MM' alongside dueDate.

// Cap how many assignees a single task can carry. 50 is well above any
// realistic team size and stops a malformed client from posting a
// 10k-element array. Also de-duplicate at the schema layer so the
// server doesn't have to worry about identical user ids in the set.
const assigneeUserIds = z
  .array(z.string().min(1))
  .max(50, "Too many assignees.")
  .optional()
  .transform((arr) => (arr ? Array.from(new Set(arr)) : undefined));

export const createTaskSchema = z.object({
  targetId: z.string().min(1, "Target is required."),
  title: z
    .string()
    .trim()
    .min(1, "Title is required.")
    .max(200, "Title is too long."),
  notes: z.string().max(5000).optional(),
  assigneeUserIds,
  dueDate: optionalDateOnly,
  dueTime: optionalTimeOfDay,
  clientOpId,
});
export type CreateTaskInput = z.input<typeof createTaskSchema>;
export type CreateTaskOutput = z.output<typeof createTaskSchema>;

export const updateTaskSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(200).optional(),
  notes: z.string().max(5000).nullable().optional(),
  dueDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (v === null) return null;
      return new Date(`${v}T00:00:00.000Z`);
    }),
  dueTime: z
    .union([
      z.string().regex(TIME_OF_DAY_REGEX, "Use HH:MM (24-hour)."),
      z.null(),
    ])
    .optional(),
  clientOpId,
});
export type UpdateTaskInput = z.input<typeof updateTaskSchema>;
export type UpdateTaskOutput = z.output<typeof updateTaskSchema>;

export const updateTaskStatusSchema = z
  .object({
    id: z.string().min(1),
    status: z.enum(TASK_STATUSES),
    // Required (3-300 chars) when status is blocked; ignored otherwise.
    blockedReason: z.string().nullish(),
    clientOpId,
  })
  .superRefine((v, ctx) => {
    const err = blockedReasonError(v.status, v.blockedReason);
    if (err) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["blockedReason"], message: err });
  });
export type UpdateTaskStatusInput = z.input<typeof updateTaskStatusSchema>;

// setTaskAssigneesSchema replaces the v1 singular assignTaskSchema.
// The client sends the FULL desired set of assignee user ids; the
// server diffs against the current set and writes only the deltas.
// Empty array means "no assignees" (clear all). Duplicates are
// deduped by the assigneeUserIds transform above.
export const setTaskAssigneesSchema = z.object({
  id: z.string().min(1),
  assigneeUserIds: z
    .array(z.string().min(1))
    .max(50, "Too many assignees.")
    .transform((arr) => Array.from(new Set(arr))),
  clientOpId,
});
export type SetTaskAssigneesInput = z.input<typeof setTaskAssigneesSchema>;

export const deleteTaskSchema = z.object({
  id: z.string().min(1),
  clientOpId,
});
export type DeleteTaskInput = z.input<typeof deleteTaskSchema>;
