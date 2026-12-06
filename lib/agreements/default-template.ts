import type { Clause } from "@/lib/agreements/logic";

// Built-in starting point, derived from the Tabempa Phase 1 service
// agreement master template. It is only used when an admin presses
// "Start from the Tabempa Phase 1 template": that copies it into a new
// DRAFT template the admin can edit and publish. Client details, prices and
// company details are merge fields, never hard-coded.

export const TABEMPA_PHASE1_TEMPLATE: { name: string; clauses: Clause[] } = {
  name: "Service Agreement - Phase 1 Digital Foundation & WhatsApp Business",
  clauses: [
    {
      id: "parties",
      heading: "Parties",
      locked: true,
      body:
        "This Agreement ({{agreement.number}}) is made on {{agreement.date}} between:\n" +
        "Service Provider: {{company.legal_name}} (Reg. No. {{company.reg_no}}), {{company.address}}. Email: {{company.email}} | Tel: {{company.phone}} (\"Provider\"); and\n" +
        "Client: {{client.company}}, {{client.address}}. Authorized signatory: {{client.signatory}} (\"Client\").",
    },
    {
      id: "scope",
      heading: "Scope of Work (Phase 1)",
      locked: false,
      body:
        "Provider agrees to deliver the following Phase 1 deliverables for Client, as set out in accepted proposal {{proposal.number}}:\n" +
        "{{proposal.items}}\n" +
        "Website Launch: production deployment of a mobile-first hospitality website showcasing Client's core offerings (rooms, events, dining, amenities, gallery and directions), populated with Client-approved rates, menus, hours and photography.\n" +
        "Domain & Business Email: registration of {{client.domain}} in Client's legal name (subject to availability) and configuration of branded business email.\n" +
        "WhatsApp Business Setup: structured WhatsApp enquiry slips integrated into the website, and WhatsApp Business Profile setup (greeting/away auto-replies and staff quick replies).\n" +
        "Local & Diaspora Visibility: approved USD and Leone currency display, Google Business Profile setup assistance, and Facebook/TikTok bio link integration.\n" +
        "Future Phases Excluded: live room availability engines, online payment gateways, QR-code ticketing, AI concierge, front-desk check-in logs and remote owner dashboards (Phases 2 & 3), and any broader operations or management systems, are excluded from this Agreement and will be governed by separate written agreements.",
    },
    {
      id: "fees",
      heading: "Fees, Payment Terms & Third-Party Costs",
      locked: false,
      body:
        "Phase 1 Setup Fee: {{proposal.currency}} {{proposal.total_one_off}}, payable as a 50% kickoff deposit ({{proposal.currency}} {{proposal.deposit}}) on signing and a 50% final balance ({{proposal.currency}} {{proposal.balance}}) before public launch, or 100% upfront if Client chooses.\n" +
        "Monthly Care Plan: {{proposal.currency}} {{proposal.monthly}} per month, held for 12 months from public launch, billed monthly in advance starting 30 days after public launch. Covers cloud hosting, SSL security, backups, uptime monitoring, domain-renewal coordination, Google Business Profile upkeep, and up to four (4) minor content updates per month (approved rate changes, menus, photos or event flyers).\n" +
        "Rate Review & Late Payment: after the initial 12-month period, Provider may review the Care Plan rate with 30 days' written notice. If a Care Plan invoice is unpaid more than 14 days after its due date, Provider may pause content updates while keeping the website online. If unpaid beyond 30 days, Provider may suspend hosting on 7 days' written notice.\n" +
        "Payment Methods: all fees are payable in USD by bank transfer, Zelle or card, or the Sierra Leone Leone (SLE) equivalent at the mutually agreed exchange rate on the payment date.\n" +
        "Third-Party Costs: annual domain registration/renewal fees, paid business email subscriptions, paid advertising and any other paid third-party tools are not included in the Care Plan. They are billed directly to Client or passed through at exact cost with Client's prior written approval.",
    },
    {
      id: "timeline",
      heading: "Timeline, Revisions & Acceptance",
      locked: false,
      body:
        "Work starts on {{agreement.start_date}}. Target public launch is fourteen (14) calendar days from Provider's receipt of: (a) this signed Agreement, (b) the kickoff payment, and (c) all required Client inputs (confirmed rates, menus, hall capacities, operating hours and approved photos). Delays in Client inputs or third-party reviews (such as Google verification) will adjust the launch date accordingly.\n" +
        "Before public launch, Client is entitled to two (2) consolidated rounds of revisions during the owner review. Client's written approval to launch, or public deployment of the website with Client's authorization, is formal acceptance of Phase 1.",
    },
    {
      id: "ownership",
      heading: "Ownership, Code & Handover",
      locked: true,
      body:
        "Client Assets & Domain: Client keeps 100% ownership of its domain (with full registrar access provided to Client) and of all logos, photos, text and brand assets supplied by Client.\n" +
        "Website Files & Provider Tools: on full payment of all Phase 1 fees, if Client later ends the Care Plan and wishes to move hosting, Provider will deliver a complete copy of the website files to Client. Provider keeps ownership of its underlying reusable code libraries, templates, frameworks and engineering methods.",
    },
    {
      id: "content",
      heading: "Client Content & Third-Party Platforms",
      locked: true,
      body:
        "Client Content Warranty: Client confirms it holds all necessary rights and permissions to the photos, logos and information supplied to Provider, and is responsible for approving all final visuals, including any AI-enhanced images, before launch.\n" +
        "No Third-Party Guarantees: Google Business Profile verification, Google Search indexing and rankings, and WhatsApp Business feature availability are controlled solely by Google and Meta. Provider supplies setup assistance and technical best practice, but does not guarantee third-party approval timelines or search rankings.",
    },
    {
      id: "termination",
      heading: "Termination, Cancellation & Refunds",
      locked: true,
      body:
        "Cancellation by Client during the build: if Client cancels Phase 1 after work has started, the kickoff deposit (and any fees covering work completed to date) is non-refundable.\n" +
        "Failure to Deliver by Provider: if Provider fails to deliver Phase 1 without reasonable cause or Client-caused delay, Provider will refund the unused portion of fees paid.\n" +
        "Care Plan Cancellation: either party may cancel the Monthly Care Plan with thirty (30) days' written notice to the other party.",
    },
    {
      id: "confidentiality",
      heading: "Confidentiality, Data Handling & Case Study",
      locked: true,
      body:
        "Confidentiality & Guest Data: website enquiry slips contain guests' personal details. Provider will handle all Client business records and guest enquiry data strictly to deliver and support the contracted services, and will keep non-public business information confidential.\n" +
        "Case Study (if applicable): where Founding Partner or discounted pricing applies, Client agrees to collaborate on a post-launch case study, subject to Client's prior written approval before any public use of Client's name, screenshots or results.",
    },
    {
      id: "liability",
      heading: "Limitation of Liability & Governing Law",
      locked: true,
      body:
        "Provider's total aggregate liability arising out of or relating to this Agreement shall not exceed the total fees actually paid by Client to Provider during the twelve (12) months immediately before the claim. This Agreement is governed by the laws of the Republic of Sierra Leone. Any dispute shall first be addressed through good-faith executive discussion, then mediation, before court proceedings are started.",
    },
  ],
};
