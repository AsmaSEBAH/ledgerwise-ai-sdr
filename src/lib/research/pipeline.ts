import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { isDailyQuotaUsedUp } from "@/lib/ai/run-chain";
import { getDb } from "@/lib/db";
import { candidates, companies, contacts, evidence, events, qualifications } from "@/lib/db/schema";
import { qualifyCompany, requalifyFromSaved } from "@/lib/qualify/qualify-company";
import { TIER_LABELS } from "@/lib/qualify/rubric";
import type { Tier } from "@/lib/qualify/score";
import { hideSecrets } from "@/lib/secrets";
import { isBlockedDomain, normalizeDomain } from "./domain";
import {
  companyNames,
  extractEvidence,
  extractLocation,
  extractPeople,
  extractSize,
  hasVerifiedLocation,
  type CompanyRef,
} from "./evidence";
import { mentionsCompany } from "./excerpt";
import { fetchDirect } from "./fetch-page";
import { loadAboutPage, loadHomepage, loadPage, loadSavedPage, savePage, type LoadedPage, type PageKind } from "./pages";
import { SAME_BUSINESS_VERSION } from "./same-business";
import { checkSameBusiness, type SameBusinessOutcome } from "./same-business-check";
import { detectShopify, shopifyFact } from "./shopify";
import { isTavilyFatal, tavilySearch } from "./tavily";
import { findOfficialWebsite } from "./website";

// Research of one company, start to finish:
//   website → company row → pages → Shopify check → evidence → contacts → location → size → qualification.

/** events.action of a finished size check: tells the run which companies still need one. */
const SIZE_CHECKED = "research.size_checked";
// Which version of the size checks a company was checked with; an older one counts as not done.
// Version 1 read glued data-site text ("$38.1Mper year", "152Employees") wrongly and rejected it.
const SIZE_CHECK_VERSION = 2;

/** events.action of a finished same-business check (Phase 2d): which companies still need one. */
const SAME_BUSINESS_CHECKED = "research.same_business_checked";

/** Saved on a company that was cut off by the daily AI quota; the next run starts with it. */
const QUOTA_NOTE = "The free AI quota for today ran out while researching this company. The next run starts with it.";

/** The company's website could not be read (directly or through Tavily). Retrying every run only wastes a slot. */
export class WebsiteUnreadableError extends Error {
  constructor() {
    super("we could not read the company's website");
    this.name = "WebsiteUnreadableError";
  }
}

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
  /** The size verdict code reached ("yes" = fits, "no" = too big or too small) and its reason. */
  size?: { verdict: "yes" | "no" | "unknown"; reason: string };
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

/** What the company sells, from its own verified facts: helps the size pass tell it from namesakes. */
async function whatItSells(companyId: number): Promise<string | null> {
  const [row] = await getDb()
    .select({ fact: evidence.fact })
    .from(evidence)
    .where(and(eq(evidence.companyId, companyId), eq(evidence.category, "products"), eq(evidence.verified, true)))
    .limit(1);
  return row?.fact ?? null;
}

/**
 * The size check: ONE web search "<brand> employees revenue" (1 credit, then cached), read together
 * with the pages we already have for the company. Code then checks every number and decides the
 * size when the company is qualified (qualify/size.ts).
 */
async function checkSize(company: CompanyRef, knownPages: LoadedPage[], log: (line: string) => void) {
  const query = `${company.name} employees revenue`;
  const found = await searchPages(company, query);
  const pages = [...knownPages];
  for (const page of found) if (!pages.some((known) => known.url === page.url)) pages.push(page);
  const outcome = await extractSize(company, pages, await whatItSells(company.id));
  log(
    `    size: searched "${query}" (${found.length} useful page${found.length === 1 ? "" : "s"}, ` +
      `${outcome.verified} verified size fact${outcome.verified === 1 ? "" : "s"}, ${outcome.rejected} rejected)`,
  );
  return outcome;
}

/**
 * The same-business check (Phase 2d): every fact that came from a search result or a page someone
 * else wrote must be about THE SAME business as the company's website, or it is not used.
 */
async function checkThirdPartyFacts(company: CompanyRef, log: (line: string) => void): Promise<SameBusinessOutcome> {
  const outcome = await checkSameBusiness(company);
  log(
    `    same-business check: ${outcome.checked} fact${outcome.checked === 1 ? "" : "s"} from other websites checked, ${outcome.rejected} rejected` +
      outcome.removed.map((item) => `\n      removed: ${item.fact} (${item.sourceUrl}) - ${item.reason}`).join(""),
  );
  return outcome;
}

function sameBusinessEvent(companyId: number, outcome: SameBusinessOutcome, extra: Record<string, unknown> = {}) {
  return {
    actor: "agent" as const,
    action: SAME_BUSINESS_CHECKED,
    reason: `Same-business check: ${outcome.checked} fact${outcome.checked === 1 ? "" : "s"} from other websites checked, ${outcome.rejected} not used.`,
    companyId,
    data: { version: SAME_BUSINESS_VERSION, checked: outcome.checked, rejected: outcome.rejected, removed: outcome.removed, ...extra },
  };
}

function sizeOfResult(result: { criteria: { criterion: string; verdict: "yes" | "no" | "unknown"; reason: string }[] }) {
  const size = result.criteria.find((item) => item.criterion === "size_fits");
  return size ? { verdict: size.verdict, reason: size.reason } : undefined;
}

/** Who wrote the page that led us to the company decides how strictly its quotes are checked. */
function sourcePageKind(companyDomain: string, source: NonNullable<SourceInfo>): PageKind {
  if (normalizeDomain(source.url) === companyDomain) return "own_site";
  return source.signal === "hiring" ? "job_post" : "article";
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
  if (!home) throw new WebsiteUnreadableError();
  const pages: LoadedPage[] = [home.page];

  const about = await loadAboutPage(home);
  if (about) pages.push(about);

  if (source) {
    const sourcePage = await loadPage(source.url, sourcePageKind(company.domain, source), source.publishedAt);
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

  // Size: a company that is clearly too big already has a finance team (Not a fit).
  await checkSize(ref, pages, log);

  // Last check before the facts are judged: do the facts from other websites describe THIS business?
  const sameBusiness = await checkThirdPartyFacts(ref, log);

  const result = await qualifyCompany(ref, { after: "new research" });
  await db
    .update(companies)
    .set({ researchStatus: "done", researchError: null, researchedAt: new Date() })
    .where(eq(companies.id, company.id));
  await db.insert(events).values([
    sameBusinessEvent(company.id, sameBusiness),
    {
      actor: "agent",
      action: "research.company_done",
      reason: result.summary,
      companyId: company.id,
      data: { score: result.score, tier: result.tier, needsReview: result.needsReview },
    },
    {
      actor: "agent",
      action: SIZE_CHECKED,
      reason: `Size check: ${sizeOfResult(result)?.reason ?? "no answer"}`,
      companyId: company.id,
      data: { version: SIZE_CHECK_VERSION },
    },
  ]);

  return {
    name: company.name,
    domain: company.domain,
    status: "done",
    tier: result.tier,
    score: result.score,
    needsReview: result.needsReview,
    size: sizeOfResult(result),
    ...(await countEvidence(company.id)),
  };
}

/**
 * What to do when researching a company throws. One failing company never stops the run, except
 * when every next one would fail too: no Tavily credits, or every AI model out of quota for the day.
 * Both rethrow after the company is marked, so the next run picks it up first.
 */
async function handleResearchError(company: Company, candidate: Candidate | undefined, error: unknown): Promise<CompanyReport> {
  const db = getDb();
  if (error instanceof WebsiteUnreadableError) {
    // Not "failed": a failed company is retried by every run, and a website that neither a direct
    // request nor Tavily could read will not come back by itself.
    await clearResearch(company.id);
    await db.update(companies).set({ researchStatus: "skipped", researchError: error.message }).where(eq(companies.id, company.id));
    if (candidate) await db.update(candidates).set({ status: "skipped", skipReason: error.message }).where(eq(candidates.id, candidate.id));
    return { name: company.name, domain: company.domain, status: "skipped", note: error.message, verified: 0, rejected: 0 };
  }

  const message = await recordFailure(company.id, isDailyQuotaUsedUp(error) ? QUOTA_NOTE : error);
  // "failed", not "new": the company row exists, and companiesToRedo() picks it up first next time.
  if (candidate) await db.update(candidates).set({ status: "failed", skipReason: message }).where(eq(candidates.id, candidate.id));
  if (isDailyQuotaUsedUp(error) || isTavilyFatal(error)) throw error;
  return { name: company.name, domain: company.domain, status: "failed", note: message, verified: 0, rejected: 0 };
}

/** Researches again a company that failed or was left halfway (or any company, with --force). */
export async function researchAgain(company: Company, log: (line: string) => void): Promise<CompanyReport> {
  const candidate = await candidateFor(company.id);
  try {
    const report = await researchCompany(company, sourceOf(candidate), log);
    // Its discovery record said "failed" from the earlier try: keep the two in step.
    if (report.status === "done" && candidate) {
      await getDb().update(candidates).set({ status: "done", skipReason: null }).where(eq(candidates.id, candidate.id));
    }
    return report;
  } catch (error) {
    return handleResearchError(company, candidate, error);
  }
}

// ---------- Size check of companies researched before it existed ----------

export type RecheckReport = {
  name: string;
  domain: string;
  before: { tier: Tier; score: number } | null;
  after: { tier: Tier; score: number };
  size: { verdict: "yes" | "no" | "unknown"; reason: string } | undefined;
};

/** Finished companies with no size check yet (researched before it existed), or one from an older version. */
export async function companiesWithoutSizeCheck(): Promise<Company[]> {
  const db = getDb();
  const checked = await db
    .select({ companyId: events.companyId, version: sql<number>`coalesce((${events.data}->>'version')::int, 1)` })
    .from(events)
    .where(eq(events.action, SIZE_CHECKED));
  const ids = new Set(checked.filter((row) => row.version >= SIZE_CHECK_VERSION).map((row) => row.companyId));
  const done = await db.select().from(companies).where(eq(companies.researchStatus, "done")).orderBy(companies.id);
  return done.filter((company) => !ids.has(company.id));
}

/**
 * The pages we already saved for a company, read again WITHOUT fetching anything: its own pages that
 * gave verified facts, and the article or job post that led us to it.
 */
async function savedPagesOf(company: Company): Promise<LoadedPage[]> {
  const candidate = await candidateFor(company.id);
  const cited = await getDb()
    .selectDistinct({ url: evidence.sourceUrl })
    .from(evidence)
    .where(and(eq(evidence.companyId, company.id), eq(evidence.verified, true)));
  const wanted: { url: string; kind: PageKind }[] = cited
    .filter((row) => normalizeDomain(row.url) === company.domain)
    .map((row) => ({ url: row.url, kind: "own_site" as const }));
  const source = sourceOf(candidate);
  if (source && !wanted.some((item) => item.url === source.url)) {
    wanted.push({ url: source.url, kind: sourcePageKind(company.domain, source) });
  }

  const pages: LoadedPage[] = [];
  for (const { url, kind } of wanted) {
    const page = await loadSavedPage(url, kind);
    if (page) pages.push(page);
  }
  return pages;
}

/**
 * For a company researched before the size check existed: runs the size check on the pages we
 * already have plus one search, then qualifies it again. Nothing else is researched again.
 */
export async function recheckSize(company: Company, log: (line: string) => void): Promise<RecheckReport> {
  const db = getDb();
  const ref: CompanyRef = { id: company.id, name: company.name, domain: company.domain };
  const [before] = await db
    .select({ tier: qualifications.tier, score: qualifications.score })
    .from(qualifications)
    .where(eq(qualifications.companyId, company.id))
    .limit(1);

  const pages = await savedPagesOf(company);
  log(`    re-read ${pages.length} saved page${pages.length === 1 ? "" : "s"} (nothing fetched again)`);
  await checkSize(ref, pages, log);
  // The size facts are new, and they come from other websites: same question as in a new research.
  const sameBusiness = await checkThirdPartyFacts(ref, log);
  const result = await qualifyCompany(ref, { after: "the size check" });
  const size = sizeOfResult(result);
  await db.insert(events).values([
    sameBusinessEvent(company.id, sameBusiness, { during: "size check" }),
    {
      actor: "agent",
      action: SIZE_CHECKED,
      reason: `Size check (company researched before it existed): ${size?.reason ?? "no answer"}`,
      companyId: company.id,
      data: { version: SIZE_CHECK_VERSION, before: before ?? null, after: { tier: result.tier, score: result.score } },
    },
  ]);
  return { name: company.name, domain: company.domain, before: before ?? null, after: { tier: result.tier, score: result.score }, size };
}

// ---------- Same-business check of companies researched before it existed ----------

export type SameBusinessReport = {
  name: string;
  domain: string;
  checked: number;
  rejected: number;
  removed: SameBusinessOutcome["removed"];
  before: { tier: Tier; score: number } | null;
  after: { tier: Tier; score: number } | null;
};

/** Finished companies whose facts from other websites were never checked, or checked with an older question. */
export async function companiesWithoutSameBusinessCheck(): Promise<Company[]> {
  const db = getDb();
  const checked = await db
    .select({ companyId: events.companyId, version: sql<number>`coalesce((${events.data}->>'version')::int, 1)` })
    .from(events)
    .where(eq(events.action, SAME_BUSINESS_CHECKED));
  const ids = new Set(checked.filter((row) => row.version >= SAME_BUSINESS_VERSION).map((row) => row.companyId));
  const done = await db.select().from(companies).where(eq(companies.researchStatus, "done")).orderBy(companies.id);
  return done.filter((company) => !ids.has(company.id));
}

/**
 * Checks the facts already saved for a company (no page is fetched, only saved text is read). When
 * facts were removed, the company is qualified again from its earlier answers, without a model call:
 * an answer that relied on a removed fact becomes "not confirmed" (see requalifyFromSaved).
 */
export async function recheckSameBusiness(company: Company, log: (line: string) => void): Promise<SameBusinessReport> {
  const db = getDb();
  const ref: CompanyRef = { id: company.id, name: company.name, domain: company.domain };
  const [before] = await db
    .select({ tier: qualifications.tier, score: qualifications.score })
    .from(qualifications)
    .where(eq(qualifications.companyId, company.id))
    .limit(1);

  const outcome = await checkThirdPartyFacts(ref, log);
  let after: { tier: Tier; score: number } | null = before ?? null;
  if (outcome.rejected > 0) {
    const result = await requalifyFromSaved(ref, { after: "the same-business check" });
    if (result) after = { tier: result.tier, score: result.score };
  }
  await db.insert(events).values(sameBusinessEvent(company.id, outcome, { during: "re-check of saved facts", before: before ?? null, after }));
  return { name: company.name, domain: company.domain, checked: outcome.checked, rejected: outcome.rejected, removed: outcome.removed, before: before ?? null, after };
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
    return handleResearchError(company, candidate, error);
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
