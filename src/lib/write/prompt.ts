// What the model is asked when it writes a first email. Pure: it only builds text.
import { untrustedBlock } from "@/lib/ai/untrusted";
import { sourceDateText } from "./dates";

export type EvidenceForPrompt = {
  id: number;
  category: string;
  fact: string;
  quote: string;
  sourceUrl: string;
  publishedAt: Date | null;
};

// What the company sells and where it sells come first: they are specific and stay true.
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

You write the email in three parts. Code adds the greeting, the signature and the opt-out line, and checks every part.

1. "opening": one or two sentences about the company. This is the ONLY part that may say anything about the company.
   - Every word must be backed by the facts you cite: say only what they say, and reuse their words. Never add what the company is doing, planning, growing into or needing ("as you expand", "growing fast", "managing multi-channel sales") unless a cited fact says exactly that.
   - If the prompt says there is a dated reason to write now (facts marked why_now="yes"), open with it and its date: "In March 2026, <company> ..." (month and year from its Source date). You may say where it was reported: "In March 2026, TechCrunch reported that ...".
   - Otherwise build the opening on ONE specific fact about what the company sells or where it sells. The store platform ("runs on Shopify") or "sells online" is not specific: every lead has that.
2. "general": ONE sentence on why the situation in the opening matters for bookkeeping, as a general statement about brands, not about this company. It must talk about brands or businesses, must not name the company, and must not say "you" or "your".
   - It must be about the SAME situation as the opening. Never mention a retailer, wholesale, a channel, funding, hiring, expansion or growth unless the fact you cite is about it: right after a sentence about the company, "Brands that add a retailer..." reads as "you added a retailer".
   - It must not describe the company either: no "wide range", "many products", "large", "growing" unless the cited fact says so.
   - Examples (write your own; do not copy them): opening about a retailer -> "Brands that add a retailer often find month-end gets harder to close."; about funding -> "Brands that raise a round often find month-end needs more care."; about what they sell -> "For product brands, month-end usually means matching every sale, refund and payment fee to the bank."
3. "offer": what Ledgerwise does, using ONLY the knowledge base's words, then ask whether a 30-minute intro call makes sense (fact K7). It must end with that question. Say nothing about the company here.

evidenceIds: the id of every fact the opening uses (1 to 3, at least 1).
subject: 3 to 8 words about the fact in the opening ("Your water bottle charms", "Hearth Candles seed round"). Never "Bookkeeping for <company>". No clickbait, no price.

Length: the three parts together under 70 words. Plain text, friendly, no hype.

Never write a price, a money amount, "per month", "cost", "affordable", a discount or a comparison with another provider. Do not mention revenue figures or team sizes. Do not use any number that is not in the facts you cite (the "30-minute" call is fine). Do not promise results or savings. Do not mention clients, references or other companies.
If a fact is a hiring post, say that a job post for that role appeared on that site, with its Source date; do not say they are hiring now, and say nothing about the person hired.

Dates. A fact that was true when its page was written can be false today, so:
- NEVER use a word that depends on today's date: "this year", "next month", "last year", "recently", "now", "currently", "soon", "upcoming", "latest", "today", "ago", "by the end of the year" and the like. This also holds when the quote uses such a word: do not copy it.
- To say when something happened or was planned, use the date on the fact's "Source date" line, as month and year: "In March 2025, <the source> reported that ...", "As of March 2025, ...". Write the month and year exactly as given. Never invent or change a date.
- If a quote says "this year" or "next month", you may restate it only as a dated statement, using the year of the Source date ("In March 2025, they planned to ... by the end of 2025"). If the Source date is unknown or the year is not clear, leave that claim out.
- If a fact's Source date is "unknown", do not say when it happened and never call it current or new. Say only what the page says, without a time ("Your site lists ..."), or use another fact.`;

/** Said to the model when there is no confirmed reason to write now with a usable source date. */
export const NO_WHY_NOW = `Reason to write now: NONE with a date. So do NOT suggest that anything happened recently: no "recently", "just", "congratulations", "I noticed you started", and nothing about news, hiring, funding or growth. Build the opening on ONE specific fact about what the company sells or where it sells (a fact whose category is products or sales_channels, and not just the store platform), in its own words.`;

export const HAS_WHY_NOW = `Reason to write now: the facts marked why_now="yes" are confirmed and dated. OPEN with one of them and its date ("In March 2026, ..."), then the general sentence, then the offer.`;

export function buildDraftPrompt(args: {
  companyName: string;
  domain: string;
  contact: { name: string; role: string | null } | null;
  evidence: EvidenceForPrompt[];
  /**
   * The confirmed why-now facts with a usable source date (see draft.ts): the email must open with
   * one of them. Empty when there is none.
   */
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
    return untrustedBlock(attributes, `Fact: ${item.fact}\nSource date: ${sourceDateText(item.publishedAt)}\nExact words from the page: "${quote}"`);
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
