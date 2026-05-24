import { z } from "zod";

export const TARGET_STATUSES = ["todo", "in_progress", "done", "blocked"] as const;
export type TargetStatusValue = (typeof TARGET_STATUSES)[number];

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

const optionalCuid = z
  .string()
  .optional()
  .transform((s) => (s && s.length > 0 ? s : undefined));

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

export const createTargetSchema = z.object({
  planId: z.string().min(1, "Plan is required."),
  title: z.string().trim().min(1, "Title is required.").max(200, "Title is too long."),
  notes: z.string().max(5000).optional(),
  ownerUserId: optionalCuid,
  dueDate: optionalDateOnly,
  clientOpId,
});
export type CreateTargetInput = z.input<typeof createTargetSchema>;
export type CreateTargetOutput = z.output<typeof createTargetSchema>;

export const updateTargetSchema = z.object({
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
  clientOpId,
});
export type UpdateTargetInput = z.input<typeof updateTargetSchema>;
export type UpdateTargetOutput = z.output<typeof updateTargetSchema>;

export const updateTargetStatusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(TARGET_STATUSES),
  clientOpId,
});
export type UpdateTargetStatusInput = z.input<typeof updateTargetStatusSchema>;

export const assignTargetSchema = z.object({
  id: z.string().min(1),
  ownerUserId: z
    .union([z.string().min(1), z.null()])
    .transform((v) => (v === "" ? null : v)),
  clientOpId,
});
export type AssignTargetInput = z.input<typeof assignTargetSchema>;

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
  notifyPlanActivity: z.boolean().optional(),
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
