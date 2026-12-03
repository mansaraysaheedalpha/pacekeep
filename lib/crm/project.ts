// Client-safe defaults for turning a won deal into a delivery project.

export const DEFAULT_ONBOARDING_TASKS: { title: string; dayOffset: number }[] = [
  { title: "Hold kick-off meeting with the client", dayOffset: 2 },
  { title: "Confirm requirements and scope in writing", dayOffset: 4 },
  { title: "Set up the client communication channel (WhatsApp group / email)", dayOffset: 2 },
  { title: "Collect deposit / first payment", dayOffset: 5 },
  { title: "Share delivery timeline with the client", dayOffset: 5 },
  { title: "Deliver the first milestone", dayOffset: 14 },
  { title: "Collect client feedback", dayOffset: 21 },
  { title: "Final delivery and sign-off", dayOffset: 30 },
];
