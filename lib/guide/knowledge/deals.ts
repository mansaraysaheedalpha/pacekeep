// Guide knowledge: packages, quotes, proposals, agreements.

export const DEALS: Record<string, string> = {
  "packages-quotes": `# Service packages and quotes
Service packages (Sales → Service packages) are our priced offers: what's included, the price and the unit. They appear on quotes and proposals. Admins create and edit them. The price is a "from" price: a proposal may raise it (with a reason), but lowering any price always needs an admin. A package can carry a limited offer (e.g. a founding rate) with a set number of slots.

Quotes are quick price lists. On a lead page, under Quotes, create a quote, "Add from your packages" or type lines, add terms / notes, then open it. The quote screen has "Download PDF" (on the company letterhead; attach it in WhatsApp or email), "Share PDF" on phones that support it (sends the PDF straight into e.g. a WhatsApp chat), and "WhatsApp text" (a text version). Set its Status there: Draft, Sent, Accepted or Declined. Quotes sent count in "This week" on Today.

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

  "clients-care-plans": `# Clients and care plans
When a deal is won (or its agreement is signed), the lead page shows a Client box: "Won. Set them up as a client to track care plans, updates and monthly invoices." Tap "Set up client". It pre-fills care plans from the monthly items on the deal; check them, set "Client since", and save. No monthly items? Add a care plan later on the client page.

A care plan holds: name (e.g. Essentials Care), Currency (USD, SLE, EUR or GBP), Per month, Updates / month (the allowance), Started, Renews (12 months by default), and for founding offers "Founding rate ends" and "Then per month" (the price after). Only an admin or the lead's owner can change prices.

Sales → Clients lists active clients (and paused or ended ones), Monthly recurring revenue per currency, and recent care invoices. Open a client to change its status (Active, Paused, Ended), edit or add plans, and "Log update" for each content update the client asks for ("What did they ask for?"). Tick it done when it's done. The plan shows "Used 2 of 4 updates this month"; past the allowance you can still log it, but it's marked "over allowance" (worth a conversation, or an upsell).

Today shows founding rates ending and renewals coming up, and plans whose allowance is used up. The assistant can list clients and log updates for you.`,

  "invoices-clients": `# Invoices and payments
Invoices are on each lead page under Invoices, and each client's page.

Kinds: Deposit, Balance, Monthly care, and a plain Invoice.
- "Deposit invoice" and "Balance invoice" (once a proposal is accepted or the agreement signed): 50% of the one-off total, then the rest.
- Monthly care: "Invoice this month" on a care plan, or Sales → Clients → "Generate this month's care invoices" (one draft per active plan; it never makes a second one for the same month).
- "New invoice": What for, Currency, Amount, Due date (default 14 days).

Every invoice starts as a Draft: edit the lines, notes and due date, or delete it. "Issue" makes it send-ready and counts it as owed (only an admin or the lead's owner can issue). Then it's Unpaid; past the due date it's Overdue. "PDF" downloads it to send to the client.
When money comes in, "Record payment" (amount, date received, method, reference). Part-paid until the balance is zero, then Paid. "Void" cancels an issued invoice with no payments: it stays on record but isn't owed.

Overdue invoices appear on Today; Sales → Insights shows Owed, Overdue and Cash collected. The assistant can draft invoices, but asks your yes before issuing one.`,
};
