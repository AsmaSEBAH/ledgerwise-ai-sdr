// The same-business check. A fact found on a search result or on a third-party page (an article, a
// data site) is only about OUR company when that page describes the same business: same products,
// same website. Two businesses can share a name: Cranel (a cranberry shot from Shark Tank) and
// Cranel Incorporated (an IT company in Columbus, Ohio). Both quotes were real and sat next to the
// name, so the quote checks passed; only a question about the BUSINESS catches the mix-up.
//
// This file is pure (no database, no model): the question, the way the answer is read, and the rule
// "only a clear yes keeps a fact". same-business-check.ts does the database and model work.
import { z } from "zod";
import { UNTRUSTED_RULE, untrustedBlock } from "@/lib/ai/untrusted";
import { normalizeDomain } from "./domain";
import { firstChars } from "./excerpt";

/**
 * Bumped when the question or the rule changes: older checks then count as not done.
 * 2: the first version showed the model the text BEFORE a quote on long list pages (a Shark Tank
 * recap), so it judged the neighbouring brand; it now shows the passage the quote sits in, and
 * is told that a page can cover several businesses.
 */
export const SAME_BUSINESS_VERSION = 2;

/**
 * The part of the page the quote sits in, `radius` characters on each side. On a page that covers
 * several businesses (a TV recap, a round-up) this is the passage that says which business the
 * sentence is about. Falls back to the start of the page when the quote cannot be found as written.
 */
export function aroundQuote(pageText: string, quote: string, radius = 600): string {
  const lower = pageText.toLowerCase();
  for (const length of [60, 30, 15]) {
    const needle = quote.trim().slice(0, length).toLowerCase();
    const at = needle.length >= 12 ? lower.indexOf(needle) : -1;
    if (at !== -1) return pageText.slice(Math.max(0, at - radius), Math.min(pageText.length, at + quote.length + radius));
  }
  return firstChars(pageText, radius * 2);
}

/** A verified fact whose page was not written by the company. */
export type ThirdPartyFact = {
  id: number;
  category: string;
  fact: string;
  quote: string;
  sourceUrl: string;
};

export const sameBusinessSchema = z.object({
  checks: z.array(
    z.object({
      id: z.number().int().describe("The fact's number, e.g. 12 for F12"),
      verdict: z.enum(["yes", "no", "unsure"]),
      reason: z.string().describe("One short sentence naming what ties the page to the company, or what does not fit"),
    }),
  ),
});

export type SameBusinessAnswer = z.infer<typeof sameBusinessSchema>;

/**
 * Was this fact's page written by someone else? The company's own site, and its own subdomains
 * (careers.brand.com), count as its own. An address we cannot read counts as someone else's.
 * The Shopify check ("platform") is code looking at the company's own store, so it is never listed.
 */
export function isThirdParty(sourceUrl: string, companyDomain: string): boolean {
  const host = normalizeDomain(sourceUrl);
  if (!host) return true;
  return !(host === companyDomain || host.endsWith(`.${companyDomain}`));
}

export type Decision = { id: number; keep: boolean; reason: string };

function shortReason(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 240);
}

/**
 * Only a clear "yes" keeps a fact. "no" and "unsure" reject it, and so does no answer at all: a
 * fact we could not tie to the company is not used. Answers about facts we did not ask about are
 * ignored. The reason is saved on the rejected fact.
 */
export function decideSameBusiness(facts: ThirdPartyFact[], answer: SameBusinessAnswer): Decision[] {
  return facts.map((fact) => {
    const given = answer.checks.find((check) => check.id === fact.id);
    if (!given) return { id: fact.id, keep: false, reason: "Not used: the same-business check gave no answer for this fact." };
    if (given.verdict === "yes") return { id: fact.id, keep: true, reason: shortReason(given.reason) };
    const why = shortReason(given.reason) || "the page does not show it is the same business";
    return given.verdict === "no"
      ? { id: fact.id, keep: false, reason: `Not used: the page is about a different business with a similar name. ${why}` }
      : { id: fact.id, keep: false, reason: `Not used: the page could not be tied to this company's website. ${why}` };
  });
}

export function sameBusinessInstructions(company: { name: string; domain: string }): string {
  return `You check facts about ONE company: "${company.name}", whose website is ${company.domain}.

The blocks "site" show what the company's own website says it is and sells. Each fact F<number> was found on ANOTHER website (a search result, an article, a data site). Decide, for each fact, whether the page it comes from describes THE SAME BUSINESS as the company's website: the same products, the same website, the same founders.

Two different businesses can share a name (for example a cranberry wellness brand and an IT services company that are both called "Cranel"). A matching name is NOT enough.

A page can also cover SEVERAL businesses (a TV show recap, a round-up, a list of companies). Then judge the passage around the quote ("Around the quote"), not the page as a whole: the start of the page may be about another business. Say "yes" when that passage is about this company.

verdict:
- "yes": the page clearly describes this company: it names the same products or the same website, or what it says fits what the company's own website sells.
- "no": the page describes a different business (a different industry, product or place).
- "unsure": nothing on the page ties it to this company beyond the name.
Only "yes" keeps the fact, so answer "yes" only when you can say what ties the page to the company.

reason: one short sentence naming what ties the page to the company, or what does not fit.
Return one answer for every fact, using its number.

${UNTRUSTED_RULE}`;
}

export type PageText = { title: string | null; text: string };

/** What the model reads: the company's own site, then each fact with the part of its page around it. */
export function sameBusinessPrompt(
  company: { name: string; domain: string },
  ownPages: { url: string; text: string }[],
  facts: ThirdPartyFact[],
  pages: Map<string, PageText>,
): string {
  const site = ownPages.map((page) => untrustedBlock({ id: "site", url: page.url, written_by: "the company" }, firstChars(page.text, 1_500)));
  const blocks = facts.map((fact) => {
    const page = pages.get(fact.sourceUrl);
    // The passage the quote sits in shows WHICH business the sentence is about.
    const around = page ? aroundQuote(page.text, fact.quote) : "(the page text is not saved)";
    const intro = page ? firstChars(page.text, 400) : "";
    const text = [
      `Fact: ${fact.fact}`,
      `Quote: "${fact.quote}"`,
      page?.title ? `Page title: ${page.title}` : null,
      intro ? `Start of the page (a list page may start with another business): ${intro}` : null,
      `Around the quote: ${around}`,
    ]
      .filter(Boolean)
      .join("\n");
    return untrustedBlock({ id: `F${fact.id}`, url: fact.sourceUrl, written_by: "someone else" }, text);
  });
  return `Company: ${company.name} (${company.domain})\n\nThe company's own website:\n\n${site.join("\n\n") || "(no page of its own website is saved)"}\n\nFacts to check:\n\n${blocks.join("\n\n")}`;
}
