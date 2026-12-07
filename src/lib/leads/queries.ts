import "server-only";
import { and, desc, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { requireSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { companies, contacts, evidence, qualifications, sourcePages, type CriterionJudgment } from "@/lib/db/schema";
import { rolePriority } from "@/lib/research/people";
import type { Tier } from "@/lib/qualify/score";
import { hasNamedContact } from "./contacts";
import type { LeadTab } from "./definitions";
import { checkWarnings, whyNowChips } from "./present";
import { withSourceDate } from "@/lib/source-date";
import { emailUse } from "@/lib/write/usable";

// Data for the Leads pages. Two rules hold for every function here:
//   1. it checks the session first (second layer of protection after the proxy);
//   2. it only ever reads VERIFIED evidence. Rejected quotes never leave the database.

export type LeadRow = {
  id: number;
  name: string;
  domain: string;
  score: number;
  tier: Tier;
  needsReview: boolean;
  /** The one-sentence summary of the score, with the reason when the company is not a fit. */
  summary: string;
  /** For example "Check location". */
  checks: string[];
  whyNow: string[];
  contact: { name: string; role: string } | null;
};

// The definitions are in ./definitions.ts. In SQL:
//   ready for outreach = Strong or Good fit AND a named contact (see ./contacts.ts);
//   fits the profile = anything except Not a fit (a failed requirement is always Not a fit);
//   lower priority = fits the profile but is not ready (a Weak fit, or no named contact yet);
//   needs a check = fits the profile and a requirement (location, sells online) is not confirmed.
const NOT_A_FIT = eq(qualifications.tier, "not_a_fit");
const FITS = ne(qualifications.tier, "not_a_fit");
const READY: SQL = sql`(${inArray(qualifications.tier, ["strong", "good"])} and ${hasNamedContact})`;
const LOWER: SQL = sql`(${FITS} and not ${READY})`;

function tabFilter(tab: LeadTab): SQL | undefined {
  if (tab === "ready") return READY;
  if (tab === "lower") return LOWER;
  if (tab === "review") return and(FITS, eq(qualifications.needsReview, true));
  if (tab === "not_a_fit") return NOT_A_FIT;
  return undefined;
}

/** The best verified contact of each company: owners first, then operations, then finance. */
async function bestContacts(companyIds: number[]): Promise<Map<number, { name: string; role: string }>> {
  if (companyIds.length === 0) return new Map();
  const rows = await getDb()
    .select({ companyId: contacts.companyId, name: contacts.name, role: contacts.title })
    .from(contacts)
    .innerJoin(evidence, eq(evidence.id, contacts.evidenceId))
    .where(and(inArray(contacts.companyId, companyIds), eq(evidence.verified, true)));
  const best = new Map<number, { name: string; role: string }>();
  for (const row of rows) {
    const role = row.role ?? "";
    const current = best.get(row.companyId);
    if (!current || rolePriority(role) < rolePriority(current.role)) best.set(row.companyId, { name: row.name, role });
  }
  return best;
}

export async function listLeads({ tab, query }: { tab: LeadTab; query: string }): Promise<LeadRow[]> {
  await requireSession();
  const search = query.trim();
  const filters = [
    eq(companies.researchStatus, "done"),
    tabFilter(tab),
    search ? or(ilike(companies.name, `%${search}%`), ilike(companies.domain, `%${search}%`)) : undefined,
  ];
  const rows = await getDb()
    .select({
      id: companies.id,
      name: companies.name,
      domain: companies.domain,
      score: qualifications.score,
      tier: qualifications.tier,
      needsReview: qualifications.needsReview,
      summary: qualifications.summary,
      criteria: qualifications.criteria,
    })
    .from(companies)
    .innerJoin(qualifications, eq(qualifications.companyId, companies.id))
    .where(and(...filters))
    .orderBy(desc(qualifications.score), companies.name);

  const contactsByCompany = await bestContacts(rows.map((row) => row.id));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    domain: row.domain,
    score: row.score,
    tier: row.tier,
    needsReview: row.needsReview,
    summary: row.summary,
    checks: checkWarnings(row.criteria, row.tier),
    whyNow: whyNowChips(row.criteria),
    contact: contactsByCompany.get(row.id) ?? null,
  }));
}

/** One number per tab, plus "fits": every company that fits the profile (ready + lower priority). */
export type LeadCounts = Record<LeadTab, number> & { fits: number };

export async function leadCounts(): Promise<LeadCounts> {
  await requireSession();
  const [row] = await getDb()
    .select({
      all: sql<number>`count(*)::int`,
      ready: sql<number>`count(*) filter (where ${READY})::int`,
      lower: sql<number>`count(*) filter (where ${LOWER})::int`,
      review: sql<number>`count(*) filter (where ${FITS} and ${qualifications.needsReview})::int`,
      not_a_fit: sql<number>`count(*) filter (where ${NOT_A_FIT})::int`,
    })
    .from(qualifications)
    .innerJoin(companies, eq(companies.id, qualifications.companyId))
    .where(eq(companies.researchStatus, "done"));
  const counts = row ?? { all: 0, ready: 0, lower: 0, review: 0, not_a_fit: 0 };
  return { ...counts, fits: counts.ready + counts.lower };
}

export type EvidenceItem = {
  id: number;
  category: string;
  fact: string;
  quote: string;
  sourceUrl: string;
  sourceTitle: string | null;
  /** The date the source gave (an article's date). Null when the page shows none. */
  publishedAt: Date | null;
  /** When we read the page: the fallback date to show when the page has none. */
  fetchedAt: Date | null;
  /** True when only the month is known, read from the page's address (source-date.ts). */
  dateFromAddress?: boolean;
  /** Why a first email may not use this fact (an undated article, a source over 24 months old), or absent. */
  notForEmails?: string;
};

export type LeadDetail = {
  id: number;
  name: string;
  domain: string;
  websiteUrl: string | null;
  researchedAt: Date | null;
  score: number;
  tier: Tier;
  needsReview: boolean;
  summary: string;
  criteria: CriterionJudgment[];
  /** Verified evidence only, by id. */
  evidence: Map<number, EvidenceItem>;
  contacts: { id: number; name: string; role: string; evidenceId: number }[];
};

export async function getLead(id: number): Promise<LeadDetail | null> {
  await requireSession();
  const db = getDb();
  const [company] = await db
    .select({
      id: companies.id,
      name: companies.name,
      domain: companies.domain,
      websiteUrl: companies.websiteUrl,
      researchedAt: companies.researchedAt,
      score: qualifications.score,
      tier: qualifications.tier,
      needsReview: qualifications.needsReview,
      summary: qualifications.summary,
      criteria: qualifications.criteria,
    })
    .from(companies)
    .innerJoin(qualifications, eq(qualifications.companyId, companies.id))
    .where(and(eq(companies.id, id), eq(companies.researchStatus, "done")))
    .limit(1);
  if (!company) return null;

  const items = (
    await db
      .select({
        id: evidence.id,
        category: evidence.category,
        fact: evidence.fact,
        quote: evidence.quote,
        sourceUrl: evidence.sourceUrl,
        sourceTitle: evidence.sourceTitle,
        publishedAt: sourcePages.publishedAt,
        fetchedAt: sourcePages.fetchedAt,
      })
      .from(evidence)
      .leftJoin(sourcePages, eq(sourcePages.url, evidence.sourceUrl))
      .where(and(eq(evidence.companyId, id), eq(evidence.verified, true)))
      .orderBy(evidence.id)
  ).map(withSourceDate); // no stored date: the month in the page's address, if any (source-date.ts)

  const now = new Date();
  const people = await db
    .select({ id: contacts.id, name: contacts.name, role: contacts.title, evidenceId: contacts.evidenceId })
    .from(contacts)
    .innerJoin(evidence, eq(evidence.id, contacts.evidenceId))
    .where(and(eq(contacts.companyId, id), eq(evidence.verified, true)));

  return {
    ...company,
    // Facts an email may not use are still shown, flagged with the reason (see write/usable.ts).
    evidence: new Map(
      items.map((item) => {
        const use = emailUse(item, company.domain, now);
        return [item.id, use.usable ? item : { ...item, notForEmails: use.reason }];
      }),
    ),
    contacts: people
      .map((person) => ({ id: person.id, name: person.name, role: person.role ?? "", evidenceId: person.evidenceId! }))
      .sort((a, b) => rolePriority(a.role) - rolePriority(b.role)),
  };
}
