// Guide knowledge: packages, quotes, proposals, agreements.

export const DEALS: Record<string, string> = {
  "packages-quotes": `# Service packages and quotes
Service packages (Sales → Service packages) are our priced offers: what's included, the price and the unit. They appear on quotes and proposals. Admins create and edit them. The price is a "from" price: a proposal may raise it (with a reason), but lowering any price always needs an admin. A package can carry a limited offer (e.g. a founding rate) with a set number of slots.

Quotes are quick price lists. On a lead page, under Quotes, create a quote, "Add from your packages" or type lines, add terms / notes, then print or save it as a PDF on the company letterhead. Quotes sent count in "This week" on Today.

Use a quote for a quick price; use a proposal when the client needs the full story.`,

  proposals: `# Proposals
A proposal is a full written offer: the client's situation, our solution, packages and prices.

- Create: on a lead page under Proposals, or ask the assistant to draft one (it writes from the lead, its brief and Company facts, uses real packages and list prices, and tells you which sections need your input).
- Edit sections and prices. It saves as you leave each box.
- A price below the package price needs an admin's approval ("Saved. An admin needs to approve this price..."). Admins see it on Today. A rejected price must be changed before you continue.
- Mark as sent when you've actually sent it. Check every section and price first: once sent, that version is locked so it always shows what the client saw.
- Client link: once sent, you can turn on a link anyone with it can read (and download the PDF) until it expires or you turn it off. You can make a new link (the old one stops working).
- Accepted or declined: record it. Declined asks why; the lead stays where it is (mark it Lost from the lead page if it's over).
- Accepted proposals lead on to Agreements.`,

  agreements: `# Agreements
After a proposal is accepted, create the client agreement from it (on the proposal screen). It uses a published agreement template; admins manage templates in Settings → Agreement templates. If none is published, ask an admin.

- Client, prices and company details are filled in from the proposal and letterhead.
- Fill in the highlighted fields (missing details block sending). Clauses "Locked by the template" can't be changed; others can.
- Check every clause, then mark it sent. Once sent it's locked and logged on the lead's timeline.
- When signed, use "Upload signed copy" (PDF or photo, max 10 MB). If it was signed on paper with no copy, note where the paper copy is.
- An agreement can be cancelled with a reason.

The assistant can draft and fill agreements, but never invents client details (address, signatory) and needs your yes for status changes. Then offer to move the lead to Won.`,

  "invoices-clients": `# Invoices and clients
This part of Pacekeep isn't available yet. Tell the learner it's coming and that their manager will announce it.`,
};
