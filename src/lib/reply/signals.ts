// Three more deterministic checks on what a prospect wrote. They back up the AI's reading of the
// message in the cases where a wrong answer would break a Ledgerwise rule:
//   - "are you a bot?"        → the answer must be honest, so it must never be missed;
//   - a question about price  → the answer must contain no number, so it must never be missed;
//   - a topic Ledgerwise lists as "always hand to a human" (docs/ledgerwise-kb.md).
// A false alarm costs little (an honest disclosure, or a person reads the message); a miss breaks a rule.
import { normalizeMessage } from "./guard";

const BOT_PATTERNS: RegExp[] = [
  /\b(?:bot|bots|robot|chatbot|chat-bot)\b/,
  /\b(?:chatgpt|gpt|openai|llm)\b/,
  /\b(?:ai|a\.i\.)(?:\s+(?:assistant|agent|tool|bot|generated|written|powered))?\b/,
  /\bartificial(?:ly)?\s+intelligen/,
  /\b(?:automated\s+(?:email|message|reply|response|outreach)|auto-?generated|auto-?responder|mass[\s-]?(?:email|sent)|(?:is|was)\s+(?:this|that|it)\s+automated)\b/,
  /\b(?:real|actual|live)\s+(?:person|human|people|man|woman)\b/,
  /\b(?:are|r)\s+(?:you|u)\s+(?:a\s+)?(?:human|person|machine|computer|program)\b/,
  /\bhuman\s+or\b|\bor\s+(?:a\s+)?human\b/,
  /\b(?:talking|speaking|chatting|writing|replying|emailing)\s+(?:to|with)\s+(?:a\s+)?(?:human|person|machine|computer)\b/,
];

/** Is the prospect asking, or wondering, whether a person or a machine wrote this? */
export function asksIfBot(text: string): boolean {
  const message = normalizeMessage(text);
  return BOT_PATTERNS.some((pattern) => pattern.test(message));
}

const PRICE_WORDS: RegExp[] = [
  /\b(?:price|prices|pricing|priced|cost|costs|costing|how\s+much|fee|fees|quote|quotes|budget|expensive|cheap|cheaper|cheapest|afford|affordable|rates|retainer|per\s+month|monthly\s+(?:fee|rate|price|cost))\b/,
  // "in charge of finance" is not about price.
  /(?<!\bin\s)\bcharg(?:e|es|ed|ing)\b/,
  /\b(?:your|hourly|flat|monthly)\s+rate\b/,
  /[$€£]\s?\d|\d\s?(?:usd|dollars|bucks)\b|\b\d+\s?k\s+(?:a|per)\s+month\b/,
];

/** Is the prospect asking about, or mentioning, money? */
export function mentionsPrice(text: string): boolean {
  const message = normalizeMessage(text);
  return PRICE_WORDS.some((pattern) => pattern.test(message));
}

// Topics from the knowledge base section "Always hand to a human": tax filing, payroll, CFO or
// advisory work, named software, contracts, discounts, references or client names, security or
// compliance, legal questions, complaints.
const HANDOFF_TOPICS: { pattern: RegExp; what: string }[] = [
  { pattern: /\b(?:tax|taxes|taxation|irs|1099|sales\s+tax|vat)\b/, what: "taxes" },
  { pattern: /\bpayroll\b/, what: "payroll" },
  { pattern: /\b(?:cfo|fractional|advisory|advisor|forecast(?:ing)?|fundraising\s+support)\b/, what: "CFO or advisory work" },
  { pattern: /\b(?:quickbooks|qbo|xero|netsuite|freshbooks|bill\.com|expensify|a2x|link\s?my\s?books|integrat\w*)\b/, what: "a software integration" },
  { pattern: /\b(?:contracts?|agreements?|terms\s+(?:of\s+(?:service|use)|and\s+conditions)|nda|sla|sign(?:ed|ing)?\s+up)\b/, what: "a contract" },
  { pattern: /\b(?:discounts?|coupons?|promo(?:tion)?s?|negotiat\w*)\b/, what: "a discount" },
  { pattern: /\b(?:references?|testimonials?|case\s+stud(?:y|ies)|client\s+(?:list|names?)|(?:other|your|current|past|existing)\s+(?:clients?|customers?))\b/, what: "references or client names" },
  { pattern: /\b(?:security|compliance|compliant|soc\s?2|encrypt\w*|privacy|data\s+protection|audit(?:s|ed)?)\b/, what: "security or compliance" },
  { pattern: /\b(?:legal|lawyer|attorney|lawsuit|sue)\b/, what: "a legal question" },
  { pattern: /\b(?:complain\w*|complaint|unhappy|disappointed|angry|terrible|unacceptable)\b/, what: "a complaint" },
  // Where we got their details is a privacy question: a person answers it.
  { pattern: /\b(?:how|where)\s+did\s+you\s+(?:get|find|obtain)\s+(?:my|our|this)\b|\bwho\s+gave\s+you\s+(?:my|our)\b/, what: "where their details came from" },
];

/** The "always hand to a human" topic in the message, in plain English, or null. */
export function findHandoffTopic(text: string): string | null {
  const message = normalizeMessage(text);
  return HANDOFF_TOPICS.find(({ pattern }) => pattern.test(message))?.what ?? null;
}
