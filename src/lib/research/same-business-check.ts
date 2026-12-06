import "server-only";
import { and, eq, ilike, inArray, ne } from "drizzle-orm";
import { generateStructured } from "@/lib/ai/generate";
import { getDb } from "@/lib/db";
import { evidence, sourcePages } from "@/lib/db/schema";
import type { CompanyRef } from "./evidence";
import {
  decideSameBusiness,
  isThirdParty,
  sameBusinessInstructions,
  sameBusinessPrompt,
  sameBusinessSchema,
  type Decision,
  type PageText,
  type ThirdPartyFact,
} from "./same-business";

/** Facts per question. A company rarely has more than 10; the cap keeps one answer short. */
const FACTS_PER_CALL = 12;

export type SameBusinessOutcome = {
  checked: number;
  rejected: number;
  /** Plain-English list of what was removed, for the run summary. */
  removed: { id: number; category: string; fact: string; sourceUrl: string; reason: string }[];
};

/** The company's own pages we saved: its home page first, then anything else on its own site. */
async function savedOwnPages(domain: string): Promise<{ url: string; text: string }[]> {
  // The database narrows it down; the host check below makes sure "brand.com" is not just part of a longer address.
  const rows = await getDb()
    .select({ url: sourcePages.url, text: sourcePages.text })
    .from(sourcePages)
    .where(ilike(sourcePages.url, `%${domain}%`))
    .limit(30);
  const own = rows.filter((row) => {
    try {
      const host = new URL(row.url).hostname.replace(/^www\./, "");
      return host === domain || host.endsWith(`.${domain}`);
    } catch {
      return false;
    }
  });
  const isHome = (url: string) => /^https?:\/\/(www\.)?[^/]+\/?$/.test(url);
  return own.sort((a, b) => Number(isHome(b.url)) - Number(isHome(a.url))).slice(0, 2);
}

/**
 * Checks every verified fact of the company that came from a page someone else wrote. The model says
 * whether that page is about the same business as the company's website; code keeps a fact only for a
 * clear "yes" and marks every other one as not verified, with the reason (nothing is deleted).
 * One question per company (twelve facts at most each), no page is fetched: only saved text is read.
 */
export async function checkSameBusiness(company: CompanyRef): Promise<SameBusinessOutcome> {
  const db = getDb();
  const rows = await db
    .select({ id: evidence.id, category: evidence.category, fact: evidence.fact, quote: evidence.quote, sourceUrl: evidence.sourceUrl })
    .from(evidence)
    // "platform" is our own check of the company's own store, not a fact from another page.
    .where(and(eq(evidence.companyId, company.id), eq(evidence.verified, true), ne(evidence.category, "platform")))
    .orderBy(evidence.id);
  const facts: ThirdPartyFact[] = rows.filter((row) => isThirdParty(row.sourceUrl, company.domain));
  if (facts.length === 0) return { checked: 0, rejected: 0, removed: [] };

  const pageRows = await db
    .select({ url: sourcePages.url, title: sourcePages.title, text: sourcePages.text })
    .from(sourcePages)
    .where(inArray(sourcePages.url, [...new Set(facts.map((fact) => fact.sourceUrl))]));
  const pages = new Map<string, PageText>(pageRows.map((row) => [row.url, { title: row.title, text: row.text }]));
  const ownPages = await savedOwnPages(company.domain);

  const decisions: Decision[] = [];
  for (let start = 0; start < facts.length; start += FACTS_PER_CALL) {
    const chunk = facts.slice(start, start + FACTS_PER_CALL);
    const answer = await generateStructured({
      purpose: "check_same_business",
      schema: sameBusinessSchema,
      instructions: sameBusinessInstructions(company),
      prompt: sameBusinessPrompt(company, ownPages, chunk, pages),
      companyId: company.id,
    });
    decisions.push(...decideSameBusiness(chunk, answer));
  }

  const removed: SameBusinessOutcome["removed"] = [];
  for (const decision of decisions.filter((item) => !item.keep)) {
    await db.update(evidence).set({ verified: false, rejectionReason: decision.reason }).where(eq(evidence.id, decision.id));
    const fact = facts.find((item) => item.id === decision.id)!;
    removed.push({ id: fact.id, category: fact.category, fact: fact.fact, sourceUrl: fact.sourceUrl, reason: decision.reason });
  }
  return { checked: facts.length, rejected: removed.length, removed };
}
