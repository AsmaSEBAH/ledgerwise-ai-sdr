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

// "Why now" facts first, because they are the reason for writing today.
const CATEGORY_PRIORITY = ["hiring", "funding", "expansion", "sales_channels", "products", "platform", "location", "size", "contact"];
const MAX_EVIDENCE = 16;
const MAX_QUOTE_CHARS = 280;

/** The facts the model may use: the most useful ones first, and not too many (short prompts). */
export function selectEvidence(rows: EvidenceForPrompt[]): EvidenceForPrompt[] {
  const rank = (category: string) => {
    const at = CATEGORY_PRIORITY.indexOf(category);
    return at === -1 ? CATEGORY_PRIORITY.length : at;
  };
  return [...rows].sort((a, b) => rank(a.category) - rank(b.category) || a.id - b.id).slice(0, MAX_EVIDENCE);
}

export const DRAFT_INSTRUCTIONS = `You write the first email from Sam Carter at Ledgerwise to one prospect. A person on the sales team reads and approves it before it is sent.

What you may say:
- About Ledgerwise: ONLY what the knowledge base below says. Never invent anything about Ledgerwise.
- About the prospect's company: ONLY what the evidence list says. List the id of every fact you use in evidenceIds (use 1 to 3 facts, at least 1).
- The next step is a 30-minute intro call (knowledge base fact K7). Ask whether a call makes sense.

How to write it (the "body" field):
- 50 to 90 words, plain text, one or two short paragraphs. Friendly and specific, no hype.
- Name the company. Mention one concrete fact from the evidence that explains why you are writing now, in your own words.
- Do NOT write a greeting, a signature, or an opt-out line: they are added automatically.
- Never write a price, a money amount, "per month", "cost", "affordable", a discount or a comparison with another provider. Do not mention revenue figures or team sizes.
- Do not use any number that is not in the facts you cite (the "30-minute" call is fine).
- Do not promise results or savings. Do not mention clients, references or other companies.
- Do not describe an event as recent unless the fact's date supports it (today's date is given).
- If a fact is a hiring post, say you saw they are hiring; do not say anything about the person hired.

subject: 3 to 8 words, specific to the company, no clickbait, no price.`;

export function buildDraftPrompt(args: {
  companyName: string;
  domain: string;
  contact: { name: string; role: string | null } | null;
  evidence: EvidenceForPrompt[];
  knowledgeBase: string;
  today: string; // YYYY-MM-DD
  problemsToFix: string | null;
}): string {
  const facts = args.evidence.map((item) => {
    const attributes: Record<string, string> = { id: String(item.id), category: item.category, url: item.sourceUrl };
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
    `Evidence about ${args.companyName} (each block has its id):\n\n${facts.join("\n\n")}`,
  ];
  if (args.problemsToFix) {
    parts.push(`Your last attempt was refused for these reasons. Fix them: ${args.problemsToFix}`);
  }
  return parts.join("\n\n");
}
