// Guide knowledge: Sales CRM basics.

export const SALES: Record<string, string> = {
  pipeline: `# The pipeline
Open it from Today → Sales CRM, or the Pipeline tab. The screen is called "Sales".

A lead is one business we want to sell to. Every lead is at one stage:
Prospect → Contacted → Meeting → Proposal sent → Negotiation → Won (or Lost).

On the Sales screen:
- A row of tools at the top: Quick add, Insights, Find prospects, Clients, Opportunities, Experiments, Import CSV, Export CSV, Service packages.
- Numbers for the pipeline, and a bar per stage. Tap a stage to see only those leads.
- Filters: Mine, Open, each stage, All, and "Sort by fit" (best-fit leads first, using the AI fit score).
- A "due" filter for follow-ups that are due.
- Search: type a company name; results update as you type.
- The list: tap a lead to open it.

The green "Ask" button (bottom right) opens the sales assistant.`,

  "adding-leads": `# Adding leads
Three ways:
- One lead: Sales → "Add lead" (top right). Fill in company, contact, phone, email, industry, source, owner and notes. Only the company name is required.
- Many leads fast: Sales → Quick add (also "+ Leads" on Today). It works like a spreadsheet: type a row, Enter for the next, Tab between cells, or paste rows straight from Excel, Google Sheets or WhatsApp. Duplicates are skipped.
- From a file: Sales → Import CSV. Choose a .csv (in Excel or Google Sheets: File → Download → CSV), then match your columns (Company, Contact, Phone, Email, Industry...). Rows without a company name are skipped.
Export CSV downloads the whole list.

The AI can add leads too: ask "Add these prospects: ..." or use Find prospects. It checks for duplicates first and never invents contact details.

Tip: always fill in where the lead came from (source). Insights uses it to show which sources win.`,

  "website-enquiries": `# Website enquiries
When someone fills in the contact form on our website, it arrives in Sales as a new lead within seconds:
- Source "Website", stage Prospect, owned by the default owner an admin chose (or unassigned).
- The full message (name, email, organisation, topic) is on the lead's timeline.
- The owner (or, if nobody is set, every admin) gets a notification: "New website enquiry: Company — topic".
- If the same email or company is already an open lead, no new lead is made: the enquiry is added to that lead's timeline and its owner is told.

Consultation bookings made with the website's "Book a Consultation" button also arrive as leads once an admin connects Cal.com in Settings → Integrations; those move to Meeting with the follow-up set to the meeting date.

What to do when one arrives (they came to us, so they're warm):
1. Reply fast, the same day, ideally within the hour. Call or WhatsApp, and log the touchpoint.
2. Qualify: what do they need, by when, budget, who decides. Add them under People.
3. Check the fit score and press "Research this lead" before you pitch.
4. Move the stage (Contacted, Meeting...) and set the next follow-up.

Admins set it up in Settings → Integrations (see Settings for admins).`,

  "lead-page": `# Working a lead
Tap a lead to open its page. This is where most of the work happens.

- Top: company, contact and stage, with Edit lead and Delete lead buttons, and a WhatsApp button.
- Notes / requirements: what they need. Keep it current.
- Log a touchpoint: pick call, meeting, WhatsApp or email, write what happened ("What happened? What did they ask for?"), and set the Next follow-up date and Next action. Do this after every contact.
- Move to stage: tap the new stage when the deal moves on.
- Mark as lost: give the reason (optional, but please do).
- Won: the page says "Deal won. Hand it over to delivery." and offers "Start delivery project", which creates a target for a team in Projects & Targets.
- Sections further down: People, Fit score and Deal Coach, Quotes, Proposals, Agreements, Payments, then Client (on won or signed deals) and Invoices.
- Timeline: everything that happened, newest first, including changes the AI made.
- AI shortcuts: "Research this lead and save a brief" and "Draft a WhatsApp message for this lead" open the assistant with that request.

Only delete a lead if it was added by mistake. Use Lost for real deals that ended.`,

  whatsapp: `# WhatsApp messages
On a lead page tap WhatsApp. Pick a template (or write freely), edit it, then "Open in WhatsApp". WhatsApp opens with the text filled in, and you press Send yourself.
Opening WhatsApp logs the message on the lead's timeline automatically, so you don't need to log it again.

The assistant can also draft a message that fits the stage and history: ask "Draft a WhatsApp message for this lead". It shows the draft and an "Open in WhatsApp" button. Read it first; it's your name on it.

Pacekeep never sends messages for you.`,

  "people-payments": `# People and payments
People (on a lead page): add everyone involved, with their role and their say in the deal: decides, influences, or uses. Mark the decision-maker and choose the main contact. Most deals stall because we only talk to someone who can't decide, so find out who does.

Payments (on a lead page): record money received: amount, currency, date, how it was paid, and a reference (receipt or transaction number). This is a record for the team; Pacekeep doesn't take or move money.

The assistant can save people and record a payment you tell it about. For payments it confirms amount, currency, date and method with you first.`,
};
