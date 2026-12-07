// The checks that every draft and every reply must pass BEFORE it can be shown for approval or
// sent. Pure functions: no database, no model. This is where the Ledgerwise rules are enforced in
// code, whatever the prompt said.
import type { CheckResult } from "@/lib/db/schema";
import type { EmailParts } from "./compose";
import { datesMatchSourcesCheck, relativeTimeCheck } from "./dates";
import { generalSentenceProblem, offerProblems, openingProblems, subjectProblem } from "./grounding";

// ---------- Rule: never quote a price ----------

// Each pattern catches one way of stating a price. The list is deliberately strict: a false alarm
// only means "regenerate, or ask a person", while a missed price breaks a Ledgerwise rule.
// The bare word "pricing" is allowed on purpose: "pricing is covered on the intro call" is the
// honest answer to a price question.
const PRICE_PATTERNS: { pattern: RegExp; what: string }[] = [
  { pattern: /[$€£¥₹]/, what: "a currency symbol" },
  { pattern: /\b(?:usd|eur|gbp|cad|aud)\b/i, what: "a currency code" },
  { pattern: /\b(?:dollars?|euros?|bucks?|cents?)\b/i, what: "an amount of money" },
  // Only "per": "Every month, Ledgerwise categorizes transactions" (fact K5) is not a price.
  { pattern: /\bper\s+(?:month|mo|year|yr|annum|hour|hr)\b/i, what: '"per month" or similar' },
  { pattern: /\d[\d,.]*\s?k?\s*(?:a|an)\s+(?:month|mo|year|yr|hour)\b/i, what: 'an amount "a month"' },
  { pattern: /\/\s?(?:mo|month|yr|year|hr|hour)\b/i, what: '"/mo" or similar' },
  { pattern: /\b(?:pricing|prices?|rates?|fees?|packages?|plans?)\s+(?:starts?|starting|begins?|beginning|ranges?|ranging|from|typically|usually|averages?)\b/i, what: "a statement of what pricing starts at" },
  { pattern: /\b(?:starts?|starting|begins?)\s+(?:at|from)\b/i, what: '"starting at"' },
  { pattern: /\bcost(?:s|ing)?\b/i, what: 'the word "cost"' },
  { pattern: /\b(?:flat[- ]fee|retainer|discounts?|promo(?:tion)?\s+code|free of charge|no charge|for free|free trial|price[- ]match|cheaper|cheapest|more expensive|less expensive|inexpensive|affordable|budget)\b/i, what: "a pricing claim or comparison" },
  { pattern: /\d\s?%\s*(?:off|discount|less|cheaper)\b/i, what: "a percentage discount" },
];

/** The first price statement found in the text, or null. */
export function findPriceMention(text: string): { what: string; excerpt: string } | null {
  for (const { pattern, what } of PRICE_PATTERNS) {
    const match = pattern.exec(text);
    if (match) return { what, excerpt: match[0].trim() };
  }
  return null;
}

export function noPriceCheck(text: string): CheckResult {
  const found = findPriceMention(text);
  return found
    ? { check: "no_price", passed: false, detail: `Mentions ${found.what} ("${found.excerpt}"). Ledgerwise never quotes a price.` }
    : { check: "no_price", passed: true };
}

// ---------- Small helpers ----------

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Numbers as written in a text, without thousands separators: "$5,000" gives "5000". */
export function numbersIn(text: string): string[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((value) => value.replace(/,/g, "").replace(/\.$/, ""));
}

// ---------- The first email ----------

export const SENDER_NAME = "Sam Carter";
export const SIGNATURE = "Sam Carter, Ledgerwise";
export const STOP_LINE = "If this isn't relevant, just reply 'stop' and I won't email again.";

/**
 * Ledgerwise's rule: a first email is under 90 words. Counted as a person reads it, greeting included,
 * without the fixed signature and stop line (they are the same in every email).
 */
export const MAX_EMAIL_WORDS = 90;

/** "30" is allowed because the knowledge base offers a 30-minute intro call. */
const NUMBERS_ALLOWED_WITHOUT_EVIDENCE = new Set(["30"]);

export type DraftToCheck = {
  subject: string;
  /** The final email, as a person will read it: greeting, text, signature and stop line. */
  body: string;
  evidenceIds: number[];
};

export type DraftContext = {
  company: { name: string; domain: string };
  /** IDs of THIS company's verified evidence: the only ones a draft may cite. */
  verifiedEvidenceIds: number[];
  /**
   * IDs of the verified facts that count as "specific": what the company sells, where it sells, or
   * a confirmed why-now fact (see specific.ts). An email must cite at least one of them.
   */
  specificEvidenceIds: number[];
  /** The fact and quote of every verified evidence row, by ID (for the "no invented numbers" check). */
  evidenceText: Map<number, string>;
  /**
   * Only for a draft written by the model: its numbers must come from the evidence it cites. A
   * person who edits the text is responsible for their own words, so this check is skipped then.
   */
  checkNumbers: boolean;
  /** The text the model wrote (without the greeting, signature and stop line), for the numbers check. */
  modelText?: string;
  /**
   * Only for a draft written by the model: its three parts, checked one by one (grounding.ts). A text
   * a person edited has no parts; the person is responsible for their own sentences.
   */
  parts?: EmailParts;
  /** The approved knowledge base: the only words the offer may use (with words for asking for a call). */
  knowledgeBase?: string;
  /**
   * The confirmed reasons to write now that have a source date an email may use, by fact ID, with
   * their date ("March 2026"). When there is one, the email must open with it, dated.
   */
  datedWhyNow?: Map<number, string>;
  /** The general sentence code picked from the approved list (general.ts): it needs no word check. */
  approvedGeneral?: string;
};

/** The words of the email as a person reads them, without the fixed signature and stop line. */
export function emailWordCount(body: string): number {
  return wordCount(body.replace(STOP_LINE, " ").replace(SIGNATURE, " "));
}

/** The brand's name as it appears in its address: "hearthcandles" for hearthcandles.com. */
function brandFromDomain(domain: string): string {
  return domain.split(".").slice(0, -1).join(".");
}

function mentionsCompany(text: string, company: { name: string; domain: string }): boolean {
  const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const haystack = squash(text);
  // "Parasol Co." is "Parasol" on its own site: a legal ending is not part of the name people use.
  const shortName = company.name.replace(/[\s,]+(?:co|company|inc|llc|ltd|corp)\.?$/i, "");
  return [company.name, shortName, brandFromDomain(company.domain)].some((name) => squash(name).length >= 3 && haystack.includes(squash(name)));
}

export function validateFirstEmail(draft: DraftToCheck, context: DraftContext): CheckResult[] {
  const results: CheckResult[] = [];
  const all = `${draft.subject}\n${draft.body}`;

  results.push(noPriceCheck(all));
  // Words that depend on today's date ("this year", "recently") can become false: dated or left out.
  // This also applies to a text a person edited: the rule protects the prospect and Ledgerwise alike.
  results.push(relativeTimeCheck(all, [STOP_LINE, SIGNATURE]));

  const allowed = new Set(context.verifiedEvidenceIds);
  const cited = [...new Set(draft.evidenceIds)];
  const foreign = cited.filter((id) => !allowed.has(id));
  results.push(
    cited.length === 0
      ? { check: "evidence", passed: false, detail: "The email cites no verified fact about the company." }
      : foreign.length > 0
        ? { check: "evidence", passed: false, detail: `It cites facts that are not verified facts of this company (IDs ${foreign.join(", ")}).` }
        : { check: "evidence", passed: true },
  );

  // A reason to write now is not required, but the email must rest on a specific fact about the
  // company. Without this, a draft could cite only "based in Ohio" and say nothing real.
  if (cited.length > 0) {
    const specific = new Set(context.specificEvidenceIds);
    results.push(
      cited.some((id) => specific.has(id))
        ? { check: "specific_fact", passed: true }
        : {
            check: "specific_fact",
            passed: false,
            detail:
              "The email must use a specific fact about what the company sells or where it sells (or a confirmed reason to write now). Its location, size, team, store platform (\"runs on Shopify\") or \"sells online\" are not specific.",
          },
    );
  }

  const words = emailWordCount(draft.body);
  results.push(
    words >= MAX_EMAIL_WORDS
      ? { check: "length", passed: false, detail: `The email has ${words} words (without the signature and stop line); it must be under ${MAX_EMAIL_WORDS}.` }
      : { check: "length", passed: true },
  );

  results.push(
    mentionsCompany(draft.body, context.company)
      ? { check: "mentions_company", passed: true }
      : { check: "mentions_company", passed: false, detail: `The email never names ${context.company.name}.` },
  );

  const trimmed = draft.body.trim();
  const closing = trimmed.endsWith(STOP_LINE) && trimmed.includes(SIGNATURE);
  results.push(
    closing
      ? { check: "signature_and_stop_line", passed: true }
      : { check: "signature_and_stop_line", passed: false, detail: `The email must be signed "${SIGNATURE}" and end with the stop line.` },
  );

  if (context.checkNumbers) {
    const evidenceNumbers = new Set(cited.flatMap((id) => numbersIn(context.evidenceText.get(id) ?? "")));
    const invented = [...new Set(numbersIn(context.modelText ?? draft.body))].filter(
      (value) => !evidenceNumbers.has(value) && !NUMBERS_ALLOWED_WITHOUT_EVIDENCE.has(value),
    );
    results.push(
      invented.length > 0
        ? { check: "no_invented_numbers", passed: false, detail: `It uses ${invented.map((v) => `"${v}"`).join(", ")}, which none of the cited facts say.` }
        : { check: "no_invented_numbers", passed: true },
    );
    // A month and year the model wrote must be one the cited sources show, like any other number.
    results.push(
      datesMatchSourcesCheck(
        context.modelText ?? draft.body,
        cited.map((id) => context.evidenceText.get(id) ?? ""),
      ),
    );
  }
  if (context.parts) results.push(...partChecks(draft, context, context.parts, cited));
  return results;
}

/** The checks on the three parts the model wrote: what it says about the company, and how. */
function partChecks(draft: DraftToCheck, context: DraftContext, parts: EmailParts, cited: number[]): CheckResult[] {
  const citedTexts = cited.map((id) => context.evidenceText.get(id) ?? "");
  const results: CheckResult[] = [];

  const unbacked = openingProblems(parts.opening, citedTexts, context.company);
  results.push(
    unbacked.length === 0
      ? { check: "opening_grounded", passed: true }
      : {
          check: "opening_grounded",
          passed: false,
          detail: `The sentence about ${context.company.name} uses words no cited fact supports (${unbacked.map((word) => `"${word}"`).join(", ")}). Say only what the cited facts say.`,
        },
  );

  // An approved sentence was vetted once, in general.test.ts; any other text is checked here.
  const general = context.approvedGeneral !== undefined && parts.general === context.approvedGeneral ? null : generalSentenceProblem(parts.general, context.company, citedTexts);
  results.push(general ? { check: "general_is_general", passed: false, detail: general } : { check: "general_is_general", passed: true });

  const offerWords = offerProblems(parts.offer, context.knowledgeBase ?? "", citedTexts, context.company);
  const asksForCall = /30-minute/i.test(parts.offer) && parts.offer.trim().endsWith("?");
  results.push(
    offerWords.length > 0
      ? {
          check: "offer_grounded",
          passed: false,
          detail: `The offer uses words that are not in the knowledge base (${offerWords.map((word) => `"${word}"`).join(", ")}). Say only what the knowledge base says about Ledgerwise, and nothing about the company.`,
        }
      : !asksForCall
        ? { check: "offer_grounded", passed: false, detail: "The offer must end by asking whether a 30-minute intro call makes sense." }
        : { check: "offer_grounded", passed: true },
  );

  // A dated reason to write now is the most personal opening there is: when one exists, use it.
  const dated = context.datedWhyNow ?? new Map<number, string>();
  if (dated.size > 0) {
    const used = cited.filter((id) => dated.has(id));
    const datedInOpening = used.some((id) => parts.opening.includes(dated.get(id)!));
    results.push(
      datedInOpening
        ? { check: "opens_with_why_now", passed: true }
        : {
            check: "opens_with_why_now",
            passed: false,
            detail: `Open with the dated reason to write now and its date: ${[...dated.values()].map((date) => `"${date}"`).join(" or ")} ("In ${[...dated.values()][0]}, ${context.company.name} ...").`,
          },
    );
  }

  const subject = subjectProblem(draft.subject, citedTexts, context.company);
  results.push(subject ? { check: "subject_specific", passed: false, detail: subject } : { check: "subject_specific", passed: true });
  return results;
}

export const failedChecks = (results: CheckResult[]): CheckResult[] => results.filter((result) => !result.passed);

/** One plain sentence per failed check, used to tell the model what to fix. */
export function problemsText(results: CheckResult[]): string {
  return failedChecks(results)
    .map((result) => result.detail ?? result.check)
    .join(" ");
}
