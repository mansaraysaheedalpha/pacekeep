import { ADMIN } from "./admin";
import { DEALS } from "./deals";
import { PROJECTS } from "./projects";
import { SALES } from "./sales";
import { SALES_AI } from "./sales-ai";
import { START } from "./start";

// Every topic's teaching text, by topic id (see lib/guide/topics.ts).
export const KNOWLEDGE: Record<string, string> = { ...START, ...SALES, ...SALES_AI, ...DEALS, ...PROJECTS, ...ADMIN };
