import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { generateStructured } from "@/lib/ai/generate";
import { untrustedBlock } from "@/lib/ai/untrusted";
import { getDb } from "@/lib/db";
import { contacts, evidence, SIZE_KINDS, type SizeDetail } from "@/lib/db/schema";
import { describeSize, sizeSource } from "@/lib/qualify/size";
import { nameKey } from "./domain";
import { excerptAround, firstChars } from "./excerpt";
import type { LoadedPage } from "./pages";
import { roleMatches, roleSupportedByQuote } from "./people";
import { checkSizeFact } from "./size-facts";
import { verifyQuote, type VerifyOptions } from "./verify-quote";

// Evidence: the model reads the pages and proposes facts, each with an exact quote.
// Code then checks every quote against the saved page text. A fact whose quote is not found is
// stored as rejected (with the reason), counted in the run summary, and never shown or used.

// "size" is not here: it has its own pass (extractSize), whose numbers code checks and compares.
const FACT_CATEGORIES = ["location", "products", "sales_channels", "funding", "hiring", "expansion"] as const;

const personSchema = z.object({
  name: z.string().describe("Full name, as written on the page"),
  role: z.string().describe("Their role, using the page's own words"),
  quote: z.string().describe("Exact text from the page that shows the name AND the role"),
  page: z.string().describe("Label of the page the quote comes from, e.g. P1"),
});

const extractionSchema = z.object({
  // First, so the model decides it before listing facts.
  sameCompany: z.object({
    verdict: z.enum(["yes", "no", "unsure"]),
    reason: z.string().describe("One short sentence"),
  }),
  facts: z.array(
    z.object({
      category: z.enum(FACT_CATEGORIES),
      fact: z.string().describe("One plain-English sentence saying what the quote proves"),
      quote: z.string().describe("Exact text copied from the page"),
      page: z.string().describe("Label of the page the quote comes from, e.g. P1"),
    }),
  ),
  people: z.array(personSchema),
});

const peopleSchema = z.object({ people: z.array(personSchema) });

const locationSchema = z.object({
  facts: z.array(
    z.object({
      fact: z.string().describe("One plain-English sentence saying where the company is based"),
      quote: z.string().describe("Exact text copied from the page"),
      page: z.string().describe("Label of the page the quote comes from, e.g. P1"),
    }),
  ),
});

const sizeSchema = z.object({
  facts: z.array(
    z.object({
      kind: z.enum(SIZE_KINDS),
      number: z
        .number()
        .nullable()
        .describe(
          "employees: the number of people. revenue: yearly revenue in US dollars, as a plain number (25000000 for $25 million). " +
            "For a range, the LOWER end. null for public_company and owned_by_large_group.",
        ),
      fact: z.string().describe("One plain-English sentence saying what the quote proves"),
      quote: z.string().describe("Exact text copied from the page"),
      page: z.string().describe("Label of the page the quote comes from, e.g. P1"),
    }),
  ),
});

export type CompanyRef = { id: number; name: string; domain: string };

const QUOTE_RULES = `Quotes are checked by a computer against the page text, so:
- Copy the quote EXACTLY, character for character, from ONE page: 12 to 300 characters.
- Do not paraphrase, shorten with "...", join two sentences, or fix spelling.
- If you cannot copy text that proves a fact, leave the fact out.
- Write the page label (P1, P2, ...) of the page the quote comes from.`;

const PEOPLE_RULES = `people: only founders, co-founders, owners, the CEO, the COO, and heads of finance or operations, and only when a page names them together with their role. The quote must contain the person's full name and their role words (for example "founder").`;

function factInstructions(company: CompanyRef): string {
  return `You collect facts about ONE company, "${company.name}" (website ${company.domain}), for a US bookkeeping firm that is deciding whether to contact it.

First, sameCompany. We found this company through a page written by someone else (a news article or a job post), then looked up its website. Two different businesses can share a name. Do the pages written by someone else describe the same business as the pages written by the company?
- "no" only when they clearly describe a different business (for example: the article talks about a skincare brand, but the website sells software or marketing services).
- "unsure" when you cannot tell, or when no page was written by someone else.
- "yes" otherwise.

Only facts about this company. Some pages (news articles, lists, search results) talk about other companies too: ignore them.

Categories:
- location: where the company is based (city, state, country)
- products: what it sells
- sales_channels: where it sells (its own website, Shopify, Amazon, wholesale, retail stores, other marketplaces)
- size: number of employees or revenue
- funding: money raised, with the date when the page shows it
- hiring: open jobs (name the role)
- expansion: new sales channels, stores, retailers or countries

fact: one plain-English sentence that says only what the quote proves. Include dates and amounts when the quote has them. Add nothing that is not in the quote.

${QUOTE_RULES}

${PEOPLE_RULES}

At most 3 facts per category and at most 5 people. Return empty lists if the pages have nothing useful.`;
}

function peopleInstructions(company: CompanyRef): string {
  return `You look for the decision makers of ONE company, "${company.name}" (website ${company.domain}), in the pages below.

${PEOPLE_RULES}
Only people of THIS company: pages may mention people from other companies, and a page may be about a different business that shares the name (other products, another website). Ignore those.

${QUOTE_RULES}

At most 5 people. Return an empty list if no page names one.`;
}

function locationInstructions(company: CompanyRef): string {
  return `You look for ONE thing about the company "${company.name}" (website ${company.domain}): where it is based (headquarters, main office or main operations: city, state or country).

Only the place of THIS company. Pages may be about other companies, or about a different business that shares the name: ignore those. The quote must show the place AND tie it to this company (for example "based in", "headquartered in", "our studio in", an address).

${QUOTE_RULES}

At most 3 facts. Return an empty list if no page says where the company is based.`;
}

function sizeInstructions(company: CompanyRef): string {
  return `You look for ONE thing about the company "${company.name}" (website ${company.domain}): how big it is. The block "about" (when there is one) says what this company sells, to help you tell it apart from other businesses with the same name.

Kinds of facts:
- employees: how many people work there (a number, a range like "51-200", or words like "hundreds of employees" = 200).
- revenue: yearly revenue or sales in US dollars. NEVER a funding round, an investment or a valuation.
- public_company: the company itself is publicly traded (listed on a stock exchange).
- owned_by_large_group: the company itself was bought by, or belongs to, a large company or a private-equity group.

Only facts about THIS company. Many pages (data sites, lists, articles) talk about other companies, and some are about a different business that shares the name (other products, another website): ignore those. Data sites often give rough estimates; that is fine, we label them as estimates.

${QUOTE_RULES}

At most 4 facts. Return an empty list if no page says how big the company is.`;
}

/** Names the company goes by on a page: its name, and its domain without the ending ("hearthcandles"). */
export function companyNames(company: CompanyRef): string[] {
  return [company.name, company.domain.split(".").slice(0, -1).join(".")];
}

function labelPages(pages: LoadedPage[]): Map<string, LoadedPage> {
  return new Map(pages.map((page, index) => [`P${index + 1}`, page]));
}

function pagesPrompt(company: CompanyRef, labeled: Map<string, LoadedPage>): string {
  const blocks = [...labeled].map(([label, page]) => {
    const text =
      page.kind === "article" || page.kind === "search_result"
        ? excerptAround(page.text, companyNames(company))
        : firstChars(page.text);
    const attributes: Record<string, string> = { id: label, url: page.url, written_by: page.kind === "own_site" ? "the company" : "someone else" };
    if (page.publishedAt) attributes.published = page.publishedAt.toISOString().slice(0, 10);
    return untrustedBlock(attributes, text);
  });
  return `Company: ${company.name} (${company.domain})\n\nPages:\n\n${blocks.join("\n\n")}`;
}

/** Pages not written by the company must show the quote near the company's name. */
function verifyOptions(company: CompanyRef, page: LoadedPage): VerifyOptions {
  return page.kind === "article" || page.kind === "search_result" ? { nearCompany: { names: companyNames(company) } } : {};
}

export type EvidenceOutcome = { verified: number; rejected: number; contactsAdded: number };

type EvidenceRow = typeof evidence.$inferInsert;

function rejectedRow(company: CompanyRef, base: Omit<EvidenceRow, "companyId" | "verified" | "rejectionReason">, reason: string): EvidenceRow {
  return { ...base, companyId: company.id, verified: false, rejectionReason: reason };
}

async function saveFacts(
  company: CompanyRef,
  labeled: Map<string, LoadedPage>,
  facts: z.infer<typeof extractionSchema>["facts"],
): Promise<{ verified: number; rejected: number }> {
  const rows: EvidenceRow[] = [];
  const seen = new Set<string>();
  for (const fact of facts.slice(0, 30)) {
    const page = labeled.get(fact.page.trim().toUpperCase());
    const base = {
      category: fact.category,
      fact: fact.fact.trim().slice(0, 400),
      quote: fact.quote.trim().slice(0, 1000),
      sourceUrl: page?.url ?? `(the model named a page we did not give it: ${fact.page.slice(0, 20)})`,
      sourceTitle: page?.title ?? null,
    };
    const duplicateKey = `${fact.category}|${base.quote.toLowerCase()}`;
    if (seen.has(duplicateKey)) continue;
    seen.add(duplicateKey);

    if (!page) {
      rows.push(rejectedRow(company, base, "the quote names a page we did not give the model"));
      continue;
    }
    const check = verifyQuote(fact.quote, page.text, verifyOptions(company, page));
    rows.push(
      check.verified
        ? { ...base, companyId: company.id, verified: true, rejectionReason: null }
        : rejectedRow(company, base, check.reason),
    );
  }
  if (rows.length > 0) await getDb().insert(evidence).values(rows);
  const verified = rows.filter((row) => row.verified).length;
  return { verified, rejected: rows.length - verified };
}

async function savePeople(
  company: CompanyRef,
  labeled: Map<string, LoadedPage>,
  people: z.infer<typeof personSchema>[],
): Promise<EvidenceOutcome> {
  const db = getDb();
  const existing = await db.select({ name: contacts.name }).from(contacts).where(eq(contacts.companyId, company.id));
  const known = new Set(existing.map((row) => nameKey(row.name)));
  const outcome: EvidenceOutcome = { verified: 0, rejected: 0, contactsAdded: 0 };

  for (const person of people.slice(0, 8)) {
    const name = person.name.trim();
    const role = person.role.trim();
    // Not a decision maker (for example a marketing manager): not a fact we need at all.
    if (!roleMatches(role) || known.has(nameKey(name))) continue;

    const page = labeled.get(person.page.trim().toUpperCase());
    const base = {
      category: "contact" as const,
      fact: `${name} is ${role} at ${company.name}.`.slice(0, 400),
      quote: person.quote.trim().slice(0, 1000),
      sourceUrl: page?.url ?? `(the model named a page we did not give it: ${person.page.slice(0, 20)})`,
      sourceTitle: page?.title ?? null,
    };

    let reason: string | null = null;
    if (!page) reason = "the quote names a page we did not give the model";
    else if (name.split(/\s+/).length < 2 || name.length > 80) reason = "a full name is needed";
    else {
      const check = verifyQuote(person.quote, page.text, { ...verifyOptions(company, page), mustContain: name });
      if (!check.verified) reason = check.reason;
      else if (!roleSupportedByQuote(role, person.quote, name)) reason = "the quote does not show this role";
    }

    if (reason) {
      await db.insert(evidence).values(rejectedRow(company, base, reason));
      outcome.rejected += 1;
      continue;
    }

    const [row] = await db
      .insert(evidence)
      .values({ ...base, companyId: company.id, verified: true, rejectionReason: null })
      .returning({ id: evidence.id });
    await db.insert(contacts).values({ companyId: company.id, name, title: role, sourceUrl: page!.url, evidenceId: row.id });
    known.add(nameKey(name));
    outcome.verified += 1;
    outcome.contactsAdded += 1;
  }
  return outcome;
}

/**
 * Reads the company's pages, extracts facts and people, verifies every quote and saves the result.
 * If the model says the source page and the website describe two different businesses, nothing
 * is saved and `otherCompany` explains why: we cannot know which website is the brand's.
 */
export async function extractEvidence(
  company: CompanyRef,
  pages: LoadedPage[],
): Promise<EvidenceOutcome & { otherCompany: string | null }> {
  const labeled = labelPages(pages);
  const answer = await generateStructured({
    purpose: "extract_evidence",
    schema: extractionSchema,
    instructions: factInstructions(company),
    prompt: pagesPrompt(company, labeled),
    companyId: company.id,
  });
  const hasOutsidePage = pages.some((page) => page.kind !== "own_site");
  if (answer.sameCompany.verdict === "no" && hasOutsidePage) {
    return { verified: 0, rejected: 0, contactsAdded: 0, otherCompany: answer.sameCompany.reason.slice(0, 200) };
  }
  const facts = await saveFacts(company, labeled, answer.facts);
  const people = await savePeople(company, labeled, answer.people);
  return {
    verified: facts.verified + people.verified,
    rejected: facts.rejected + people.rejected,
    contactsAdded: people.contactsAdded,
    otherCompany: null,
  };
}

/** Whether we already have a verified fact about where the company is based. */
export async function hasVerifiedLocation(companyId: number): Promise<boolean> {
  const rows = await getDb()
    .select({ id: evidence.id })
    .from(evidence)
    .where(and(eq(evidence.companyId, companyId), eq(evidence.category, "location"), eq(evidence.verified, true)))
    .limit(1);
  return rows.length > 0;
}

/**
 * A location-only pass over extra pages (used when the website never says where the company is
 * based). The facts go through the same quote check as every other fact.
 */
export async function extractLocation(company: CompanyRef, pages: LoadedPage[]): Promise<{ verified: number; rejected: number }> {
  if (pages.length === 0) return { verified: 0, rejected: 0 };
  const labeled = labelPages(pages);
  const answer = await generateStructured({
    purpose: "extract_location",
    schema: locationSchema,
    instructions: locationInstructions(company),
    prompt: pagesPrompt(company, labeled),
    companyId: company.id,
  });
  return saveFacts(
    company,
    labeled,
    answer.facts.map((item) => ({ ...item, category: "location" as const })),
  );
}

export type SizeOutcome = { verified: number; rejected: number };

/**
 * The size pass: reads the pages for employee counts, revenue, or signs of a large company. Each
 * fact must pass the usual quote check (on the page, and near the company's name on other people's
 * pages), and code must find the claimed number in the quote. Code writes the fact sentence, so a
 * number from someone else's page is always labeled as an estimate with its site.
 * Earlier size facts of the company are replaced, so running it again never piles them up.
 */
export async function extractSize(company: CompanyRef, pages: LoadedPage[], whatItSells: string | null): Promise<SizeOutcome> {
  const db = getDb();
  const labeled = labelPages(pages);
  const answer =
    pages.length === 0
      ? { facts: [] }
      : await generateStructured({
          purpose: "extract_size",
          schema: sizeSchema,
          instructions: sizeInstructions(company),
          // The "about" sentence was written from web text, so it stays inside an untrusted block too.
          prompt: [whatItSells ? untrustedBlock({ id: "about" }, whatItSells) : null, pagesPrompt(company, labeled)]
            .filter(Boolean)
            .join("\n\n"),
          companyId: company.id,
        });

  const rows: EvidenceRow[] = [];
  const seen = new Set<string>();
  for (const item of answer.facts.slice(0, 8)) {
    const page = labeled.get(item.page.trim().toUpperCase());
    const quote = item.quote.trim().slice(0, 1000);
    const duplicateKey = `${item.kind}|${quote.toLowerCase()}`;
    if (seen.has(duplicateKey)) continue;
    seen.add(duplicateKey);

    const base = {
      category: "size" as const,
      fact: item.fact.trim().slice(0, 400),
      quote,
      sourceUrl: page?.url ?? `(the model named a page we did not give it: ${item.page.slice(0, 20)})`,
      sourceTitle: page?.title ?? null,
    };
    if (!page) {
      rows.push(rejectedRow(company, base, "the quote names a page we did not give the model"));
      continue;
    }
    const quoteCheck = verifyQuote(item.quote, page.text, verifyOptions(company, page));
    if (!quoteCheck.verified) {
      rows.push(rejectedRow(company, base, quoteCheck.reason));
      continue;
    }
    const numberCheck = checkSizeFact(item.kind, item.number, item.quote);
    if (!numberCheck.ok) {
      rows.push(rejectedRow(company, base, numberCheck.reason));
      continue;
    }
    // Only a page the company did not write (a data site, an article) gives an estimate.
    const estimate = page.kind === "article" || page.kind === "search_result";
    // For a range or an open range ("51-200", "$10M+") the rest is kept too, so the app can show it as written.
    const sizeDetail: SizeDetail =
      numberCheck.value === null
        ? { kind: item.kind, value: null, estimate }
        : { kind: item.kind, value: numberCheck.value, estimate, high: numberCheck.high, orMore: numberCheck.orMore };
    // Code writes the sentence for numbers, so the label and the number are always the checked ones.
    const fact =
      item.kind === "employees" || item.kind === "revenue"
        ? `${describeSize(sizeDetail)} (${sizeSource({ estimate, sourceUrl: page.url })}).`
        : `${base.fact.replace(/\.\s*$/, "")} (${sizeSource({ estimate: false, sourceUrl: page.url })}).`;
    rows.push({ ...base, fact: fact.charAt(0).toUpperCase() + fact.slice(1), companyId: company.id, verified: true, rejectionReason: null, sizeDetail });
  }

  // Replace the earlier size facts only now that the new answer is in: a failed call keeps the old ones.
  await db.delete(evidence).where(and(eq(evidence.companyId, company.id), eq(evidence.category, "size")));
  if (rows.length > 0) await db.insert(evidence).values(rows);
  const verified = rows.filter((row) => row.verified).length;
  return { verified, rejected: rows.length - verified };
}

/** A second, people-only pass over extra pages (used when the first pass found no decision maker). */
export async function extractPeople(company: CompanyRef, pages: LoadedPage[]): Promise<EvidenceOutcome> {
  if (pages.length === 0) return { verified: 0, rejected: 0, contactsAdded: 0 };
  const labeled = labelPages(pages);
  const answer = await generateStructured({
    purpose: "extract_people",
    schema: peopleSchema,
    instructions: peopleInstructions(company),
    prompt: pagesPrompt(company, labeled),
    companyId: company.id,
  });
  return savePeople(company, labeled, answer.people);
}
