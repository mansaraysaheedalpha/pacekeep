// The Guide's curriculum: every topic the onboarding tutor can teach, in
// teaching order. The text for each topic lives in lib/guide/knowledge/.
// To add a tool: write its knowledge file, then add entries here.
// See lib/guide/README.md.

export type GuideTool = "start" | "sales" | "sales-ai" | "deals" | "projects" | "admin";

export type GuideTopic = {
  id: string;
  title: string;
  tool: GuideTool;
  summary: string;
  prerequisites: string[];
  // Placeholder topics are listed in the manifest but not taught or
  // counted until their feature exists on main.
  placeholder?: boolean;
};

export const TOOL_LABEL: Record<GuideTool, string> = {
  start: "Getting started",
  sales: "Sales CRM basics",
  "sales-ai": "The AI helpers",
  deals: "Closing deals",
  projects: "Projects & Targets",
  admin: "Settings & admin",
};

export const TOPICS: GuideTopic[] = [
  { id: "welcome", title: "What Pacekeep is", tool: "start", summary: "The two tools, who uses what, and how to get around.", prerequisites: [] },
  { id: "today", title: "The Today screen", tool: "start", summary: "Your day in one list: what's late, what's due, what's going cold.", prerequisites: ["welcome"] },
  { id: "pipeline", title: "The pipeline", tool: "sales", summary: "Leads, the seven stages, filters and sorting by fit.", prerequisites: ["welcome"] },
  { id: "adding-leads", title: "Adding leads", tool: "sales", summary: "Add lead, Quick add, Import and Export CSV.", prerequisites: ["pipeline"] },
  { id: "lead-page", title: "Working a lead", tool: "sales", summary: "Notes, touchpoints, follow-ups, stages, the timeline, Won and Lost.", prerequisites: ["adding-leads"] },
  { id: "whatsapp", title: "WhatsApp messages", tool: "sales", summary: "Draft from a template, open WhatsApp, and it's logged for you.", prerequisites: ["lead-page"] },
  { id: "website-enquiries", title: "Website enquiries", tool: "sales", summary: "Leads from the website form, and what to do when one arrives.", prerequisites: ["lead-page"] },
  { id: "people-payments", title: "People and payments", tool: "sales", summary: "Who decides, who influences, and recording money received.", prerequisites: ["lead-page"] },
  { id: "assistant", title: "The sales assistant (Ask)", tool: "sales-ai", summary: "What the AI can do, what it never does, and Undo.", prerequisites: ["lead-page"] },
  { id: "company-facts", title: "Company facts", tool: "sales-ai", summary: "What the AI knows about us, and why keeping it current matters.", prerequisites: ["assistant"] },
  { id: "research", title: "Researching leads and finding prospects", tool: "sales-ai", summary: "Research briefs and Sales → Find prospects.", prerequisites: ["assistant"] },
  { id: "fit-coach", title: "Fit score and Deal Coach", tool: "sales-ai", summary: "Which leads to chase first, and help with objections.", prerequisites: ["lead-page"] },
  { id: "insights", title: "Insights and the analyst", tool: "sales-ai", summary: "Pipeline numbers, forecasts, lost reasons and Ask the analyst.", prerequisites: ["pipeline"] },
  { id: "opportunities-experiments", title: "Opportunities and experiments", tool: "sales-ai", summary: "Find new things to sell, and test new ways of selling.", prerequisites: ["insights"] },
  { id: "packages-quotes", title: "Service packages and quotes", tool: "deals", summary: "Our priced packages and quick quotations.", prerequisites: ["lead-page"] },
  { id: "proposals", title: "Proposals", tool: "deals", summary: "Drafting, price approval, sending and the client link.", prerequisites: ["packages-quotes"] },
  { id: "agreements", title: "Agreements", tool: "deals", summary: "From accepted proposal to signed agreement.", prerequisites: ["proposals"] },
  { id: "clients-care-plans", title: "Clients and care plans", tool: "deals", summary: "Set up client, care plans, logging updates and the monthly allowance.", prerequisites: ["agreements"] },
  { id: "invoices-clients", title: "Invoices and payments", tool: "deals", summary: "Deposit, balance and care invoices: draft, Issue, Record payment, Void.", prerequisites: ["clients-care-plans"] },
  { id: "projects-targets", title: "Teams, targets and tasks", tool: "projects", summary: "How work is organised in Projects & Targets.", prerequisites: ["welcome"] },
  { id: "my-tasks-progress", title: "My tasks and Progress", tool: "projects", summary: "Your own list, statuses, blocked work and completion.", prerequisites: ["projects-targets"] },
  { id: "notifications-profile", title: "Notifications and your profile", tool: "admin", summary: "Reminders, push alerts, digests and joining workspaces.", prerequisites: ["today"] },
  { id: "settings", title: "Settings for admins", tool: "admin", summary: "Members, join codes, facts, letterhead, templates, teams.", prerequisites: ["company-facts"] },
  { id: "good-habits", title: "Good habits", tool: "start", summary: "The few habits that make the app (and the AI) work for you.", prerequisites: ["lead-page", "assistant"] },
];
