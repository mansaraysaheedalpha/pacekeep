// Workspace default currency: the fallback for new quotes, proposals,
// invoices and care plans when no currency is given.
export const WORKSPACE_CURRENCIES = ["USD", "SLE", "EUR", "GBP"] as const;
export type WorkspaceCurrency = (typeof WORKSPACE_CURRENCIES)[number];

export function isWorkspaceCurrency(c: unknown): c is WorkspaceCurrency {
  return typeof c === "string" && (WORKSPACE_CURRENCIES as readonly string[]).includes(c.toUpperCase());
}

/** Pick the explicit currency if valid, else the workspace default, else USD. */
export function resolveCurrency(explicit: string | null | undefined, workspaceDefault: string | null | undefined): WorkspaceCurrency {
  if (isWorkspaceCurrency(explicit)) return explicit.toUpperCase() as WorkspaceCurrency;
  if (isWorkspaceCurrency(workspaceDefault)) return workspaceDefault.toUpperCase() as WorkspaceCurrency;
  return "USD";
}
