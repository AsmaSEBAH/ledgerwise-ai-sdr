import "server-only";
import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { requireSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { companies, contacts, evidence, qualifications, sourcePages, type CriterionJudgment } from "@/lib/db/schema";
import { rolePriority } from "@/lib/research/people";
import type { Tier } from "@/lib/qualify/score";
import { checkWarnings, whyNowChips } from "./present";

// Data for the Leads pages. Two rules hold for every function here:
//   1. it checks the session first (second layer of protection after the proxy);
//   2. it only ever reads VERIFIED evidence. Rejected quotes never leave the database.

export type LeadTab = "qualified" | "review" | "all";

export type LeadRow = {
  id: number;
  name: string;
  domain: string;
  score: number;
  tier: Tier;
  needsReview: boolean;
  /** For example "Check location". */
  checks: string[];
  whyNow: string[];
  contact: { name: string; role: string } | null;
};

// Qualified = Strong or Good fit. A failed gate makes the tier "Not a fit", so none is left here.
// An unconfirmed gate does not block (see isQualified in qualify/score.ts).
const QUALIFIED = inArray(qualifications.tier, ["strong", "good"]);

function tabFilter(tab: LeadTab): SQL | undefined {
  if (tab === "qualified") return QUALIFIED;
  if (tab === "review") return and(QUALIFIED, eq(qualifications.needsReview, true));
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
    checks: checkWarnings(row.criteria),
    whyNow: whyNowChips(row.criteria),
    contact: contactsByCompany.get(row.id) ?? null,
  }));
}

export async function leadCounts(): Promise<Record<LeadTab, number>> {
  await requireSession();
  const [row] = await getDb()
    .select({
      all: sql<number>`count(*)::int`,
      qualified: sql<number>`count(*) filter (where ${QUALIFIED})::int`,
      review: sql<number>`count(*) filter (where ${QUALIFIED} and ${qualifications.needsReview})::int`,
    })
    .from(qualifications)
    .innerJoin(companies, eq(companies.id, qualifications.companyId))
    .where(eq(companies.researchStatus, "done"));
  return row ?? { all: 0, qualified: 0, review: 0 };
}

export type EvidenceItem = {
  id: number;
  category: string;
  fact: string;
  quote: string;
  sourceUrl: string;
  sourceTitle: string | null;
  publishedAt: Date | null;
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

  const items = await db
    .select({
      id: evidence.id,
      category: evidence.category,
      fact: evidence.fact,
      quote: evidence.quote,
      sourceUrl: evidence.sourceUrl,
      sourceTitle: evidence.sourceTitle,
      publishedAt: sourcePages.publishedAt,
    })
    .from(evidence)
    .leftJoin(sourcePages, eq(sourcePages.url, evidence.sourceUrl))
    .where(and(eq(evidence.companyId, id), eq(evidence.verified, true)))
    .orderBy(evidence.id);

  const people = await db
    .select({ id: contacts.id, name: contacts.name, role: contacts.title, evidenceId: contacts.evidenceId })
    .from(contacts)
    .innerJoin(evidence, eq(evidence.id, contacts.evidenceId))
    .where(and(eq(contacts.companyId, id), eq(evidence.verified, true)));

  return {
    ...company,
    evidence: new Map(items.map((item) => [item.id, item])),
    contacts: people
      .map((person) => ({ id: person.id, name: person.name, role: person.role ?? "", evidenceId: person.evidenceId! }))
      .sort((a, b) => rolePriority(a.role) - rolePriority(b.role)),
  };
}
