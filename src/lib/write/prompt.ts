// What the model is asked when it writes a first email. Pure: it only builds text.
import { untrustedBlock } from "@/lib/ai/untrusted";

export type EvidenceForPrompt = {
  id: number;
  category: string;
  fact: string;
  quote: string;
  sourceUrl: string;
  publishedAt: Date | null;
};

// What the company sells and where it sells come first: they are specific and always true.
const CATEGORY_PRIORITY = ["products", "sales_channels", "platform", "location", "size", "contact"];
// Facts that look like news. They are shown to the model only when the qualification CONFIRMED them
// as a reason to write now (they are then marked why_now). An unconfirmed one (a hiring post for
// another kind of job, a pitch that did not close) must not be presented as timing.
const TIMING_CATEGORIES = ["hiring", "funding", "expansion"];
const MAX_EVIDENCE = 16;
const MAX_QUOTE_CHARS = 280;

/**
 * The facts the model may use, not too many (short prompts): the confirmed "why now" facts first
 * (`whyNowIds`), then what the company sells and where it sells. Unconfirmed news-like facts are left out.
 */
export function selectEvidence(rows: EvidenceForPrompt[], whyNowIds: number[]): EvidenceForPrompt[] {
  const confirmed = new Set(whyNowIds);
  const rank = (row: EvidenceForPrompt) => {
    if (confirmed.has(row.id)) return -1;
    const at = CATEGORY_PRIORITY.indexOf(row.category);
    return at === -1 ? CATEGORY_PRIORITY.length : at;
  };
  return rows
    .filter((row) => confirmed.has(row.id) || !TIMING_CATEGORIES.includes(row.category))
    .sort((a, b) => rank(a) - rank(b) || a.id - b.id)
    .slice(0, MAX_EVIDENCE);
}

export const DRAFT_INSTRUCTIONS = `You write the first email from Sam Carter at Ledgerwise to one prospect. A person on the sales team reads and approves it before it is sent.

What you may say:
- About Ledgerwise: ONLY what the knowledge base below says. Never invent anything about Ledgerwise.
- About the prospect's company: ONLY what the evidence list says. List the id of every fact you use in evidenceIds (use 1 to 3 facts, at least 1).
- The next step is a 30-minute intro call (knowledge base fact K7). Ask whether a call makes sense.

How to write it (the "body" field):
- 50 to 90 words, plain text, one or two short paragraphs. Friendly and specific, no hype.
- Name the company. Build the email on ONE specific fact from the evidence, in your own words. The prompt says whether there is a confirmed reason to write now (facts marked why_now="yes") and what to do when there is none.
- Do NOT write a greeting, a signature, or an opt-out line: they are added automatically.
- Never write a price, a money amount, "per month", "cost", "affordable", a discount or a comparison with another provider. Do not mention revenue figures or team sizes.
- Do not use any number that is not in the facts you cite (the "30-minute" call is fine).
- Do not promise results or savings. Do not mention clients, references or other companies.
- Do not describe an event as recent unless the fact is marked why_now="yes" and its date supports it (today's date is given).
- If a fact is a hiring post, say you saw they are hiring; do not say anything about the person hired.

subject: 3 to 8 words, specific to the company, no clickbait, no price.`;

/** Said to the model when the qualification confirmed no reason to write now (hiring, funding, new channel). */
export const NO_WHY_NOW = `Reason to write now: NONE. No recent event is confirmed for this company, so do NOT suggest that anything happened recently: no "recently", "just", "congratulations", "I noticed you started", and nothing about news, hiring, funding or growth. Build the email on ONE specific fact about what the company sells or where it sells (a fact whose category is products or sales_channels), in your own words. Then connect it to what Ledgerwise does, using only the knowledge base.`;

export const HAS_WHY_NOW = `Reason to write now: the facts marked why_now="yes" are confirmed. Use one of them as your reason for writing.`;

export function buildDraftPrompt(args: {
  companyName: string;
  domain: string;
  contact: { name: string; role: string | null } | null;
  evidence: EvidenceForPrompt[];
  /** The facts behind a confirmed why-now signal (see specific.ts). Empty when there is none. */
  whyNowIds: number[];
  knowledgeBase: string;
  today: string; // YYYY-MM-DD
  problemsToFix: string | null;
}): string {
  const whyNow = new Set(args.whyNowIds);
  const facts = args.evidence.map((item) => {
    const attributes: Record<string, string> = { id: String(item.id), category: item.category, url: item.sourceUrl };
    if (whyNow.has(item.id)) attributes.why_now = "yes";
    if (item.publishedAt) attributes.published = item.publishedAt.toISOString().slice(0, 10);
    const quote = item.quote.length > MAX_QUOTE_CHARS ? `${item.quote.slice(0, MAX_QUOTE_CHARS)}…` : item.quote;
    return untrustedBlock(attributes, `Fact: ${item.fact}\nExact words from the page: "${quote}"`);
  });

  const parts = [
    `Today's date: ${args.today}`,
    `Company: ${args.companyName} (${args.domain})`,
    args.contact
      ? `Contact: ${args.contact.name}${args.contact.role ? `, ${args.contact.role}` : ""} (the greeting is added for you)`
      : "Contact: no named person (the greeting is added for you)",
    `Ledgerwise knowledge base (the only facts you may state about Ledgerwise):\n${args.knowledgeBase}`,
    args.whyNowIds.length > 0 ? HAS_WHY_NOW : NO_WHY_NOW,
    `Evidence about ${args.companyName} (each block has its id):\n\n${facts.join("\n\n")}`,
  ];
  if (args.problemsToFix) {
    parts.push(`Your last attempt was refused for these reasons. Fix them: ${args.problemsToFix}`);
  }
  return parts.join("\n\n");
}
