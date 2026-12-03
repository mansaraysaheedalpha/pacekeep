// Ready-made WhatsApp messages for common sales moments. Placeholders
// are filled from the lead and the sender; the text stays editable
// before it is sent.

export type TemplateContext = {
  contactFirstName: string | null;
  company: string;
  senderName: string;
  businessName: string;
};

export type WhatsAppTemplate = {
  id: string;
  label: string;
  build: (c: TemplateContext) => string;
};

const hello = (c: TemplateContext) => `Hello${c.contactFirstName ? ` ${c.contactFirstName}` : ""},`;
const signoff = (c: TemplateContext) => `${c.senderName}\n${c.businessName}`;

export const WHATSAPP_TEMPLATES: WhatsAppTemplate[] = [
  {
    id: "intro",
    label: "Introduction",
    build: (c) =>
      `${hello(c)}\n\nThis is ${c.senderName} from ${c.businessName}. We help businesses like ${c.company} with practical technology solutions that save time and win more customers.\n\nWould you be open to a short 15-minute chat this week to see if we can help?\n\nThank you,\n${signoff(c)}`,
  },
  {
    id: "meeting_request",
    label: "Request a meeting",
    build: (c) =>
      `${hello(c)}\n\nThank you for your time earlier. I'd love to show you a quick demo of what we could do for ${c.company}. Which day and time works best for you this week?\n\nBest regards,\n${signoff(c)}`,
  },
  {
    id: "meeting_confirm",
    label: "Confirm a meeting",
    build: (c) =>
      `${hello(c)}\n\nJust confirming our meeting about ${c.company}. Please let me know if anything changes. Looking forward to it!\n\n${signoff(c)}`,
  },
  {
    id: "proposal_sent",
    label: "Proposal sent",
    build: (c) =>
      `${hello(c)}\n\nI've sent over our proposal for ${c.company}. Happy to walk you through it or adjust anything to fit your needs. When would be a good time for a quick call?\n\nKind regards,\n${signoff(c)}`,
  },
  {
    id: "follow_up",
    label: "Gentle follow-up",
    build: (c) =>
      `${hello(c)}\n\nI hope you're well. I'm following up on our conversation about ${c.company}. Do you have any questions, or would it help to meet again?\n\nThank you,\n${signoff(c)}`,
  },
  {
    id: "thank_you",
    label: "Thank you / welcome",
    build: (c) =>
      `${hello(c)}\n\nThank you for choosing ${c.businessName}! We're excited to work with ${c.company}. We'll be in touch shortly to schedule our kick-off.\n\nWarm regards,\n${signoff(c)}`,
  },
];
