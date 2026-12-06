import "server-only";
import { eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { candidates, companies, contacts, evidence, events, qualifications } from "@/lib/db/schema";
import { qualifyCompany } from "@/lib/qualify/qualify-company";
import { TIER_LABELS } from "@/lib/qualify/rubric";
import { hideSecrets } from "@/lib/secrets";
import { isBlockedDomain, normalizeDomain } from "./domain";
import { companyNames, extractEvidence, extractLocation, extractPeople, hasVerifiedLocation, type CompanyRef } from "./evidence";
import { mentionsCompany } from "./excerpt";
import { fetchDirect } from "./fetch-page";
import { loadAboutPage, loadHomepage, loadPage, savePage, type LoadedPage, type PageKind } from "./pages";
import { detectShopify, shopifyFact } from "./shopify";
import { tavilySearch } from "./tavily";
import { findOfficialWebsite } from "./website";

// Research of one company, start to finish:
//   website → company row → pages → Shopify check → evidence → contacts → qualification.

export type Candidate = typeof candidates.$inferSelect;
type Company = typeof companies.$inferSelect;

export type CompanyReport = {
  name: string;
  domain: string | null;
  status: "done" | "failed" | "skipped";
  note?: string;
  tier?: keyof typeof TIER_LABELS;
  score?: number;
  needsReview?: boolean;
  verified: number;
  rejected: number;
};

type SourceInfo = { url: string; signal: Candidate["signal"]; publishedAt: Date | null } | null;

/** Removes earlier research of a company, so a rerun never mixes old and new evidence. */
async function clearResearch(companyId: number) {
  const db = getDb();
  // Contacts point at evidence, so they go first.
  await db.delete(contacts).where(eq(contacts.companyId, companyId));
  await db.delete(qualifications).where(eq(qualifications.companyId, companyId));
  await db.delete(evidence).where(eq(evidence.companyId, companyId));
}

/** The code-run Shopify check. A positive result is saved as one verified "platform" fact. */
async function checkShopify(company: CompanyRef, origin: string, html: string | null): Promise<boolean> {
  const productsUrl = `${origin}/products.json?limit=1`;
  const products = await fetchDirect(productsUrl);
  const result = detectShopify({ productsJson: products.ok ? products.body : null, html });
  if (!result.isShopify) return false;

  await getDb()
    .insert(evidence)
    .values({
      companyId: company.id,
      category: "platform",
      fact: shopifyFact(result.marker),
      quote:
        result.marker === "products.json"
          ? "The store's /products.json address answers with a Shopify product list."
          : `The home page loads files from Shopify (${result.marker}).`,
      sourceUrl: result.marker === "products.json" ? productsUrl : `${origin}/`,
      // Verified by code: we made the request and saw the answer ourselves.
      verified: true,
    });
  return true;
}

/** Up to 4 pages from one web search, kept only when they mention the company. */
async function searchPages(company: CompanyRef, query: string): Promise<LoadedPage[]> {
  const hits = await tavilySearch({ query, maxResults: 5, rawText: true });
  const pages: LoadedPage[] = [];
  for (const hit of hits) {
    const text = hit.rawContent?.trim() || hit.content.trim();
    if (text.length < 200 || !mentionsCompany(text, companyNames(company))) continue;
    const publishedAt = hit.publishedDate ? new Date(hit.publishedDate) : null;
    const saved = await savePage({
      url: hit.url,
      title: hit.title || null,
      text,
      fetchMethod: "tavily_search",
      publishedAt: publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt : null,
    });
    const kind: PageKind = normalizeDomain(hit.url) === company.domain ? "own_site" : "search_result";
    pages.push({ url: hit.url, kind, title: saved.title, text: saved.text, publishedAt: saved.publishedAt });
    if (pages.length === 4) break;
  }
  return pages;
}

async function countEvidence(companyId: number) {
  const rows = await getDb()
    .select({ verified: evidence.verified })
    .from(evidence)
    .where(eq(evidence.companyId, companyId));
  const verified = rows.filter((row) => row.verified).length;
  return { verified, rejected: rows.length - verified };
}

/** Researches one company that already has a row. Throws on failure; the caller records it. */
export async function researchCompany(company: Company, source: SourceInfo, log: (line: string) => void): Promise<CompanyReport> {
  const ref: CompanyRef = { id: company.id, name: company.name, domain: company.domain };
  const db = getDb();
  await clearResearch(company.id);
  await db.update(companies).set({ researchStatus: "pending", researchError: null }).where(eq(companies.id, company.id));

  const home = await loadHomepage(company.domain);
  if (!home) throw new Error("We could not read the company's website.");
  const pages: LoadedPage[] = [home.page];

  const about = await loadAboutPage(home);
  if (about) pages.push(about);

  if (source) {
    const sourceDomain = normalizeDomain(source.url);
    const kind: PageKind =
      sourceDomain === company.domain ? "own_site" : source.signal === "hiring" ? "job_post" : "article";
    const sourcePage = await loadPage(source.url, kind, source.publishedAt);
    if (sourcePage && !pages.some((page) => page.url === sourcePage.url)) pages.push(sourcePage);
  }
  log(`    read ${pages.length} page${pages.length === 1 ? "" : "s"}: ${pages.map((page) => page.kind).join(", ")}`);

  const isShopify = await checkShopify(ref, home.origin, home.html);
  if (isShopify) log("    Shopify store: yes (checked automatically)");

  const extraction = await extractEvidence(ref, pages);
  if (extraction.otherCompany) {
    // The article (or job post) and the website describe two different businesses that share a
    // name. We cannot tell which website is the brand's, so nothing about it is kept or shown.
    const note = "the website we found belongs to a different business with the same name";
    await clearResearch(company.id);
    await db.update(companies).set({ researchStatus: "skipped", researchError: note }).where(eq(companies.id, company.id));
    await db.update(candidates).set({ status: "skipped", skipReason: note }).where(eq(candidates.companyId, company.id));
    log(`    different business: ${extraction.otherCompany}`);
    return { name: company.name, domain: company.domain, status: "skipped", note, verified: 0, rejected: 0 };
  }

  const [anyContact] = await db.select({ id: contacts.id }).from(contacts).where(eq(contacts.companyId, company.id)).limit(1);
  if (!anyContact) {
    const extra = await searchPages(ref, `${company.name} founder`);
    log(`    no decision maker on the site: searched "${company.name} founder" (${extra.length} useful page${extra.length === 1 ? "" : "s"})`);
    await extractPeople(ref, extra);
  }

  // Many small brands never say on their site where they are based. The US gate needs it, so when
  // it is still unknown we do ONE web search and read it with the same quote check.
  if (!(await hasVerifiedLocation(company.id))) {
    const extra = await searchPages(ref, `${company.name} headquarters based in`);
    const found = await extractLocation(ref, extra);
    log(`    location not on the site: searched "${company.name} headquarters based in" (${extra.length} useful page${extra.length === 1 ? "" : "s"}, ${found.verified} verified fact${found.verified === 1 ? "" : "s"})`);
  }

  const result = await qualifyCompany(ref);
  await db
    .update(companies)
    .set({ researchStatus: "done", researchError: null, researchedAt: new Date() })
    .where(eq(companies.id, company.id));
  await db.insert(events).values({
    actor: "agent",
    action: "research.company_done",
    reason: result.summary,
    companyId: company.id,
    data: { score: result.score, tier: result.tier, needsReview: result.needsReview },
  });

  return {
    name: company.name,
    domain: company.domain,
    status: "done",
    tier: result.tier,
    score: result.score,
    needsReview: result.needsReview,
    ...(await countEvidence(company.id)),
  };
}

/** Marks a company as failed with a plain-English reason. One failure never stops the run. */
export async function recordFailure(companyId: number, error: unknown): Promise<string> {
  const message = hideSecrets(error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 300);
  await getDb()
    .update(companies)
    .set({ researchStatus: "failed", researchError: message })
    .where(eq(companies.id, companyId));
  return message;
}

async function skipCandidate(candidate: Candidate, reason: string, companyId: number | null = null): Promise<CompanyReport> {
  await getDb()
    .update(candidates)
    .set({ status: "skipped", skipReason: reason, companyId })
    .where(eq(candidates.id, candidate.id));
  return { name: candidate.name, domain: candidate.domain, status: "skipped", note: reason, verified: 0, rejected: 0 };
}

/**
 * Turns a discovered brand into a company and researches it.
 * Skips (without counting it as researched) when there is no official website or the company
 * is already known.
 */
export async function researchCandidate(candidate: Candidate, log: (line: string) => void): Promise<CompanyReport> {
  const db = getDb();
  let domain = candidate.domain;
  if (!domain) {
    const site = await findOfficialWebsite(candidate.name);
    if (!site) return skipCandidate(candidate, "no official website found");
    domain = site.domain;
  }
  if (isBlockedDomain(domain)) return skipCandidate(candidate, "the address is not the brand's own website");

  const [existing] = await db.select().from(companies).where(eq(companies.domain, domain)).limit(1);
  if (existing) return skipCandidate(candidate, `same company as ${existing.name} (already in the list)`, existing.id);

  const [company] = await db
    .insert(companies)
    .values({ name: candidate.name, domain, websiteUrl: `https://${domain}`, researchStatus: "pending" })
    .returning();
  await db.update(candidates).set({ domain, companyId: company.id }).where(eq(candidates.id, candidate.id));

  try {
    const report = await researchCompany(company, sourceOf(candidate), log);
    // A "skipped" report already marked the candidate with its reason.
    if (report.status === "done") await db.update(candidates).set({ status: "done" }).where(eq(candidates.id, candidate.id));
    return report;
  } catch (error) {
    const message = await recordFailure(company.id, error);
    await db.update(candidates).set({ status: "failed", skipReason: message }).where(eq(candidates.id, candidate.id));
    return { name: company.name, domain, status: "failed", note: message, verified: 0, rejected: 0 };
  }
}

export function sourceOf(candidate: Candidate | undefined): SourceInfo {
  return candidate ? { url: candidate.sourceUrl, signal: candidate.signal, publishedAt: candidate.sourcePublishedAt } : null;
}

/** The discovery record that led to a company (for its source article or job post). */
export async function candidateFor(companyId: number): Promise<Candidate | undefined> {
  const [row] = await getDb().select().from(candidates).where(eq(candidates.companyId, companyId)).limit(1);
  return row;
}

/** New candidates, alternating between the three signals so a short run sees a mix. */
export async function newCandidatesInTurn(): Promise<Candidate[]> {
  const rows = await getDb().select().from(candidates).where(eq(candidates.status, "new")).orderBy(candidates.id);
  const bySignal = new Map<string, Candidate[]>();
  for (const row of rows) bySignal.set(row.signal, [...(bySignal.get(row.signal) ?? []), row]);
  const queues = [...bySignal.values()];
  const ordered: Candidate[] = [];
  while (queues.some((queue) => queue.length > 0)) {
    for (const queue of queues) {
      const next = queue.shift();
      if (next) ordered.push(next);
    }
  }
  return ordered;
}

/**
 * Companies to research again: unfinished ones (a run stopped halfway) and failed ones (often a
 * used-up AI quota, which passes), or also the finished ones with --force.
 */
export async function companiesToRedo(force: boolean): Promise<Company[]> {
  const statuses = force ? (["pending", "failed", "done"] as const) : (["pending", "failed"] as const);
  return getDb()
    .select()
    .from(companies)
    .where(inArray(companies.researchStatus, [...statuses]))
    .orderBy(companies.id);
}
