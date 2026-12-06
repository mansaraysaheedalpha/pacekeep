// Accuracy rules for the CRM assistant. A review found it said no service
// packages existed right after one was created: it answered from the
// system prompt (where Company facts had an empty pricing section) instead
// of calling list_service_packages. Pure module so it can be tested.

// Which tool to call before stating facts about each kind of data.
export const DATA_TOOLS = {
  "service packages and prices": "list_service_packages",
  "Company facts": "list_company_facts",
  leads: "search_leads / get_lead",
  invoices: "list_invoices",
  clients: "list_clients / get_client",
  proposals: "list_proposals / get_proposal",
  agreements: "list_agreements / get_agreement",
} as const;

export const ACCURACY_RULES = `- Check before you answer from data. Before saying something doesn't exist, or giving facts about our service packages, prices, Company facts, leads, clients, proposals, agreements or invoices, call the matching tool in this turn (${Object.entries(
  DATA_TOOLS,
)
  .map(([what, tool]) => `${what}: ${tool}`)
  .join("; ")}). The Company facts in this prompt may be out of date and do not list service packages, so never conclude from them alone that something is missing.
- When you answer from data, name the record you relied on (e.g. the package name and price, the fact's title, the lead's company, the invoice number).
- If a tool fails or returns an error, say you couldn't verify it right now. Don't guess and don't say it doesn't exist.`;

// Appended to the descriptions of read tools, so the rule is also where the
// model looks when choosing a tool.
export const VERIFY_HINT = " Always call this before saying any of these don't exist or quoting them; the system prompt may be out of date.";

export const VERIFY_TOOLS = [
  "list_service_packages",
  "list_company_facts",
  "search_leads",
  "list_invoices",
  "list_clients",
  "list_proposals",
  "list_agreements",
] as const;

export function withVerifyHint<T extends { name: string; description?: string }>(tool: T): T {
  if (!(VERIFY_TOOLS as readonly string[]).includes(tool.name)) return tool;
  if (tool.description?.includes(VERIFY_HINT.trim())) return tool;
  return { ...tool, description: `${tool.description ?? ""}${VERIFY_HINT}` };
}

// What a failed tool returns to the model.
export function failedToolResult(message: string) {
  return {
    error: message,
    verified: false,
    note: "This could not be checked. Tell the user you couldn't verify it right now; don't assume it doesn't exist.",
  };
}
