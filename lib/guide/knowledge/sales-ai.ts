// Guide knowledge: the AI helpers in the Sales CRM.

export const SALES_AI: Record<string, string> = {
  assistant: `# The sales assistant (Ask)
Inside Sales, tap the green "Ask" button (bottom right). A chat opens. Type what you want in plain words. It works best with clear requests.

What it can do:
- Find and research businesses on the web, and read our own website.
- Add prospects (after checking for duplicates), update lead details, move stages, log what happened (only when you say it happened), set follow-ups.
- Draft WhatsApp messages, proposals and agreements.
- Score leads, coach you on a deal or objection, analyse revenue with real numbers, suggest strategy, new packages or prices (as proposals for management).
- Read Company facts; admins can ask it to update them.

What it never does:
- It never sends anything to a client. It drafts; you send.
- Price changes, proposal or agreement status changes, payments and Company facts need your clear "yes" first. Discounts below list price need an admin.
- It can't delete leads or facts, archive packages, or reassign owners in bulk.

Every change it makes appears under its reply with an Undo button. History keeps your chats (private to you, 90 days). New starts a fresh chat. If something fails, press Retry; Stop cancels a slow reply.

Good asks: "What should I focus on today?", "Prepare me for a discovery meeting with [lead]", "How do I handle 'it's too expensive'?"`,

  "company-facts": `# Company Knowledge
Settings → Company Knowledge shows the brand, service packages, audiences, positioning, marketing plans, and workspace rules. Marketing → Strategy lets admins manage plan and audience records. Existing customer facts are still editable in Company Knowledge.

Why it matters: every message, proposal and piece of advice the AI writes is based on these facts. It only uses prices from Company facts and service packages.

Facts go out of date: "What we sell" and "Sales rules" are flagged for review after 90 days, "Goals right now" after 30. A flagged fact shows as needing review (and a yellow banner on Today), and the AI treats it with care. An admin can mark it "still true" or update it.

Only admins can change facts (directly, or by asking the assistant, which shows the exact text and waits for a yes). Everyone can view them. If you learn something has changed, tell an admin.`,

  research: `# Researching leads and finding prospects
Research one lead: on the lead page tap "Research this lead and save a brief" (or ask the assistant). It reads the business's website and public pages, then saves a brief to the timeline: what they do, likely problems we solve, who decides, best-fit service, 2-3 opening angles, and sources. If it finds a public phone or email, it offers to add it.

Find new prospects: Sales → Find prospects. Enter the type of business, the area and the service to pitch. It takes 1-3 minutes (keep the screen open; it carries on if you come back). You get a list with why each fits and any public contact ("No public contact found" if none). Ones "Already in CRM" are flagged. Tick the ones you want and add them; it can also save research briefs to each new lead.

You can also ask the assistant: "Find 5 hotels in Freetown that might need our services".

The AI says where information came from and never invents contact details. Always check before you reach out.`,

  "fit-coach": `# Fit score and Deal Coach
On a lead page, the Fit score section scores the lead 0-100. The AI checks fit, need, ability to pay and who decides, and shows its reasons. "Sort by fit" on the Sales screen puts the best leads first. Use it to choose who to chase; it's a guide, not a verdict.

Deal Coach (same section): describe an objection or ask what to do next. It answers with: what it really means, what to say, the next step (which you can save as a follow-up), and often a WhatsApp draft you can open. Nothing is sent automatically. Check the advice before you use it. It can take up to a minute.`,

  insights: `# Insights and the analyst
Sales → Insights. Pick a period and choose your leads or the whole team. It shows:
- Pipeline by stage.
- Weighted forecast: pipeline value × chance of closing.
- Average days in each stage (shows where deals get stuck).
- Cash collected, Owed (unpaid on issued invoices) and Overdue invoices.
- Lead sources (which sources bring leads), and why deals were lost.

"Ask the analyst" sends these numbers to the assistant and asks for the 3 most important findings and what to do this week. It quotes exact figures and never estimates. With little data it says so.`,

  "opportunities-experiments": `# Opportunities and experiments
Opportunities (Sales → Opportunities): "What else could we sell?" Research a market (add an optional focus). The AI uses Company facts, service packages and CRM totals; no client details are sent. It suggests opportunities with how we could serve them and possible pricing. Save the good ones to the tracker. Each is a hypothesis to investigate, not confirmed demand: fill in the problem observed, evidence links (real sources only), the validation answers, and link a service package.

Experiments (Sales → Experiments): try one new way of selling at a time. Write it as "If we..., then...", say exactly what you'll do, link the leads you try it on, and watch the results tally to see what wins. Record outcomes as they really happen.`,
};
