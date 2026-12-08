import "server-only";

import { reviewSalesDraft, unsupportedSalesDraft } from "@/lib/marketing/sales-draft-review";

import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { failedToolResult, withVerifyHint } from "@/lib/assistant/accuracy";

import { prisma } from "@/lib/db/prisma";
import { lockQualifiedAttribution } from "@/lib/marketing/service";
import { todayUtc } from "@/lib/date";
import { isStale, LEAD_STAGES, OPEN_STAGES } from "@/lib/crm/constants";
import { categoryInfo, FACT_CATEGORY_KEYS, isFactStale, knowledgeEntryHref } from "@/lib/company-facts";
import { whatsappChatUrl } from "@/lib/crm/constants";
import { computeInsights } from "@/lib/crm/insights";
import { workspaceCurrency } from "@/lib/workspace-currency-service";
import * as proposals from "@/lib/proposals/service";
import * as agreements from "@/lib/agreements/service";
import * as opps from "@/lib/opportunities/service";
import { OPP_KINDS, OPP_STATUSES, EXP_CHANNELS, EXP_OUTCOMES, EXP_STATUSES, VALIDATION_QUESTIONS } from "@/lib/opportunities/logic";
import * as contactsSvc from "@/lib/contacts/service";
import * as paymentsSvc from "@/lib/payments/service";
import * as invoicesSvc from "@/lib/invoices/service";
import * as clientsSvc from "@/lib/clients/service";
import { INVOICE_CURRENCIES, invoiceLabel, PAY_STATE_LABEL } from "@/lib/invoices/logic";
import { monthlyUsage, priceOn } from "@/lib/clients/logic";
import { INFLUENCE } from "@/lib/contacts/logic";
import { PAYMENT_CURRENCIES, PAYMENT_METHODS, totalsByCurrency } from "@/lib/payments/logic";
import { coachDeal, scoreLead } from "@/lib/coach/service";
import { METHOD_LABEL, storedReasons } from "@/lib/coach/logic";
import { agreementLabel, parseClauses, resolveText, unresolvedFields, type MergeValues } from "@/lib/agreements/logic";
import { PROPOSAL_SECTIONS, proposalLabel, proposalTotals, shareState, SECTION_KEYS, type Sections } from "@/lib/proposals/logic";

// The assistant's tools. Each one runs as the signed-in user, scoped to
// their workspace, with the same rules as the app's own screens.
// Guardrails (agreed with the business):
//   - read, search, add, update, move stages, log, schedule: allowed
//   - delete, bulk owner changes: not offered
//   - sending anything to a client: never (the assistant only drafts)
// Every write is recorded on the lead's timeline with payload.by = "assistant".

export type ToolCtx = { workspaceId: string; userId: string; isAdmin: boolean };
export type ToolAction = {
  label: string;
  href: string;
  undoId?: string;
  // "whatsapp": href opens WhatsApp with the draft; opening it logs the
  // message on leadId's timeline.
  kind?: "whatsapp";
  leadId?: string;
  text?: string;
};
type ToolOutput = { result: unknown; actions?: ToolAction[] };

const BY = { by: "assistant" } as const;
const stage = z.enum(LEAD_STAGES as unknown as [string, ...string[]]);
const nul = <T extends z.ZodTypeAny>(t: T) => t.nullable();
const str = (max: number) => z.string().trim().max(max);

function blank(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t ? t : null;
}

const STAGE_LIST = [...LEAD_STAGES] as string[];

const RAW_TOOL_DEFS: Anthropic.Tool[] = [
  {
    name: "search_leads",
    description:
      "Search the CRM's leads. Use before adding leads (to avoid duplicates) or to find a lead by name. Returns up to 25 leads with id, company, stage, contact, owner, value, next follow-up and whether it's going cold.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: ["string", "null"], description: "Text to match in company, contact, phone, email or industry. null = no text filter." },
        stage: { type: ["string", "null"], enum: [...STAGE_LIST, "open", "all", null], description: "A stage, 'open' (not won/lost, the default) or 'all'." },
        mine_only: { type: ["boolean", "null"], description: "true = only leads owned by the user." },
        follow_up_due: { type: ["boolean", "null"], description: "true = only open leads whose follow-up date is today or earlier." },
      },
      required: ["query", "stage", "mine_only", "follow_up_due"],
    },
  },
  {
    name: "get_lead",
    description: "Get one lead's full details and its 15 most recent timeline entries.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: { lead_id: { type: "string" } },
      required: ["lead_id"],
    },
  },
  {
    name: "add_leads",
    description:
      "Add new prospects to the CRM (stage: prospect, owned by the user). Businesses whose name already exists are skipped and reported. Max 50 per call. Only add businesses the user asked for or approved.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        leads: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              company: { type: "string" },
              contact_name: { type: ["string", "null"] },
              phone: { type: ["string", "null"] },
              email: { type: ["string", "null"] },
              industry: { type: ["string", "null"] },
              source: { type: ["string", "null"] },
              value: { type: ["integer", "null"], description: "Estimated deal value in whole currency units." },
              notes: { type: ["string", "null"] },
            },
            required: ["company", "contact_name", "phone", "email", "industry", "source", "value", "notes"],
          },
        },
      },
      required: ["leads"],
    },
  },
  {
    name: "update_lead",
    description: "Change details on a lead. Fields set to null are left unchanged.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        lead_id: { type: "string" },
        contact_name: { type: ["string", "null"] },
        phone: { type: ["string", "null"] },
        email: { type: ["string", "null"] },
        industry: { type: ["string", "null"] },
        source: { type: ["string", "null"] },
        value: { type: ["integer", "null"] },
        notes: { type: ["string", "null"], description: "Replaces the lead's notes field." },
      },
      required: ["lead_id", "contact_name", "phone", "email", "industry", "source", "value", "notes"],
    },
  },
  {
    name: "set_stage",
    description: "Move a lead to a pipeline stage. Give a lost_reason when moving to 'lost'.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        lead_id: { type: "string" },
        stage: { type: "string", enum: STAGE_LIST },
        lost_reason: { type: ["string", "null"] },
      },
      required: ["lead_id", "stage", "lost_reason"],
    },
  },
  {
    name: "log_activity",
    description:
      "Record on a lead's timeline something the user says already happened (a call, meeting, WhatsApp or email they sent, or a note). This does NOT send anything.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        lead_id: { type: "string" },
        kind: { type: "string", enum: ["note", "call", "whatsapp", "email", "meeting"] },
        body: { type: "string", description: "What happened, in a sentence or two." },
      },
      required: ["lead_id", "kind", "body"],
    },
  },
  {
    name: "set_follow_up",
    description: "Schedule a lead's next follow-up date and next action.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        lead_id: { type: "string" },
        date: { type: "string", description: "YYYY-MM-DD" },
        next_action: { type: ["string", "null"], description: "e.g. 'Send proposal'. null = keep the current one." },
      },
      required: ["lead_id", "date", "next_action"],
    },
  },
  {
    name: "pipeline_summary",
    description: "Counts and values per stage, follow-ups due and leads going cold, for the whole workspace and for the user.",
    input_schema: { type: "object", additionalProperties: false, properties: {}, required: [] },
  },
  {
    name: "list_service_packages",
    description: "The priced service packages set up in the CRM (used on quotes), with their ids. Use before updating one.",
    input_schema: { type: "object", additionalProperties: false, properties: {}, required: [] },
  },
  {
    name: "save_service_package",
    description:
      "Create a priced service package (package_id null) or update one. Packages are used on quotes and proposals. Workspace admins only. Set billing to monthly for care plans and other recurring fees. For a limited offer (e.g. founding rates) set offer_group, offer_limit (slots) and the regular price that applies afterwards. Before calling, show the user the exact package(s) (name, what's included, price, unit) and get their explicit yes in chat; set confirmed=true only then. For several packages, call once per package after one approval of the full list.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        package_id: { type: ["string", "null"] },
        name: { type: "string", description: "Short name, max 120 characters." },
        description: { type: ["string", "null"], description: "What's included, max 1000 characters." },
        price: { type: "integer", description: "Price in whole units of the package's currency." },
        unit: { type: ["string", "null"], description: 'e.g. "per site", "per year". Max 40 characters.' },
        currency: { type: ["string", "null"], enum: ["USD", "SLE", "EUR", "GBP", null], description: "Default USD for new packages; null keeps the current one." },
        billing: { type: ["string", "null"], enum: ["one_off", "monthly", null], description: "null keeps the current value (one_off for new)." },
        price_is_from: { type: ["boolean", "null"], description: 'true if the price is a starting ("from") price that can be raised with a reason.' },
        offer_group: { type: ["string", "null"], description: 'Limited-offer group name, e.g. "Founding". Empty string clears it.' },
        offer_limit: { type: ["integer", "null"], description: "Slots in the offer group (required with offer_group)." },
        regular_price: { type: ["integer", "null"], description: "Price after the offer period." },
        regular_after_months: { type: ["integer", "null"], description: "Months the offer price lasts." },
        confirmed: { type: "boolean", description: "true only after the user approved this exact package in chat." },
      },
      required: ["package_id", "name", "description", "price", "unit", "confirmed"],
    },
  },
  {
    name: "list_proposals",
    description: "Proposals in the CRM (newest first), optionally for one lead: label (P-0001 v2), status, totals.",
    input_schema: {
      type: "object", additionalProperties: false,
      properties: { lead_id: { type: ["string", "null"] } },
      required: ["lead_id"],
    },
  },
  {
    name: "get_proposal",
    description: "One proposal in full: sections, lines (item ids, prices, approval state), totals, status, client link.",
    input_schema: { type: "object", additionalProperties: false, properties: { proposal_id: { type: "string" } }, required: ["proposal_id"] },
  },
  {
    name: "create_proposal_draft",
    description:
      "Create a DRAFT proposal for a lead, add service packages at their list prices, and write its sections. A draft is never sent to anyone. Use package ids from list_service_packages; never invent packages or prices. Base sections on the lead, its research brief/notes and Company facts; leave a section out rather than make things up. Packages in another currency need exchange_rate (1 package unit = ? proposal currency) — ask the user for it.",
    input_schema: {
      type: "object", additionalProperties: false,
      properties: {
        lead_id: { type: "string" },
        currency: { type: ["string", "null"], enum: ["USD", "SLE", "EUR", "GBP", null], description: "null = the workspace default currency." },
        valid_days: { type: ["integer", "null"], description: "Days the proposal is valid. Default 30." },
        package_ids: { type: "array", items: { type: "string" } },
        exchange_rate: { type: ["number", "null"] },
        sections: { type: "object", description: `Any of: ${PROPOSAL_SECTIONS.map((s) => `${s.key} (${s.label})`).join(", ")}. Plain text.` },
      },
      required: ["lead_id", "currency", "valid_days", "package_ids", "exchange_rate", "sections"],
    },
  },
  {
    name: "update_proposal",
    description:
      "Change a DRAFT proposal: rewrite sections (only the ones given), valid-until date, add packages, remove lines, or change a line's quantity or price. Sent proposals are locked (suggest a new version in the app). Price rules: fixed prices can't be raised; \"from\" prices can be raised with a reason; any price below list needs a reason and an admin's approval. Before changing a price, show the user the line, old and new price and reason, get their yes, and set confirmed=true.",
    input_schema: {
      type: "object", additionalProperties: false,
      properties: {
        proposal_id: { type: "string" },
        sections: { type: ["object", "null"] },
        valid_until: { type: ["string", "null"], description: "YYYY-MM-DD" },
        add_package_ids: { type: "array", items: { type: "string" } },
        exchange_rate: { type: ["number", "null"] },
        remove_item_ids: { type: "array", items: { type: "string" } },
        line_changes: {
          type: "array",
          items: {
            type: "object", additionalProperties: false,
            properties: { item_id: { type: "string" }, quantity: { type: ["integer", "null"] }, unit_price: { type: ["integer", "null"] }, reason: { type: ["string", "null"] } },
            required: ["item_id", "quantity", "unit_price", "reason"],
          },
        },
        confirmed: { type: "boolean", description: "true only after the user approved the price changes in chat. Not needed for other edits." },
      },
      required: ["proposal_id", "sections", "valid_until", "add_package_ids", "exchange_rate", "remove_item_ids", "line_changes", "confirmed"],
    },
  },
  {
    name: "mark_proposal_status",
    description:
      "Record what happened to a proposal: sent (after the user has actually sent it themselves; you never send anything), accepted, declined (needs reason) or expired. Moves the lead's stage (sent → Proposal sent, accepted → Negotiation, or Won if mark_won). Always confirm with the user first and set confirmed=true.",
    input_schema: {
      type: "object", additionalProperties: false,
      properties: {
        proposal_id: { type: "string" },
        status: { type: "string", enum: ["sent", "accepted", "declined", "expired"] },
        reason: { type: ["string", "null"] },
        mark_won: { type: ["boolean", "null"] },
        confirmed: { type: "boolean" },
      },
      required: ["proposal_id", "status", "reason", "mark_won", "confirmed"],
    },
  },
  {
    name: "list_agreements",
    description: "Client agreements (newest first), optionally for one lead: label (A-0001), status (draft, sent, signed, cancelled), template, proposal, whether a signed copy is attached.",
    input_schema: { type: "object", additionalProperties: false, properties: { lead_id: { type: ["string", "null"] } }, required: ["lead_id"] },
  },
  {
    name: "get_agreement",
    description: "One agreement in full: clauses (with ids, locked flag, text as filled in), merge values, fields still missing, dates, status.",
    input_schema: { type: "object", additionalProperties: false, properties: { agreement_id: { type: "string" } }, required: ["agreement_id"] },
  },
  {
    name: "create_agreement_draft",
    description:
      "Create a DRAFT agreement from an ACCEPTED proposal using a PUBLISHED agreement template (template_id null = the only/first published one). Client, prices and company details are filled in automatically. Returns any fields still missing. A draft is never sent to anyone.",
    input_schema: {
      type: "object", additionalProperties: false,
      properties: {
        proposal_id: { type: "string" },
        template_id: { type: ["string", "null"] },
        effective_date: { type: ["string", "null"], description: "YYYY-MM-DD. Default today." },
      },
      required: ["proposal_id", "template_id", "effective_date"],
    },
  },
  {
    name: "update_agreement",
    description:
      "Change a DRAFT agreement: rewrite UNLOCKED clauses (locked ones can't change), fill in missing merge values (e.g. client.address, client.domain), or set the effective/start dates. Sent agreements are locked. Never invent client details: ask the user for missing values.",
    input_schema: {
      type: "object", additionalProperties: false,
      properties: {
        agreement_id: { type: "string" },
        clauses: {
          type: "array",
          items: { type: "object", additionalProperties: false, properties: { id: { type: "string" }, body: { type: "string" } }, required: ["id", "body"] },
        },
        values: { type: ["object", "null"], description: "Merge field values, e.g. {\"client.address\": \"12 Main Rd, Freetown\"}." },
        effective_date: { type: ["string", "null"], description: "YYYY-MM-DD" },
        start_date: { type: ["string", "null"], description: "YYYY-MM-DD" },
      },
      required: ["agreement_id", "clauses", "values", "effective_date", "start_date"],
    },
  },
  {
    name: "mark_agreement_status",
    description:
      "Record what happened to an agreement: sent (after the user actually sent it; you never send anything) or cancelled (needs reason). signed is normally done in the app by uploading the signed copy; use signed here only if the user confirms it was signed on paper with no copy, and give a note saying where the paper copy is. mark_won moves the lead to Won (only if the user wants it). Always confirm with the user first and set confirmed=true.",
    input_schema: {
      type: "object", additionalProperties: false,
      properties: {
        agreement_id: { type: "string" },
        status: { type: "string", enum: ["sent", "signed", "cancelled"] },
        reason: { type: ["string", "null"], description: "Why it was cancelled." },
        note: { type: ["string", "null"], description: "For signed with no copy: where the paper copy is." },
        mark_won: { type: ["boolean", "null"] },
        confirmed: { type: "boolean" },
      },
      required: ["agreement_id", "status", "reason", "note", "mark_won", "confirmed"],
    },
  },
  {
    name: "save_lead_brief",
    description:
      "Save a research brief to a lead's timeline so the whole team sees it. Use after researching a lead. Keep it under ~250 words: what they do, likely problems, decision-maker, best-fit Tabempa service, opening angles, sources.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: { lead_id: { type: "string" }, brief: { type: "string" } },
      required: ["lead_id", "brief"],
    },
  },
  {
    name: "score_lead",
    description:
      "Score a lead's fit 0-100 with 3-5 reasons and a recommendation (approach_now / nurture / not_a_fit), and save it on the lead. Uses the lead's data, timeline and Company facts (no web research here; the lead page's Re-score button also searches the web). Takes ~10-20s.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: { lead_id: { type: "string" } },
      required: ["lead_id"],
    },
  },
  {
    name: "coach_deal",
    description:
      "Deal Coach for one lead: what an objection or situation really means, a recommended response, the sales method to use and why, the next step with a follow-up date, and an optional WhatsApp draft. Saves nothing. Takes ~10-20s.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        lead_id: { type: "string" },
        situation: { type: ["string", "null"], description: "What happened or the objection, in the user's words. null = coach the next move." },
      },
      required: ["lead_id", "situation"],
    },
  },
  {
    name: "prepare_whatsapp",
    description:
      "Give the user an 'Open in WhatsApp' button with a drafted message for a lead. This does NOT send it: the user reviews it in WhatsApp and presses Send. Also show the draft text in your reply.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: { lead_id: { type: "string" }, message: { type: "string" } },
      required: ["lead_id", "message"],
    },
  },
  {
    name: "read_our_website",
    description:
      "Read a page of our own company website (no link needed). path is like \"/\" or \"/services/hospitality\". Returns the page text and the links to other pages on our site, so start with \"/\" to find pages. Use this instead of web search/fetch for our own site.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: { path: { type: "string" } },
      required: ["path"],
    },
  },
  {
    name: "revenue_report",
    description:
      "Exact sales numbers from the CRM: open pipeline and weighted forecast by stage, won/lost, win rate, average deal, days to win, time in each stage, lead sources and what they turned into, top lost reasons, and won revenue by month. Use for any question about performance, forecasts or where to focus. Quote these numbers; never estimate them.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        period: { type: "string", enum: ["month", "quarter", "all"], description: "Period for won/lost/new-lead figures. Pipeline is always as of now." },
        mine_only: { type: "boolean" },
      },
      required: ["period", "mine_only"],
    },
  },
  {
    name: "list_company_facts",
    description: "All Company facts with their ids, categories and review status. Use before updating a fact.",
    input_schema: { type: "object", additionalProperties: false, properties: {}, required: [] },
  },
  {
    name: "save_company_fact",
    description:
      "Add a Company fact (fact_id null) or replace an existing one's category, title and text. Workspace admins only. Before calling, show the user the exact new text (and for an update, what changes) and get their explicit yes in chat; set confirmed=true only then. Saving restarts the fact's review date.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        fact_id: { type: ["string", "null"] },
        category: { type: "string", enum: [...FACT_CATEGORY_KEYS] },
        title: { type: "string" },
        body: { type: "string" },
        confirmed: { type: "boolean", description: "true only if the user explicitly approved this exact change in the chat." },
      },
      required: ["fact_id", "category", "title", "body", "confirmed"],
    },
  },
  {
    name: "save_contact",
    description:
      "Add a person at a lead's business (contact_id null) or update one (contact_id from get_lead's contacts). Record their role, whether they're a decision-maker and their influence (decides, influences, uses). make_primary=true makes them the lead's main contact (their name/phone/email become the lead's). Only save details the user gave or that came from the lead's own records.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        lead_id: { type: "string" },
        contact_id: { type: ["string", "null"] },
        name: { type: "string" },
        role: { type: ["string", "null"] },
        phone: { type: ["string", "null"] },
        email: { type: ["string", "null"] },
        is_decision_maker: { type: "boolean" },
        influence: { type: ["string", "null"], enum: [...INFLUENCE, null] },
        notes: { type: ["string", "null"] },
        make_primary: { type: "boolean" },
      },
      required: ["lead_id", "contact_id", "name", "role", "phone", "email", "is_decision_maker", "influence", "notes", "make_primary"],
    },
  },
  {
    name: "record_payment",
    description:
      "Record money received from a client on a lead (shows on the lead's Payments and in cash collected). First tell the user the amount, currency, date received and method and get their yes, then call with confirmed=true. Never record a payment the user hasn't told you about.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        lead_id: { type: "string" },
        amount: { type: "integer", description: "Whole currency units." },
        currency: { type: "string", enum: [...PAYMENT_CURRENCIES] },
        received_on: { type: "string", description: "YYYY-MM-DD" },
        method: { type: "string", enum: [...PAYMENT_METHODS] },
        reference: { type: ["string", "null"] },
        note: { type: ["string", "null"] },
        proposal_id: { type: ["string", "null"] },
        agreement_id: { type: ["string", "null"] },
        invoice_id: { type: ["string", "null"], description: "Issued invoice this payment settles (whole payment goes to it)." },
        confirmed: { type: "boolean", description: "true only after the user approved the amount, date and method." },
      },
      required: ["lead_id", "amount", "currency", "received_on", "method", "reference", "note", "proposal_id", "agreement_id", "invoice_id", "confirmed"],
    },
  },
  {
    name: "list_opportunities",
    description: "Saved revenue opportunities (ideas for what else we could sell) with status, type, owner, evidence links and validation answers.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: { status: { type: ["string", "null"], enum: [...OPP_STATUSES, null], description: "Filter by status; null = all." } },
      required: ["status"],
    },
  },
  {
    name: "save_opportunity",
    description:
      "Create (opportunity_id null) or update a revenue opportunity in the tracker. It is a hypothesis to investigate, not confirmed demand. Evidence must be real URLs you actually saw; never invent sources or numbers. Status moves one step at a time: idea -> investigating -> validated -> offering, or dropped. Answers are keyed by validation question.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        opportunity_id: { type: ["string", "null"] },
        title: { type: "string" },
        kind: { type: "string", enum: [...OPP_KINDS] },
        status: { type: ["string", "null"], enum: [...OPP_STATUSES, null], description: "Only for updates. null keeps it." },
        market: { type: ["string", "null"] },
        problem: { type: ["string", "null"] },
        who_has_it: { type: ["string", "null"] },
        how_to_serve: { type: ["string", "null"] },
        pricing_model: { type: ["string", "null"] },
        evidence: { type: ["array", "null"], items: { type: "string" }, description: "Source URLs. null keeps the current ones." },
        answers: {
          type: ["object", "null"],
          additionalProperties: false,
          properties: Object.fromEntries(VALIDATION_QUESTIONS.map((q) => [q.key, { type: ["string", "null"], description: q.label }])),
          description: "Validation answers. null keeps the current ones; given keys replace those answers.",
        },
      },
      required: ["opportunity_id", "title", "kind", "status", "market", "problem", "who_has_it", "how_to_serve", "pricing_model", "evidence", "answers"],
    },
  },
  {
    name: "list_experiments",
    description: "Sales experiments with their hypothesis, channel, dates, status, outcome and linked-lead results (won/lost/open, win rate).",
    input_schema: { type: "object", additionalProperties: false, properties: {}, required: [] },
  },
  {
    name: "save_experiment",
    description:
      "Create (experiment_id null) or update a sales experiment. lead_ids replaces the linked leads (null keeps them). Dates are YYYY-MM-DD. Record only results the user reported; never invent outcomes.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        experiment_id: { type: ["string", "null"] },
        name: { type: "string" },
        hypothesis: { type: ["string", "null"] },
        segment: { type: ["string", "null"] },
        channel: { type: "string", enum: [...EXP_CHANNELS] },
        method: { type: ["string", "null"] },
        started_on: { type: ["string", "null"] },
        ends_on: { type: ["string", "null"] },
        status: { type: "string", enum: [...EXP_STATUSES] },
        result_notes: { type: ["string", "null"] },
        outcome: { type: ["string", "null"], enum: [...EXP_OUTCOMES, null] },
        lead_ids: { type: ["array", "null"], items: { type: "string" } },
      },
      required: ["experiment_id", "name", "hypothesis", "segment", "channel", "method", "started_on", "ends_on", "status", "result_notes", "outcome", "lead_ids"],
    },
  },
  {
    name: "list_invoices",
    description: "Invoices with total, paid, balance and state (draft, unpaid, part-paid, paid, overdue, void). Filter by lead or only those still owed.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        lead_id: { type: ["string", "null"] },
        only_open: { type: "boolean", description: "true = issued and not fully paid." },
      },
      required: ["lead_id", "only_open"],
    },
  },
  {
    name: "create_invoice",
    description:
      "Create a DRAFT invoice on a lead. kind deposit/balance builds it from the accepted proposal (50% deposit of the one-off total, or the remainder); kind care needs care_plan_id and bills this month; kind other needs lines. To issue it (send-ready, counts as owed) tell the user the total and due date, get their yes, then call again with issue_invoice_id and confirmed=true. Only admins or the lead owner can issue.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        lead_id: { type: ["string", "null"] },
        kind: { type: ["string", "null"], enum: ["deposit", "balance", "care", "other", null] },
        care_plan_id: { type: ["string", "null"] },
        currency: { type: ["string", "null"], enum: [...INVOICE_CURRENCIES, null] },
        lines: {
          type: ["array", "null"],
          items: { type: "object", additionalProperties: false, properties: { description: { type: "string" }, quantity: { type: "integer" }, unit_price: { type: "integer" } }, required: ["description", "quantity", "unit_price"] },
        },
        due_on: { type: ["string", "null"], description: "YYYY-MM-DD; default 14 days." },
        notes: { type: ["string", "null"] },
        issue_invoice_id: { type: ["string", "null"], description: "Set to an existing draft's id to issue it (with confirmed=true) instead of creating." },
        confirmed: { type: "boolean", description: "Only for issuing: true after the user approved." },
      },
      required: ["lead_id", "kind", "care_plan_id", "currency", "lines", "due_on", "notes", "issue_invoice_id", "confirmed"],
    },
  },
  {
    name: "list_clients",
    description: "Clients (won leads) with active care plans, monthly price, renewal and founding-rate end dates, and this month's update usage.",
    input_schema: { type: "object", additionalProperties: false, properties: {}, required: [] },
  },
  {
    name: "get_client",
    description: "One client's care plans, this month's content updates and invoices.",
    input_schema: { type: "object", additionalProperties: false, properties: { client_id: { type: "string" } }, required: ["client_id"] },
  },
  {
    name: "log_content_update",
    description: "Log a content update request on a care plan. Allowed past the monthly allowance (it's then marked over allowance; tell the user).",
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        care_plan_id: { type: "string" },
        description: { type: "string" },
        requested_on: { type: ["string", "null"], description: "YYYY-MM-DD; default today." },
        done: { type: "boolean" },
      },
      required: ["care_plan_id", "description", "requested_on", "done"],
    },
  },
];

async function findLead(ctx: ToolCtx, id: string) {
  return prisma.lead.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    select: {
      id: true, company: true, stage: true, closedAt: true, lostReason: true, nextFollowUpOn: true, nextAction: true,
      contactName: true, phone: true, email: true, industry: true, source: true, value: true, notes: true,
    },
  });
}

// Records an assistant change so it can be undone. Dates are stored as
// ISO strings.
async function record(
  ctx: ToolCtx,
  kind: string,
  label: string,
  targetId: string,
  before: Record<string, unknown> = {},
  after: Record<string, unknown> = {},
): Promise<string> {
  const json = (o: Record<string, unknown>) =>
    JSON.parse(JSON.stringify(o, (_k, v) => (v instanceof Date ? v.toISOString() : v)));
  const a = await prisma.assistantAction.create({
    data: { workspaceId: ctx.workspaceId, userId: ctx.userId, kind, label, targetId, before: json(before), after: json(after) },
    select: { id: true },
  });
  return a.id;
}

const leadHref = (id: string) => `/crm/${id}`;
const proposalHref = (id: string) => `/crm/proposals/${id}`;
const agreementHref = (id: string) => `/crm/agreements/${id}`;

async function agreementSummary(workspaceId: string, id: string) {
  const a = await agreements.getAgreement(workspaceId, id);
  if (!a) return null;
  const parsed = parseClauses(a.clauses);
  const clauses = parsed.ok ? parsed.clauses : [];
  const values = (a.mergeValues ?? {}) as MergeValues;
  return {
    id: a.id,
    label: agreementLabel(a.number),
    status: a.status,
    lead: { id: a.lead.id, company: a.lead.company, stage: a.lead.stage },
    proposal: a.proposal ? proposalLabel(a.proposal.number, a.proposal.version) : null,
    template: `${a.templateName} v${a.templateVersion}`,
    effective_date: a.effectiveDate?.toISOString().slice(0, 10) ?? null,
    start_date: a.startDate?.toISOString().slice(0, 10) ?? null,
    signed_at: a.signedAt?.toISOString().slice(0, 10) ?? null,
    signed_note: a.signedNote,
    signed_copy_attached: Boolean(a.signedCopy?.complete),
    cancel_reason: a.cancelReason,
    missing_fields: unresolvedFields(clauses, values),
    values,
    clauses: clauses.map((c) => ({ id: c.id, heading: c.heading, locked: c.locked, text: resolveText(c.body, values) })),
    pdf: `/api/crm/agreements/${a.id}/pdf`,
  };
}

const PKG_SELECT = {
  id: true, name: true, description: true, price: true, unit: true, currency: true, billing: true,
  priceIsFrom: true, offerGroup: true, offerLimit: true, regularPrice: true, regularAfterMonths: true,
} as const;

function svcCtx(ctx: ToolCtx): proposals.Ctx {
  return { workspaceId: ctx.workspaceId, userId: ctx.userId, role: ctx.isAdmin ? "admin" : "member", by: "assistant" };
}

const sectionsInput = z.object(Object.fromEntries(SECTION_KEYS.map((k) => [k, z.string().max(6000).nullish()]))).partial();

function cleanSections(raw: Record<string, string | null | undefined> | null | undefined): Sections {
  const out: Sections = {};
  if (!raw) return out;
  for (const k of SECTION_KEYS) {
    const v = raw[k];
    if (typeof v === "string") out[k] = v.trim();
  }
  return out;
}

async function proposalSummary(workspaceId: string, id: string) {
  const p = await proposals.getProposal(workspaceId, id);
  if (!p) return null;
  const t = proposalTotals(p.items);
  return {
    id: p.id,
    label: proposalLabel(p.number, p.version),
    status: p.status,
    lead: { id: p.lead.id, company: p.lead.company, stage: p.lead.stage },
    currency: p.currency,
    valid_until: p.validUntil?.toISOString().slice(0, 10) ?? null,
    sent_at: p.sentAt?.toISOString().slice(0, 10) ?? null,
    decline_reason: p.declineReason,
    created_by: p.creator?.name ?? null,
    client_link: shareState(p) === "ok" ? `/p/${p.shareToken}` : `not shared (${shareState(p)})`,
    sections: p.sections,
    items: p.items.map((i) => ({
      item_id: i.id, name: i.name, billing: i.billing, quantity: i.quantity, unit_price: i.unitPrice,
      list_price_converted: Math.round(i.listPrice * i.rate), price_is_from: i.priceIsFrom, offer_group: i.offerGroup,
      adjust_reason: i.adjustReason, approval: i.approval,
    })),
    totals: { one_off: t.oneOff, monthly: t.monthly },
    pdf: `/api/crm/proposals/${p.id}/pdf`,
  };
}

const HANDLERS: Record<string, (ctx: ToolCtx, input: unknown) => Promise<ToolOutput>> = {
  async list_opportunities(ctx, raw) {
    const i = z.object({ status: z.enum(OPP_STATUSES).nullish() }).parse(raw ?? {});
    const rows = await opps.listOpportunities(ctx.workspaceId, i.status ?? undefined);
    return {
      result: rows.map((o) => ({
        id: o.id, title: o.title, kind: o.kind, status: o.status, owner: o.owner?.name ?? null, market: o.market,
        problem: o.problem, who_has_it: o.whoHasIt, how_to_serve: o.howToServe, pricing_model: o.pricingModel,
        evidence: o.evidence, answers: o.answers, service_package: o.package?.name ?? null, href: `/crm/opportunities/${o.id}`,
      })),
    };
  },
  async save_opportunity(ctx, raw) {
    const i = z.object({
      opportunity_id: z.string().nullish(),
      title: z.string(),
      kind: z.enum(OPP_KINDS),
      status: z.enum(OPP_STATUSES).nullish(),
      market: z.string().nullish(),
      problem: z.string().nullish(),
      who_has_it: z.string().nullish(),
      how_to_serve: z.string().nullish(),
      pricing_model: z.string().nullish(),
      evidence: z.array(z.string()).nullish(),
      answers: z.record(z.string(), z.string().nullable()).nullish(),
    }).parse(raw);
    const sctx = { workspaceId: ctx.workspaceId, userId: ctx.userId, role: ctx.isAdmin ? "admin" : "member" };
    let answers: Record<string, string> | undefined;
    if (i.answers) {
      const cur = i.opportunity_id ? await opps.getOpportunity(ctx.workspaceId, i.opportunity_id) : null;
      answers = { ...((cur?.answers as Record<string, string> | undefined) ?? {}) };
      for (const [k, v] of Object.entries(i.answers)) if (v !== null) answers[k] = v;
    }
    const r = await opps.saveOpportunity(sctx, i.opportunity_id ?? null, {
      title: i.title, kind: i.kind, status: i.opportunity_id ? i.status ?? undefined : undefined,
      market: i.market, problem: i.problem, whoHasIt: i.who_has_it, howToServe: i.how_to_serve, pricingModel: i.pricing_model,
      evidence: i.evidence ?? undefined, answers,
    });
    if (!r.ok) return { result: { error: r.error } };
    const href = `/crm/opportunities/${r.data.id}`;
    if (r.data.created) {
      const label = `Added opportunity: ${i.title}`;
      const undoId = await record(ctx, "opportunity_created", label, r.data.id);
      return { result: { ok: true, id: r.data.id }, actions: [{ label, href, undoId }] };
    }
    return { result: { ok: true, id: r.data.id }, actions: [{ label: `Updated opportunity: ${i.title}`, href }] };
  },
  async list_experiments(ctx) {
    const rows = await opps.listExperiments(ctx.workspaceId);
    return {
      result: rows.map((e) => ({
        id: e.id, name: e.name, hypothesis: e.hypothesis, segment: e.segment, channel: e.channel, method: e.method,
        started_on: e.startedOn?.toISOString().slice(0, 10) ?? null, ends_on: e.endsOn?.toISOString().slice(0, 10) ?? null,
        status: e.status, outcome: e.outcome, result_notes: e.resultNotes, leads: e.tally, href: `/crm/experiments/${e.id}`,
      })),
    };
  },
  async save_experiment(ctx, raw) {
    const i = z.object({
      experiment_id: z.string().nullish(),
      name: z.string(),
      hypothesis: z.string().nullish(),
      segment: z.string().nullish(),
      channel: z.enum(EXP_CHANNELS),
      method: z.string().nullish(),
      started_on: z.string().nullish(),
      ends_on: z.string().nullish(),
      status: z.enum(EXP_STATUSES),
      result_notes: z.string().nullish(),
      outcome: z.enum(EXP_OUTCOMES).nullish(),
      lead_ids: z.array(z.string()).nullish(),
    }).parse(raw);
    const sctx = { workspaceId: ctx.workspaceId, userId: ctx.userId, role: ctx.isAdmin ? "admin" : "member" };
    const r = await opps.saveExperiment(sctx, i.experiment_id ?? null, {
      name: i.name, hypothesis: i.hypothesis, segment: i.segment, channel: i.channel, method: i.method,
      startedOn: i.started_on, endsOn: i.ends_on, status: i.status, resultNotes: i.result_notes, outcome: i.outcome,
      leadIds: i.lead_ids ?? undefined,
    });
    if (!r.ok) return { result: { error: r.error } };
    const href = `/crm/experiments/${r.data.id}`;
    if (r.data.created) {
      const label = `Added experiment: ${i.name}`;
      const undoId = await record(ctx, "experiment_created", label, r.data.id);
      return { result: { ok: true, id: r.data.id }, actions: [{ label, href, undoId }] };
    }
    return { result: { ok: true, id: r.data.id }, actions: [{ label: `Updated experiment: ${i.name}`, href }] };
  },  async search_leads(ctx, raw) {
    const i = z
      .object({ query: nul(str(100)), stage: nul(z.string()), mine_only: nul(z.boolean()), follow_up_due: nul(z.boolean()) })
      .parse(raw);
    const now = new Date();
    const st = i.stage ?? "open";
    const q = blank(i.query);
    const leads = await prisma.lead.findMany({
      where: {
        workspaceId: ctx.workspaceId,
        ...(st === "all" ? {} : st === "open" ? { stage: { in: [...OPEN_STAGES] } } : { stage: st as never }),
        ...(i.mine_only ? { ownerId: ctx.userId } : {}),
        ...(i.follow_up_due ? { stage: { in: [...OPEN_STAGES] }, nextFollowUpOn: { lte: todayUtc(now) } } : {}),
        ...(q
          ? {
              OR: ["company", "contactName", "phone", "email", "industry"].map((f) => ({
                [f]: { contains: q, mode: "insensitive" as const },
              })),
            }
          : {}),
      },
      select: {
        id: true, company: true, stage: true, contactName: true, phone: true, industry: true, value: true,
        nextFollowUpOn: true, nextAction: true, updatedAt: true, owner: { select: { name: true } },
        qualification: { select: { score: true, recommendation: true } },
      },
      orderBy: [{ nextFollowUpOn: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
      take: 25,
    });
    return {
      result: leads.map((l) => ({
        id: l.id, company: l.company, stage: l.stage, contact: l.contactName, phone: l.phone, industry: l.industry,
        value: l.value, owner: l.owner?.name ?? null,
        next_follow_up: l.nextFollowUpOn?.toISOString().slice(0, 10) ?? null, next_action: l.nextAction,
        going_cold: l.stage !== "won" && l.stage !== "lost" && isStale(l.updatedAt, now),
        fit_score: l.qualification?.score ?? null, fit: l.qualification?.recommendation ?? null,
      })),
    };
  },

  async get_lead(ctx, raw) {
    const { lead_id } = z.object({ lead_id: z.string() }).parse(raw);
    const l = await prisma.lead.findFirst({
      where: { id: lead_id, workspaceId: ctx.workspaceId },
      include: {
        owner: { select: { name: true } },
        activity: { orderBy: { createdAt: "desc" }, take: 15, select: { kind: true, body: true, createdAt: true, payload: true, user: { select: { name: true } } } },
        quotes: { select: { number: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 5 },
        qualification: { select: { score: true, recommendation: true, reasons: true, scoredAt: true } },
      },
    });
    if (!l) return { result: { error: "Lead not found." } };
    const [people, paid] = await Promise.all([contactsSvc.listContacts(ctx.workspaceId, l.id), paymentsSvc.listPayments(ctx.workspaceId, l.id)]);
    return {
      result: {
        id: l.id, company: l.company, stage: l.stage, contact: l.contactName, phone: l.phone, email: l.email,
        industry: l.industry, source: l.source, value: l.value, owner: l.owner?.name ?? null, notes: l.notes,
        next_follow_up: l.nextFollowUpOn?.toISOString().slice(0, 10) ?? null, next_action: l.nextAction,
        lost_reason: l.lostReason, last_updated: l.updatedAt.toISOString().slice(0, 10),
        fit: l.qualification
          ? { score: l.qualification.score, recommendation: l.qualification.recommendation, reasons: storedReasons(l.qualification.reasons), scored: l.qualification.scoredAt.toISOString().slice(0, 10) }
          : null,
        quotes: l.quotes.map((q) => ({ number: q.number, status: q.status, date: q.createdAt.toISOString().slice(0, 10) })),
        contacts: people.map((c) => ({
          contact_id: c.id, name: c.name, role: c.role, phone: c.phone, email: c.email, primary: c.isPrimary,
          decision_maker: c.isDecisionMaker, influence: c.influence, notes: c.notes,
        })),
        payments: paid.slice(0, 20).map((p) => ({
          date: p.receivedOn.toISOString().slice(0, 10), amount: p.amount, currency: p.currency, method: p.method,
          reference: p.reference, note: p.note, recorded_by: p.recorder?.name ?? null,
        })),
        total_received: totalsByCurrency(paid),
        timeline: l.activity.map((a) => ({
          date: a.createdAt.toISOString().slice(0, 10), kind: a.kind, body: a.body, by: a.user?.name ?? null, details: a.payload,
        })),
      },
    };
  },

  async add_leads(ctx, raw) {
    const row = z.object({
      company: str(200).min(1), contact_name: nul(str(200)), phone: nul(str(50)), email: nul(str(200)),
      industry: nul(str(100)), source: nul(str(100)), value: nul(z.number().int().min(0).max(1_000_000_000)), notes: nul(str(2000)),
    });
    const { leads } = z.object({ leads: z.array(row).min(1).max(50) }).parse(raw);
    const existing = await prisma.lead.findMany({ where: { workspaceId: ctx.workspaceId }, select: { company: true }, take: 10000 });
    const seen = new Set(existing.map((e) => e.company.trim().toLowerCase()));
    const added: { id: string; company: string; undoId: string }[] = [];
    const skipped: string[] = [];
    for (const r of leads) {
      const key = r.company.trim().toLowerCase();
      if (seen.has(key)) { skipped.push(r.company); continue; }
      seen.add(key);
      const created = await prisma.$transaction(async (tx) => {
        const c = await tx.lead.create({
          data: {
            workspaceId: ctx.workspaceId, company: r.company.trim(), contactName: blank(r.contact_name), phone: blank(r.phone),
            email: blank(r.email), industry: blank(r.industry), source: blank(r.source), value: r.value, notes: blank(r.notes),
            ownerId: ctx.userId, createdBy: ctx.userId,
          },
          select: { id: true, company: true },
        });
        await tx.leadActivity.create({
          data: { leadId: c.id, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "created", body: "Added by the assistant.", payload: BY },
        });
        return c;
      });
      const undoId = await record(ctx, "lead_created", `Added ${created.company}`, created.id);
      added.push({ ...created, undoId });
    }
    return {
      result: { added: added.map((a) => ({ id: a.id, company: a.company })), skipped_already_in_crm: skipped },
      actions: added.slice(0, 15).map((a) => ({ label: `Added ${a.company}`, href: leadHref(a.id), undoId: a.undoId })),
    };
  },

  async update_lead(ctx, raw) {
    const i = z.object({
      lead_id: z.string(), contact_name: nul(str(200)), phone: nul(str(50)), email: nul(str(200)), industry: nul(str(100)),
      source: nul(str(100)), value: nul(z.number().int().min(0).max(1_000_000_000)), notes: nul(str(5000)),
    }).parse(raw);
    const lead = await findLead(ctx, i.lead_id);
    if (!lead) return { result: { error: "Lead not found." } };
    const data: Record<string, unknown> = {};
    if (i.contact_name !== null) data.contactName = blank(i.contact_name);
    if (i.phone !== null) data.phone = blank(i.phone);
    if (i.email !== null) data.email = blank(i.email);
    if (i.industry !== null) data.industry = blank(i.industry);
    if (i.source !== null) data.source = blank(i.source);
    if (i.value !== null) data.value = i.value;
    if (i.notes !== null) data.notes = blank(i.notes);
    if (Object.keys(data).length === 0) return { result: { ok: true, changed: [] } };
    const before = Object.fromEntries(Object.keys(data).map((k) => [k, (lead as Record<string, unknown>)[k]]));
    await prisma.$transaction([
      prisma.lead.update({ where: { id: lead.id }, data }),
      prisma.leadActivity.create({
        data: {
          leadId: lead.id, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "note",
          body: `Assistant updated: ${Object.keys(data).join(", ")}.`, payload: BY,
        },
      }),
    ]);
    const undoId = await record(ctx, "lead_updated", `Updated ${lead.company}`, lead.id, before, data);
    return { result: { ok: true, changed: Object.keys(data) }, actions: [{ label: `Updated ${lead.company}`, href: leadHref(lead.id), undoId }] };
  },

  async set_stage(ctx, raw) {
    const i = z.object({ lead_id: z.string(), stage, lost_reason: nul(str(500)) }).parse(raw);
    const lead = await findLead(ctx, i.lead_id);
    if (!lead) return { result: { error: "Lead not found." } };
    if (lead.stage === i.stage) return { result: { ok: true, unchanged: true } };
    const closing = i.stage === "won" || i.stage === "lost";
    await prisma.$transaction([
      prisma.lead.update({
        where: { id: lead.id, workspaceId: ctx.workspaceId },
        data: {
          stage: i.stage as never,
          closedAt: closing ? lead.closedAt ?? new Date() : null,
          lostReason: i.stage === "lost" ? blank(i.lost_reason) : null,
        },
      }),
      lockQualifiedAttribution(prisma, ctx.workspaceId, lead.id),
      prisma.leadActivity.create({
        data: {
          leadId: lead.id, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "stage_changed",
          body: i.stage === "lost" ? blank(i.lost_reason) : null, payload: { from: lead.stage, to: i.stage, ...BY },
        },
      }),
    ]);
    const undoId = await record(
      ctx, "stage_changed", `${lead.company} → ${i.stage}`, lead.id,
      { stage: lead.stage, closedAt: lead.closedAt, lostReason: lead.lostReason }, { stage: i.stage },
    );
    return { result: { ok: true, from: lead.stage, to: i.stage }, actions: [{ label: `${lead.company} → ${i.stage}`, href: leadHref(lead.id), undoId }] };
  },

  async log_activity(ctx, raw) {
    const i = z.object({ lead_id: z.string(), kind: z.enum(["note", "call", "whatsapp", "email", "meeting"]), body: str(2000).min(1) }).parse(raw);
    const lead = await findLead(ctx, i.lead_id);
    if (!lead) return { result: { error: "Lead not found." } };
    const [act] = await prisma.$transaction([
      prisma.leadActivity.create({
        data: { leadId: lead.id, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: i.kind, body: i.body, payload: BY },
        select: { id: true },
      }),
      prisma.lead.update({ where: { id: lead.id }, data: { updatedAt: new Date() } }),
    ]);
    const label = `Logged ${i.kind} on ${lead.company}`;
    const undoId = await record(ctx, "activity_logged", label, act.id);
    return { result: { ok: true }, actions: [{ label, href: leadHref(lead.id), undoId }] };
  },

  async set_follow_up(ctx, raw) {
    const i = z.object({ lead_id: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), next_action: nul(str(200)) }).parse(raw);
    const lead = await findLead(ctx, i.lead_id);
    if (!lead) return { result: { error: "Lead not found." } };
    const d = new Date(`${i.date}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime())) return { result: { error: "Invalid date." } };
    await prisma.$transaction([
      prisma.lead.update({
        where: { id: lead.id },
        data: { nextFollowUpOn: d, ...(i.next_action !== null ? { nextAction: blank(i.next_action) } : {}) },
      }),
      prisma.leadActivity.create({
        data: {
          leadId: lead.id, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "note",
          body: `Assistant set follow-up for ${i.date}${i.next_action ? `: ${i.next_action}` : ""}.`, payload: BY,
        },
      }),
    ]);
    const label = `Follow-up ${i.date} · ${lead.company}`;
    const undoId = await record(
      ctx, "follow_up_set", label, lead.id,
      { nextFollowUpOn: lead.nextFollowUpOn, nextAction: lead.nextAction },
      { nextFollowUpOn: d, ...(i.next_action !== null ? { nextAction: blank(i.next_action) } : {}) },
    );
    return { result: { ok: true }, actions: [{ label, href: leadHref(lead.id), undoId }] };
  },

  async pipeline_summary(ctx) {
    const now = new Date();
    const today = todayUtc(now);
    const [groups, mine, due, myDue, open] = await Promise.all([
      prisma.lead.groupBy({ by: ["stage"], where: { workspaceId: ctx.workspaceId }, _count: { _all: true }, _sum: { value: true } }),
      prisma.lead.groupBy({ by: ["stage"], where: { workspaceId: ctx.workspaceId, ownerId: ctx.userId }, _count: { _all: true } }),
      prisma.lead.count({ where: { workspaceId: ctx.workspaceId, stage: { in: [...OPEN_STAGES] }, nextFollowUpOn: { lte: today } } }),
      prisma.lead.count({ where: { workspaceId: ctx.workspaceId, ownerId: ctx.userId, stage: { in: [...OPEN_STAGES] }, nextFollowUpOn: { lte: today } } }),
      prisma.lead.findMany({ where: { workspaceId: ctx.workspaceId, stage: { in: [...OPEN_STAGES] } }, select: { updatedAt: true }, take: 5000 }),
    ]);
    return {
      result: {
        by_stage: Object.fromEntries(groups.map((g) => [g.stage, { count: g._count._all, value: g._sum.value ?? 0 }])),
        my_leads_by_stage: Object.fromEntries(mine.map((g) => [g.stage, g._count._all])),
        follow_ups_due: due,
        my_follow_ups_due: myDue,
        going_cold: open.filter((l) => isStale(l.updatedAt, now)).length,
      },
    };
  },

  async list_service_packages(ctx) {
    const p = await prisma.servicePackage.findMany({
      where: { workspaceId: ctx.workspaceId, archivedAt: null },
      select: PKG_SELECT,
      orderBy: { name: "asc" },
    });
    return { result: p };
  },

  async save_service_package(ctx, raw) {
    const i = z.object({
      package_id: nul(z.string()),
      name: str(120).min(1),
      description: nul(str(1000)),
      price: z.number().int().min(0).max(999_999_999),
      unit: nul(str(40)),
      currency: z.enum(["USD", "SLE", "EUR", "GBP"]).nullish(),
      billing: z.enum(["one_off", "monthly"]).nullish(),
      price_is_from: z.boolean().nullish(),
      offer_group: str(60).nullish(),
      offer_limit: z.number().int().min(1).max(9999).nullish(),
      regular_price: z.number().int().min(0).max(999_999_999).nullish(),
      regular_after_months: z.number().int().min(1).max(120).nullish(),
      confirmed: z.boolean(),
    }).parse(raw);
    if (!ctx.isAdmin) return { result: { error: "Only workspace admins can change service packages." } };
    if (!i.confirmed) return { result: { error: "Show the user the exact package and get their yes first, then call again with confirmed=true." } };
    const data: {
      name: string; description: string | null; price: number; unit: string | null;
      currency?: string; billing?: string; priceIsFrom?: boolean; offerGroup?: string | null; offerLimit?: number | null; regularPrice?: number | null; regularAfterMonths?: number | null;
    } = { name: i.name.trim(), description: blank(i.description), price: i.price, unit: blank(i.unit) };
    if (i.currency) data.currency = i.currency;
    if (i.billing) data.billing = i.billing;
    if (i.price_is_from != null) data.priceIsFrom = i.price_is_from;
    if (i.offer_group !== undefined && i.offer_group !== null) {
      data.offerGroup = blank(i.offer_group);
      if (!data.offerGroup) {
        data.offerLimit = null;
        data.regularPrice = null;
        data.regularAfterMonths = null;
      }
    }
    if (data.offerGroup) {
      if (i.offer_limit == null) return { result: { error: "An offer group needs offer_limit (number of slots)." } };
      data.offerLimit = i.offer_limit;
    }
    if (i.regular_price != null) data.regularPrice = i.regular_price;
    if (i.regular_after_months != null) data.regularAfterMonths = i.regular_after_months;
    if (i.package_id) {
      const before = await prisma.servicePackage.findFirst({
        where: { id: i.package_id, workspaceId: ctx.workspaceId },
        select: PKG_SELECT,
      });
      if (!before) return { result: { error: "Package not found. Use list_service_packages for ids." } };
      await prisma.servicePackage.update({ where: { id: before.id }, data });
      const label = `Updated package: ${data.name}`;
      const undoId = await record(ctx, "package_updated", label, before.id, before, data);
      return { result: { ok: true, id: before.id }, actions: [{ label, href: "/crm/packages", undoId }] };
    }
    const count = await prisma.servicePackage.count({ where: { workspaceId: ctx.workspaceId, archivedAt: null } });
    if (count >= 200) return { result: { error: "There are already 200 packages. Archive some first." } };
    const dup = await prisma.servicePackage.findFirst({
      where: { workspaceId: ctx.workspaceId, archivedAt: null, name: { equals: data.name, mode: "insensitive" } },
      select: { id: true },
    });
    if (dup) return { result: { error: `A package named "${data.name}" already exists (id ${dup.id}). Update it instead.` } };
    const created = await prisma.servicePackage.create({ data: { ...data, workspaceId: ctx.workspaceId }, select: { id: true } });
    const label = `Added package: ${data.name}`;
    const undoId = await record(ctx, "package_created", label, created.id);
    return { result: { ok: true, id: created.id }, actions: [{ label, href: "/crm/packages", undoId }] };
  },

  async list_proposals(ctx, raw) {
    const i = z.object({ lead_id: nul(z.string()) }).parse(raw);
    const ps = await proposals.listProposals(ctx.workspaceId, i.lead_id ?? undefined);
    return {
      result: ps.slice(0, 50).map((p) => {
        const t = proposalTotals(p.items);
        return {
          id: p.id, label: proposalLabel(p.number, p.version), status: p.status, company: p.lead.company, lead_id: p.leadId,
          currency: p.currency, one_off: t.oneOff, monthly: t.monthly,
          pending_approvals: p.items.filter((x) => x.approval === "pending").length,
          valid_until: p.validUntil?.toISOString().slice(0, 10) ?? null,
        };
      }),
    };
  },

  async get_proposal(ctx, raw) {
    const i = z.object({ proposal_id: z.string() }).parse(raw);
    const s = await proposalSummary(ctx.workspaceId, i.proposal_id);
    return { result: s ?? { error: "Proposal not found. Use list_proposals for ids." } };
  },

  async create_proposal_draft(ctx, raw) {
    const i = z.object({
      lead_id: z.string(),
      currency: z.enum(["USD", "SLE", "EUR", "GBP"]).nullish(),
      valid_days: z.number().int().min(1).max(365).nullish(),
      package_ids: z.array(z.string()).max(20),
      exchange_rate: z.number().positive().max(1e7).nullish(),
      sections: sectionsInput.nullish(),
    }).parse(raw);
    const sections = cleanSections(i.sections);
    const review = await reviewSalesDraft(ctx.workspaceId, Object.values(sections));
    if ("error" in review) return { result: review };
    if (review.problems.length) return { result: unsupportedSalesDraft(review.problems) };
    const c = svcCtx(ctx);
    const created = await proposals.createProposal(c, i.lead_id, { currency: i.currency ?? undefined, validDays: i.valid_days ?? undefined });
    if (!created.ok) return { result: { error: created.error } };
    const id = created.data.id;
    const problems: string[] = [];
    for (const pkg of i.package_ids) {
      const r = await proposals.addItem(c, id, pkg, i.exchange_rate ?? null);
      if (!r.ok) problems.push(`${pkg}: ${r.error}`);
    }
    if (Object.keys(sections).length) {
      const r = await proposals.updateProposal(c, id, { sections });
      if (!r.ok) problems.push(`sections: ${r.error}`);
    }
    const label = `Drafted proposal ${created.data.label}`;
    return {
      result: { ok: true, ...(await proposalSummary(ctx.workspaceId, id)), problems, brand: review.brand },
      actions: [{ label, href: proposalHref(id), undoId: created.data.undoId }],
    };
  },

  async update_proposal(ctx, raw) {
    const i = z.object({
      proposal_id: z.string(),
      sections: sectionsInput.nullish(),
      valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
      add_package_ids: z.array(z.string()).max(20).nullish(),
      exchange_rate: z.number().positive().max(1e7).nullish(),
      remove_item_ids: z.array(z.string()).max(50).nullish(),
      line_changes: z.array(z.object({
        item_id: z.string(),
        quantity: z.number().int().min(1).max(1000).nullish(),
        unit_price: z.number().int().min(0).max(999_999_999).nullish(),
        reason: str(500).nullish(),
      })).max(50).nullish(),
      confirmed: z.boolean(),
    }).parse(raw);
    const changes = i.line_changes ?? [];
    if (changes.some((l) => l.unit_price != null) && !i.confirmed) {
      return { result: { error: "Show the user each price change (line, old → new, reason) and get their yes first, then call again with confirmed=true." } };
    }
    const c = svcCtx(ctx);
    const current = await proposals.getProposal(ctx.workspaceId, i.proposal_id);
    if (!current) return { result: { error: "Proposal not found." } };
    if (current.status !== "draft") return { result: { error: "This proposal has been sent, so it's locked. The user can create a new version from the proposal screen." } };
    const actions: ToolAction[] = [];
    const problems: string[] = [];
    const lbl = proposalLabel(current.number, current.version);

    const sections = cleanSections(i.sections);
    const review = await reviewSalesDraft(ctx.workspaceId, Object.values(sections));
    if ("error" in review) return { result: review };
    if (review.problems.length) return { result: unsupportedSalesDraft(review.problems) };
    const patch: { sections?: Sections; validUntil?: string } = {};
    if (Object.keys(sections).length) patch.sections = { ...((current.sections ?? {}) as Sections), ...sections };
    if (i.valid_until) patch.validUntil = i.valid_until;
    if (patch.sections || patch.validUntil) {
      const r = await proposals.updateProposal(c, i.proposal_id, patch);
      if (!r.ok) problems.push(r.error);
      else if (r.data.undoId) actions.push({ label: `Updated ${lbl}`, href: proposalHref(i.proposal_id), undoId: r.data.undoId });
    }
    for (const pkg of i.add_package_ids ?? []) {
      const r = await proposals.addItem(c, i.proposal_id, pkg, i.exchange_rate ?? null);
      if (!r.ok) problems.push(`add ${pkg}: ${r.error}`);
      else actions.push({ label: `Added a package to ${lbl}`, href: proposalHref(i.proposal_id), undoId: r.data.undoId });
    }
    for (const l of changes) {
      const r = await proposals.updateItem(c, l.item_id, {
        ...(l.quantity != null ? { quantity: l.quantity } : {}),
        ...(l.unit_price != null ? { unitPrice: l.unit_price } : {}),
        reason: l.reason ?? null,
      });
      if (!r.ok) problems.push(`line ${l.item_id}: ${r.error}`);
      else {
        actions.push({ label: `Changed a line on ${lbl}${r.data.approval === "pending" ? " (needs admin approval)" : ""}`, href: proposalHref(i.proposal_id), undoId: r.data.undoId });
      }
    }
    for (const id of i.remove_item_ids ?? []) {
      const r = await proposals.removeItem(c, id);
      if (!r.ok) problems.push(`remove ${id}: ${r.error}`);
    }
    return {
      result: { ok: problems.length === 0, problems, proposal: await proposalSummary(ctx.workspaceId, i.proposal_id) },
      actions: actions.length ? actions.slice(0, 6) : [{ label: `Open ${lbl}`, href: proposalHref(i.proposal_id) }],
    };
  },

  async mark_proposal_status(ctx, raw) {
    const i = z.object({
      proposal_id: z.string(),
      status: z.enum(["sent", "accepted", "declined", "expired"]),
      reason: str(500).nullish(),
      mark_won: z.boolean().nullish(),
      confirmed: z.boolean(),
    }).parse(raw);
    if (!i.confirmed) return { result: { error: "Confirm with the user first (which proposal, new status, and the lead stage change), then call again with confirmed=true." } };
    if (i.status === "declined" && !(i.reason && i.reason.trim().length >= 3)) return { result: { error: "Ask the user why it was declined." } };
    const r = await proposals.setStatus(svcCtx(ctx), i.proposal_id, i.status, { reason: i.reason ?? null, markWon: Boolean(i.mark_won) });
    if (!r.ok) return { result: { error: r.error } };
    const s = await proposalSummary(ctx.workspaceId, i.proposal_id);
    const label = `Marked ${s?.label ?? "proposal"} ${i.status}${r.data.stage ? ` · lead moved to ${r.data.stage}` : ""}`;
    return {
      result: {
        ok: true, lead_stage: r.data.stage, offer_warnings: r.data.offerWarnings,
        note: i.status === "declined" ? "The lead was not moved to Lost. Ask the user if they want that." : undefined,
      },
      actions: [{ label, href: proposalHref(i.proposal_id), undoId: r.data.undoId }],
    };
  },

  async list_agreements(ctx, raw) {
    const i = z.object({ lead_id: nul(z.string()) }).parse(raw);
    const rows = await agreements.listAgreements(ctx.workspaceId, i.lead_id ?? undefined);
    return {
      result: rows.slice(0, 50).map((a) => ({
        id: a.id, label: agreementLabel(a.number), status: a.status, company: a.lead.company, lead_id: a.leadId,
        template: `${a.templateName} v${a.templateVersion}`, proposal: a.proposal ? proposalLabel(a.proposal.number, a.proposal.version) : null,
        effective_date: a.effectiveDate?.toISOString().slice(0, 10) ?? null, signed_copy_attached: Boolean(a.signedCopy?.complete),
      })),
    };
  },

  async get_agreement(ctx, raw) {
    const i = z.object({ agreement_id: z.string() }).parse(raw);
    const s = await agreementSummary(ctx.workspaceId, i.agreement_id);
    return { result: s ?? { error: "Agreement not found. Use list_agreements for ids." } };
  },

  async create_agreement_draft(ctx, raw) {
    const i = z.object({
      proposal_id: z.string(),
      template_id: z.string().nullish(),
      effective_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
    }).parse(raw);
    let templateId = i.template_id ?? null;
    if (!templateId) {
      const ts = await agreements.publishedTemplates(ctx.workspaceId);
      if (ts.length === 0) return { result: { error: "No published agreement template. An admin needs to publish one in Settings → Agreement templates." } };
      if (ts.length > 1) return { result: { error: "More than one template is published. Ask the user which one.", templates: ts } };
      templateId = ts[0].id;
    }
    const r = await agreements.createAgreement(svcCtx(ctx), i.proposal_id, templateId, { effectiveDate: i.effective_date ?? null });
    if (!r.ok) return { result: { error: r.error } };
    return {
      result: { ok: true, ...(await agreementSummary(ctx.workspaceId, r.data.id)), note: r.data.missing.length ? "Ask the user for the missing fields before it can be sent." : undefined },
      actions: [{ label: `Drafted agreement ${r.data.label}`, href: agreementHref(r.data.id), undoId: r.data.undoId }],
    };
  },

  async update_agreement(ctx, raw) {
    const i = z.object({
      agreement_id: z.string(),
      clauses: z.array(z.object({ id: z.string(), body: z.string().max(8000) })).max(60).nullish(),
      values: z.record(z.string(), z.string().max(2000).nullable()).nullish(),
      effective_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
    }).parse(raw);
    const r = await agreements.updateAgreement(svcCtx(ctx), i.agreement_id, {
      ...(i.clauses?.length ? { clauses: i.clauses } : {}),
      ...(i.values && Object.keys(i.values).length ? { values: i.values } : {}),
      ...(i.effective_date ? { effectiveDate: i.effective_date } : {}),
      ...(i.start_date ? { startDate: i.start_date } : {}),
    });
    if (!r.ok) return { result: { error: r.error } };
    const s = await agreementSummary(ctx.workspaceId, i.agreement_id);
    return {
      result: { ok: true, agreement: s },
      actions: [r.data.undoId ? { label: `Updated ${s?.label ?? "agreement"}`, href: agreementHref(i.agreement_id), undoId: r.data.undoId } : { label: `Open ${s?.label ?? "agreement"}`, href: agreementHref(i.agreement_id) }],
    };
  },

  async mark_agreement_status(ctx, raw) {
    const i = z.object({
      agreement_id: z.string(),
      status: z.enum(["sent", "signed", "cancelled"]),
      reason: str(500).nullish(),
      note: str(480).nullish(),
      mark_won: z.boolean().nullish(),
      confirmed: z.boolean(),
    }).parse(raw);
    if (!i.confirmed) return { result: { error: "Confirm with the user first (which agreement and the new status; for signed, that there's no copy to upload), then call again with confirmed=true." } };
    if (i.status === "cancelled" && !(i.reason && i.reason.trim().length >= 3)) return { result: { error: "Ask the user why it was cancelled." } };
    const current = await agreements.getAgreement(ctx.workspaceId, i.agreement_id);
    if (!current) return { result: { error: "Agreement not found." } };
    const hasCopy = Boolean(current.signedCopy?.complete);
    if (i.status === "signed" && !hasCopy && !(i.note && i.note.trim().length >= 3)) {
      return { result: { error: "Signed agreements need the signed copy: ask the user to upload it on the agreement screen. If it was signed on paper with no copy, get a note on where the paper copy is." } };
    }
    const r = await agreements.setAgreementStatus(svcCtx(ctx), i.agreement_id, i.status, {
      reason: i.reason ?? null, noCopy: i.status === "signed" && !hasCopy, note: i.note ?? null, markWon: Boolean(i.mark_won),
    });
    if (!r.ok) return { result: { error: r.error } };
    const label = `Marked ${agreementLabel(current.number)} ${i.status}${r.data.stage ? " · lead moved to Won" : ""}`;
    return {
      result: { ok: true, lead_stage: r.data.stage, note: i.status === "signed" && !r.data.stage && current.lead.stage !== "won" ? "Ask if they want the lead moved to Won." : undefined },
      actions: [{ label, href: agreementHref(i.agreement_id), undoId: r.data.undoId }],
    };
  },

  async save_lead_brief(ctx, raw) {
    const i = z.object({ lead_id: z.string(), brief: str(4000).min(1) }).parse(raw);
    const lead = await findLead(ctx, i.lead_id);
    if (!lead) return { result: { error: "Lead not found." } };
    const act = await prisma.leadActivity.create({
      data: {
        leadId: lead.id, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "note",
        body: `Research brief

${i.brief}`, payload: { ...BY, type: "brief" },
      },
      select: { id: true },
    });
    const label = `Saved research brief on ${lead.company}`;
    const undoId = await record(ctx, "activity_logged", label, act.id);
    return { result: { ok: true }, actions: [{ label, href: leadHref(lead.id), undoId }] };
  },

  async score_lead(ctx, raw) {
    const { lead_id } = z.object({ lead_id: z.string() }).parse(raw);
    // Runs inside the assistant's own 52s budget: no web research, short limit.
    const res = await scoreLead(ctx, lead_id, { research: false, budgetMs: 28_000 });
    if (!res.ok) return { result: { error: res.error } };
    const lead = await findLead(ctx, lead_id);
    return {
      result: { score: res.data.score, recommendation: res.data.recommendation, reasons: res.data.reasons },
      actions: [{ label: `Fit ${res.data.score}/100 · ${lead?.company ?? "lead"}`, href: leadHref(lead_id) }],
    };
  },

  async coach_deal(ctx, raw) {
    const i = z.object({ lead_id: z.string(), situation: nul(str(2000)) }).parse(raw);
    const res = await coachDeal(ctx, i.lead_id, i.situation ?? "", 28_000);
    if (!res.ok) return { result: { error: res.error } };
    const a = res.data;
    return {
      result: {
        meaning: a.meaning, response: a.response, method: METHOD_LABEL[a.method], method_why: a.methodWhy,
        next_step: a.nextStep, follow_up_on: a.followUpOn, whatsapp_draft: a.whatsapp,
        note: "Nothing saved or sent. Offer set_follow_up for the date and prepare_whatsapp for the draft.",
      },
    };
  },

  async prepare_whatsapp(ctx, raw) {
    const i = z.object({ lead_id: z.string(), message: str(3000).min(1) }).parse(raw);
    const lead = await prisma.lead.findFirst({
      where: { id: i.lead_id, workspaceId: ctx.workspaceId },
      select: { id: true, company: true, phone: true },
    });
    if (!lead) return { result: { error: "Lead not found." } };
    const review = await reviewSalesDraft(ctx.workspaceId, [i.message]);
    if ("error" in review) return { result: review };
    if (review.problems.length) return { result: unsupportedSalesDraft(review.problems) };
    const base = lead.phone ? whatsappChatUrl(lead.phone) : null;
    const href = `${base ?? "https://wa.me/"}?text=${encodeURIComponent(i.message)}`;
    return {
      result: { ok: true, brand: review.brand, has_phone: Boolean(base), note: base ? "Button ready." : "No phone on this lead: WhatsApp will ask the user to pick the contact." },
      actions: [{ label: `Open in WhatsApp · ${lead.company}`, href, kind: "whatsapp", leadId: lead.id, text: i.message }],
    };
  },

  async list_company_facts(ctx) {
    const facts = await prisma.companyFact.findMany({
      where: { workspaceId: ctx.workspaceId },
      select: { id: true, category: true, title: true, body: true, reviewBy: true },
      orderBy: { createdAt: "asc" },
    });
    return {
      result: facts.map((f) => ({
        id: f.id, category: f.category, title: f.title, body: f.body,
        reference: knowledgeEntryHref(f.id),
        review_by: f.reviewBy?.toISOString().slice(0, 10) ?? null, needs_review: isFactStale(f.reviewBy),
      })),
    };
  },

  async save_company_fact(ctx, raw) {
    if (!ctx.isAdmin) return { result: { error: "Only workspace admins can change Company facts. Ask an admin." } };
    const i = z.object({
      fact_id: nul(z.string()), category: z.enum(FACT_CATEGORY_KEYS), title: str(120).min(1), body: str(4000).min(1), confirmed: z.boolean(),
    }).parse(raw);
    if (!i.confirmed) return { result: { error: "Show the user the exact change and get their yes first, then call again with confirmed=true." } };
    const days = categoryInfo(i.category).reviewDays;
    const reviewBy = days ? new Date(Date.now() + days * 24 * 60 * 60 * 1000) : null;
    const data = { category: i.category, title: i.title, body: i.body, reviewBy, updatedById: ctx.userId };
    if (i.fact_id) {
      const old = await prisma.companyFact.findFirst({
        where: { id: i.fact_id, workspaceId: ctx.workspaceId },
        select: { id: true, category: true, title: true, body: true, reviewBy: true, updatedById: true },
      });
      if (!old) return { result: { error: "Fact not found." } };
      await prisma.companyFact.update({ where: { id: old.id }, data });
      const label = `Updated fact: ${i.title}`;
      const undoId = await record(ctx, "fact_updated", label, old.id,
        { category: old.category, title: old.title, body: old.body, reviewBy: old.reviewBy, updatedById: old.updatedById }, data);
      return { result: { ok: true }, actions: [{ label, href: "/settings/company-facts", undoId }] };
    }
    const count = await prisma.companyFact.count({ where: { workspaceId: ctx.workspaceId } });
    if (count >= 300) return { result: { error: "The 300-fact limit is reached." } };
    const f = await prisma.companyFact.create({ data: { ...data, workspaceId: ctx.workspaceId }, select: { id: true } });
    const label = `Added fact: ${i.title}`;
    const undoId = await record(ctx, "fact_created", label, f.id);
    return { result: { ok: true, id: f.id }, actions: [{ label, href: "/settings/company-facts", undoId }] };
  },
  async save_contact(ctx, raw) {
    const i = z.object({
      lead_id: z.string(), contact_id: nul(z.string()), name: str(200).min(1), role: nul(str(120)), phone: nul(str(50)),
      email: nul(str(200)), is_decision_maker: z.boolean(), influence: nul(z.enum(INFLUENCE)), notes: nul(str(2000)), make_primary: z.boolean(),
    }).parse(raw);
    const r = await contactsSvc.saveContact(svcCtx(ctx), i.lead_id, i.contact_id, {
      name: i.name, role: i.role, phone: i.phone, email: i.email, isDecisionMaker: i.is_decision_maker, influence: i.influence, notes: i.notes,
    }, { makePrimary: i.make_primary });
    if (!r.ok) return { result: { error: r.error } };
    const label = `${i.contact_id ? "Updated" : "Added"} ${i.name}`;
    return { result: { ok: true, contact_id: r.data.id }, actions: [{ label, href: leadHref(i.lead_id), undoId: r.data.undoId }] };
  },

  async record_payment(ctx, raw) {
    const i = z.object({
      lead_id: z.string(), amount: z.number().int().positive(), currency: z.enum(PAYMENT_CURRENCIES), received_on: z.string(),
      method: z.enum(PAYMENT_METHODS), reference: nul(str(120)), note: nul(str(1000)), proposal_id: nul(z.string()), agreement_id: nul(z.string()),
      invoice_id: nul(z.string()).default(null), confirmed: z.boolean(),
    }).parse(raw);
    if (!i.confirmed) return { result: { error: "Tell the user the amount, currency, date received and method, get their yes, then call again with confirmed=true." } };
    const r = await paymentsSvc.recordPayment(svcCtx(ctx), i.lead_id, {
      amount: i.amount, currency: i.currency, receivedOn: i.received_on, method: i.method, reference: i.reference, note: i.note,
      proposalId: i.proposal_id, agreementId: i.agreement_id, invoiceId: i.invoice_id,
    });
    if (!r.ok) return { result: { error: r.error } };
    return { result: { ok: true, recorded: r.data.text }, actions: [{ label: r.data.text.replace(/\.$/, ""), href: leadHref(i.lead_id), undoId: r.data.undoId }] };
  },

  async list_invoices(ctx, raw) {
    const i = z.object({ lead_id: nul(z.string()), only_open: z.boolean() }).parse(raw);
    const rows = i.only_open ? await invoicesSvc.openInvoices(ctx.workspaceId) : await invoicesSvc.listInvoices(ctx.workspaceId, { leadId: i.lead_id ?? undefined, take: 50 });
    return {
      result: rows
        .filter((r) => !i.lead_id || r.leadId === i.lead_id)
        .slice(0, 50)
        .map((r) => ({
          id: r.id, number: invoiceLabel(r.number), lead_id: r.leadId, company: r.lead.company, kind: r.kind, currency: r.currency,
          total: r.total, paid: r.paid, balance: r.balance, state: PAY_STATE_LABEL[r.state], due_on: r.dueOn.toISOString().slice(0, 10), href: `/crm/invoices/${r.id}`,
        })),
    };
  },

  async create_invoice(ctx, raw) {
    const i = z.object({
      lead_id: nul(z.string()), kind: nul(z.enum(["deposit", "balance", "care", "other"])), care_plan_id: nul(z.string()),
      currency: nul(z.enum(INVOICE_CURRENCIES)), due_on: nul(z.string()), notes: nul(str(2000)), issue_invoice_id: nul(z.string()), confirmed: z.boolean(),
      lines: nul(z.array(z.object({ description: str(300), quantity: z.number().int().positive(), unit_price: z.number().int().nonnegative() })).max(50)),
    }).parse(raw);
    const c = svcCtx(ctx);
    if (i.issue_invoice_id) {
      if (!i.confirmed) return { result: { error: "Tell the user the invoice number, total and due date, get their yes, then call again with confirmed=true." } };
      const r = await invoicesSvc.setInvoiceStatus(c, i.issue_invoice_id, "issued");
      if (!r.ok) return { result: { error: r.error } };
      return { result: { ok: true, issued: i.issue_invoice_id }, actions: [{ label: "Issued invoice", href: `/crm/invoices/${i.issue_invoice_id}` }] };
    }
    let r;
    if (i.kind === "care") {
      if (!i.care_plan_id) return { result: { error: "care_plan_id is needed for a care invoice." } };
      r = await invoicesSvc.createCareInvoice(c, i.care_plan_id);
    } else if (!i.lead_id || !i.kind) {
      return { result: { error: "lead_id and kind are needed." } };
    } else if (i.kind === "deposit" || i.kind === "balance") {
      r = await invoicesSvc.createFromDeal(c, i.lead_id, i.kind);
    } else {
      if (!i.lines?.length) return { result: { error: "Give at least one line." } };
      r = await invoicesSvc.createInvoice(c, {
        leadId: i.lead_id, kind: "other", currency: i.currency ?? (await workspaceCurrency(ctx.workspaceId)), dueOn: i.due_on, notes: i.notes,
        lines: i.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unit_price })),
      });
    }
    if (!r.ok) return { result: { error: r.error } };
    const inv = await invoicesSvc.getInvoice(ctx.workspaceId, r.data.id);
    return {
      result: { ok: true, id: r.data.id, number: r.data.label, status: "draft", currency: inv?.currency, total: inv?.total, due_on: inv?.dueOn.toISOString().slice(0, 10) },
      actions: [{ label: `Drafted ${r.data.label}`, href: `/crm/invoices/${r.data.id}`, undoId: r.data.undoId }],
    };
  },

  async list_clients(ctx) {
    const today = todayUtc();
    const rows = await clientsSvc.listClients(ctx.workspaceId);
    return {
      result: rows.map((c) => ({
        id: c.id, lead_id: c.lead.id, company: c.lead.company, status: c.status, href: `/crm/clients/${c.id}`,
        care_plans: c.carePlans.map((p) => ({
          id: p.id, name: p.name, status: p.status, currency: p.currency, price_now: priceOn(p, today), renews_on: p.renewsOn.toISOString().slice(0, 10),
          founding_ends_on: p.foundingRate && p.foundingEndsOn ? p.foundingEndsOn.toISOString().slice(0, 10) : null, regular_price: p.regularPrice,
          updates_this_month: monthlyUsage(p.requests, p.updatesPerMonth, today),
        })),
      })),
    };
  },

  async get_client(ctx, raw) {
    const i = z.object({ client_id: z.string() }).parse(raw);
    const c = await clientsSvc.getClient(ctx.workspaceId, i.client_id);
    if (!c) return { result: { error: "Client not found." } };
    const today = todayUtc();
    const invoices = await invoicesSvc.listInvoices(ctx.workspaceId, { clientId: c.id, take: 24 });
    return {
      result: {
        id: c.id, company: c.lead.company, lead_id: c.lead.id, status: c.status, started_on: c.startedOn.toISOString().slice(0, 10), notes: c.notes,
        care_plans: c.carePlans.map((p) => ({
          id: p.id, name: p.name, status: p.status, currency: p.currency, monthly_price: p.monthlyPrice, price_now: priceOn(p, today),
          renews_on: p.renewsOn.toISOString().slice(0, 10), founding_rate: p.foundingRate,
          founding_ends_on: p.foundingEndsOn?.toISOString().slice(0, 10) ?? null, regular_price: p.regularPrice,
          usage: monthlyUsage(p.requests, p.updatesPerMonth, today),
          recent_updates: p.requests.slice(0, 10).map((r) => ({ on: r.requestedOn.toISOString().slice(0, 10), description: r.description, status: r.status })),
        })),
        invoices: invoices.map((r) => ({ id: r.id, number: invoiceLabel(r.number), total: r.total, balance: r.balance, state: PAY_STATE_LABEL[r.state] })),
      },
    };
  },

  async log_content_update(ctx, raw) {
    const i = z.object({ care_plan_id: z.string(), description: str(1000), requested_on: nul(z.string()), done: z.boolean() }).parse(raw);
    const r = await clientsSvc.logContentUpdate(svcCtx(ctx), i.care_plan_id, { description: i.description, requestedOn: i.requested_on, done: i.done });
    if (!r.ok) return { result: { error: r.error } };
    return {
      result: { ok: true, used: r.data.used, allowance: r.data.allowance, over_allowance: r.data.over },
      actions: [{ label: `Logged update (${r.data.used} of ${r.data.allowance} this month)`, href: `/crm/clients/${r.data.clientId}`, undoId: r.data.undoId }],
    };
  },

  async revenue_report(ctx, raw) {
    const i = z.object({ period: z.enum(["month", "quarter", "all"]), mine_only: z.boolean().default(false) }).parse(raw);
    return { result: await computeInsights(ctx.workspaceId, i.period, i.mine_only ? ctx.userId : undefined) };
  },

  read_our_website: async (_ctx, input) => {
    const i = z.object({ path: z.string().max(300) }).parse(input);
    const site = new URL(process.env.COMPANY_WEBSITE || "https://tabempa.com");
    let path = i.path.trim();
    try {
      // Accept a full URL only if it's on our own site.
      if (/^https?:/i.test(path)) {
        const u = new URL(path);
        if (u.hostname.replace(/^www\./, "") !== site.hostname.replace(/^www\./, "")) {
          return { result: { error: "That isn't our website. Use web search/fetch for other sites." } };
        }
        path = u.pathname + u.search;
      }
    } catch {
      return { result: { error: "Invalid path." } };
    }
    if (!path.startsWith("/")) path = "/" + path;
    const url = new URL(path, site);
    if (url.hostname !== site.hostname) return { result: { error: "Invalid path." } };

    let res: Response;
    try {
      res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(10_000), headers: { "User-Agent": "PacekeepAssistant/1.0" } });
    } catch {
      return { result: { error: "Our website didn't respond. Try again shortly." } };
    }
    if (new URL(res.url).hostname.replace(/^www\./, "") !== site.hostname.replace(/^www\./, "")) {
      return { result: { error: "That page redirects off our site." } };
    }
    if (!res.ok) return { result: { error: `Page not found (${res.status}). Read "/" to see which pages exist.` } };
    const html = (await res.text()).slice(0, 600_000);

    const links = new Set<string>();
    for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
      try {
        const u = new URL(m[1], url);
        if (u.hostname.replace(/^www\./, "") === site.hostname.replace(/^www\./, "") && !/\.(png|jpe?g|svg|webp|ico|css|js|xml|pdf)$/i.test(u.pathname)) {
          links.add(u.pathname);
        }
      } catch {
        /* skip */
      }
    }
    const text = html
      .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|div|li|h[1-6]|section|br|tr)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/[ \t]+/g, " ")
      .replace(/\s*\n\s*/g, "\n")
      .trim()
      .slice(0, 20_000);
    return { result: { url: url.toString(), text, pages_on_our_site: [...links].slice(0, 80) } };
  },
};

// Read tools carry a "check before you answer" hint (lib/assistant/accuracy.ts).
export const TOOL_DEFS: Anthropic.Tool[] = RAW_TOOL_DEFS.map(withVerifyHint);

export async function runTool(name: string, input: unknown, ctx: ToolCtx): Promise<ToolOutput & { isError?: boolean }> {
  const h = HANDLERS[name];
  if (!h) return { result: failedToolResult(`Unknown tool ${name}`), isError: true };
  try {
    return await h(ctx, input);
  } catch (e) {
    const msg = e instanceof z.ZodError ? `Invalid input: ${e.issues[0]?.message ?? "check the fields"}` : "The action failed. Try again.";
    return { result: failedToolResult(msg), isError: true };
  }
}
